import Foundation

/// Read only a specific, approved public HTTPS target. Never follow a
/// redirection or reuse the preview window's login and cookie state.
enum ResearchProbe {
    static func text(_ html:String)throws->String {
        if html.range(of:#"<!ENTITY|captcha-container|challenge-form|百度安全验证|安全验证中|<title[^>]*>[^<]*(Access denied|Sign in to|Just a moment|验证码|登录|验证)"#,options:[.regularExpression,.caseInsensitive]) != nil {throw SearchError.verify}
        // Foundation's tidy HTML reader drops HTML5 semantic wrappers but
        // leaves their text in place. Preserve boundaries as neutral divs.
        let tags="nav|main|article|section|footer|aside|header|template"
        let normalized=html.replacingOccurrences(of:"(?i)<("+tags+")(?=[\\s>])",with:"<div data-puer=\"$1\"",options:.regularExpression)
            .replacingOccurrences(of:"(?i)</("+tags+")\\s*>",with:"</div>",options:.regularExpression)
        let doc=try XMLDocument(xmlString:normalized,options:[.documentTidyHTML,.nodeLoadExternalEntitiesNever])
        let login="//input[@type='password']|//form[contains(@action,'/logout')]|//meta[@name='user-login' and string-length(@content)>0]"
        guard try doc.nodes(forXPath:login).isEmpty else {throw SearchError.verify}
        guard let root=try doc.nodes(forXPath:"//*[@data-puer='article' or @data-puer='main' or @role='main']").first ?? doc.nodes(forXPath:"//body").first else {throw SearchError.unavailable}
        let skip:Set<String>=["script","style","noscript","template","nav","footer","aside","iframe","form","textarea","button","input","select","svg","canvas"]
        let boundary:Set<String>=["p","li","tr","td","th","h1","h2","h3","h4","h5","h6","div","pre","blockquote","section","article","br"]
        var count=0,result=""
        func read(_ node:XMLNode,_ depth:Int) throws {
            count+=1
            guard depth<180,count<110000 else {throw SearchError.unavailable}
            if node.kind == .text {result+=node.stringValue ?? "";return}
            guard let el=node as? XMLElement else{return}
            let name=(el.attribute(forName:"data-puer")?.stringValue ?? el.name ?? "").lowercased()
            if skip.contains(name) || el.attribute(forName:"hidden") != nil || el.attribute(forName:"aria-hidden")?.stringValue=="true" ||
                ["navigation","banner","dialog"].contains(el.attribute(forName:"role")?.stringValue ?? "") {return}
            let split=boundary.contains(name)
            if split {result+=" "}
            for child in el.children ?? [] {try read(child,depth+1)}
            if split {result+=" "}
        }
        try read(root,0)
        let value=result.split(whereSeparator:\.isWhitespace).joined(separator:" ")
        guard !value.isEmpty,value.utf16.count<=1500000 else{throw SearchError.unavailable}
        return value
    }
    static func fetch(_ job:[String:Any]) async->[String:Any] {
        guard let address=job["endpoint"] as? String,let url=URL(string:address),PreviewURL.permits(url),
              let type=job["type"] as? String,["github","web"].contains(type) else{return ["status":"unsafe"]}
        let github=type=="github"
        if github && address.range(of:#"\Ahttps://api\.github\.com/repos/[A-Za-z0-9-]+/[A-Za-z0-9_.-]+/releases\?per_page=100\z"#,options:.regularExpression)==nil {return ["status":"unsafe"]}
        let config=URLSessionConfiguration.ephemeral
        config.urlCredentialStorage=nil;config.urlCache=nil;config.httpShouldSetCookies=false;config.httpCookieStorage=nil
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.timeoutIntervalForResource=22
        let session=URLSession(configuration:config,delegate:NoRedirect(),delegateQueue:nil)
        defer {session.invalidateAndCancel()}
        var request=URLRequest(url:url)
        request.setValue(AppRelease.current.webAgent,forHTTPHeaderField:"User-Agent")
        request.setValue(github ? "application/vnd.github+json":"text/html",forHTTPHeaderField:"Accept")
        for (key,field) in [("etag","If-None-Match"),("modified","If-Modified-Since")] {
            if let value=job[key] as? String,!value.isEmpty,!value.contains(where:\.isNewline) {request.setValue(value,forHTTPHeaderField:field)}
        }
        do {
            let (stream,response)=try await session.bytes(for:request)
            guard let http=response as? HTTPURLResponse else{return ["status":"network"]}
            switch http.statusCode {
            case 304:return ["status":"notModified"]
            case 300...399:return ["status":"redirect"]
            case 429:return ["status":"limited"]
            case 202,401,403:return ["status":"verify"]
            case 200:break
            default:return ["status":"network"]
            }
            var buffer=Data()
            for try await byte in stream {
                guard buffer.count<4_000_000 else{return ["status":"format"]}
                buffer.append(byte)
            }
            var result:[String:Any]=["status":"ok","etag":http.value(forHTTPHeaderField:"ETag") ?? "",
                                     "modified":http.value(forHTTPHeaderField:"Last-Modified") ?? ""]
            let mime=http.mimeType ?? ""
            if github {
                guard mime.contains("json"),let rows=try JSONSerialization.jsonObject(with:buffer) as? [[String:Any]] else{return ["status":"format"]}
                result["releases"]=rows
            } else {
                guard mime=="text/html",let html=String(data:buffer,encoding:.utf8) else{return ["status":"format"]}
                result["text"]=try text(html)
            }
            return result
        }catch let error as URLError{return ["status":error.code == .timedOut ? "timeout":"network"]}
        catch SearchError.verify {return ["status":"verify"]}
        catch{return ["status":"format"]}
    }
}

@MainActor final class ProjectChecker {
    let runtime:ResearchRuntime
    private(set) var running=false
    init(_ runtime:ResearchRuntime){self.runtime=runtime}
    func check(_ id:String="",probe:([String:Any])async->[String:Any]=ResearchProbe.fetch)async throws->Int {
        guard !running else{throw AIError("有订阅正在检查，请稍后再试。")}
        running=true
        defer{running=false}
        let jobs=try runtime.call("due",["id":id]) as? [[String:Any]] ?? []
        var cache=[String:[String:Any]](),count=0
        for job in jobs {
            try Task.checkCancellation()
            guard try runtime.call("pending",job) as? Bool==true else{continue}
            let name=["endpoint","etag","modified"].map{job[$0] as? String ?? ""}.joined(separator:"\n")
            if cache[name]==nil {cache[name]=await probe(job)}
            try Task.checkCancellation()
            guard let response=cache[name] else{continue}
            try runtime.call("checked",job.merging(response){_,new in new})
            count+=1
        }
        return count
    }
}

/// The caller supplies only the query. The shared rules construct both endpoints.
enum ScholarIndex {
    static func accepts(_ url:URL,engine:String)->Bool {
        let hosts=["alex":"api.openalex.org","crossref":"api.crossref.org"]
        guard let host=hosts[engine],url.scheme=="https",url.host==host,url.user==nil,
              url.password==nil,url.port==nil,url.fragment==nil else{return false}
        return url.path=="/works" || url.path.hasPrefix(engine=="alex" ? "/works/doi:10." : "/works/10.")
    }
    private static func fetch(_ item:[String:String]) async -> [String:Any] {
        let engine=item["engine"] ?? ""
        var status=0,retry=0
        func failed(_ message:String)->[String:Any]{ ["engine":engine,"error":message,"httpStatus":status,"until":retry] }
        guard !Task.isCancelled,let address=item["url"],let url=URL(string:address),
              accepts(url,engine:engine) else{return failed("请求已取消或地址不可用")}
        let config=URLSessionConfiguration.ephemeral
        config.timeoutIntervalForRequest=12
        config.timeoutIntervalForResource=20
        config.urlCredentialStorage=nil
        config.httpCookieStorage=nil
        config.httpShouldSetCookies=false
        config.urlCache=nil
        let session=URLSession(configuration:config,delegate:NoRedirect(),delegateQueue:nil)
        defer {session.invalidateAndCancel()}
        var request=URLRequest(url:url)
        request.setValue("application/json",forHTTPHeaderField:"Accept")
        request.setValue(AppRelease.current.webAgent+" (macOS, https://github.com/shengbomax/puer)",forHTTPHeaderField:"User-Agent")
        do {
            let (stream,response)=try await session.bytes(for:request)
            guard let http=response as? HTTPURLResponse else{return failed("响应无效")}
            status=http.statusCode
            if status==429,let value=http.value(forHTTPHeaderField:"Retry-After"){
                if let seconds=Int(value),(1...86400).contains(seconds){retry=Int(Date().timeIntervalSince1970+Double(seconds))*1000}
                else{
                    let formatter=DateFormatter()
                    formatter.locale=Locale(identifier:"en_US_POSIX")
                    formatter.dateFormat="EEE',' dd MMM yyyy HH':'mm':'ss z"
                    if let date=formatter.date(from:value){retry=Int(date.timeIntervalSince1970)*1000}
                }
            }
            switch http.statusCode {
            case 200:break
            case 404:return failed("未找到该文献")
            case 401,403,429:return failed("匿名访问受限，请稍后重试")
            default:return failed("服务暂不可用（HTTP \(http.statusCode)）")
            }
            guard http.mimeType?.contains("json")==true else{return failed("未返回书目数据")}
            var data=Data()
            for try await byte in stream {
                guard data.count<5_000_000 else{return failed("响应过大，请缩小检索范围")}
                if data.count % 16384 == 0 {try Task.checkCancellation()}
                data.append(byte)
            }
            let parseStart=ProcessInfo.processInfo.systemUptime
            guard let body=try JSONSerialization.jsonObject(with:data) as? [String:Any] else{return failed("书目格式异常")}
            return ["engine":engine,"body":body,"local":Int((ProcessInfo.processInfo.systemUptime-parseStart)*1000)]
        } catch let error as URLError {
            return failed(error.code == .timedOut ? "连接超时，请重试":"网络连接失败，请重试")
        } catch {return failed("未能读取书目数据")}
    }
    static func search(_ requests:[[String:String]]) async -> [[String:Any]] {
        await withTaskGroup(of:[String:Any].self) { group in
            for request in requests {
                group.addTask {
                    let start=ProcessInfo.processInfo.systemUptime
                    var response=await fetch(request)
                    let duration=Int((ProcessInfo.processInfo.systemUptime-start)*1000)
                    response["elapsed"]=max(0,duration-(response["local"] as? Int ?? 0))
                    return response
                }
            }
            var responses=[[String:Any]]()
            for await value in group {responses.append(value)}
            return responses
        }
    }
}

/// On demand only. A monotonic clock and process CPU time have the same units.
enum WorkbenchDiagnostics {
    static func stats()->[String:Any] {
        var info=mach_task_basic_info()
        var count=mach_msg_type_number_t(MemoryLayout<mach_task_basic_info>.stride/MemoryLayout<integer_t>.stride)
        let capacity=Int(count)
        let result=withUnsafeMutablePointer(to:&info){pointer in
            pointer.withMemoryRebound(to:integer_t.self,capacity:capacity){
                task_info(mach_task_self_,task_flavor_t(MACH_TASK_BASIC_INFO),$0,&count)
            }
        }
        var value:[String:Any]=["time":ProcessInfo.processInfo.systemUptime]
        var cpu=timespec()
        if clock_gettime(CLOCK_PROCESS_CPUTIME_ID,&cpu)==0{
            value["cpu"]=Double(cpu.tv_sec)+Double(cpu.tv_nsec)/1e9
        }
        if result==KERN_SUCCESS{value["rss"]=info.resident_size}
        return value
    }
    static func valid(_ address:String)->Bool{
        guard !address.isEmpty,address.utf8.count<=45,!address.utf8.contains(0) else{return false}
        var v4=in_addr(),v6=in6_addr()
        return inet_pton(AF_INET,address,&v4)==1 || inet_pton(AF_INET6,address,&v6)==1
    }
    static func check()async throws->String {
        let data=try await query(nil)
        let address=String(decoding:data,as:UTF8.self).trimmingCharacters(in:.whitespacesAndNewlines)
        guard valid(address) else{throw AIError("出口服务未返回有效地址。")}
        return address
    }
    // Only an address from the current native session reaches this method.
    static func lookup(_ address:String)async throws->[String:Any] {
        guard valid(address) else{throw AIError("请重新检测出口。")}
        let bytes=try await query(address)
        guard let reply=try? JSONSerialization.jsonObject(with:bytes) as? [String:Any] else{
            throw AIError("暂未取得网络归属资料。")
        }
        return reply
    }
    private static func query(_ address:String?)async throws->Data {
        let error=AIError(address==nil ? "无法检测本次出口。":"无法取得出口归属资料。")
        let config=URLSessionConfiguration.ephemeral
        config.httpCookieStorage=nil
        config.urlCredentialStorage=nil
        config.httpShouldSetCookies=false
        config.urlCache=nil
        config.timeoutIntervalForRequest=8
        config.timeoutIntervalForResource=10
        let session=URLSession(configuration:config,delegate:NoRedirect(),delegateQueue:nil)
        defer{session.invalidateAndCancel()}
        let url=address.map{URL(string:"https://ipwho.is/")!.appendingPathComponent($0)} ?? URL(string:"https://api64.ipify.org/")!
        var req=URLRequest(url:url)
        req.setValue(address==nil ? "text/plain":"application/json",forHTTPHeaderField:"Accept")
        do {
            let (stream,reply)=try await session.bytes(for:req)
            guard let http=reply as? HTTPURLResponse,http.url==req.url else{throw error}
            if http.statusCode==429{throw AIError("查询服务暂时限流，请稍后再试。")}
            guard http.statusCode==200 else{throw error}
            var bytes=Data()
            for try await byte in stream{
                guard bytes.count<(address==nil ? 64:32768),!Task.isCancelled else{throw error}
                bytes.append(byte)
            }
            try Task.checkCancellation()
            return bytes
        }catch let issue as AIError {throw issue}
        catch{throw error}
    }
}
