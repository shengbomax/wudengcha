'use strict'
const {app,BrowserWindow,WebContentsView,session,dialog,shell,ipcMain,Menu}=require('electron')
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const {pathToFileURL}=require('node:url')
const {spawn}=require('node:child_process')
const {clean,terms,normalizedQuery,publicUrl,combine,forgetPhoneMatches,names,toCSV,result,revisitResult,defaultSources,canonical}=require('./core.cjs')
const {configure,search,requestFor}=require('./network.cjs')
const {portals,harnessPath,antigravity,Connections,verification}=require('./analysis.cjs')
const {Library,importList,readImport}=require('./library.cjs')
const updater=require('./updater.cjs')
const {currentTarget,description}=require('./platform.cjs')
const host=currentTarget()
const linux=host.os==='linux'

const testing=process.argv.includes('--verify-ui')
const localPreview=false
const development=!testing&&(!app.isPackaged||require('./service/public.json').publicKey.startsWith('fixture.'))
const verifyingAccounts=app.isPackaged&&process.argv.includes('--verify-cloud-ui')
const online=app.isPackaged&&!testing||!app.isPackaged&&process.argv.includes('--cloud-accounts')&&!testing
const {permission,localeStore}=require('./membership.cjs')
let accounts=null
if(development) {
  const profile=path.join(app.getPath('appData'),'Puer-Development')
  fs.mkdirSync(profile,{recursive:true,mode:0o700})
  app.setPath('appData',profile)
  app.setPath('userData',profile)
  app.setPath('sessionData',profile)
}
let proofDirectory
if(testing||verifyingAccounts) {
  const isolated=proofDirectory=fs.mkdtempSync(path.join(os.tmpdir(),'PuerAccountQA-'))
  for(const key of ['appData','userData','sessionData'])app.setPath(key,isolated)
  app.disableHardwareAcceleration()
}
// Keep the existing Electron profile and SQLite library when the product name changes.
if(!testing && !development && process.platform==='win32'){
  const legacy=path.join(app.getPath('appData'),'雾灯查')
  if(fs.existsSync(legacy)&&!fs.existsSync(path.join(app.getPath('userData'),'research-v3.sqlite'))){
    app.setPath('userData',legacy)
    app.setPath('sessionData',legacy)
  }
}
const accountRoot=online?path.join(app.getPath('appData'),'PuerDesktop'):app.getPath('userData')
const locale=localeStore(accountRoot)
function changeLanguage(code){
  locale.set(code)
  notify({type:'language',code})
  return code
}
const version=app.getVersion().replace(/^(\d+\.\d+)\.0$/,'$1')
const entry=pathToFileURL(path.join(__dirname,'index.html')).href
const assets=path.join(__dirname,'assets')
const templates=require('./assets/templates.json'),codes=require('./assets/CallingCodes.json')
let library=new Library()
let cloud=new Connections(testing ? async(_cfg,prompt)=>{
  if(prompt===verification)return 'PUER_OK'
  if(prompt.includes('个人隐私查询报告')){
    if(/8\.8\.4\.4|202555|Example network/.test(prompt))throw Error('Unsafe preview')
    return JSON.stringify({network:'本次出口可能由多台设备共享。',phone:'号段无法证明当前持有人身份。',combined:'同时公开可能增加记录间的关联。',actions:'分享截图前移除私人信息。',review:'更换网络后再次自行核对。'})
  }
  return '检索结果可供核对 [1]'
} : undefined)
const firstVisit=path.join(app.getPath('userData'),'welcome-v1')
let main,preview,current=null,selected='',job=null,config={},offer=null,lastReport=null,forceClose=false
let review=null
let rows=[],past=[],future=[],pageData=null,studio,previewState=null,lastQuery=null,supplementCount=0
const notify=value=>{if(main&&!main.isDestroyed())main.webContents.send('desk:notice',value)}
const running=()=>{if(job)throw Error('请先停止当前任务。')}
const checked=ids=>rows.filter(r=>Array.isArray(ids)&&ids.includes(r.id))
function on(name,handler) {
  ipcMain.handle('desk:'+name,async(event,data)=>{
    if(!main||event.sender!==main.webContents || !event.senderFrame || event.senderFrame!==main.webContents.mainFrame || event.senderFrame.url!==entry) return {ok:false,note:'已拒绝来自网页的请求。'}
    try {
      if(online){
        if(accounts?.locked)throw Error('请登录后使用此功能。')
        data=permission(name,data,accounts?.member,defaultSources)
        if(accounts?.member&&['studio','verify','report','configure','save','exportDoc','importList'].includes(name))await accounts.authorize()
      }
      return {ok:true,value:await handler(data)}
    }
    catch(err){
      const message=String(err.message||'')
      return {ok:false,note:/^[\u3400-\u9fff]|^(?:GitHub|DeepSeek|Monica|Presidio|OpenAlex) /.test(message)?clean(message,240):'操作未完成，请核对配置并重试。'}
    }
  })
}
async function task(kind,run) {
  running()
  const controller=new AbortController()
  job={controller,kind}
  try {
    const data=await run(controller.signal)
    if(controller.signal.aborted) throw Error('已停止。')
    return data
  } finally {if(job?.controller===controller)job=null}
}
function approve(title,detail,button) {
  return testing || dialog.showMessageBoxSync(main,{type:'question',message:title,detail,
    buttons:['取消',button],defaultId:0,cancelId:0,noLink:true})===1
}
async function saveAs(name,ext,data) {
  const {filePath,canceled}=await dialog.showSaveDialog(main,{defaultPath:name+'.'+ext,
    filters:[{name:ext.toUpperCase(),extensions:[ext]}]})
  if(canceled || !filePath)return false
  if(path.extname(filePath).toLowerCase()!=='.'+ext)throw Error('请保留文件扩展名。')
  await fs.promises.writeFile(filePath,data)
  return true
}
function bounds(rect) {
  if(!preview||!rect)return
  const [w,h]=main.getContentSize()
  const {x,y,width,height}=rect
  if (![x,y,width,height].every(Number.isFinite) || x<230||y<65||width<50||height<50||x+width>w+2||y+height>h+2) {
    preview.setVisible(false)
    return
  }
  preview.setBounds({x:Math.round(x),y:Math.round(y),width:Math.floor(width),height:Math.floor(height)})
  preview.setVisible(true)
}
function closePreview() {
  if(!preview)return
  main.contentView.removeChildView(preview)
  if(!preview.webContents.isDestroyed())preview.webContents.close({waitForBeforeUnload:false})
  preview=null;previewState=null
}
function pick(id) {
  const row=rows.find(r=>r.id===id) || library.items.get(id)
  if(!row || !publicUrl(row.url))throw Error('请选中一条可访问的公开记录。')
  return row
}
function showPreview({id,rect}) {
  const record=pick(id)
  closePreview()
  const view=new WebContentsView({webPreferences:{partition:'puer-web',sandbox:true,contextIsolation:true,nodeIntegration:false,
    webSecurity:true,allowRunningInsecureContent:false,webviewTag:false,disableDialogs:true,devTools:false,autoplayPolicy:'user-gesture-required'}})
  preview=view
  main.contentView.addChildView(view)
  bounds(rect)
  const wc=view.webContents
  const state={contents:wc,nav:0,complete:false,html:false,followed:false,row:record,public:rows.includes(record)&&!record.direct&&!record.private}
  previewState=state
  wc.on('did-start-navigation',(_evt,details,_inPlace,isMain)=>{
    if((details?.isMainFrame??isMain)!==false){state.nav++;state.complete=false;state.html=false}
  })
  wc.on('will-navigate',()=>{state.followed=true})
  wc.on('did-finish-load',()=>{state.complete=true})
  wc.on('did-navigate-in-page',(_e,_url,isMain)=>{if(isMain!==false){state.nav++;state.complete=true}})
  wc.setWindowOpenHandler(()=>({action:'deny'}))
  const check=(event,url)=>{if(!publicUrl(event.url||url))event.preventDefault()}
  wc.on('will-navigate',check)
  wc.on('will-redirect',check)
  wc.on('will-attach-webview',event=>event.preventDefault())
  wc.on('will-prevent-unload',event=>event.preventDefault())
  wc.on('did-navigate',(_,url,code)=>{
    state.html=code>=200&&code<300
    if(view===preview&&publicUrl(url))notify({type:'loaded',url,id})
  })
  wc.on('did-fail-load',(_,code,_desc,_url,isMain)=>{
    if(isMain && code!==-3 && view===preview){closePreview();notify({type:'unavailable',id})}
  })
  if(testing) {
    view.setVisible(false)
    return {title:record.title,url:record.url}
  }
  wc.loadURL(record.url).catch(()=>{if(view===preview){closePreview();notify({type:'unavailable',id})}})
  return {title:record.title,url:record.url}
}
function configureWeb() {
  const web=session.fromPartition('puer-web')
  web.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false))
  web.setPermissionCheckHandler(()=>false)
  web.setDevicePermissionHandler(()=>false)
  web.setDisplayMediaRequestHandler((_request,callback)=>callback({}))
  web.on('will-download',event=>event.preventDefault())
  web.webRequest.onBeforeRequest((details,callback)=>{
    const u=publicUrl(details.url)
    callback({cancel:!u})
  })
}
function snapshot(data) {
  const {privateRows,...publicData}=data
  return {...publicData,privateRows:[]}
}
function show(data,keep=false) {
  if(!keep||!data.rows.some(x=>x.id===previewState?.row.id))closePreview()
  rows=data.rows;pageData=data
  return {...data,back:!!past.length,forward:!!future.length}
}
function fakeResults(query) {
  const rows=query.words.map((word,i)=>result({url:'https://github.com/'+word,
    title:word,snippet:'公开检索样例 '+String(i+1)},'github',word,templates))
  return {rows:combine(rows,query),privateRows:[],status:[{source:'示例',word:'',message:'测试',ok:true}]}
}
function activateHandlers() {
  on('language',changeLanguage)
  on('account',()=>{running();if(accounts&&!studio.window)return accounts.show()})
  on('start',()=>({version,platform:description(host),linux,hasCLI:!linux||testing||!!require('./analysis.cjs').antigravityPath(),localPreview,online,guest:online&&!accounts?.member,account:accounts?.label,defaultSources,first:(!online||accounts?.member)&&!localPreview&&!fs.existsSync(firstVisit),codes,names,templates:templates.length,harness:!!harnessPath(),testing}))
  on('agree',async()=>{await fs.promises.mkdir(app.getPath('userData'),{recursive:true});await fs.promises.writeFile(firstVisit,'1')})
  on('cancel',()=>{job?.controller.abort()})
  on('studio',async page=>{running();return studio.show(['selection','body','manage','claims','subscriptions','privacy','identity','scholar','connections'].includes(page)?page:'')})
  on('forgetPhone',()=>{
    if(job?.kind==='search')job.controller.abort()
    if(lastQuery){
      lastQuery.clues.phone=''
      lastQuery.clues.country=''
      lastQuery.clues.phoneConsent=false
    }
    studio.forgetPhone()
    for(const page of [...past,...future])forgetPhoneMatches(page.rows)
    if(pageData&&pageData.rows!==rows)forgetPhoneMatches(pageData.rows)
    return forgetPhoneMatches(rows)?rows:null
  })
  on('plan',input=>{
    const q=normalizedQuery(input)
    return q.engines.map(engine=>({engine,title:names[engine],words:q.words.map(word=>{
      const query=requestFor(engine,word,q)
      return query.searchParams.get('q')||query.searchParams.get('search')||query.searchParams.get('wd')
    })}))
  })
  on('history',direction=>{
    running()
    const from=direction==='back'?past:future,to=direction==='back'?future:past
    if(!from.length)throw Error('没有更多历史记录。')
    if(pageData)to.push(snapshot(pageData))
    lastQuery=null
    return show(from.pop())
  })
  on('search',input=>task('search',async signal=>{
    const raw=String(input.words?.[0]||'').trim()
    if(online&&accounts.member&&(input.clues?.phone||input.clues?.phoneConsent))throw Error('查询本人电话或 IP，请打开「个人隐私查询」。')
    let data,progressive=false
    if(/^https:\/\//i.test(raw) && input.words.slice(1).every(v=>!v)) {
      const url=publicUrl(raw)
      if (!url)throw Error('只支持无账号、无端口的公开 HTTPS 地址。')
      lastQuery=null
      data={rows:[{id:'address',title:url.hostname,url:url.href,kind:'直接预览',engines:[],words:[],snippet:'',direct:true}],privateRows:[],status:[],words:[raw]}
    } else {
      const query=normalizedQuery(input)
      const previous=rows
      let response
      try{
        response=testing?fakeResults(query):await search(query,templates,config,signal,p=>{
          if(p.rows.length){
            if(!progressive)closePreview()
            rows=p.rows;progressive=true
          }
          notify({type:'search',words:query.words,...p})
        })
        signal.throwIfAborted()
        studio.record(query,response)
      }catch(e){
        if(progressive){
          closePreview();rows=previous
          notify({type:'restore',data:pageData?{...pageData,back:!!past.length,forward:!!future.length}:null})
        }
        throw e
      }
      lastQuery=query;supplementCount=0
      data={...response,words:query.words,engines:query.engines,task:query.task,scope:query.scope}
    }
    signal.throwIfAborted()
    if(pageData){past.push(snapshot(pageData));if(past.length>12)past.shift()}
    future=[]
    return show(data,progressive)
  }))
  on('retry',input=>task('search',async signal=>{
    if(!lastQuery||!pageData)throw Error('请在当前检索轮次中补查。')
    let q=lastQuery,retry,extra=input?.mode==='extra'
    if(extra){
      if(supplementCount>=2)throw Error('本轮已补查两次。')
      const repo=input.repository===true&&q.engines.includes('github')
      const engine=repo?'github':q.engines.find(e=>['bing','duck','so','baidu'].includes(e))
      if(!engine)throw Error('请先选择对应的检索来源。')
      q={...q,task:repo?'repository':'general',engines:[engine],words:[q.words[0]],qualifier:repo?'':'官方网站'}
      const params=requestFor(engine,q.words[0],q).searchParams
      if(!approve('补查'+(repo?'主仓库':'官网')+'？','向 '+names[engine]+' 发送「'+(params.get('q')||params.get('wd'))+'」，保留现有结果。','补查'))return null
      retry=[{engine,word:q.words[0]}];supplementCount++
    }else {
      retry=pageData.status.filter(x=>!x.ok&&!x.private&&x.retryable===true&&!x.extra)
      if(!retry.length)throw Error('没有可重试的失败项。')
    }
    const response=testing?fakeResults(q):await search(q,templates,config,signal,p=>notify({type:'search',...p}),undefined,retry)
    signal.throwIfAborted()
    studio.record(q,response,true)
    const merged=combine([...rows,...response.rows],lastQuery)
    const old=pageData.status.filter(s=>extra||!retry.some(r=>r.engine===s.engine&&r.word===s.word))
    return show({...pageData,rows:merged,status:[...old,...response.status.map(o=>({...o,extra,retryable:false}))]})
  }))
  on('preview',showPreview)
  on('hide',()=>{closePreview()})
  on('bounds',bounds)
  on('openPage',id=>{const row=pick(id);if(!testing)return shell.openExternal(row.url)})
  on('portal',brand=>{if(!testing && Object.hasOwn(portals,brand))return shell.openExternal(portals[brand])})
  let statusCheck=null,simulatedLogin=false
  on('antigravityStatus',()=>{
    if(testing){
      const loggedIn=simulatedLogin
      simulatedLogin=true
      return {installed:true,compatible:true,loggedIn}
    }
    if(!statusCheck)statusCheck=antigravity.status().finally(()=>{statusCheck=null})
    return statusCheck
  })
  on('openHarness',async()=>{
    const tool=harnessPath()
    if(!tool || await shell.openPath(tool.exe))throw Error('请手动打开官方 DeepSeek Harness 客户端，或切换到 API。')
  })
  on('verify',input=>task('ai',async signal=>{
    const value=await cloud.verify(input,signal);selected=value.id;return value
  }))
  on('select',id=>{running();if(id)cloud.get(id);selected=id;return cloud.authorize('')})
  on('disconnect',id=>{running();if(selected===id)selected='';return cloud.disconnect(id)})
  on('automatic',enabled=>{
    running()
    if(!enabled)return cloud.authorize('')
    const target=cloud.get(selected).label
    if(!approve('本次运行自动交给 '+target+' 分析？','每次搜索后发送最多 20 条公开标题、摘要、来源和短编号。可能消耗额度。私人来源、清单与本机线索不参与。切换服务或退出时关闭。','同意并启用'))return cloud.list()
    return cloud.authorize(selected)
  })
  on('suggest',input=>task('ai',async signal=>{
    const words=terms(input.words),target=cloud.get(selected)
    if(!approve('交给 '+target.label+' 提炼检索词？','发送关键词和辅助说明。请确保说明里没有隐私。提炼可能消耗额度，确认辅助词后才会用于联网搜索。','提炼'))return ''
    return cloud.suggest(selected,words,input.direction,signal)
  }))
  on('configure',input=>{running();config=configure(input);return {hasPrivate:!!(config.monica||config.khoj),redacting:!!config.presidio}})
  on('approveReport',data=>{
    if(!review||data?.id!==review.id)throw Error('预览已失效，请重新选择。')
    review.finish(data.consent===true)
    return true
  })
  on('report',input=>task('ai',async signal=>{
    const automatic=input.automatic===true
    const entries=(automatic?rows.filter(r=>!r.excluded):checked(input.ids)).filter(r=>!r.direct&&!r.browserOnly).slice(0,20)
    if(!entries.length)throw Error('请先搜索并选择公开来源。')
    const target=cloud.get(selected)
    if(!automatic&&config.presidio&&!approve('先使用 Presidio 脱敏？','将 '+entries.length+' 条已在本机处理过的标题和摘要交给 '+new URL(config.presidio.url).host+'。随后预览发送给 '+target.label+' 的内容。','脱敏并预览'))return null
    const previewMaterial=data=>new Promise(resolve=>{
      const id=require('node:crypto').randomUUID()
      const cancel=()=>finish(false)
      const finish=consent=>{
        signal.removeEventListener('abort',cancel)
        review=null
        resolve(consent&&target===cloud.get(selected)&&!signal.aborted)
      }
      review={id,finish}
      signal.addEventListener('abort',cancel,{once:true})
      notify({type:'review',id,...data})
    })
    const result=await cloud.report(selected,entries,{...config,clues:{...lastQuery?.clues,historical:studio.protectedClues}},signal,automatic,undefined,previewMaterial)
    if(result)lastReport=result
    return result
  }))
  on('exportDoc',async()=>{
    if(!lastReport)throw Error('请先生成报告。')
    return saveAs('普尔查公开检索报告','docx',await require('./report.cjs').doc(lastReport))
  })
  on('library',data=>{
    if(data?.add)library.add(checked(data.add))
    return library.list()
  })
  on('mark',({id,review})=>{library.change(id,review);return library.list()})
  on('remove',id=>{library.remove(id);return library.list()})
  on('importList',async input=>{
    let data=input?.text
    if(!data){
      const r=await dialog.showOpenDialog(main,{properties:['openFile'],filters:[{name:'清单或网址',extensions:['csv','txt']}]})
      if(r.canceled)return null
      data=await readImport(r.filePaths[0],5000000,'请选择小于 5 MB 的文件。')
    }
    if(typeof data!=='string'||data.length>5000000)throw Error('内容过长。')
    const entries=importList(data)
    if(!entries.length)throw Error('未找到可导入的公开 HTTPS 链接。')
    const added=library.add(entries)
    return {...library.list(),added}
  })
  on('save',async()=>{
    if(!library.items.size)throw Error('清单还是空的。')
    if(await saveAs('普尔查清单','csv',toCSV(library.list().rows)))library.dirty=false
    return library.list()
  })
  on('feedback',async input=>{
    const note=String(input||'').trim()
    if(!note||note.length>5000)throw Error('请填写 1 至 5000 字。')
    return saveAs('普尔查反馈','txt','\uFEFF普尔查 '+version+' · '+description(host)+'\n\n'+note+'\n')
  })
  on('update',()=>task('update',async signal=>{
    if(localPreview)throw Error('本机测试版不连接发布通道。')
    offer=null
    offer=testing?{version,available:false}:await updater.latest(version,signal)
    return {version:offer.version,available:offer.available,size:offer.size}
  }))
  on('install',()=>task('update',async signal=>{
    if(!offer?.available||testing||localPreview)throw Error('请重新检查更新。')
    if(library.dirty)throw Error('请先保存清单，再进行安装。')
    const pkg=await updater.download(offer,app.getPath('temp'),signal,percent=>notify({type:'download',percent}))
    let started=false
    try {
      if(linux){
        // Desktop installers are never executed with elevated permissions by the app.
        const choice=await dialog.showSaveDialog(main,{title:'保存已核验的安装包',defaultPath:path.join(app.getPath('downloads'),offer.name)})
        if(choice.canceled||!choice.filePath)return false
        if(!choice.filePath.endsWith('.'+host.format))throw Error('请保留原来的安装包扩展名。')
        signal.throwIfAborted()
        if(!await updater.verifyFile(pkg.file,offer))throw Error('安装包已变化，更新已停止。')
        try { await fs.promises.copyFile(pkg.file,choice.filePath,fs.constants.COPYFILE_EXCL) }
        catch{throw Error('无法保存。请换用未被占用的文件名。')}
        if(!await updater.verifyFile(choice.filePath,offer))throw Error('保存后的文件校验失败，请勿安装。')
        shell.showItemInFolder(choice.filePath)
        return true
      }
      if(!approve('退出并安装普尔查 '+offer.version+'？','已核对 GitHub 发布路径、文件大小和 SHA-256。此安装包没有代码签名，请确认来源。未导出的报告会丢失。','退出并安装'))return false
      if(!await updater.verifyFile(pkg.file,offer))throw Error('安装包已变化，更新已停止。')
      signal.throwIfAborted()
      const installer=spawn(pkg.file,[],{detached:true,stdio:'ignore',shell:false})
      await new Promise((ok,fail)=>{installer.once('spawn',ok);installer.once('error',fail)})
      installer.unref();started=true;forceClose=true;app.quit()
      return true
    } finally {
      if(!started)await fs.promises.rm(pkg.folder,{recursive:true,force:true}).catch(()=>{})
    }
  }))
  on('releases',()=>{if(!testing&&!localPreview)return shell.openExternal(updater.releases)})
}

