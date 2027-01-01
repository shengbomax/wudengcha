'use strict'
const {app,BrowserWindow,dialog,ipcMain,shell}=require('electron')
const path=require('node:path')
const fs=require('node:fs')
const {randomUUID}=require('node:crypto')
const {pathToFileURL}=require('node:url')
const {readImport}=require('./library.cjs')
const {clean,publicUrl}=require('./core.cjs')
const {core,codes}=require('./resources.cjs')
const {openDesk,checker,zipWord,captureScript}=require('./research.cjs')
const {redact,scholarResponse}=require('./network.cjs')
function createStudio({parent,cloud,settings,preview,testing,notify,revisit,profileFile,accounts,locale,changeLanguage}){
  const session=openDesk(profileFile||path.join(app.getPath('userData'),'research-v3.sqlite'))
  const monitor=checker(session),{handle,desktop}=session
  const file=path.join(__dirname,'assets','Research.html'),entry=pathToFileURL(file).href
  const clues=new Set(),phones=new Set()
  const protectedClues=()=>[...clues,...phones]
  let win=null,route='',controller=null,provider=null,captured=null,scholarJob=null
  // Keep IP/network state and AI consent separate from the research project.
  let personalID='',personalTask=null,personalPlan=null,receiptID='',saving=false
  async function publish(view,kind){
    if(!accounts)return view
    const phone=kind==='phone'
    if(phone&&!view.num)return view
    if(!phone&&kind==='detected')receiptID=randomUUID()
    const id=phone?randomUUID():receiptID
    const sid=view.sid
    saving=true
    try{
      if(!id||sid!==personalID)throw Error('查询已取消。')
      await accounts.authorize({
        id,kind:phone?'phone':view.exit.version===6?'ipv6':'ipv4',
        masked:phone?view.num.masked:view.exit.masked,outcome:phone?'matched':kind
      })
      if(sid!==personalID)throw Error('查询已取消。')
      return view
    }catch(e){
      if(sid===personalID)cancelPersonal(true)
      throw Error('未能保存云端查询备案，请重新确认并重试。')
    }finally{saving=false}
  }
  function cancelPersonal(clear=false){
    if(!personalID)return
    personalTask?.abort()
    personalTask=null;personalPlan=null
    handle(clear?'personalClear':'personalCancel',{sid:personalID})
    if(clear){personalID='';receiptID=''}
  }
  async function privateLookup(address,owner){
    if(testing){
      if(!address)return '8.8.4.4'
      if(address!=='8.8.4.4')throw Error('离线样例地址不符。')
      return {success:true,ip:address,country_code:'US',country:'United States',region:'Example',
        connection:{asn:15169,isp:'Example network'},timezone:{id:'America/Chicago'}}
    }
    if(address&&!require('node:net').isIP(address))throw Error('出口地址无效。')
    const isolated=require('electron').session.fromPartition('puer-identity',{cache:false})
    const source=address?'https://ipwho.is/'+address:'https://api64.ipify.org/'
    const signal=AbortSignal.any([owner.signal,AbortSignal.timeout(12000)])
    try{
      const reply=await isolated.fetch(source,{method:'GET',redirect:'error',cache:'no-store',credentials:'omit',signal,
        headers:{Accept:address?'application/json':'text/plain'}})
      if(reply.status!==200||reply.redirected){await reply.body?.cancel();throw Error(reply.status===429?'limited':'invalid')}
      let length=0
      const parts=[]
      for await(const chunk of reply.body){
        length+=chunk.length
        if(length>(address?32768:64))throw Error('oversize')
        parts.push(Buffer.from(chunk))
      }
      signal.throwIfAborted()
      const text=Buffer.concat(parts).toString('utf8').trim()
      if(address)return JSON.parse(text)
      if(!require('node:net').isIP(text))throw Error()
      return text
    }catch(error){
      if(error.message==='limited')throw Error('查询服务暂时限流，请稍后再试。')
      throw Error(address?'暂时查不到网络归属资料。':'未能获取本次公网 IP。')
    }
  }
  async function personal(action,data){
    if(saving&&action!=='personalClear')throw Error('请等待当前操作完成。')
    if(action==='personalOpen'){
      if(accounts){
        if(data.acknowledgeRecord!==true||data.consent!==true)throw Error('请先确认脱敏备案。')
        await accounts.authorize()
      }
      if(data.consent!==true)throw Error('请先确认免责声明。')
      cancelPersonal(true)
      personalID=randomUUID()
      return handle(action,{sid:personalID,consent:true})
    }
    const sid=personalID
    if(!sid||sid!==data.sid)throw Error('本次隐私查询已清空。')
    if(action==='personalClear'||action==='personalCancel'){cancelPersonal(action==='personalClear');return true}
    if(action==='personalReveal'||action==='personalState')return handle(action,{sid})
    if(action==='personalPhone'){
      if(personalPlan)cancelPersonal()
      if(personalTask)throw Error('请等待当前操作完成。')
      return publish(handle(action,{sid,region:data.region,number:data.number}),'phone')
    }
    if(action==='personalMine'||action==='personalAnalyse'){
      if(data.confirmed!==true||personalTask)throw Error('请先确认本次 IP 查询。')
      personalPlan=null
      const run=randomUUID(),state={sid,run,confirmed:true},owner=new AbortController()
      personalTask=owner
      try{
        const mine=action==='personalMine'
        if(accounts)await accounts.authorize()
        if(owner!==personalTask||owner.signal.aborted||sid!==personalID)throw Error('查询已取消。')
        if(mine){receiptID='';handle('personalStart',state)}
        const address=mine?'':handle('personalTarget',state)
        const result=await privateLookup(address,owner)
        if(owner!==personalTask||owner.signal.aborted||sid!==personalID)throw Error('查询已取消。')
        return await publish(mine?handle('personalFound',{...state,address:result}):handle('personalMatched',{...state,result}),mine?'detected':'analysed')
      }finally{if(personalTask===owner)personalTask=null}
    }
    if(action==='personalPreview'||action==='personalSend'){
      if(personalTask)throw Error('请等待当前操作完成。')
      const {selected}=settings()
      const target=cloud.get(selected)
      const provider=target.label
      if(action==='personalPreview'){
        personalPlan={key:randomUUID(),target}
        return handle(action,{sid,rev:data.rev,provider,key:personalPlan.key})
      }
      if(!personalPlan||personalPlan.target!==target||personalPlan.key!==data.key||data.confirmed!==true)
        throw Error('请重新预览并确认本次发送。')
      const state={sid,key:personalPlan.key,provider,confirmed:true}
      const prompt=handle(action,state)
      const owner=new AbortController()
      personalTask=owner
      try{
        let answer
        try{answer=await cloud.call(target,prompt,owner.signal)}
        catch{throw Error('AI 服务暂时不可用。请稍后重新预览。')}
        if(owner!==personalTask||owner.signal.aborted||sid!==personalID||settings().selected!==selected||cloud.get(selected)!==target)
          throw Error('已取消或已切换服务。')
        return handle('personalAnswer',{...state,answer})
      }finally{if(personalTask===owner){personalTask=null;personalPlan=null}}
    }
    if(action==='personalExport'){
      if(testing)throw Error('自检不打开文件对话框。')
      const picker=await dialog.showSaveDialog(win,{defaultPath:'普尔查个人隐私查询报告.docx',
        filters:[{name:'Word',extensions:['docx']}]})
      if(!picker.filePath||picker.canceled)return false
      if(sid!==personalID||path.extname(picker.filePath).toLowerCase()!=='.docx')throw Error('请保持当前查询并使用 .docx 扩展名。')
      const result=handle('personalWord',{sid,rev:data.rev})
      const temp=picker.filePath+'.'+randomUUID()+'.tmp'
      try{
        await fs.promises.writeFile(temp,zipWord(result.parts),{flag:'wx',mode:0o600})
        if(sid!==personalID||handle('personalState',{sid}).rev!==data.rev)throw Error('查询已变化。')
        await fs.promises.rename(temp,picker.filePath)
      }catch(e){await fs.promises.unlink(temp).catch(()=>{});throw e}
      return true
    }
    throw Error('不支持此项隐私操作。')
  }
  const alert=()=>{
    const {projects,summary}=desktop('view')
    notify({type:'research',name:summary.id?summary.name:'',alerts:projects.reduce((sum,x)=>sum+(x.alerts||0),0)})
  }
  const schedule=async()=>{
    if(accounts&&!accounts.member)return
    if(!testing&&!win)try{await monitor.tick();alert()}catch{notify({type:'projectError'})}
  }
  const timer=setInterval(schedule,90000)
  timer.unref()
  function record(query,results,supplement=false){
    if(accounts&&!accounts.member)return
    for(const x of [query.clues.place,query.clues.organization,query.clues.exclude])if(x)clues.add(x)
    if(query.clues.phoneConsent&&query.clues.phone)phones.add(query.clues.phone.normalize('NFKC').replace(/\D/g,''))
    const rows=results.rows.filter(r=>!r.private&&!r.direct&&!r.browserOnly&&
      !/^https:\/\/(?:www\.)?(?:baidu|so)\.com\/link[?]/i.test(r.url))
    if(query.engines.length)handle('record',{words:query.words,task:query.task,scope:query.scope,rows,attempts:results.attempts||[],started:results.started,supplement})
  }
  function guard(state){
    const info=preview()
    if(!info||info!==state||!state.public||state.contents.isDestroyed())throw Error('请从公开检索结果中重新选取原文。')
    const wc=state.contents,current=wc.getURL(),google=state.row.browserOnly
    const approved=google&&state.followed&&publicUrl(current)&&new URL(current).hostname!=='www.google.com'
    return {public:!!(!google||approved),top:true,html:state.html,loading:wc.isLoadingMainFrame()||!state.complete,
      opened:approved?current:state.row.url,current,capturedNav:state.nav,currentNav:state.nav,
      kind:state.row.trustedWork?'alex':state.row.trustedDoi?'doi':'web'}
  }
  async function extract(mode){
    const state=preview(),before=guard(state)
    if(!core.captureAllowed(before))throw Error('请等待公开 HTML 结果载入。若页面发生跳转，请返回原页重选。')
    const value=await state.contents.executeJavaScriptInIsolatedWorld(1001,[{code:captureScript(mode)}])
    const after={...guard(state),capturedNav:before.capturedNav}
    if(!core.captureAllowed(after)||before.current!==after.current)throw Error('原网页已变化，请重新选择。')
    if(value?.error)throw Error(value.error)
    if(!value?.selection&&!value?.text)throw Error('未读取到可用原文。')
    if(state.row.browserOnly){
      handle('record',{words:state.row.words,rows:[{url:after.current,title:state.contents.getTitle(),word:state.row.words[0],engine:'google'}]})
    }
    handle('capture',{...value,url:after.current,guard:after})
    captured=state
  }
  function cancel(){
    controller?.abort()
    controller=null;provider=null
    handle('dismiss')
  }
  function cancelScholar(){
    scholarJob?.abort()
    scholarJob=null
    handle('scholarClear')
    return true
  }
  async function scholarStep(action,data){
    if(action==='scholarBegin'){
      cancelScholar()
      if(testing&&data.query!=='Offline study')throw Error('离线自检不访问学术来源。')
      const token=randomUUID()
      scholarJob=Object.assign(new AbortController(),{token})
      return handle('scholarBegin',{token,query:data.query})
    }
    const task=scholarJob
    if(!task||task.token!==data.token||task.signal.aborted)throw Error('本次检索已停止。')
    const token=task.token
    if(action==='scholarStop'){
      task.abort()
      return handle('scholarSnapshot',{token,stop:true})
    }
    const item=handle('scholarTake',{token,engine:data.engine,retry:data.retry===true})
    if(!item)return handle('scholarSnapshot',{token})
    if(testing){
      const doi='10.1234/example'
      const fast=item.engine==='crossref'
      if(!fast&&!data.retry)await new Promise(resolve=>setTimeout(resolve,1050))
      task.signal.throwIfAborted()
      const sample=fast?{body:{message:{items:[{DOI:doi,title:['Offline test'],type:'journal-article'}]}}}:
        data.retry?{body:{results:[{title:'Offline test',doi,type:'article',id:'https://openalex.org/W123456'}]}}:{error:'连接超时'}
      return handle('scholarOne',{token,response:{engine:item.engine,elapsed:fast?800:data.retry?310:6500,...sample}})
    }
    let received
    const start=performance.now()
    const response=await scholarResponse(item,task.signal,async(...args)=>{
      const text=await require('./network.cjs').request(...args)
      received=performance.now()
      return text
    })
    const end=performance.now()
    if(task.signal.aborted||scholarJob!==task)throw Error('已取消学术检索。')
    response.elapsed=Math.round((received??end)-start)
    response.local=Math.round(end-(received??end))
    return handle('scholarOne',{token,response})
  }
  async function show(page=''){
    if(accounts&&!accounts.member)throw Error('请登录后使用此功能。')
    if(win){win.focus();return true}
    route=page
    if(page==='selection'||page==='body')await extract(page)
    if(accounts&&!accounts.member)throw Error('请登录后使用此功能。')
    const studio=new BrowserWindow({parent:parent(),modal:true,show:false,width:1290,height:824,minWidth:930,minHeight:610,
      title:'普尔查 · 研究工作台',autoHideMenuBar:true,backgroundColor:'#0d1917',webPreferences:{sandbox:true,
        contextIsolation:true,nodeIntegration:false,webSecurity:true,webviewTag:false,disableDialogs:true,additionalArguments:locale?.arguments||[],
        devTools:false,spellcheck:false,backgroundThrottling:!testing,preload:path.join(__dirname,'studio-preload.cjs')}})
    win=studio
    const wc=studio.webContents
    wc.setWindowOpenHandler(()=>({action:'deny'}))
    for(const name of ['will-navigate','will-redirect','will-attach-webview'])wc.on(name,e=>e.preventDefault())
    studio.on('closed',()=>{
      if(win===studio){win=null;cancelPersonal(true);cancelScholar();cancel();captured=null;alert()}
    })
    try{await studio.loadFile(file)}
    catch{studio.destroy();throw Error('本机工作台加载失败，请重新安装。')}
    if(!testing&&!studio.isDestroyed())studio.show()
    return true
  }
  async function save(action,data){
    const word=action==='exportWord',ext=word?'docx':'json'
    const picker=await dialog.showSaveDialog(win,{defaultPath:word?'普尔查核对报告.docx':'普尔查研究项目.json',
      filters:[{name:ext.toUpperCase(),extensions:[ext]}]})
    if(picker.canceled||!picker.filePath)return false
    const target=picker.filePath
    if(path.extname(target).toLowerCase()!=='.'+ext)throw Error('请保留文件扩展名。')
    const report=word?handle('word',data):null
    if(word&&report.revision!==data.revision)throw Error('项目已经变化，请重新预览。')
    const content=word?zipWord(report.parts):handle('json')
    const temp=target+'.'+randomUUID()+'.tmp'
    try{
      await fs.promises.writeFile(temp,content,{flag:'wx',mode:0o600})
      await fs.promises.rename(temp,target)
    }catch(e){await fs.promises.unlink(temp).catch(()=>{});throw e}
    if(word)handle('archive',data)
    return true
  }
  async function ai(action,data){
    const {selected,config}=settings()
    const target=cloud.get(selected)
    if(action==='prepareAI'){
      cancel()
      if(config.presidio&&!data.presidio)throw Error('脱敏服务已变化，请重新选择。')
      controller=new AbortController()
      const signal=controller.signal
      provider=target
      const texts=handle('mask',{ids:data.ids,clues:protectedClues(),provider:selected})
      const masked=await redact(texts.map(title=>({title,snippet:''})),config.presidio,signal)
      if(signal.aborted||settings().selected!==selected)throw Error('本次预览已取消。')
      return handle('ready',{texts:masked.map(x=>x.title),provider:selected,clues:protectedClues(),label:target.label})
    }
    if(provider!==target||!controller)throw Error('服务已切换，请重新预览。')
    const signal=controller.signal
    try{
      const prompt=handle('send',{provider:selected,confirmed:data.confirmed})
      const answer=await cloud.call(target,prompt,signal)
      if(signal.aborted||settings().selected!==selected||target!==cloud.get(selected))throw Error('当前连接已改变，已停止本次分析。')
      return handle('answer',{provider:selected,answer})
    }finally{if(controller?.signal===signal)cancel()}
  }
  async function act(action,data){
    if(action==='language')return changeLanguage(data.code)
    if(accounts&&!accounts.member&&!['personalClear','exit'].includes(action))throw Error('请登录后使用此功能。')
    if(action.startsWith('personal'))return personal(action,data)
    const {selected,config}=settings()
    if(action==='view')return {...desktop('view'),localPreview:!!profileFile&&!accounts,recordLookups:!!accounts,cloudAccounts:!!accounts,route,codes,directory:data?.directory?require('./assets/Maigret.json'):undefined,provider:selected?cloud.get(selected).label:'',
      presidio:config.presidio?new URL(config.presidio.url).host:''}
    if(action==='connections')return handle('connections')
    if(action==='runtimeStats'){
      const cpu=process.cpuUsage()
      return {time:performance.now()/1000,cpu:(cpu.user+cpu.system)/1000000,rss:process.memoryUsage.rss()}
    }
    if(action==='exit'){cancelPersonal(true);cancelScholar();setImmediate(()=>win?.close());return true}
    if(['scholarBegin','scholarOne','scholarStop'].includes(action))return scholarStep(action,data)
    if(action==='scholarCancel')return cancelScholar()
    if(action==='scholarAdd')return handle('scholarAdd',{token:data.token,index:data.index,id:data.id})
    if(action==='scholarOpen'){
      const link=handle('scholarLink',{token:data.token,index:data.index,id:data.id})
      const url=publicUrl(link)
      if(!url||!core.work.test(link)&&!(url.hostname==='doi.org'&&/^\/10\.\d{4,9}\/.+/.test(url.pathname)&&!url.search&&!url.hash))
        throw Error('无法打开该文献地址，请重新检索。')
      if(!testing)await shell.openExternal(url.href)
      return true
    }
    if(action==='keep')return handle('keep',{...data,guard:guard(captured)})
    if(action==='stopAI'||action==='cancel'){cancel();return true}
    if(action==='prepareAI'||action==='sendAI')return ai(action,data)
    if(action==='external'||action==='revisit'){
      const source=desktop('view').project.sources.find(s=>s.id===data.id)
      if(!source||!publicUrl(source.url))throw Error('请重新选择来源。')
      if(action==='revisit'){
        if(source.origin!=='public')throw Error('请重新检索这份资料。')
        revisit(source)
        setImmediate(()=>win?.close())
      }else if(!testing)await shell.openExternal(source.url)
      return true
    }
    if(action==='checkNow'){
      if(testing||!data.id)throw Error('当前无法发起订阅检查。')
      return monitor.tick(data.id)
    }
    if(action==='exportJSON'||action==='exportWord')return save(action,data)
    if(action==='pickFile'){
      const picker=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'研究项目或旧清单',extensions:['json','csv']}]})
      if(picker.canceled)return null
      const location=picker.filePaths[0]
      const text=await readImport(location,24000000,'请选择不超过 24 MB 的本机文件。')
      return handle('loadFile',{text,csv:/\.csv$/i.test(location)})
    }
    return desktop(action,data)
  }
  ipcMain.handle('puer:studio',async(event,request)=>{
    if(!win||event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame||event.senderFrame?.url!==entry)
      return {ok:false,error:'已拒绝网页请求。'}
    if(accounts&&!accounts.member)return {ok:false,error:'请登录后使用此功能。'}
    try{return {ok:true,value:await act(request.action,request.data||{})}}
    catch(e){return {ok:false,error:/^[\u3400-\u9fff]|^(AI|CSV|Presidio) /.test(e.message)?clean(e.message):'操作未完成。请检查本机项目文件、可用空间和连接。'}}
  })
  return {session,record,show,schedule,forgetPhone(){phones.clear()},get protectedClues(){return protectedClues()},get window(){return win},
    suspend(){
      if(win&&!win.isDestroyed())win.destroy()
      cancelPersonal(true);cancelScholar();cancel();phones.clear();captured=null
    },
    close(){ipcMain.removeHandler("puer:studio");clearInterval(timer);cancelPersonal(true);monitor.close();cancelScholar();cancel();phones.clear();session.close()}}
}
module.exports={createStudio}
