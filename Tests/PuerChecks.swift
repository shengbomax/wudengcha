import SwiftUI

/// No network or accounts are used here. All HTML and service replies are fixtures.
private func checkChineseSources() {
    let b=Data("""
    <html><body><div id="content_left">
    <div class="result" mu="https://github.com/swiftlang"><h3><a href="https://www.baidu.com/link?url=temporary">Swiftlang 官方</a></h3>
    <div class="c-abstract">语言和源码</div></div>
    <div class="result" data-log='{"mu":"https://swift.org/about"}'><h3 class="t"><a href="https://www.baidu.com/link?url=x">Swiftlang 入门</a></h3></div>
    <div class="result"><h3><a href="https://www.baidu.com/link?url=y">Swiftlang 阅读</a></h3></div>
    <div class="result" data-tuiguang="1"><h3><a href="https://example.com/ad">ad</a></h3></div>
    <div class="result"><h3><a href="javascript:void(0)">excluded</a></h3></div>
    </div></body></html>
    """.utf8)
    let hits=try! SearchEngine.baidu.page(b,term:"swiftlang").hits
    precondition(hits.count==3 && hits.first?.id=="https://github.com/swiftlang" && hits.first?.snippet=="语言和源码")
    precondition(hits.contains{$0.id=="https://swift.org/about"} && hits.filter(\.indirect).count==1)
    let jump=hits.filter(\.indirect)
    precondition(WebHit.batch(jump).rows.isEmpty && EvidenceSet(jump,incomplete:true).items.isEmpty)
    print("OK Baidu canonical links, optional metadata, ad filtering and preview-only redirects")
    let so=Data("""
    <html><body><ul><li class="res-list"><h3 class="res-title ">
    <a href="https://www.so.com/link?url=x" data-mdurl="https://github.com/swiftlang"><em>Swiftlang</em> · Swift</a></h3>
    <div class="res-list-summary">测试  文字</div></li></ul></body></html>
    """.utf8)
    let result=try! SearchEngine.so.page(so,term:"Swift")
    let partial=try! ChineseWebIndex.partial(so.dropLast(12),engine:.so,term:"Swift")
    precondition(partial?.partial==true && partial?.hits.count==1 && result.hits.first?.snippet=="测试 文字")
    let merged=WebHit.merge(result.hits+hits)
    precondition(merged.count==3 && Set(merged[0].matchedTerms)==Set(["swiftlang","Swift"]))
    precondition(merged[0].sources==[.baidu,.so])
    let csv=Report.csv(WebHit.batch([merged[0]]).rows)
    precondition(Report.read(csv).first?.origins==[.baidu,.so] && !csv.contains("temporary"))
    print("OK 360 canonical links, truncated footer, terms and sources retained on merge and export")
    for engine in [SearchEngine.baidu,.so] {
        let address=engine.url("A + 中文 &",exact:false)
        precondition(engine.accepts(address))
        precondition(!engine.accepts(URL(string:"https://www.so.com.evil.example/s")!))
        precondition(!engine.accepts(URL(string:"http://www.baidu.com/s")!))
        let value=URLComponents(url:address,resolvingAgainstBaseURL:false)?.queryItems?.first
        precondition(value?.value=="A + 中文 &" && value?.name==(engine == .baidu ? "wd":"q"))
        for blocked in ["<title>百度安全验证</title>","<title>360搜索安全验证</title>","<div>访问过于频繁</div>"] {
            do {_=try engine.page(Data(blocked.utf8),term:"Swift");preconditionFailure("unmarked challenge")}
            catch {precondition(SearchStatus.failure(error) == .limited)}
        }
        let none=try! engine.page(Data("<html>没有找到相关内容</html>".utf8),term:"Swift")
        precondition(none.hits.isEmpty && !none.partial)
        for bad in ["<html>layout changed</html>","<!ENTITY forbidden>"] {
            precondition((try? engine.page(Data(bad.utf8),term:"Swift"))==nil)
        }
    }
    print("OK Chinese sources separate empty, changed, interrupted and verification pages")
}

