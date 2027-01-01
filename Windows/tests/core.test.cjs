'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const c=require('../core.cjs')
const network=require('../network.cjs')
const {settings,Connections,verification,generate}=require('../analysis.cjs')
const templates=require('../../Resources/templates.json')
const options=c.normalizedQuery({words:['swiftlang','Swift','SwiftUI'],direction:'优先查找源码，排除教程',
  clues:{phone:'202-555-0143',phoneConsent:true,country:'1',place:'local-only-city',organization:'private-firm',exclude:'课程'}})
const row=c.result({url:'https://github.com/swiftlang?ref=private-tracker',title:'swiftlang',
  snippet:'swiftlang public snippet'},'github','swiftlang',templates)
const signal=new AbortController().signal
test('Three terms, one-keyword Enter and local-only details',()=>{
  assert.deepEqual(c.terms(['Swift','swift','SwiftUI']),['Swift','SwiftUI'])
  assert.deepEqual(c.normalizedQuery({words:['swiftlang']}).engines,c.defaultSources)
  for(const invalid of [[],[''],['1','2','3','4'],['a@b.com'],['202-555-0143']])assert.throws(()=>c.terms(invalid))
  for (const key of c.searchSources) {
    const url=network.requestFor(key,'SwiftUI',options)
    assert.match(url.protocol,/https/)
    assert.ok(url.href.includes('SwiftUI'))
    assert.doesNotMatch(decodeURIComponent(url.href),/private|202|local-only|源码|排除|课程/)
  }
})
test('Public HTTPS and safe profile matching',()=>{
  for (const url of ['http://example.org','https://127.0.0.1','https://[::1]','https://localhost','https://u:p@example.org',
    'https://192.168.0.56','file:///tmp/file','https://example.org:8443','https://example.local','javascript:alert(1)'])assert.equal(c.publicUrl(url),null)
  assert.equal(row.profile,'GitHub')
  for(const path of ['swiftlang/swift','swiftlang1','about','swiftlang%2Fswift']) {
    assert.equal(c.sherlockSite(new URL('https://github.com/'+path),path==='about'?'about':'swiftlang',templates),'')
  }
  assert.equal(c.stripped(row.url),'https://github.com/swiftlang')
})
test('Merge evidence, standardize tracking, omit excluded entries from first view',()=>{
  const a=c.result({url:'https://example.org/foo?utm_source=abc',title:'Swift 教程'},'bing','Swift',templates)
  const b=c.result({url:'https://example.org/foo',title:'Swift 教程'},'duck','SwiftUI',templates)
  const result=c.combine([a,b,row],options)
  assert.equal(result.length,2);assert.equal(result[0].profile,'GitHub')
  assert.equal(result[1].excluded,true);assert.deepEqual(result[1].words,['Swift','SwiftUI'])
  assert.doesNotMatch(c.toCSV([{...row,title:'=bad()'}]),/^\uFEFF?=/)
  assert.match(c.toCSV([{...row,title:'=bad()'}]),/'=bad/)
})
test('Official API settings and host restrictions',()=>{
  for(const brand of ['openai','gemini','qwen','doubao','deepseek','custom']) {
    const info=settings({brand,key:'synthetic',workspace:'ws-demo',region:'cn-beijing',base:'https://example.org/v1',model:'test-model'})
    assert.ok(info.url.endsWith('/chat/completions'))
    if(brand==='deepseek')assert.equal(info.url,'https://api.deepseek.com/chat/completions')
    assert.ok(!info.label.includes('synthetic'))
  }
  for(const base of ['http://example.org','https://a:b@example.org','https://127.0.0.1','https://example.org/?token=x']) {
    assert.throws(()=>settings({brand:'custom',key:'synthetic',model:'demo',base}))
  }
  assert.throws(()=>settings({brand:'qwen',key:'synthetic',model:'demo',workspace:'ws-xyz.bad',region:'cn-beijing'}))
})
test('Public only, Unicode offsets, abort instead of sending through a failed redactor',async()=>{
  const material=c.evidence([{private:true,title:'private-contact',url:'https://example.org/'},{...row,snippet:'a@example.org  202-555-0143'}])
  assert.equal(material.length,1)
  assert.doesNotMatch(JSON.stringify(material),/example.org|202-555|private-contact|tracker/)
  assert.equal(c.maskSpans('😀ab中文',[{start:1,end:3}]),'😀【已遮盖】中文')
  assert.throws(()=>c.maskSpans('abc',[{start:0,end:8}]))
  await assert.rejects(network.redact(material,{url:'http://localhost'},signal,async()=>{throw Error()}),/已停止/)
  assert.equal(c.citations('主要发现 [1]',1),'')
  assert.ok(c.citations('主要发现 [2]',1))
})
test('Five service verification, prompt isolation, opt-in and switching',async()=>{
  const captured=[]
  const cloud=new Connections(async(provider,prompt)=>{
    if(prompt===verification)return 'PUER_OK'
    captured.push(prompt)
    return prompt.includes('检索助手')?'{"qualifier":"Swift 官方组织"}':'核心发现 [1]'
  })
  const users=[]
  for(const brand of ['openai','gemini','qwen','doubao','deepseek'])users.push(await cloud.verify({
    brand,model:'text-model',workspace:'ws-demo',region:'cn-beijing',key:'synthetic'
  },signal))
  assert.equal(cloud.list().length,5);assert.ok(!JSON.stringify(cloud.list()).includes('synthetic'))
  const {id}=users[0]
  assert.equal(await cloud.suggest(id,options.words,options.direction,signal),'Swift 官方组织')
  await assert.rejects(cloud.report(id,[row],{},signal,true))
  cloud.authorize(id)
  const report=await cloud.report(id,[row,{private:true,title:'private-contact',url:'https://example.com'}],{},signal,true)
  assert.equal(report.items.length,1);assert.equal(report.warning,'')
  assert.doesNotMatch(captured.join(' '),/synthetic|private|tracker|202-555|local-only/)
  cloud.authorize(users[1].id)
  await assert.rejects(cloud.report(id,[row],{},signal,true))
  cloud.disconnect(id)
  assert.throws(()=>cloud.get(id))
  await assert.rejects(new Connections(async()=>'incorrect').verify({brand:'deepseek',model:'demo',key:'synthetic'},signal))
})
test('Authorization only in headers, optional services use separate paths',async()=>{
  const answer=await generate(settings({brand:'deepseek',key:'synthetic',model:'test'}),'fixed probe',signal,async(url,o)=>{
    assert.equal(o.token,'synthetic');assert.doesNotMatch(JSON.stringify(o.body),/synthetic/);assert.doesNotMatch(url,/synthetic/)
    return JSON.stringify({choices:[{message:{content:'ok'}}]})
  })
  assert.equal(answer,'ok')
  const config=network.configure({khoj:{enabled:true,origin:'http://127.0.0.1:8000'},
    monica:{enabled:true,origin:'https://example.org',vault:'test',token:'synthetic'}})
  const fake=async url=>url.pathname==='/api/search'?'[{"entry":"note"}]':'{"data":[{"attributes":{"name":"contact","phone":"private-phone"}}]}'
  const outcome=await network.search({...options,engines:[],words:['test']},templates,config,signal,()=>{},fake)
  assert.equal(outcome.rows.length,0);assert.equal(outcome.privateRows.length,2)
  assert.doesNotMatch(JSON.stringify(outcome.privateRows),/private-phone/)
  assert.throws(()=>network.configure({khoj:{enabled:true,origin:'http://unsafe.example.com'}}))
})
test('No query expansion by proposed URLs, commands or credentials',()=>{
  for(const v of ['https://example.org','a@example.org','foo; bad','202-555-0143'])assert.throws(()=>c.qualifierFromAI(JSON.stringify({qualifier:v})))
})
test('Typed parsers only accept valid public GitHub and OpenAlex data, partial sources continue',async()=>{
  const both=network.parsePage(JSON.stringify({items:[{login:'swiftlang',type:'Organization',html_url:'https://github.com/swiftlang'},
    {login:'swiftlang',type:'Organization',html_url:'https://example.org/'}]}),'github','swiftlang',templates,false)
  assert.equal(both.length,1)
  const page=await network.search({...options,words:['swiftlang'],engines:['github','alex']},templates,{},signal,()=>{},async url=>{
    if(url.hostname==='api.github.com')throw Error('rate limit')
    return '{"results":[{"display_name":"swiftlang","id":"https://openalex.org/W123"}]}'
  })
  assert.equal(page.rows.length,1);assert.equal(page.status.filter(s=>!s.ok).length,1)
})

test('Desktop and research links agree on bounded host names',()=>{
  const {cleanLink}=require('../../Resources/ResearchCore.js')
  for(const domain of ['example.org','EXAMPLE.ORG','host-name.example.org','a'.repeat(63)+'.org']){
    const value='https://'+domain+'/'
    assert.ok(c.publicUrl(value))
    assert.ok(cleanLink(value))
  }
  for(const domain of ['two..labels.org','-host.example.org','end-.org','a'.repeat(64)+'.org','aa.'.repeat(85)+'org']){
    const value='https://'+domain+'/'
    assert.equal(c.publicUrl(value),null)
    assert.equal(cleanLink(value),'')
  }
})