async function smoke() {
  const run=code=>main.webContents.executeJavaScript(code,true)
  const assert=require('node:assert/strict')
  const checks=[]
  const {cleanHTML,readIndex}=require('./public-markup.cjs')
  assert.equal(cleanHTML('<nav>skip</nav><main><p>普尔查</p><p>Puer</p></main>'),'普尔查 Puer')
  const sample='<rss><channel><item><title>Example</title><link>https://example.org/</link></item></channel></rss>'
  assert.equal(readIndex(sample,'bing')[0].title,'Example')
  assert.equal(readIndex('<a class="result__a" href="https://example.org/">Test</a>','duck','https://example.org/',publicUrl)[0].title,'Test')
  checks.push('public-markup')
  async function waitFor(code,name) {
    for(let i=0;i<90;i++){
      if(await run(code)){checks.push(name);return}
      await new Promise(resolve=>setTimeout(resolve,100))
    }
    throw Error(name)
  }
  await waitFor("document.querySelector('#aiDialog').open && document.querySelectorAll('[data-brand]').length>=5",'first-run')
  await waitFor("document.querySelectorAll('#brands img').length===5 && Array.from(document.querySelectorAll('#brands img')).every(img=>img.naturalWidth>0)",'provider-icons')
  await waitFor("Array.from(document.querySelectorAll('#engines input:checked'),el=>el.value).join(',')==='bing,duck,alex,baidu,so' && Array.from(document.querySelectorAll('#engines input:not(:checked)'),el=>el.value).join(',')==='github,google'",'five-default-sources')
  await run("document.querySelector('#skip').click()")
  await waitFor("!document.querySelector('#aiDialog').open",'skip')
  const specialistLinks="['keywordMode','identity'].every(id=>document.getElementById(id).getBoundingClientRect().width>0)"
  assert.ok(await run(specialistLinks))
  assert.ok(await run(`(()=>{
    const g=id=>document.getElementById(id)
    g('toggleClues').click()
    const ok=!g('phoneConsent')&&!g('phone')&&!g('prefix')&&!!g('place')&&!!g('scholar')&&!!g('projects')&&
      document.querySelectorAll('#specialists button').length===2
    g('toggleClues').click()
    return ok
  })()`))
  checks.push('two-query-modes')
  await run("document.querySelector('#keyword').value='swiftlang';document.querySelector('#searchForm').requestSubmit()")
  await waitFor("document.querySelectorAll('.hit').length===1",'keyword-only')
  assert.ok(await run(specialistLinks))
  await run("document.querySelector('#related').click();document.querySelector('#word2').value='Swift';document.querySelector('#word3').value='SwiftUI';document.querySelector('#searchForm').requestSubmit()")
  await waitFor("document.querySelectorAll('.hit').length===3",'multi-term')
  await run("document.querySelector('.hit .rowTitle').click()")
  await waitFor("document.querySelector('#previewURL').textContent.includes('github.com')",'preview-intent')
  await run("document.querySelector('.hit input[type=checkbox]').click();document.querySelector('#collect').click()")
  await waitFor("document.querySelector('#count').textContent.includes('1')",'save-to-list')
  await run("document.querySelector('#connect').click();document.querySelector('[data-brand=deepseek]').click();document.querySelector('#model').value='test';document.querySelector('#apiKey').value='fixture';document.querySelector('#aiForm').requestSubmit()")
  await waitFor("document.querySelector('#connected').hidden===false",'simulated-deepseek')
  await run("document.querySelector('#addAI').click();document.querySelector('[data-brand=gemini]').click()")
  await waitFor("document.querySelector('#antigravityStatus').textContent.includes('请登录') && document.querySelector('#credentials').hidden && document.querySelector('#verifyAI').disabled && document.querySelector('#serviceTitle img[src$=\"Provider-Antigravity.png\"]').naturalWidth>0",'antigravity-login-guide')
  await run("document.querySelector('#geminiAPIMode').click()")
  await waitFor("!document.querySelector('#credentials').hidden && !document.querySelector('#verifyAI').disabled && document.querySelector('#serviceTitle img[src$=\"Provider-Gemini.png\"]').naturalWidth>0",'gemini-api-option')
  await run("document.querySelector('#apiKey').value='fixture';document.querySelector('#antigravityMode').click()")
  await waitFor("document.querySelector('#credentials').hidden && !document.querySelector('#apiKey').value && !document.querySelector('#verifyAI').disabled && document.querySelector('#antigravityStatus').textContent.includes('已登录')",'antigravity-recheck')
  await run("document.querySelector('#aiForm').requestSubmit()")
  await waitFor("!document.querySelector('#connected').hidden && document.querySelector('#successLabel').textContent.includes('Antigravity CLI') && !document.querySelector('#auto').checked",'simulated-antigravity')
  await run("document.querySelector('#doneAI').click();document.querySelector('#analysis').click()")
  await waitFor("document.querySelector('#reviewDialog').open && document.querySelector('#reviewMaterial').children.length===1 && !document.querySelector('#reviewMaterial').textContent.includes('github.com/')",'masked-preview')
  await run("document.querySelector('#confirmReport').click()")
  await waitFor("document.querySelector('#reportBody').textContent.includes('[1]')",'report')
  await waitFor("document.querySelector('#provider').textContent.includes('Antigravity CLI')",'simulated-antigravity-report')
  await run("document.querySelector('#reportDialog').close();document.querySelector('#quickUpdate').click()")
  await waitFor("document.querySelector('#updateStatus').textContent.includes('最新')",'update-intent')
  const safe=await run("typeof process==='undefined' && typeof require==='undefined' && typeof window.desk.search==='function'")
  assert.ok(safe);checks.push('renderer-isolation')
  assert.ok(templates.length>=400 && Object.keys(codes).length>=240)
  assert.equal(app.isPackaged,true)
  checks.push('packaged-resources')
  await run("document.querySelector('#closeUpdate').click()")
  const personalBefore=studio.session.handle('json')
  await run("window.desk.studio('identity')")
  const lookup=studio.window.webContents
  for(let i=0;i<90&&!await lookup.executeJavaScript("document.body.dataset.ready==='true'");i++)await new Promise(r=>setTimeout(r,90))
  const reason=await lookup.executeJavaScript(`(async()=>{
    const g=id=>document.getElementById('pi'+id)
    const wait=async test=>{for(let n=0;n<120;n++){if(test())return true;await new Promise(r=>setTimeout(r,40))}return false}
    if(!g('Consent')||g('Consent').checked||!g('Phone').matches(':disabled')||!g('Run').matches(':disabled')||
        !document.querySelector('.piNotice').textContent.includes('我的查询功能基于GitHub开源项目，仅用于查询个人隐私数据，请勿用于非法用途'))return 'disclaimer'
    g('Consent').click()
    if(!await wait(()=>!g('Fields').disabled))return 'open'
    g('Region').value='US';g('Phone').value='2025550123';g('Phone').dispatchEvent(new Event('input'));g('Local').click()
    if(!await wait(()=>g('Body').innerText.includes('Washington')&&!g('Fields').disabled)||g('Body').innerText.includes('202555'))return 'phone'
    g('Run').click()
    if(!await wait(()=>g('Body').innerText.includes('AS15169')&&!g('Fields').disabled)||g('Body').innerText.includes('8.8.4.4'))return 'handoff'
    g('Reveal').click()
    if(!await wait(()=>g('Body').innerText.includes('8.8.4.4')))return 'reveal'
    g('Reveal').click()
    if(g('Body').innerText.includes('8.8.4.4')||g('Preview').disabled)return 'mask'
    g('Preview').click()
    if(!await wait(()=>!g('Review').hidden)||/8[.]8[.]4[.]4|202555|15169|Example/.test(g('Payload').textContent))return 'preview'
    g('Back').click()
    if(!g('Review').hidden||g('Payload').textContent||g('Advice'))return 'cancel'
    g('Preview').click()
    if(!await wait(()=>!g('Review').hidden))return 'new preview'
    g('Send').click()
    if(!await wait(()=>g('Advice')?.innerText.includes('复查')&&!g('Export').disabled))return 'AI report'
    g('Clear').click()
    if(g('Consent').checked||g('Phone').value||g('Advice')||g('Body').innerText.includes('15169'))return 'purge'
    return 'pass'
  })()`,true)
  assert.equal(reason,'pass')
  assert.equal(studio.session.handle('json'),personalBefore)
  checks.push('phone-consent','ip-chain','private-report','private-revoke')
  await lookup.executeJavaScript("window.studio.call({action:'exit'})")
  for(let i=0;i<100&&studio.window;i++)await new Promise(r=>setTimeout(r,35))
  assert.ok(!studio.window)
  await run("window.desk.studio('privacy')")
  const deskWC=studio.window.webContents
  const inDesk=js=>deskWC.executeJavaScript(js,true)
  for(let i=0;i<60&&!await inDesk("document.body.dataset.ready==='true'");i++)
    await new Promise(r=>setTimeout(r,100))
  assert.ok(await inDesk("typeof window.studio.call==='function'&&typeof process==='undefined'&&typeof require==='undefined'&&typeof desk==='undefined'&&document.body.dataset.ready==='true'"))
  checks.push('studio-isolation')
  const beforePrivacy=studio.session.handle('json')
  assert.ok(await inDesk(`(()=>{
    const g=id=>document.getElementById(id)
    if(g('privacyConsent').checked||!g('privacyPhone').matches(':disabled')||!g('privacyRun').disabled)return false
    g('privacyConsent').click()
    g('privacyCountry').value='US'
    g('privacyPhone').value='202-555-0143'
    g('privacyPaste').value='Contact +1 202 555 0143'
    g('privacyRun').click()
    const text=g('privacyResults').textContent
    return text.includes('第 1 行')&&!text.includes('0143')
  })()`))
  checks.push('privacy-local')
  assert.ok(await inDesk(`(()=>{
    const g=id=>document.getElementById(id)
    const phone='+1 202 555 0143',ip='192.0.2.10'
    g('privacyUseProject').checked=false
    g('privacyIP').value=ip
    for(const text of [phone+' '+ip,ip+' '+phone]){
      g('privacyPaste').value=text
      g('privacyRun').click()
      const priority=g('privacyPriority')?.querySelectorAll('li')
      if(priority?.length!==1||!priority[0].textContent.includes('第 1 行')||
        !priority[0].textContent.includes('手机号')||!priority[0].textContent.includes('IP 地址'))return false
      const result=g('privacyResults').textContent
      if(result.includes('0143')||result.includes(ip))return false
    }
    g('privacyPaste').value=[phone,ip].join(String.fromCharCode(10))
    g('privacyRun').click()
    return !g('privacyPriority')&&document.querySelectorAll('.privacyFinding li').length===2
  })()`))
  checks.push('privacy-mixed-row')
  assert.ok(await inDesk(`(()=>{
    const g=id=>document.getElementById(id)
    g('privacyIP').value=''
    g('privacyPaste').value='2025550143 2025550143'
    g('privacyRun').click()
    const hits=document.querySelectorAll('.privacyFinding li')
    return !g('privacyPriority')&&hits.length===1&&hits[0].textContent.includes('第 1 行')&&
      g('privacyResults').textContent.includes('1 处匹配')&&!g('privacyResults').textContent.includes('0143')
  })()`))
  checks.push('privacy-dedup')
  assert.ok(await inDesk(`(async()=>{
    const g=id=>document.getElementById(id),files=new DataTransfer()
    files.items.add(new File(['demo@example.org,+1 202-555-0143'],'synthetic.csv',{type:'text/csv'}))
    g('privacyFile').files=files.files
    g('privacyEmail').value='demo@example.org'
    g('privacyIP').value='192.0.2.10'
    g('privacyFile').dispatchEvent(new Event('change',{bubbles:true}))
    for(let i=0;i<30&&g('privacyRun').disabled;i++)await new Promise(r=>setTimeout(r,50))
    g('privacyRun').click()
    document.querySelector('#privacyTasks input').click()
    return g('privacyPriority').innerText.includes('本机文件')&&g('privacyProgress').innerText.includes('1 / 3')&&
      !document.body.innerText.includes('synthetic.csv')&&!g('privacyResults').textContent.includes('demo@example.org')
  })()`))
  checks.push('privacy-file')
  assert.ok(await inDesk(`(async()=>{
    const g=id=>document.getElementById(id),next=async(id,text,name)=>{
      const transfer=new DataTransfer()
      transfer.items.add(new File([text],name))
      g(id).files=transfer.files
      g(id).dispatchEvent(new Event('change',{bubbles:true}))
      await new Promise(r=>setTimeout(r,200))
    }
    g('privacyPaste').value=''
    g('privacyRun').click()
    if(!g('privacyCompare'))return false
    await next('privacyRevision',String.fromCharCode(10).repeat(7)+'demo@example.org','modified.txt')
    const changes=g('privacyChanges')?.textContent
    if(!changes?.includes('1 → 0')||!changes.includes('1 → 1')||
       document.querySelectorAll('.privacyFinding li').length!==1||
       !document.querySelector('.privacyFinding li').textContent.includes('第 8 行')||g('privacyRevision').value)return false
    g('privacyAccount').click()
    if(g('privacyConsent').checked||!g('accountPick').disabled||g('privacyChanges')||g('privacyPhone').value)return false
    g('privacyConsent').click()
    await next('accountFile',JSON.stringify([
      {url_user:'https://github.com/owner-canary/',exists:true},
      {url_user:'https://GITHUB.com/owner-canary',exists:false},
      {url_user:'https://github.com/other-canary',exists:true}
    ]),'private-name.json')
    if(g('accountRows').querySelectorAll('article').length!==2||!g('accountRows').textContent.includes('记录冲突')||
      g('accountRows').textContent.includes('canary')||g('accountRows').querySelector('a')||g('accountFile').value)return false
    const mark=g('accountRows').querySelector('select')
    mark.value='本人确认';mark.dispatchEvent(new Event('change',{bubbles:true}))
    g('accountFilter').value='本人确认';g('accountFilter').dispatchEvent(new Event('change'))
    return g('accountRows').querySelectorAll('article').length===1&&g('accountSummary').textContent.includes('已核对 1')
  })()`))
  checks.push('privacy-comparison','owner-report')
  assert.ok(await inDesk(`(()=>{
    const g=id=>document.getElementById(id)
    g('privacyConsent').click()
    return g('privacyPhone').matches(':disabled')&&g('privacyRun').disabled&&
      ['privacyPhone','privacyIP','privacyEmail','privacyPaste','privacyFile'].every(id=>!g(id).value)&&
      g('privacyRemove').hidden&&!g('privacyResults').textContent&&!g('accountRows').textContent&&g('accountPick').disabled
  })()`))
  checks.push('privacy-revoke')
  assert.ok(studio.session.handle('json')===beforePrivacy)
  checks.push('privacy-project-isolation')
  await inDesk("document.querySelector('[data-do=tab][data-id=scholar]').click()")
  for(let i=0;i<60&&!await inDesk("!!document.getElementById('scholarQuery')");i++)
    await new Promise(r=>setTimeout(r,100))
  assert.ok(await inDesk("!document.getElementById('privacyPhone')&&!!document.getElementById('scholarQuery')"))
  const blocked=await inDesk("window.studio.call({action:'scholarBegin',data:{query:'synthetic'}})")
  assert.ok(!blocked.ok&&blocked.error.includes('离线自检'))
  checks.push('scholar-offline')
  assert.ok(await inDesk(`(async()=>{
    const g=id=>document.getElementById(id)
    const until=async test=>{for(let n=0;n<100;n++){if(test())return true;await new Promise(r=>setTimeout(r,40))}return false}
    g('scholarQuery').value='Offline study';g('scholarSubmit').click()
    if(!await until(()=>g('scholarAdd')&&g('scholarStatus').textContent.includes('等待返回')))return false
    g('scholarSort').value='year'
    if(!await until(()=>g('scholarRetry').querySelector('button')))return false
    if(!g('scholarStatus').textContent.includes('6500 ms')||document.querySelectorAll('#scholarList button').length!==1)return false
    g('scholarRetry').querySelector('button').click()
    if(!await until(()=>document.querySelectorAll('.schSource').length===2))return false
    if(g('scholarSort').value!=='year'||document.querySelectorAll('#scholarList button').length!==1||g('scholarRetry').firstChild)return false
    g('scholarConnections').click()
    if(!await until(()=>g('diagRows')?.textContent.includes('api.openalex.org')))return false
    const timeline=g('diagRows').textContent
    if(!timeline.includes('800 ms')||!timeline.includes('6500 ms')||!timeline.includes('310 ms')||timeline.includes('Offline study'))return false
    if(g('diagAsk')||g('diagIP')||!g('connections').textContent.includes('个人隐私查询'))return false
    g('diagDetails').open=true
    if(!await until(()=>g('diagStats').textContent.includes('%')&&g('diagStats').textContent.includes('MiB')))return false
    g('diagDetails').open=false
    if(!await until(()=>!g('diagStats').textContent))return false
    g('diagClose').click()
    return !g('connections').open&&!g('diagRows')
  })()`))
  assert.equal((await inDesk("window.studio.call({action:'checkExit',data:{confirmed:true}})")).ok,false)
  checks.push('progressive-results','retry-source','connection-timeline','no-legacy-ip-request','process-counters')
  const {handle,desktop}=studio.session
  const project=desktop('save',{name:'公开项目 · 离线验证',objective:'安装测试'})
  const result=await inDesk("window.studio.call({action:'view'})")
  assert.equal(result.value.summary.id,project)
  assert.ok(result.value.summary.sources>=3)
  checks.push('project-save')
  // An isolated test fixture in the hidden window. The test never visits a web URL.
  const fixture='可在本机核对这条公开信息。'
  await inDesk("(()=>{const p=document.createElement('p');p.textContent='可在本机核对这条公开信息。';document.body.appendChild(p);const r=document.createRange();r.selectNodeContents(p);window.getSelection().removeAllRanges();window.getSelection().addRange(r);return true})()")
  const {captureScript,zipWord}=require('./research.cjs')
  const capture=await deskWC.executeJavaScriptInIsolatedWorld(1001,[{code:captureScript('selection')}])
  assert.equal(capture?.selection?.exact,fixture)
  const url=result.value.project.sources[0].url
  const guard={public:true,top:true,html:true,opened:url,current:url,capturedNav:1,currentNav:1}
  handle('capture',{...capture,guard,url})
  const quote=handle('keep',{guard})
  checks.push('selection-capture')
  const id=desktop('revise',{text:fixture,links:[{quote,version:1,relation:'支持'}]})
  desktop('confirm',{id,rev:1,human:true})
  const report=handle('word')
  const {unzipSync,strFromU8}=require('fflate')
  const xml=strFromU8(unzipSync(zipWord(report.parts))['word/document.xml'])
  assert.ok(xml.includes('w:anchor="Source1"')&&xml.includes('w:anchor="Claim1"')&&xml.includes(fixture))
  checks.push('report-anchors')
  handle('archive',{revision:report.revision})
  desktop('new');desktop('open',{id:project})
  assert.equal(desktop('view').project.reports.length,1)
  assert.equal(desktop('view').summary.confirmed,1)
  checks.push('project-reopen')
  const file=path.join(proofDirectory,'Puer-verification-'+process.pid+'.json')
  fs.writeFileSync(file,JSON.stringify({version,checks,arch:process.arch,platform:process.platform,format:host.format}),{flag:'wx',mode:0o600})
  app.exit(0)
}
// The packaged smoke test runs with fresh Electron paths. No registration,
// password entry, real device vault or third-party lookup is involved.
async function verifyAccounts(){
  const assert=require('node:assert/strict')
  const until=async get=>{
    for(let i=0;i<260;i++){
      try{const x=await get();if(x)return x}catch{}
      await new Promise(r=>setTimeout(r,60))
    }
    throw Error('Account QA timed out')
  }
  const page=await until(async()=>{
    const wc=accounts.accountWindow?.webContents
    if(wc&&await wc.executeJavaScript("document.body?.dataset.ready==='true'&&!!document.querySelector('#email')"))return wc
  })
  const run=s=>page.executeJavaScript(s)
  const checks=[]
  assert.equal(await run("typeof require==='undefined' && typeof process==='undefined' && !window.desk && !window.studio && !!window.puerAccount"),true)
  assert.equal(await run("!document.body.innerText.includes('本机测试') && !!document.querySelector('[data-action=guest]')"),true)
  assert.equal(await run("window.puerAccount.call({action:'local-code'}).then(r=>!r.ok)"),true)
  checks.push('cloud-start','isolated-account','no-local-code')
  await run("document.querySelector('[data-action=register]').click()")
  await until(()=>run("!!document.querySelector('#repeat') && !!document.querySelector('#code') && !document.querySelector('[data-action=read-code]')"))
  await run("document.querySelector('[data-language]').click()")
  await until(()=>run("document.documentElement.lang==='en' && document.body.innerText.includes('Create your account')"))
  await run("document.querySelector('[data-action=login]').click()")
  await until(()=>run("!!document.querySelector('[data-action=guest]')"))
  checks.push('register','bilingual-account')
  await run("document.querySelector('[data-action=guest]').click()").catch(()=>{})
  const home=await until(async()=>{
    const wc=main?.webContents
    if(wc&&await wc.executeJavaScript("document.body?.classList.contains('guest') && document.documentElement.lang==='en'"))return wc
  })
  const desk=s=>home.executeJavaScript(s)
  assert.equal(await desk("['identity','studio','list','connect','settings'].every(id=>!document.getElementById(id).offsetWidth)&&document.getElementById('account').offsetWidth>0"),true)
  assert.equal(await desk("Promise.all([desk.studio('identity'),desk.library(),desk.search({words:['２０２－５５５－０１２３']}),desk.search({words:['192.0.2.1']}),desk.search({words:['2001:db8::1']}),desk.plan({})].map(p=>p.then(()=>false,()=>true))).then(a=>a.every(Boolean))"),true)
  await desk("document.getElementById('interfaceLanguage').click()")
  await until(()=>desk("document.documentElement.lang==='zh-CN'&&document.getElementById('go').textContent.includes('开始检索')"))
  assert.equal(fs.existsSync(accounts.location),false)
  checks.push('guest-capabilities','guest-ipc','bilingual-home','no-guest-project')
  const {sessionStore}=require('./membership.cjs')
  const vault=sessionStore(path.join(accountRoot,'QACredentials'),require('electron').safeStorage)
  const example=require('node:crypto').randomBytes(32).toString('hex')
  vault.save(example)
  assert.equal(vault.read(),example)
  const data=fs.readFileSync(path.join(accountRoot,'QACredentials','desktop.bin'))
  assert.equal(data.includes(example),false)
  vault.save(null)
  assert.equal(vault.read(),null)
  checks.push(linux?'keyring-roundtrip':'dpapi-roundtrip')
  fs.writeFileSync(path.join(proofDirectory,'Puer-account-'+process.pid+'.json'),JSON.stringify({checks,version,platform:process.platform,arch:process.arch,format:host.format}),{flag:'wx',mode:0o600})
}

