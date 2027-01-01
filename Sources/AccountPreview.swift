import AppKit
import SwiftUI
import WebKit
import Darwin

/// Local QA and cloud accounts use isolated services, session stores and project directories.
enum AccountBuild {
    static let local = Bundle.main.bundleIdentifier == "top.shengbomax.puer.local" &&
        Bundle.main.object(forInfoDictionaryKey:"PuerLocalPreview") as? Bool == true
    static let cloud = Bundle.main.bundleIdentifier == "app.wudengcha.mac" &&
        Bundle.main.object(forInfoDictionaryKey:"PuerCloudAccounts") as? Bool == true
    static let enabled = local || cloud
    static func title(guest:Bool=false)->String {
        if cloud {return tr(guest ? "普尔查 · 访客":"普尔查")}
        return tr(guest ? "普尔查 · 访客 · 本机测试":"普尔查 · 本机测试")
    }
    static var active: Bool {enabled && !CommandLine.arguments.contains("--verify")}
    static var root: URL {
        FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask)[0]
            .appendingPathComponent(Bundle.main.object(forInfoDictionaryKey:"PuerFixture") as? Bool == true ? "Puer-Development" : (cloud ? "普尔查/Cloud":"普尔查本地测试"),isDirectory:true)
    }
    static let unavailable = cloud ? "云端账号服务暂不可用，请重试或使用访客检索。" : "本机账号服务暂时不可用。请重试或仅在本机使用。"
    @MainActor static func localize(_ config:WKWebViewConfiguration,_ resource:String) {
        guard active else{return}
        let dictionary:String
        switch resource {
        case "Account":dictionary=PuerScripts.accountStrings
        case "Study":dictionary=PuerScripts.studyStrings
        default:return
        }
        // The app chooses between two fixed language literals. Neither the
        // script nor its dictionary comes from a run-time file or web page.
        let language=AppLanguage.current.english ? "en":"zh"
        let source=PuerScripts.localize+"(\(dictionary),'\(language)');"
        let setup=WKUserScript(source:source,injectionTime:.atDocumentStart,forMainFrameOnly:true)
        config.userContentController.addUserScript(setup)
    }
}

