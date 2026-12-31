'use strict'
const {clean,publicUrl,result,combine,maskSpans,names,fold} = require('./core.cjs')
const endpoints = Object.freeze({bing:'https://www.bing.com/search',duck:'https://html.duckduckgo.com/html/',
  github:'https://api.github.com/search/users',alex:'https://api.openalex.org/works',
  baidu:'https://www.baidu.com/s',so:'https://www.so.com/s',google:'https://www.google.com/search'})
function requestFor(engine,word,query,repos) {
  if(!Object.hasOwn(endpoints,engine)) throw Error('未知来源')
  const qualified=word+(query.qualifier?' '+query.qualifier:'')
  if(engine==='github'&&!repos&&query.task==='repository')repos='repository'
  const url=new URL(repos ? 'https://api.github.com/search/repositories' : endpoints[engine])
  const set=(k,v)=>url.searchParams.set(k,v)
  if(engine==='github') {
    if(repos==='repository'){
      set('q',word+' in:name is:public');set('per_page',10)
    }else if (repos) {
      if(!['user','org'].includes(repos) || !/^[a-zA-Z0-9-]{1,39}$/.test(word)) throw Error('仓库范围无效')
      set('q',repos+':'+word+' is:public');set('per_page',5);set('sort','stars')
    } else {set('q','"'+word+'" in:login,name');set('per_page',10)}
  } else if (engine==='alex') {
    set('search',qualified);set('per_page',10);set('select','id,display_name,publication_year,cited_by_count,doi')
  } else {
    if (engine==='bing')set('format','rss')
    set(engine==='baidu'?'wd':'q',query.exact ? '"'+word+'"'+(query.qualifier?' '+query.qualifier:'') : qualified)
  }
  return url
}
async function request(url,{method='GET',token='',body,signal,timeout=18000,limit=4000000,accept='application/json'}={}) {
  const headers={'Accept':accept,'User-Agent':'Puer-'+(process.platform==='linux'?'Linux':'Windows')+'/0.6.5'}
  if(token)headers.Authorization='Bearer '+token
  if(body)headers['Content-Type']='application/json'
  const deadline=AbortSignal.timeout(timeout)
  const cancel=signal ? AbortSignal.any([deadline,signal]):deadline
  let reply
  try {
    reply=await fetch(url,{method,redirect:'manual',credentials:'omit',cache:'no-store',headers,
      body:body ? JSON.stringify(body):undefined,signal:cancel})
    const code=reply.status
    if (code!==200) {
      await reply.body?.cancel()
      if (code===401 || (code===403 && token))throw Error('请核对授权和可用额度')
      if(code===429||code===403&&reply.headers.get('x-ratelimit-remaining')==='0'){
        const value=reply.headers.get('retry-after')||''
        const end=Number(reply.headers.get('x-ratelimit-reset')||0)*1000
        const until=/^\d+$/.test(value)?Date.now()+Number(value)*1000:Date.parse(value)||end||Date.now()+60000
        throw Object.assign(Error('请求过多或额度不足'),{until})
      }
      if (code===202 || code===403 || code>=300 && code<400)throw Error('需要验证或发生跳转')
      throw Error('服务返回 HTTP '+code)
    }
    const chunks=[]
    let bytes=0
    for await (const part of reply.body) {
      bytes+=part.length
      if(bytes>limit)throw Error('响应过大')
      chunks.push(part)
    }
    return Buffer.concat(chunks).toString('utf8')
  } catch(e) {
    if(signal?.aborted)throw Error('已停止')
    if(deadline.aborted)throw Error('连接超时')
    if(/^(请核对|请求过多|需要验证|服务返回 HTTP |响应过大)/.test(e.message))
      throw Object.assign(e,{httpStatus:reply?.status})
    throw Error('无法访问服务，请检查网络与连接设置')
  }
}
function json(data) {
  try {return JSON.parse(data)}catch{throw Error('服务响应格式错误')}
}
async function scholarResponse({engine,url},signal,send=request){
  const endpoint=publicUrl(url)
  const host=engine==='crossref'?'api.crossref.org':engine==='alex'?'api.openalex.org':''
  if(!endpoint||endpoint.hostname!==host||!/^\/works(?:\/.*)?$/.test(endpoint.pathname)||endpoint.hash||
      [...endpoint.searchParams.keys()].some(k=>!['search','per_page','select','query.bibliographic','rows'].includes(k)))
    return {engine,error:'未允许的学术来源或参数'}
  try{
    signal.throwIfAborted()
    const body=json(await send(endpoint,{method:'GET',signal,timeout:18000,limit:5000000}))
    signal.throwIfAborted()
    return {engine,body}
  }catch(e){
    signal.throwIfAborted()
    const error=/^服务返回 HTTP \d{3}$/.test(e.message)||['需要验证或发生跳转','请核对授权和可用额度','请求过多或额度不足','连接超时','服务响应格式错误','响应过大'].includes(e.message)
      ?e.message:'连接失败，请稍后重试'
    const status=e.httpStatus
    return Number.isInteger(status)&&status>=100&&status<=599?{engine,error,httpStatus:status,...(Number.isSafeInteger(e.until)?{until:e.until}:{})}:{engine,error}
  }
}
function parsePage(data,engine,word,templates,repos) {
  const list=[]
  let raw=0
  function add(row) {const item=result({...row,rank:++raw},engine,word,templates);if(item)list.push(item)}
  if(engine==='github') {
    const page=json(data)
    if (!Array.isArray(page?.items))throw Error('无法识别结果')
    const limit=repos&&repos!=='repository'?5:10
    for (const p of page.items.slice(0,limit)) {
      if (repos) {
        if(typeof p?.full_name!=='string' || p.visibility!=='public' || p.html_url!=='https://github.com/'+p.full_name)continue
        const parts=p.full_name.split('/')
        if(parts.length!==2||!/^[a-z0-9-]{1,39}$/i.test(parts[0])||repos!=='repository'&&fold(parts[0])!==fold(word)||!/^[a-zA-Z0-9_.-]+$/.test(parts[1])||['.','..'].includes(parts[1]))continue
        add({title:p.full_name,snippet:[p.description,p.language].filter(Boolean).join(' · '),url:p.html_url,kind:'公开仓库',fork:p.fork===true,repositoryID:Number.isSafeInteger(p.id)?p.id:undefined})
      } else if (/^[a-z0-9-]{1,39}$/i.test(p?.login) && ['User','Organization'].includes(p.type) && p.html_url==='https://github.com/'+p.login) {
        add({title:p.login,url:p.html_url,kind:p.type==='Organization'?'组织':'公开主页'})
      }
    }
    if(page.items.length&&!list.length)throw Error('无法识别仓库或组织')
    if(page.incomplete_results===true||list.length<Math.min(page.items.length,limit))list.partial=true
  } else if(engine==='alex') {
    const page=json(data)
    if(!Array.isArray(page?.results))throw Error('无法识别文献')
    for(const p of page.results.slice(0,10)) if(/^https:\/\/openalex\.org\/W[1-9]\d{0,19}$/.test(p?.id)) {
      add({title:p.display_name,url:p.id,trustedWork:true,kind:'学术文献',snippet:[p.publication_year && p.publication_year+' 年',
        Number.isInteger(p.cited_by_count)?'被引 '+p.cited_by_count+' 次':'',p.doi].filter(Boolean).join(' · ')})
    }
    if(page.results.length&&!list.length)throw Error('无法识别文献')
    if(list.length<Math.min(page.results.length,10))list.partial=true
  } else {
    const {readIndex}=require('./public-markup.cjs')
    const entries=readIndex(data,engine,endpoints.duck,publicUrl)
    for(const entry of entries)add(entry)
    if(raw>0&&!list.length)throw Error('未能解析公开结果链接')
    if(list.length<raw)list.partial=true
  }
  return list
}

