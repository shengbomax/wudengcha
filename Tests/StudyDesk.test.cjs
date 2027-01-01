'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const core=require('../Resources/ResearchCore.js')
const desk=require('../Resources/ResearchDesk.js')
const word=require('../Resources/ResearchWord.js')
const privacy=require('../Resources/ResearchPrivacy.js')
const fs=require('node:fs')
const path=require('node:path')
function setup(){
  let saved=''
  const {handle}=desk.create(core,r=>{
    if(r.action==='uuid')return '12345678-abcd-4567-8865-123456789012'
    if(r.action==='put')saved=r.body
    if(r.action==='get')return saved
    if(r.action==='all')return []
  },word)
  return {handle,desktop:(action,data)=>handle('desktop',{action,data})}
}
test('The local-only check neither sends to the studio nor saves inputs',()=>{
  const {handle}=setup(),original=handle('json')
  const email='sample@example.org'
  const report=privacy.scan({email,paste:email,consent:true},JSON.parse(original))
  assert.equal(report.results[0].count,1)
  assert.equal(handle('json'),original)
  assert.doesNotMatch(JSON.stringify(report),/sample@example/)
  for(const op of ['privacy','scholarResults','scholarPlan','scholarAdd','scholarLink'])
    assert.throws(()=>handle('desktop',{action:op,data:{}}))
})
test('Crossref survives save/reopen, rejected URLs cannot become observations and project change invalidates results',()=>{
  const {desktop,handle}=setup()
  const id=desktop('save',{name:'测试项目',objective:'只保存选定文献'})
  const plan=handle('scholarPlan',{query:'公开出版'})
  const responses=[{engine:'alex',error:'匿名访问受限'},{engine:'crossref',body:{message:{items:[
    {title:['测试文献'],DOI:'10.1122/234567891011'},
    {title:['无效'],DOI:'10.1122/../private'}]}}}]
  const {token,papers}=handle('scholarResults',{token:'offline',plan,responses})
  const key={token,index:0}
  assert.equal(papers.length,1)
  assert.equal(handle('scholarLink',key),'https://doi.org/10.1122/234567891011')
  handle('scholarAdd',key)
  desktop('new',{discard:true})
  assert.throws(()=>handle('scholarAdd',key))
  desktop('open',{id})
  const project=JSON.parse(handle('json'))
  assert.equal(project.sources[0].observations[0].engine,'crossref')
  assert.equal(project.rounds[0].attempts.find(r=>r.engine==='alex').status,'匿名访问受限')
  assert.equal(project.quotes.length,0)
  assert.equal(project.claims.length,0)
  assert.ok(!core.isSafeLink('https://example.org/10.1122/234567891011','doi'))
})
test('All workspace resources ship in the Mac and Windows resource sets',()=>{
  const root=path.join(__dirname,'..')
  const html=fs.readFileSync(path.join(root,'Resources','Research.html'),'utf8')
  const project=fs.readFileSync(path.join(root,'普尔查.xcodeproj','project.pbxproj'),'utf8')
  assert.match(html,/connect-src 'none'/)
  for(const [,filename] of html.matchAll(/(?:src|href)="(Research[^"]+)"/g)){
    assert.match(filename,/^Research\w*\.(?:js|css)$/)
    assert.ok(fs.existsSync(path.join(root,'Resources',filename)))
    assert.ok(project.includes('>'+filename+'<'))
  }
})

test('普尔查导入提示仅使用现名，旧版项目正常预览且不覆盖当前项目',()=>{
  const {handle}=setup()
  const original=handle('json')
  const fixture=fs.readFileSync(path.join(__dirname,'Fixtures','Upgrade04.json'),'utf8')
  const old=JSON.parse(fixture)
  const preview=handle('loadFile',{text:fixture})
  assert.equal(preview.kind,'json')
  assert.equal(preview.name,old.name)
  assert.equal(preview.quotes,old.quotes.length)
  assert.equal(preview.subscriptions,old.subscriptions.length)
  for(const text of ['{}',JSON.stringify({...old,schema:0}),JSON.stringify({...old,format:'invalid'})]){
    assert.throws(()=>handle('loadFile',{text}),{message:'请选择兼容的普尔查项目文件。'})
    assert.equal(handle('json'),original)
  }
})

test('Packaged offline views share the checked fragment renderer',()=>{
  const root=path.join(__dirname,'..')
  for(const [page,script] of [['Accounts/UI/Account.html','Account.js'],['Resources/Research.html','ResearchUI.js']]){
    const html=fs.readFileSync(path.join(root,page),'utf8')
    assert.match(html,/script-src 'self'/)
    assert.match(html,/connect-src 'none'/)
    assert.equal(html.match(/src="ResearchMarkup.js"/g)?.length,1)
    assert.ok(html.indexOf('ResearchMarkup.js')<html.indexOf(script))
  }
  for(const f of ['Accounts/Cloud/Account.js',...['Diagnostic','Identity','Literature','Privacy','Self','UI'].map(s=>'Resources/Research'+s+'.js')]){
    const code=fs.readFileSync(path.join(root,f),'utf8')
    assert.doesNotMatch(code,/\.(?:innerHTML|outerHTML)\s*=|\.insertAdjacentHTML\(/)
    assert.match(code,/PuerMarkup\.render\(/)
  }
  const renderer=fs.readFileSync(path.join(root,'Resources','ResearchMarkup.js'))
  const setup=fs.readFileSync(path.join(root,'Windows','prepare.cjs'),'utf8')
  assert.ok(setup.includes("path.join(account,'ResearchMarkup.js')"))
  // Standalone Mac test runs do not have a prepared Electron tree.
  if(fs.existsSync(path.join(root,'Windows','account','Account.html'))){
    for(const group of ['assets','account'])assert.deepEqual(fs.readFileSync(path.join(root,'Windows',group,'ResearchMarkup.js')),renderer)
  }
})