/// The web view has neither network access nor a credential store. The signed helper's
/// anonymous pipes carry only one bounded JSON message at a time, off the UI thread.
private final class AccountProcess: @unchecked Sendable {
    private let directory: URL
    private let queue = DispatchQueue(label:"top.shengbomax.puer.local.account")
    private var process: Process?
    private var input: FileHandle?
    private var output: FileHandle?
    init(_ directory: URL) { self.directory=directory }
    private func launch() throws {
        guard let resources=Bundle.main.resourceURL else { throw AIError(AccountBuild.unavailable) }
        let runner=Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/puer-node")
        let script=resources.appendingPathComponent(AccountBuild.cloud ? "PuerService/online-host.cjs":"PuerService/host.cjs")
        let child=Process(), receive=Pipe(), send=Pipe()
        child.executableURL=runner
        if AccountBuild.cloud {
            // Bind the anonymous helper to the native account directory, never to a CLI path.
            let manager=FileManager.default
            try manager.createDirectory(at:directory,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
            let attributes=try manager.attributesOfItem(atPath:directory.path)
            guard attributes[.type] as? FileAttributeType == .typeDirectory,
                  (attributes[.ownerAccountID] as? NSNumber)?.uint32Value == getuid()
            else { throw AIError(AccountBuild.unavailable) }
            child.arguments=[script.path]
            child.currentDirectoryURL=directory
        } else {
            child.arguments=[script.path,directory.path]
            child.currentDirectoryURL=resources
        }
        child.environment=["LANG":"en_US.UTF-8","PATH":"/usr/bin:/bin"]
        child.standardInput=send
        child.standardOutput=receive
        child.standardError=FileHandle.nullDevice
        try child.run()
        process=child
        input=send.fileHandleForWriting
        _=fcntl(send.fileHandleForWriting.fileDescriptor,F_SETNOSIGPIPE,1)
        output=receive.fileHandleForReading
    }
    private func finish(kill:Bool=false) {
        try? input?.close()
        try? output?.close()
        if kill, let process, process.isRunning {process.terminate()}
        input=nil;output=nil;process=nil
    }
    func close() {queue.async {self.finish()}}
    private func exchange(_ payload:Data) throws -> Data {
        var request=payload
        let vault=CloudSession(directory:directory)
        if process?.isRunning != true {
            finish()
            if AccountBuild.cloud,let token=try vault.read(),var message=try JSONSerialization.jsonObject(with:payload) as? [String:Any] {
                message["resume"]=token
                request=try JSONSerialization.data(withJSONObject:message)
                request.append(10)
            }
            try launch()
        }
        guard let input,let output else {throw AIError(AccountBuild.unavailable)}
        try input.write(contentsOf:request)
        var response=Data()
        let deadline=ProcessInfo.processInfo.systemUptime+65
        while response.count<=2_500_000 {
            let remaining=deadline-ProcessInfo.processInfo.systemUptime
            guard remaining>0 else {break}
            var descriptor=pollfd(fd:output.fileDescriptor,events:Int16(POLLIN),revents:0)
            let ready=Darwin.poll(&descriptor,1,Int32(remaining*1000))
            if ready<0 && errno==EINTR {continue}
            guard ready>0 else {break}
            // Foundation read(upToCount:) can wait to fill the buffer on a live pipe.
            // A POSIX read returns the bytes that poll just marked as available.
            var chunk=[UInt8](repeating:0,count:16384)
            let count=Darwin.read(output.fileDescriptor,&chunk,chunk.count)
            if count<0 && errno==EINTR {continue}
            guard count>0 else {break}
            response.append(contentsOf:chunk.prefix(count))
            if response.last==10 {
                guard AccountBuild.cloud else {return response}
                guard let envelope=try JSONSerialization.jsonObject(with:response) as? [String:Any],
                      let reply=envelope["reply"] as? [String:Any] else {throw AIError(AccountBuild.unavailable)}
                if let change=envelope["delta"] {
                    guard change is NSNull || change is String else {throw AIError(AccountBuild.unavailable)}
                    try vault.save(change as? String)
                }
                return try JSONSerialization.data(withJSONObject:reply)
            }
        }
        throw AIError(AccountBuild.unavailable)
    }
    func send(_ action:String,_ data:[String:Any],owner:String?=nil) async throws -> [String:Any] {
        var payload=try JSONSerialization.data(withJSONObject:["action":action,"data":data,"expectedOwner":owner ?? ""])
        guard payload.count<=8192 else {throw AIError("提交内容过长。")}
        payload.append(10)
        let request=payload
        let bytes:Data=try await withCheckedThrowingContinuation { continuation in
            queue.async {
                do {continuation.resume(returning:try self.exchange(request))}
                catch {self.finish(kill:true);continuation.resume(throwing:AIError(AccountBuild.unavailable))}
            }
        }
        guard let result=try JSONSerialization.jsonObject(with:bytes) as? [String:Any] else {
            throw AIError(AccountBuild.unavailable)
        }
        return result
    }
}

@MainActor final class PuerAccounts {
    private weak var owner:Delegate?
    private let process:AccountProcess
    private let root:URL
    private(set) var signingIn=true
    private(set) var member:String?
    private var sheet:NSWindow?
    private var screenID=UUID()
    private var page="watches"
    private var refreshTask:Task<Void,Never>?
    weak var research:ResearchController?
    var openScreen:WKWebView? {(sheet ?? owner?.window)?.contentView as? WKWebView}
    var projects:URL {
        root.appendingPathComponent("Projects",isDirectory:true)
            .appendingPathComponent(member ?? "guest",isDirectory:true).appendingPathComponent("research-v3.sqlite")
    }
    init(owner:Delegate,root:URL=AccountBuild.root) {
        self.owner=owner
        self.root=root
        process=AccountProcess(root.appendingPathComponent("Service",isDirectory:true))
    }
    private func screen()->WKWebView {
        screenID=UUID()
        let bridge=AccountBridge(self,id:screenID)
        return bridge.make()
    }
    func showLogin() {
        guard let owner else {return}
        dismissSheet()
        refreshTask?.cancel();refreshTask=nil
        owner.model.stopWorkspace?()
        research=nil
        member=nil
        signingIn=true
        owner.model=Desk()
        owner.window.title=AccountBuild.title()
        owner.installMenu()
        owner.window.contentView=screen()
    }
    private func workspace(_ user:String?=nil,_ email:String="") {
        guard let owner else {return}
        dismissSheet()
        refreshTask?.cancel()
        owner.model.stopWorkspace?()
        research=nil
        signingIn=false;member=user
        if AccountBuild.cloud,user != nil {LegacyLibrary.offer(destination:projects,root:root)}
        let desk=Desk()
        desk.accounts=self
        desk.accountLabel=email
        owner.model=desk
        owner.window.title=AccountBuild.title(guest:user == nil)
        owner.installMenu()
        owner.window.contentView=NSHostingView(rootView:MainView(d:desk))
        guard user != nil else {return}
        refreshTask=Task { [weak self,weak desk] in
            while !Task.isCancelled {
                guard let self,let desk,self.member==user else {return}
                if let reply=try? await process.send("inbox",[:],owner:user),!Task.isCancelled,self.member==user {
                    if reply["code"] as? String=="expired" {
                        self.lockIfExpired()
                    } else if let v=reply["value"] as? [String:Any] {
                        desk.accountUnread=v["unread"] as? Int ?? 0
                    }
                }
                do {try await Task.sleep(for:.seconds(60))} catch {return}
            }
        }
    }
    private func lockIfExpired() {
        guard !signingIn,member != nil,let owner else {return}
        // Do not silently drop unsaved local data on a service error. Server requests
        // are already denied; the current local workspace remains available offline.
        refreshTask?.cancel();refreshTask=nil
        owner.model.accountExpired=true
        owner.model.accountUnread=0
        research?.endPrivateSession()
        dismissSheet()
    }
    /// Used only by the registered workspace, never by the account web view.
    /// The service derives the account ID from its existing authenticated session.
    func authorizePersonal(_ controller:ResearchController, receipt:[String:Any]?=nil) async throws {
        guard let user=member,!signingIn,research===controller,owner?.model.accountExpired==false else {
            throw AIError("请登录后再查询本人电话或 IP。")
        }
        let reply=try await process.send(receipt == nil ? "profile":"lookup-receipt",receipt ?? [:],owner:user)
        guard research===controller, user==member,!signingIn else {throw AIError("登录已失效，请重新登录。")}
        if reply["code"] as? String=="expired" {lockIfExpired()}
        guard reply["ok"] as? Bool==true,let value=reply["value"] as? [String:Any],
              receipt != nil ? value["recorded"] as? Bool==true : (value["profile"] as? [String:Any])?["id"] as? String==user
        else {throw AIError(reply["error"] as? String ?? AccountBuild.unavailable)}
    }
    func present(_ section:String="watches") {
        guard let owner,owner.available,!signingIn,sheet==nil else {return}
        if owner.model.accountExpired {
            guard owner.model.canReplace() else {return}
            let prompt=NSAlert()
            prompt.messageText=tr("重新登录普尔查？")
            prompt.informativeText=tr("当前会话已经结束。重新登录会关闭临时检索，已保存的项目会保留。")
            prompt.addButton(withTitle:tr("重新登录"))
            prompt.addButton(withTitle:tr("继续在本机工作"))
            if prompt.runModal() == .alertFirstButtonReturn {showLogin()}
            return
        }
        page=section
        let height=min(700,max(550,owner.window.frame.height-68))
        let width=min(1050,max(890,owner.window.frame.width-52))
        let panel=NSWindow(contentRect:NSRect(x:0,y:0,width:width,height:height),styleMask:[.titled],backing:.buffered,defer:false)
        panel.appearance=NSAppearance(named:.darkAqua)
        panel.backgroundColor=NSColor(DetectiveTheme.ink)
        panel.isReleasedWhenClosed=false
        panel.title=tr(member==nil ? "登录普尔查":"普尔查账号")
        panel.contentView=screen()
        sheet=panel
        owner.window.beginSheet(panel)
    }
    private func dismissSheet() {
        screenID=UUID()
        if let sheet {
            owner?.window.endSheet(sheet)
            sheet.contentView=nil
            self.sheet=nil
        }
    }
    func stop(){refreshTask?.cancel();process.close()}
    private func respond(_ value:Any)->[String:Any] {["ok":true,"value":value]}
    private func cancelled()->[String:Any]{["ok":false,"error":"已取消。","code":"cancelled"]}
    private func afterReply(_ callback:@escaping @MainActor ()->Void) {
        let id=screenID
        DispatchQueue.main.async { [weak self] in
            if self?.screenID==id {callback()}
        }
    }
    func act(_ action:String,_ data:[String:Any],from id:UUID) async throws -> [String:Any] {
        guard id==screenID,let owner else {return cancelled()}
        if action=="language" {
            guard let code=data["code"] as? String,["zh","en"].contains(code) else{return cancelled()}
            owner.setLanguage(code)
            sheet?.title=tr(member==nil ? "登录普尔查":"普尔查账号")
            return respond(true)
        }
        let publicActions=["registration-code","discard-code","register","login","reset"] + (AccountBuild.cloud ? ["reset-code"]:["local-code"])
        let privateActions=["profile","devices","revoke","change-password","close-account","recovery","logout",
                            "inbox","subscribe","pause","resume","cancel","clear-watches","mark-read","check","demo","review"]
        if action=="back" {
            if sheet != nil {afterReply{self.dismissSheet()}}
            return respond(true)
        }
        if action=="guest",member==nil {
            afterReply {if self.signingIn {self.workspace()} else {self.dismissSheet()}}
            return respond(true)
        }
        if action=="state" {
            let offline=respond(["offline":true,"signedIn":member != nil,"hasWorkspace":!signingIn])
            if member==nil {
                guard let result=try? await process.send("state",[:]) else {return offline}
                if result["ok"] as? Bool != true && result["code"] as? String != "expired" {return offline}
                guard id==screenID else {return cancelled()}
                if let value=result["value"] as? [String:Any],let profile=value["profile"] as? [String:Any],
                   let uid=profile["id"] as? String,UUID(uuidString:uid) != nil,let email=profile["email"] as? String {
                    if !signingIn,owner.model.hasTemporaryWork?()==true {
                        let alert=NSAlert()
                        alert.messageText=tr("关闭访客的临时工作？")
                        alert.informativeText=tr("访客检索仅保存在当前窗口。登录后将清空这些结果。")
                        alert.addButton(withTitle:tr("返回"))
                        alert.addButton(withTitle:tr("继续"))
                        if alert.runModal() != .alertSecondButtonReturn {
                            afterReply{self.dismissSheet()}
                            return respond(["resuming":true])
                        }
                    }
                    afterReply {self.workspace(uid,email)}
                    return respond(["resuming":true])
                }
                return respond(["mode":AccountBuild.cloud ? "cloud":"local","page":page,"guest":!signingIn])
            }
            guard var reply=try? await process.send("profile",[:],owner:member),reply["code"] as? String != "offline" else {return offline}
            if var value=reply["value"] as? [String:Any] {value["page"]=page;reply["value"]=value}
            if reply["code"] as? String=="expired" {afterReply{self.lockIfExpired()}}
            return reply
        }
        guard (member==nil ? publicActions:privateActions).contains(action) else {throw AIError("请重新登录。")}
        if ["register","login","logout","close-account"].contains(action),!signingIn {
            guard !owner.model.busy,owner.model.canReplace() else {return cancelled()}
            if member==nil && owner.model.hasTemporaryWork?()==true {
                let alert=NSAlert()
                alert.messageText=tr("关闭访客的临时工作？")
                alert.informativeText=tr("访客检索仅保存在当前窗口。登录后将清空这些结果。")
                alert.addButton(withTitle:tr("继续登录"))
                alert.addButton(withTitle:tr("取消"))
                if alert.runModal() != .alertFirstButtonReturn {return cancelled()}
            }
        }
        // If the helper or the disk is unavailable, do not silently claim
        // sign-out while leaving an automatic login active on next launch.
        let signout=root.appendingPathComponent("Service/signout.pending")
        if action=="logout" {
            do {
                try FileManager.default.createDirectory(at:signout.deletingLastPathComponent(),withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
                try Data().write(to:signout,options:.atomic)
            }
            catch {throw AIError("未能退出登录，请检查本机存储后重试。")}
        }
        let reply:[String:Any]
        do {reply=try await process.send(action=="review" ? "evidence":action,data,owner:member)}
        catch {
            if action=="logout",id==screenID {
                afterReply {self.showLogin()}
                return respond(["loggedOut":true])
            }
            throw error
        }
        guard id==screenID else {return cancelled()}
        if action=="logout" {
            if reply["ok"] as? Bool==true {try? FileManager.default.removeItem(at:signout)}
            else {process.close()}
            afterReply{self.showLogin()}
            return respond(["loggedOut":true])
        }
        if reply["code"] as? String=="expired" {afterReply{self.lockIfExpired()}}
        guard reply["ok"] as? Bool == true,let result=reply["value"] as? [String:Any] else {return reply}
        if let count=result["unread"] as? Int {owner.model.accountUnread=count}
        switch action {
        case "register","login":
            guard let profile=result["profile"] as? [String:Any],let uid=profile["id"] as? String,
                  UUID(uuidString:uid) != nil,let email=profile["email"] as? String else {
                throw AIError("登录状态无效，请重试。")
            }
            afterReply {self.workspace(uid,email)}
        case "close-account":afterReply{self.showLogin()}
        case "review":
            guard let research else {throw AIError("请返回首页再试。")}
            try research.applyAccountReview(result)
            afterReply { [research] in
                self.dismissSheet()
                owner.model.web=true
                DispatchQueue.main.asyncAfter(deadline:.now()+0.25) { [weak research] in
                    if self.research===research {research?.open("subscriptions")}
                }
            }
            return respond(true)
        default:break
        }
        return reply
    }
}

@MainActor private final class AccountBridge:NSObject,WKScriptMessageHandlerWithReply,WKNavigationDelegate {
    private weak var model:PuerAccounts?
    private let id:UUID
    private let entry=Bundle.main.url(forResource:"Account",withExtension:"html",subdirectory:"PuerAccount")
    init(_ model:PuerAccounts,id:UUID) {self.model=model;self.id=id}
    func make()->WKWebView {
        let config=WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.preferences.javaScriptCanOpenWindowsAutomatically=false
        AccountBuild.localize(config,"Account")
        config.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"puerAccount")
        let web=WKWebView(frame:.zero,configuration:config)
        web.navigationDelegate=self
        web.setAccessibilityLabel(tr("普尔查账号"))
        web.allowsBackForwardNavigationGestures=false
        web.underPageBackgroundColor=NSColor(DetectiveTheme.ink)
        if let entry {web.loadFileURL(entry,allowingReadAccessTo:entry.deletingLastPathComponent())}
        return web
    }
    func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,
                 decisionHandler:@escaping(WKNavigationActionPolicy)->Void) {
        guard let entry,action.targetFrame?.isMainFrame==true,
              action.request.url?.standardizedFileURL==entry.standardizedFileURL else {decisionHandler(.cancel);return}
        decisionHandler(.allow)
    }
    func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage,
                               replyHandler:@escaping(Any?,String?)->Void) {
        guard let entry,let model,message.frameInfo.isMainFrame,message.name=="puerAccount",
              message.webView?.url?.standardizedFileURL==entry.standardizedFileURL,
              let request=message.body as? [String:Any],let action=request["action"] as? String else {
            replyHandler(nil,"无法访问账号。");return
        }
        Task { @MainActor in
            do {
                let reply=try await model.act(action,request["data"] as? [String:Any] ?? [:],from:id)
                replyHandler(try ResearchRuntime.encode(reply),nil)
            } catch {
                replyHandler(["ok":false,"error":(error as? AIError)?.message ?? AccountBuild.unavailable],nil)
            }
        }
    }
}