private func sampleHits(_ request:SearchRequest) -> [WebHit] {
    func make(_ link:String,_ title:String,_ summary:String,_ level:NameMatch)->WebHit {
        WebHit(title:title,snippet:summary,url:URL(string:link)!,id:link,
               evidence:[.init(engine:request.engine,term:request.term,level:level)])
    }
    switch (request.engine,request.term) {
    case (.github,"swiftlang"):return [make("https://github.com/swiftlang","swiftlang","",.login)]
    case (.bing,"swiftlang"),(.so,"Swift"):
        return [make("https://github.com/swiftlang","Swift · swiftlang","Swift 编程语言的开源项目和开发工具。",.mention)]
    case (.bing,"Swift"):
        return [make("https://www.swift.org","Swift.org","了解 Swift 编程语言，查阅文档和开发工具。",.mention)]
    case (.baidu,"SwiftUI"):
        return [make("https://developer.apple.com/xcode/swiftui/","SwiftUI · Apple Developer","界面设计、视图与布局。",.mention)]
    case (.duck,"SwiftUI"):
        return [make("https://example.org/tutorial","SwiftUI 入门教程","示例机构 · 示例城",.mention)]
    default:return []
    }
}

@MainActor private func checkMultiSearch() async -> [WebHit] {
    let model=SearchModel {key in
        try await Task.sleep(for:.milliseconds(30))
        return SearchPage(hits:sampleHits(key))
    }
    let desk=Desk()
    model.input="swiftlang";model.alias="ＳＷＩＦＴＬＡＮＧ"
    precondition(model.terms==["swiftlang"])
    model.alias="";model.toggleRelated("Swift");model.toggleRelated("SwiftUI");model.toggleRelated("fourth")
    precondition(model.terms==["swiftlang","Swift","SwiftUI"])
    model.toggleRelated("SwiftUI")
    precondition(model.third.isEmpty && model.terms.count==2)
    model.toggleRelated("SwiftUI")
    model.engines=Set(SearchEngine.allCases)
    let before=model.requests
    precondition(before.count==21 && Set(before).count==21)
    model.showRelated=true;model.showClues=true
    _=render(SearchBrowser(desk:desk,model:model),"expanded",950,640)
    _=render(SearchBrowser(desk:desk,model:model),"wide",1190,760)
    print("OK three-term selection, width-aware deduplication and 18 public queries and 3 optional browser entries")
    let data=LocalClues(country:"US",phone:"202-555-0143",phoneConsent:true,region:"示例城",organization:"示例机构",avoid:"入门教程")
    var blocked=data
    blocked.phoneConsent=false
    precondition(blocked.error != nil && !blocked.containsPhone(data.phone))
    precondition(LocalClues(country:"CN",phone:"00442025550143",phoneConsent:true).error != nil)
    precondition(!LocalClues(country:"US",phone:"1920210",phoneConsent:true).containsPhone("192.0.2.10"))
    for number in ["2025550143","202-555-0143","(202) 555-0143","+1 202 555 0143","001 202 555 0143"] {
        for gap in [" ","\t","　"] {
            precondition(data.containsPhone(number+gap+"192.0.2.10"))
            precondition(data.containsPhone("192.0.2.10"+gap+number))
            precondition(data.containsPhone(number+gap+number))
        }
    }
    for wrong in ["20255501432025550143","2025550143-2025550143","2025550143 0","+44 2025550143","2025550143 20255501430"] {
        precondition(!data.containsPhone(wrong))
    }
    print("OK phone and adjacent IPv4, repeated phone fields, no fragments of longer IDs")
    model.details=data
    precondition(data.error==nil && data.count==4 && model.valid && before==model.requests)
    precondition(data.containsPhone("Info +1 (202) 555-0143") && data.containsPhone("202 555 0143"))
    precondition(!data.containsPhone("+44 202-555-0143") && !data.containsPhone("1202555014312"))
    precondition(LocalClues(country:"CN",phone:"+1 2025550143").error != nil)
    precondition(LocalClues(phone:"123Invalid").error != nil && LocalClues(region:String(repeating:"东",count:101)).error != nil)
    precondition(CallingCode.list.count==245 && CallingCode.find("CN").flag=="🇨🇳" && CallingCode.find("CN").code=="86")
    precondition(CallingCode.find("US").matches("🇺🇸") && CallingCode.find("GB").matches("+44") && CallingCode.find("DE").matches("德国"))
    for word in [data.phone,data.region,data.organization,data.avoid] {
        precondition(!model.brief.prompt.contains(word) && !model.requests.contains{$0.query.contains(word)})
    }
    model.third=data.phone
    precondition(!model.valid && model.requests.isEmpty)
    model.third="SwiftUI"
    var matched=sampleHits(.init(engine:.bing,term:"Swift"))[0]
    matched.snippet="联系 +1 202-555-0143"
    data.apply(&matched)
    precondition(matched.focus.privatePhone && EvidenceSet([matched],incomplete:false).items.isEmpty)
    print("OK 245 dialing prefixes, flags, structured clues, international number boundaries and no private input in outbound requests")
    model.start()
    precondition(model.running && model.progress.total==21 && model.progress.complete==0)
    _=render(SearchBrowser(desk:desk,model:model),"inflight",950,640)
    for _ in 0..<120 where model.running {try? await Task.sleep(for:.milliseconds(10))}
    precondition(!model.running && model.progress.complete==21 && model.finished==model.revision)
    precondition(model.hits.count==4 && model.visible.count==3 && model.visible[0].matchedTerms.count==2)
    precondition(model.hits.last?.focus.local==["地区","机构"] && model.hits.last?.focus.rejected==true)
    let outbound=EvidenceSet(model.hits,incomplete:false).prompt(goal:"")
    precondition(!outbound.contains(data.region) && !outbound.contains(data.organization) && !outbound.contains(data.avoid))
    precondition(model.hits.last?.snippet.contains(data.region)==true)
    print("OK public copies of local region and organization are masked without changing the preview")
    _=render(SearchBrowser(desk:desk,model:model),"triple",1190,760)
    _=render(SearchBrowser(desk:desk,model:model),"threeSmall",950,640)
    let first=model.visible[0]
    model.choose(first);model.selection=[first.key]
    model.filter(by:"SwiftUI")
    precondition(model.visible.count==1 && model.chosen.isEmpty && model.active==nil)
    model.filter(by:nil);precondition(model.visible.count==3)
    model.setOthers(true);precondition(model.visible.count==4)
    model.showRelated=true
    _=render(SearchBrowser(desk:desk,model:model),"threeEditing",950,640)
    let results=model.hits.filter(\.recommended)
    model.home();model.travel(back:true)
    precondition(model.terms==["swiftlang","Swift","SwiftUI"] && model.details.count==0 && !model.running)
    print("OK search progress, merged results, term filter, stale selection removal, history without local clue fields")
    return results
}

