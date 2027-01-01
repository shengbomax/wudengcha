import SwiftUI

@MainActor
func checkUpgradePaths() async {
    checkAntigravityProtocol()
    let cli=CloudClient.deepSeek
    precondition(cli.loginCommand==nil && cli.arguments == ["--profile","headless","--permission-mode","read-only","--approval-policy","never","-"])
    precondition(HarnessCheck.arguments==["--profile","headless","--help"])
    precondition(!HarnessCheck.supports("missing profile") && HarnessCheck.supports("--approval-policy never --permission-mode"))
    if cli.executable != nil {
        let plan=AIConnection(kind:.client,client:cli)
        let session=ReportSession(),check=ConnectionCheck()
        check.check(plan,key:"",session:session) {current,prompt,secret in
            precondition(current.client == .deepSeek && prompt==ConnectionCheck.message && secret.isEmpty)
            return "PUER_OK\n"
        }
        for _ in 0..<80 where check.busy {try? await Task.sleep(for:.milliseconds(15))}
        precondition(check.success==plan.normalized && session.known(plan))
    }
    print("OK DeepSeek desktop route, isolated capability probe contract and simulated verification")
    let digest="ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    precondition(PublishedUpdate.api.absoluteString=="https://api.github.com/repos/shengbomax/puer/releases/latest")
    let name="Puer-0.10-macOS-universal2.dmg"
    let url="https://github.com/shengbomax/puer/releases/download/0.10/"+name
    func sample(tag:String="0.10",address:String=url,hash:String=digest,size:Int=3,
                draft:Bool=false,preview:Bool=false,count:Int=1)->PublishedUpdate? {
        let asset:[String:Any]=["name":name,"browser_download_url":address,"state":"uploaded","digest":"sha256:"+hash,"size":size]
        let raw:[String:Any]=["tag_name":tag,"draft":draft,"prerelease":preview,"assets":Array(repeating:asset,count:count)]
        return try? PublishedUpdate.parse(JSONSerialization.data(withJSONObject:raw))
    }
    let v05Name="Wudengcha-0.5-macOS-arm64.dmg"
    let v05:[String:Any]=["tag_name":"0.5","draft":false,"prerelease":false,"assets":[
        ["name":v05Name,"browser_download_url":"https://github.com/shengbomax/puer/releases/download/0.5/"+v05Name,
         "state":"uploaded","digest":"sha256:"+digest,"size":3] as [String:Any]]]
    let offer=try! PublishedUpdate.parse(JSONSerialization.data(withJSONObject:v05))
    for older in ["0.3","0.4","0.4.1"]{precondition(offer.isNewer(than:.init(version:older,build:5)))}
    precondition(!offer.isNewer(than:.init(version:"0.5",build:6)))
    let names=["CFBundleExecutable":"普尔查","CFBundleDisplayName":"普尔查","CFBundleName":"普尔查"]
    precondition(LocalUpgrade.validExecutable(names))
    precondition(LocalUpgrade.validExecutable(["CFBundleExecutable":LocalUpgrade.legacyExecutable]))
    for bad in ["", "puer", "../普尔查", "普尔查 ", "普尔查/Other", "Other"] {
        var invalid=names
        invalid["CFBundleExecutable"]=bad
        precondition(!LocalUpgrade.validExecutable(invalid))
    }
    precondition(!LocalUpgrade.validExecutable(["CFBundleExecutable":"普尔查"]))
    for (version,ending) in [("0.6.2","universal"),("0.6.3","universal"),("0.6.4","universal2"),("0.6.5","universal2"),("0.6.6","universal2"),("0.7.0","universal2")] {
        let candidates=["universal","universal2"].map { variant -> [String:Any] in
            let file="Puer-\(version)-macOS-\(variant).dmg"
            return ["name":file,"browser_download_url":PublishedUpdate.page.absoluteString+"/download/"+version+"/"+file,
                    "state":"uploaded","digest":"sha256:"+digest,"size":3]
        }
        let release:[String:Any]=["tag_name":version,"draft":false,"prerelease":false,"assets":candidates]
        let chosen=try! PublishedUpdate.parse(JSONSerialization.data(withJSONObject:release))
        precondition(chosen.address.lastPathComponent=="Puer-\(version)-macOS-\(ending).dmg")
    }
    print("OK Puer application name, historical update paths and strict package selection")
    let result=sample()!
    precondition(result.version=="0.10" && result.isNewer(than:.init(version:"0.9",build:55)))
    precondition(!result.isNewer(than:.init(version:"0.10.0",build:1)))
    precondition(result.verified(Data("abc".utf8)) && !result.verified(Data("abd".utf8)) && !result.verified(Data("abc!".utf8)))
    precondition(sample(tag:"0.10-rc1")==nil && sample(tag:"0.10\n")==nil && sample(tag:"0.2")==nil)
    precondition(sample(hash:"")==nil && sample(size:-1)==nil && sample(size:Int.max)==nil)
    precondition(sample(preview:true)==nil && sample(draft:true)==nil && sample(count:0)==nil && sample(count:2)==nil)
    for address in [url.replacingOccurrences(of:"/puer/",with:"/puer-other/"),url+"?x",url+"/..",url.replacingOccurrences(of:"github.com",with:"github.com.example.org"),
                    url.replacingOccurrences(of:"shengbomax",with:"other"),url.replacingOccurrences(of:name,with:"Puer-0.10-Windows-x64.exe"),
                    url.replacingOccurrences(of:"universal2",with:"universal")] {
        precondition(address != url && sample(address:address)==nil)
    }
    precondition(ReleaseRedirect.allowed(URL(string:"https://release-assets.githubusercontent.com/file?x=y")!))
    for unsafe in ["http://release-assets.githubusercontent.com/f","https://release-assets.githubusercontent.com.example.com/f",
                   "https://other@objects.githubusercontent.com/f","https://objects.githubusercontent.com:8443/f","file:///tmp/unsafe"] {
        precondition(!ReleaseRedirect.allowed(URL(string:unsafe)!))
    }
    _=render(UpdateSheet(online:false),"update",510,335)
    print("OK stable releases only, asset origin, redirects, digest, byte cap, wrong platform and tamper rejection")
}

