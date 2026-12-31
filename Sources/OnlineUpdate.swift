import Foundation
import CryptoKit

// The repository and file names form part of the release contract. The feed cannot supply
// an arbitrary download site, filename, shell argument, or script.
struct PublishedUpdate:Equatable {
    static let api=URL(string:"https://api.github.com/repos/shengbomax/puer/releases/latest")!
    static let page=URL(string:"https://github.com/shengbomax/puer/releases")!
    let version:String
    let address:URL
    let size:Int
    let sha256:String
    var newer:Bool {isNewer(than:.current)}
    func isNewer(than current:AppRelease)->Bool {
        AppRelease(version:version,build:1).newer(than:AppRelease(version:current.version,build:1))
    }
    static func parse(_ data:Data) throws->PublishedUpdate {
        struct Release:Decodable {
            struct Asset:Decodable {
                let name:String
                let browser_download_url:String
                let size:Int
                let digest:String?
                let state:String
            }
            let tag_name:String
            let draft:Bool
            let prerelease:Bool
            let assets:[Asset]
        }
        let error=AIError("未找到可核验的 Mac 稳定版安装包，请稍后重试。")
        guard data.count<=512_000,let release=try? JSONDecoder().decode(Release.self,from:data),
              !release.draft,!release.prerelease,
              release.tag_name.range(of:#"\A(0|[1-9][0-9]{0,5})(\.(0|[1-9][0-9]{0,5})){1,2}\z"#,options:.regularExpression) != nil else {throw error}
        let tag=release.tag_name
        // The old filename is only valid for pre-universal releases. Never
        // offer an Intel Mac a new single-architecture image.
        let universal=AppRelease(version:tag,build:1).newer(than:AppRelease(version:"0.6.1",build:1))
        let branded=AppRelease(version:tag,build:1).newer(than:AppRelease(version:"0.6.3",build:1))
        let name=branded ? "Puer-\(tag)-macOS-universal2.dmg" :
                 universal ? "Puer-\(tag)-macOS-universal.dmg" : "Wudengcha-\(tag)-macOS-arm64.dmg"
        let entries=release.assets.filter{$0.name==name}
        let path=page.absoluteString+"/download/"+tag+"/"+name
        guard entries.count==1,let file=entries.first,file.browser_download_url==path,
              file.state=="uploaded",(1...134_217_728).contains(file.size),
              let digest=file.digest,digest.range(of:#"\Asha256:[a-f0-9]{64}\z"#,options:.regularExpression) != nil,
              let address=URL(string:path) else {throw error}
        return Self(version:tag,address:address,size:file.size,sha256:String(digest.dropFirst(7)))
    }

    static func latest() async throws->PublishedUpdate {
        let body=try await fetch(api,size:nil,progress:{_ in })
        return try parse(body)
    }

    private static func fetch(_ target:URL,size:Int?,progress:@escaping @Sendable (Double)->Void) async throws->Data {
        guard !AccountBuild.local else {throw AIError("本机测试版不连接发布通道。")}
        let config=URLSessionConfiguration.ephemeral
        config.urlCredentialStorage=nil;config.httpCookieStorage=nil;config.urlCache=nil
        config.httpShouldSetCookies=false;config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.timeoutIntervalForRequest=size==nil ? 25:60;config.timeoutIntervalForResource=size==nil ? 30:900
        let delegate:URLSessionTaskDelegate = size==nil ? NoRedirect():ReleaseRedirect()
        let session=URLSession(configuration:config,delegate:delegate,delegateQueue:nil)
        defer {session.invalidateAndCancel()}
        var request=URLRequest(url:target)
        request.setValue(AppRelease.current.webAgent,forHTTPHeaderField:"User-Agent")
        request.setValue(size==nil ? "application/vnd.github+json":"application/octet-stream",forHTTPHeaderField:"Accept")
        let (bytes,response)=try await session.bytes(for:request)
        let limit=size ?? 512_000
        guard let http=response as? HTTPURLResponse,http.statusCode==200,
              http.expectedContentLength<=Int64(limit) else {throw AIError("GitHub 暂时无法提供更新，请稍后重试。")}
        var body=Data()
        body.reserveCapacity(min(limit,8_388_608))
        for try await byte in bytes {
            if body.count%65536==0 {
                try Task.checkCancellation()
                if let size {progress(Double(body.count)/Double(size))}
            }
            guard body.count<limit else {throw AIError("下载大小异常，已停止。")}
            body.append(byte)
        }
        try Task.checkCancellation()
        return body
    }
    func verified(_ data:Data)->Bool {
        data.count==size && SHA256.hash(data:data).map{String(format:"%02x",$0)}.joined()==sha256
    }
    func download(progress:@escaping @Sendable (Double)->Void) async throws->Data {
        let data=try await Self.fetch(address,size:size,progress:progress)
        guard verified(data) else {throw AIError("安装包校验失败，原应用保持不变。")}
        progress(1)
        return data
    }
}

final class ReleaseRedirect:NSObject,URLSessionTaskDelegate {
    static func allowed(_ url:URL)->Bool {
        url.scheme=="https" && url.port==nil && url.user==nil && url.password==nil && url.fragment==nil &&
        ["release-assets.githubusercontent.com","objects.githubusercontent.com","github-releases.githubusercontent.com"].contains(url.host ?? "")
    }
    func urlSession(_ session:URLSession,task:URLSessionTask,willPerformHTTPRedirection response:HTTPURLResponse,
                    newRequest request:URLRequest,completionHandler:@escaping (URLRequest?)->Void) {
        guard let url=request.url,Self.allowed(url),request.httpMethod=="GET" else {completionHandler(nil);return}
        completionHandler(request)
    }
}

// Mount only an already verified image, copy a checked app into private staging, then
// detach before presenting the installation confirmation. Never execute the mounted app.
final class StagedUpdate {
    private let folder:URL
    let candidate:LocalUpgrade
    private init(folder:URL,candidate:LocalUpgrade){self.folder=folder;self.candidate=candidate}
    deinit {try? FileManager.default.removeItem(at:folder)}
    static func unpack(_ data:Data,from release:PublishedUpdate,over existing:URL) throws->StagedUpdate {
        guard release.verified(data) else {throw AIError("安装包大小或 SHA-256 不符。")}
        let files=FileManager.default
        let base=files.temporaryDirectory.appendingPathComponent("Puer-"+UUID().uuidString,isDirectory:true)
        try files.createDirectory(at:base,withIntermediateDirectories:false,attributes:[.posixPermissions:0o700])
        let dmg=base.appendingPathComponent("Update.dmg")
        let volume=base.appendingPathComponent("Volume",isDirectory:true)
        var attached=false,keep=false
        defer {
            if attached {attached = !disk(["detach",volume.path])}
            if !keep && !attached {try? files.removeItem(at:base)}
        }
        try data.write(to:dmg,options:.withoutOverwriting)
        try files.createDirectory(at:volume,withIntermediateDirectories:false)
        try Task.checkCancellation()
        guard disk(["attach","-readonly","-nobrowse","-noautoopen","-mountpoint",volume.path,dmg.path]) else {
            throw AIError("无法打开已下载的磁盘映像。请从发布页下载，并选择本地应用。")
        }
        attached=true
        // Read the historic bundle path only for legacy updater images.
        let current=volume.appendingPathComponent("普尔查.app")
        let source=files.fileExists(atPath:current.path) ? current : volume.appendingPathComponent("雾灯查.app")
        let next=try LocalUpgrade.inspect(source)
        let old=try LocalUpgrade.inspect(existing)
        guard next.release.version==release.version,release.isNewer(than:old.release) else {
            throw AIError("安装包中的版本与发布信息不符，或无需更新。")
        }
        try next.validate(against:old)
        let copy=base.appendingPathComponent("普尔查.app")
        try files.copyItem(at:source,to:copy)
        let staged=try LocalUpgrade.inspect(copy)
        guard next.release==staged.release,next.signature==staged.signature,next.team==staged.team else {
            throw AIError("应用复制后验证失败。")
        }
        guard disk(["detach",volume.path]) else {throw AIError("暂时无法推出安装卷，请稍后重试。")}
        attached=false
        try Task.checkCancellation()
        keep=true
        return StagedUpdate(folder:base,candidate:staged)
    }
    private static func disk(_ arguments:[String])->Bool {
        let p=Process()
        p.executableURL=URL(fileURLWithPath:"/usr/bin/hdiutil")
        p.arguments=arguments
        p.standardInput=FileHandle.nullDevice
        p.standardOutput=FileHandle.nullDevice;p.standardError=FileHandle.nullDevice
        do {try p.run();p.waitUntilExit();return p.terminationStatus==0} catch {return false}
    }
}