@MainActor private func checkProviders(_ hits:[WebHit]) async {
    let verification=ConnectionCheck()
    let before=UserDefaults.standard.data(forKey:AIConnection.key)
    let session=ReportSession { choice,prompt,key in
        precondition(choice.brand == .gemini && !key.isEmpty)
        precondition(prompt.contains("swiftlang") && !prompt.contains("示例机构"))
        try await Task.sleep(for:.milliseconds(100))
        return "## 核心发现\n示例报告 [1]"
    }
    _=render(AIHub(session:session,welcome:true,advanced:{}),"welcome",748,548)
    let services=CloudService.featured
    precondition(services.map(\.title)==["ChatGPT","Gemini","千问","豆包","DeepSeek"])
    precondition(services.compactMap { ProviderLogo($0) } == [.chatGPT,.gemini,.qwen,.doubao,.deepSeek])
    precondition(ProviderLogo(.gemini,useClient:true) == .antigravity && ProviderLogo(.custom) == nil)
    for logo in ProviderLogo.allCases {
        guard let image=logo.image,image.isValid,image.size.width>0,image.size.height>0 else {
            preconditionFailure("Missing or unreadable provider logo: "+logo.rawValue)
        }
    }
    print("OK six bundled AI provider logos, Gemini API and Antigravity CLI selection")
    let examples=services.map{$0.api(model:"sample-model",workspace:"ws-demo")!}
    func settle() async {
        for _ in 0..<150 where verification.busy {try? await Task.sleep(for:.milliseconds(8))}
        precondition(!verification.busy)
    }
    for (index,service) in services.enumerated() {
        _=render(AIHub(session:session,initial:service,advanced:{}),"connect\(index)",748,548)
        let item=examples[index]
        precondition(item.ready && item.brand==service && PreviewURL.permits(service.portal!) && PreviewURL.permits(service.apiGuide!))
        precondition(NSImage(systemSymbolName:service.symbol,accessibilityDescription:nil) != nil)
        let marker="fixture-\(index)"
        verification.check(item,key:marker,session:session) { choice,prompt,secret in
            precondition(prompt==ConnectionCheck.message && prompt.contains("PUER_OK"))
            let req=try CloudAPI.request(choice,prompt:prompt,secret:secret)
            precondition(req.httpMethod=="POST" && req.url==item.endpoint && req.url?.path.hasSuffix("/chat/completions")==true)
            precondition(!String(decoding:req.httpBody!,as:UTF8.self).contains(marker))
            return "PUER_OK\n"
        }
        await settle()
        precondition(verification.success==item && session.known(item) && session.key(for:item)==marker)
        var swapped=item
        swapped.baseURL="https://example.com/v1"
        precondition(swapped.brand==nil && session.key(for:swapped).isEmpty)
        swapped=item;swapped.model="different"
        precondition(session.key(for:swapped).isEmpty)
    }
    precondition(session.verified.count==5)
    precondition(CloudService.qwen.api(model:"demo",workspace:"ws-demo.example.org")==nil)
    precondition(CloudService.qwen.api(model:"demo",workspace:"demo",region:"untrusted")==nil)
    precondition(CloudService.qwen.api(model:"demo",workspace:"ws-123456789001",region:"cn-beijing")?.ready==true)
    precondition(!CloudService.openai.api(model:"sk-ignored")!.ready)
    print("OK five AI setup paths, provider hosts, symbol rendering and scoped transient keys")
    let another=CloudService.openai.api(model:"another-model")!
    verification.check(another,key:"fixture",session:session) {_,_,_ in "incorrect reply"}
    await settle()
    precondition(verification.success==nil && !verification.issue.isEmpty && !session.known(another))
    verification.check(another,key:"fixture",session:session) {_,_,_ in
        try? await Task.sleep(for:.milliseconds(10))
        return "PUER_OK"
    }
    verification.reset()
    try? await Task.sleep(for:.milliseconds(25))
    precondition(!session.known(another) && !verification.busy)
    print("OK failed or cancelled verification never marks a new account connected")
    let custom=AIConnection(kind:.api,service:.custom,baseURL:"https://example.com/v1",model:"demo")
    verification.check(custom,key:"fixture",session:session,advanced:true) {choice,_,_ in
        precondition(choice.endpoint?.host=="example.com")
        return "PUER_OK"
    }
    await settle()
    precondition(verification.success==custom)
    session.select(examples.last!,save:false)
    print("OK advanced custom provider has a separate explicit test path")
    session.enableAutomatic(secret:session.key(for:session.config),save:false)
    precondition(session.automatic==examples.last)
    session.select(examples[1],save:false)
    precondition(session.config==examples[1] && session.automatic==nil)
    session.enableAutomatic(secret:session.key(for:examples[1]),save:false)
    session.pageChanged(5)
    session.analyzePublic(hits,partial:true)
    precondition(session.busy && session.stage.contains("整理"))
    _=render(ReportSheet(session:session),"analysisBusy",714,590)
    for _ in 0..<150 where session.busy {try? await Task.sleep(for:.milliseconds(10))}
    precondition(session.latest?.warning==nil && session.automaticNotice=="报告已生成" && session.latest?.evidence.items.count==3)
    session.forget(examples[1],save:false)
    precondition(!session.known(examples[1]) && session.automatic==nil && session.key(for:examples[1]).isEmpty)
    precondition(before==UserDefaults.standard.data(forKey:AIConnection.key))
    print("OK verified provider switch, opt-in automatic analysis, citation check, disconnect and no persisted test credentials")
}