private func checkAntigravityProtocol() {
    let client=CloudClient.antigravity
    precondition(CloudService.gemini.client==client && client.command=="agy")
    let restored=try! JSONDecoder().decode(CloudClient.self,from:Data(#""Gemini CLI""#.utf8))
    precondition(restored==client && String(decoding:try! JSONEncoder().encode(restored),as:UTF8.self) == #""Antigravity CLI""#)
    let api=CloudService.gemini.api(model:"fixture")!
    precondition(api.endpoint?.host=="generativelanguage.googleapis.com" && api.brand == .gemini)
    let prompt="验证用例\n\"引号\" · /test"
    let input=try! AntigravityCLI.input(prompt)
    let message=try! JSONSerialization.jsonObject(with:input) as! [String:Any]
    precondition(message["event"] as? String=="user" && (message["message"] as? [String:String])?["content"]==prompt)
    precondition(input.last==10 && input.filter{$0==10}.count==1 && !client.arguments.joined().contains(prompt))
    precondition(AntigravityCLI.supports(client.arguments.joined(separator:" ")) && !AntigravityCLI.supports("--print"))
    let allowlist=client.arguments.last!
    for action in ["read_file","write_file","command","mcp","read_url","execute_url"] {
        precondition(allowlist.contains(action+"(*)"))
    }
    let prefix=#"{"event":"step_update","step_update":{"text_delta":"ignore"}}"# + "\n"
    let final=#"{"event":"result","result":{"status":"SUCCESS","response":"PUER_OK"}}"#
    precondition((try? AntigravityCLI.answer(Data((prefix+final+"\n").utf8)))=="PUER_OK")
    for bad in [prefix,"broken",final+"\n"+final,final.replacingOccurrences(of:"SUCCESS",with:"ERROR"),
                final.replacingOccurrences(of:"PUER_OK",with:"")] {
        precondition((try? AntigravityCLI.answer(Data(bad.utf8)))==nil)
    }
    precondition(AntigravityCLI.localProxy(["HTTPSEnable":1,"HTTPSProxy":"127.0.0.1","HTTPSPort":8000])=="http://127.0.0.1:8000")
    precondition(AntigravityCLI.localProxy(["HTTPSEnable":1,"HTTPSProxy":"proxy.invalid","HTTPSPort":8000])==nil)
    print("OK Antigravity CLI migration, restricted stdin, final result and Gemini API isolation")
}