function service(input,kind) {
  if(!input?.enabled)return null
  const text=String(input.origin||'').trim()
  let url
  try { url=new URL(text) } catch {throw Error('请填写完整的服务地址。')}
  const loop=['localhost','127.0.0.1','[::1]'].includes(url.hostname) && ['http:','https:'].includes(url.protocol)
  if(text.length>720 || url.search || url.hash || url.username || url.password || !loop&&!publicUrl(text)) throw Error('服务地址必须是 HTTPS 或本机回环地址。')
  const token=String(input.token||'').trim()
  if(token.length>3000 || /\s/.test(token))throw Error('请核对服务令牌。')
  if(kind==='monica' && (!token || !/^[a-z0-9-]{1,100}$/i.test(input.vault||'')))throw Error('请核对 Monica 令牌和资料库 ID。')
  return {url:url.href.replace(/\/+$/,''),token,vault:input.vault,language:input.language==='zh'?'zh':'en'}
}
function configure(input) {
  const alex=String(input.alex||'').trim()
  if(alex.length>1024 || /\s/.test(alex))throw Error('请核对 OpenAlex 密钥。')
  return {alex,khoj:service(input.khoj,'khoj'),monica:service(input.monica,'monica'),presidio:service(input.presidio,'presidio')}
}
async function privateSearch(config,kind,word,signal,send=request) {
  const a=config[kind],isK=kind==='khoj'
  const url=new URL(a.url+(isK?'/api/search':'/api/v1/vaults/'+a.vault+'/contacts'))
  url.searchParams.set(isK?'q':'query',word)
  if(isK)url.searchParams.set('n','5')
  const reply=json(await send(url,{token:a.token,signal}))
  const entries=isK?reply:reply?.data
  if(!Array.isArray(entries)) throw Error('无法读取私人来源')
  return entries.slice(0,5).map(row=>{
    const c=row?.attributes||row||{}
    return {private:true,source:isK?'Khoj':'Monica',title:clean(isK?row?.additional?.heading:c.name || [c.first_name,c.last_name].join(' '),140),
      snippet:isK?clean(row?.entry,380):''}
  }).filter(row=>row.title||row.snippet)
}
async function redact(items,presidio,signal,send=request) {
  if(!presidio)return items
  const text=items.flatMap(item=>[item.title,item.snippet]).join('\x1f')
  try {
    const raw=await send(presidio.url+'/analyze',{method:'POST',token:presidio.token,signal,
      body:{text,language:presidio.language,score_threshold:0.4}})
    const output=maskSpans(text,json(raw)).split('\x1f')
    if(output.length!==items.length*2)throw Error()
    return items.map((i,n)=>({...i,title:output[n*2],snippet:output[n*2+1]}))
  } catch {throw Error('Presidio 脱敏未完成，已停止向 AI 发送。')}
}
const cooldowns=new Map()
function classify(err){
  const msg=err.message||''
  if(/限流|过多|额度|rate limit/i.test(msg))return '限流'
  if(/验证|跳转/.test(msg)&&!/结构变化/.test(msg))return '需要验证'
  if(/无法识别|格式|结构变化|解析|读取此页/.test(msg))return '解析异常'
  if(/超时/.test(msg))return '请求超时'
  return '连接失败'
}
async function search(query,templates,config,signal,onProgress,send=request,retry=null) {
  const rows=[],privateRows=[],status=[],attempts=[],queues=new Map(),started=new Date().toISOString()
  const origin=performance.now()
  let done=0,total=0
  function enqueue(task){
    const {word,engine}=task
    if(retry&&!retry.some(r=>r.engine===engine&&r.word===word))return
    const host=new URL(task.private?config[engine].url:endpoints[engine]).host
    if(!queues.has(host))queues.set(host,[])
    queues.get(host).push({...task,host})
    total++
  }
  for(const word of query.words){
    for(const engine of query.engines)enqueue({engine,word})
    for(const engine of ['khoj','monica'])if(config[engine]&&!retry)enqueue({word,engine,private:true})
  }
  if(!total)throw Error('请至少选择一个搜索来源。')
  const stopped=new Set()
  async function execute(task){
    const {engine,word,host}=task
    const source=names[engine]||(engine==='khoj'?'Khoj':'Monica')
    const detail={source,word,engine,ok:false,count:0,private:!!task.private}
    let previous
    for(let attempt=1;attempt<=2&&!signal.aborted;attempt++){
      const start=performance.now()
      let sent=false,received
      const log=(attempt,start,state,count=0)=>{
        if(task.private)return
        const end=performance.now()
        attempts.push({engine,word,attempt,sent,ok:detail.ok,offset:Math.round(start-origin),
          elapsed:Math.round((received??end)-start),local:Math.round(end-(received??end)),
          ...(previous?{wait:Math.round(start-previous)}:{}),status:state,count,when:new Date().toISOString()})
        previous=end
      }
      try{
        if(stopped.has(host))throw Error('服务需要验证，已暂停本轮')
        if(Date.now()<(cooldowns.get(host)||0))throw Error('服务限流，稍后再查')
        if(task.private){
          const result=await privateSearch(config,engine,word,signal,send)
          privateRows.push(...result)
          detail.count=result.length
        }else if(engine==='google'){
          const url=requestFor(engine,word,query).href
          const item=result({url,title:'在 Google 搜索「'+word+'」',snippet:'查看 Google 官方结果页，点选站点后可自行核对原文。',kind:'官方结果页'},engine,word,templates)
          if(item)rows.push(item)
          detail.browserOnly=true
        }else{
          const get=async repos=>{
            sent=true
            const text=await send(requestFor(engine,word,query,repos),{
            token:engine==='alex'?config.alex:'',signal,accept:['github','alex'].includes(engine)?'application/json':engine==='bing'?'application/rss+xml, application/xml':'text/html'
            })
            received=performance.now()
            return parsePage(text,engine,word,templates,repos)
          }
          const found=await get(engine==='github'&&query.task==='repository'?'repository':null)
          rows.push(...found)
          detail.count=found.length;detail.partial=!!found.partial
        }
        detail.ok=true;detail.retryable=false
        detail.message=detail.browserOnly?'打开官方结果页':(detail.partial?'部分返回 · ':'')+(detail.count?detail.count+' 条':'有效空结果')
        log(attempt,start,detail.message,detail.count)
        break
      }catch(e){
        if(signal.aborted)return
        const category=classify(e)
        if(category==='限流'&&send===request)cooldowns.set(host,e.until||cooldowns.get(host)||Date.now()+60000)
        if(category==='需要验证')stopped.add(host)
        detail.message=category+' · '+clean(e.message,70)
        log(attempt,start,detail.message)
        detail.retryable=sent&&!task.private&&/超时|无法访问服务|HTTP 5\d\d|连接中断/.test(e.message)
        if(!detail.retryable||attempt===2||performance.now()-start>=12000)break
        await new Promise(resolve=>setTimeout(resolve,send===request?800:10))
      }
    }
    status.push(detail)
    if(!signal.aborted)onProgress({done:++done,total,source,rows:combine(rows,query),status:[...status]})
  }
  const groups=[...queues.values()]
  async function worker(){
    while(groups.length&&!signal.aborted){
      const queue=groups.shift()
      for(const task of queue)if(!signal.aborted)await execute(task)
    }
  }
  await Promise.all(Array.from({length:Math.min(4,groups.length)},worker))
  if(signal.aborted)throw Error('已停止搜索。')
  return {rows:combine(rows,query),privateRows,status,attempts,started}
}
module.exports={requestFor,request,parsePage,search,configure,redact,json,privateSearch,classify,scholarResponse}