@MainActor func checkPuer() async {
    precondition(AppRelease.current==AppRelease(version:"0.6.5",build:16) && Bundle.main.bundleIdentifier=="app.wudengcha.mac")
    precondition(AppRelease.current.newer(than:.init(version:"0.4",build:4)))
    precondition(AppRelease.current.newer(than:.init(version:"0.5",build:6)))
    let reader = PageReader(URL(string:"https://example.org")!)
    precondition(reader.web.configuration.applicationNameForUserAgent == "Puer/"+AppRelease.current.version)
    print("OK preview and desktop share the current version")
    await checkUpgradePaths()
    checkChineseSources()
    let results=await checkMultiSearch()
    await checkProviders(results)
    precondition(DetectiveProgress.percent(fraction:nil,elapsed:180)<100)
    precondition(DetectiveProgress.percent(fraction:1,elapsed:0)==100 && DetectiveProgress.percent(fraction:0.5,elapsed:60)==50)
    let marks=HStack(spacing:18) {
        ForEach(0..<5,id:\.self) {i in DetectiveMark(phase:Double(i)/5).frame(width:146,height:146)}
    }.padding(16).background(DetectiveTheme.ink)
    _=render(marks,"motion",834,178)
    print("OK measured versus estimated progress and five native detective animation poses")
}