function createWindow() {
  Menu.setApplicationMenu(null)
  main=new BrowserWindow({width:1280,height:820,minWidth:960,minHeight:670,show:!testing,backgroundColor:'#111b1b',
    title:'普尔查',icon:path.join(assets,'Detective.png'),autoHideMenuBar:true,
    webPreferences:{additionalArguments:locale.arguments,preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false,
      webSecurity:true,devTools:false,webviewTag:false,backgroundThrottling:!testing,spellcheck:false}})
  studio=require('./studio.cjs').createStudio({parent:()=>main,cloud,testing,profileFile:accounts?.location,accounts:online?accounts:null,locale,changeLanguage,settings:()=>({selected,config}),notify,preview:()=>previewState,
    revisit:source=>{
      const {row,word}=revisitResult(source,templates)
      if(pageData)past.push(snapshot(pageData))
      future=[];lastQuery=null
      notify({type:'revisit',data:show({rows:[row],privateRows:[],status:[],words:[word]})})
    }})
  const wc=main.webContents
  wc.once('did-finish-load',()=>studio.schedule())
  wc.setWindowOpenHandler(()=>({action:'deny'}))
  for(const event of ['will-navigate','will-redirect','will-attach-webview'])wc.on(event,e=>e.preventDefault())
  wc.session.setPermissionRequestHandler((_wc,_p,done)=>done(false))
  wc.session.setPermissionCheckHandler(()=>false)
  wc.session.on('will-download',e=>e.preventDefault())
  wc.on('before-input-event',(event,input)=>{
    if(input.type==='keyDown'&&input.control&&!input.alt&&['u','l',',','s'].includes(input.key.toLowerCase())) {
      event.preventDefault();notify({type:'key',key:input.key.toLowerCase()})
    }
  })
  main.on('close',event=>{
    if(!testing&&!forceClose&&(library.dirty||job||lastReport)&&!approve('确定退出普尔查？','当前任务将停止，未导出的清单与报告会丢失。','退出')){event.preventDefault();return}
    job?.controller.abort();closePreview()
  })
  main.on('closed',()=>{main=null;studio.close()})
  if(testing){
    setTimeout(()=>app.exit(12),75000).unref()
    wc.once('did-finish-load',()=>smoke().catch(error=>{console.error('Smoke failed:',clean(error.message,115));app.exit(11)}))
  }
  main.loadFile(path.join(__dirname,'index.html')).catch(()=>app.exit(13))
}
if(!testing&&!verifyingAccounts&&!app.requestSingleInstanceLock())app.quit()
else {
  app.on('second-instance',()=>{if(accounts?.locked){accounts.show();return}if(main){if(main.isMinimized())main.restore();main.focus()}})
  app.on('login',(event,_wc,_details,_auth,callback)=>{event.preventDefault();callback()})
  app.on('window-all-closed',()=>{if(!accounts?.changing)app.quit()})
  let closing=false
  app.on('before-quit',event=>{
    if(!accounts||closing)return
    if(main&&!forceClose&&(library.dirty||job||lastReport)&&
      !approve('确定退出普尔查？','未导出的清单和报告会丢失。','退出')){event.preventDefault();return}
    event.preventDefault()
    closing=true;forceClose=true
    accounts.shutdown().catch(()=>{}).finally(()=>app.quit())
  })
  app.whenReady().then(()=>{
    configureWeb();activateHandlers()
    if(!localPreview&&!online)return createWindow()
    Menu.setApplicationMenu(null)
    accounts=require('./local-account.cjs').localAccount({
      directory:accountRoot,online,locale,changeLanguage,
      legacy:online&&!verifyingAccounts?path.join(app.getPath('userData'),'research-v3.sqlite'):null,parent:()=>main,enter:createWindow,study:()=>studio,notify,
      unsaved:()=>{
        const project=studio?.session.desktop('view').project
        return library.dirty||!!lastReport||!!pageData||
          !!(project&&!project.id&&(project.sources.length||project.rounds.length||project.claims.length))
      },
      suspend:()=>{
        main?.hide()
        job?.controller.abort()
        closePreview()
        studio?.suspend()
      },
      resume:()=>{
        main?.show()
        main?.focus()
        notify({type:'account',label:'我的账号'})
      },
      leave:async()=>{
        if(!main)return
        closePreview()
        main.destroy()
        library=new Library();cloud=new Connections()
        rows=[];past=[];future=[];pageData=null;lastQuery=null;supplementCount=0
        job=null;current=null;selected='';config={};offer=null;lastReport=null;review=null
        await session.fromPartition('puer-web').clearStorageData()
      }
    })
    accounts.show()
    if(verifyingAccounts)verifyAccounts().then(()=>app.exit(0),()=>app.exit(18))
  }).catch(()=>app.exit(10))
}
