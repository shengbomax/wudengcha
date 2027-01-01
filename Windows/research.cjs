'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {randomUUID}=require('node:crypto')
const {core,desk,word,root}=require('./resources.cjs')

function openDesk(filename){
  let db
  const invoke=request=>{
    const {action,id,body,previous,archived}=request
    if(action==='uuid')return randomUUID()
    if(!db){
      if(action==='all'&&!fs.existsSync(filename))return []
      const {DatabaseSync}=require('node:sqlite')
      fs.mkdirSync(path.dirname(filename),{recursive:true,mode:0o700})
      const connection=new DatabaseSync(filename,{timeout:2000})
      connection.exec('PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,body TEXT NOT NULL,previous TEXT,archived INTEGER NOT NULL DEFAULT 0)')
      db=connection
    }
    if(action==='all')return db.prepare('SELECT id,body FROM projects WHERE archived=? ORDER BY rowid DESC').all(archived?1:0)
    if(action==='get'){
      const column=previous?'previous':'body'
      const data=db.prepare('SELECT '+column+' FROM projects WHERE id=?').get(id)
      if(!data?.[column])throw Error('未找到项目或上一版备份。')
      return data[column]
    }
    if(action==='archive')return db.prepare('UPDATE projects SET archived=? WHERE id=?').run(archived?1:0,id).changes===1
    if(action==='put'){
      if(Buffer.byteLength(body)>24000000)throw Error('项目过大，请拆分保存。')
      db.exec('BEGIN IMMEDIATE')
      try{
        const result=db.prepare('INSERT INTO projects(id,body) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET previous=projects.body,body=excluded.body WHERE projects.archived=0').run(id,body)
        if(result.changes!==1)throw Error('该项目已归档。')
        db.exec('COMMIT')
        return true
      }catch(e){db.exec('ROLLBACK');throw e}
    }
    throw Error('不支持的本机项目命令。')
  }
  const session=desk.create(core,invoke,word)
  const handle=(op,data)=>session.handle(op,data)
  const desktop=(action,data)=>handle('desktop',{action,data})
  return {handle,desktop,close(){db?.close();db=null}}
}

function zipWord(parts){
  const {zipSync,strToU8}=require('fflate')
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(parts).map(([name,s])=>[name,strToU8(s)]))))
}
const {cleanHTML}=require('./public-markup.cjs')
async function probe(item,signal,send=fetch){
  const {endpoint,type,etag,modified}=item
  if(!core.isSafeLink(endpoint)||endpoint!==core.cleanLink(endpoint)||
    type==='github'&&!/^https:\/\/api\.github\.com\/repos\/[a-z0-9-]+\/[a-z0-9_.-]+\/releases\?per_page=100$/i.test(endpoint))return {status:'unsafe'}
  const headers={'User-Agent':'Puer-'+(process.platform==='linux'?'Linux':'Windows')+'/0.6.6',Accept:type==='github'?'application/vnd.github+json':'text/html'}
  if(etag)headers['If-None-Match']=etag
  if(modified)headers['If-Modified-Since']=modified
  try{
    const deadline=AbortSignal.timeout(22000)
    const response=await send(endpoint,{method:'GET',headers,credentials:'omit',cache:'no-store',redirect:'manual',
      signal:signal?AbortSignal.any([deadline,signal]):deadline})
    const status=response.status
    if(status!==200){
      await response.body?.cancel()
      if(status===304)return {status:'notModified'}
      if(status>=300&&status<400)return {status:'redirect'}
      return {status:status===429?'limited':[401,403,202].includes(status)?'verify':'network'}
    }
    const chunks=[]
    let size=0
    for await(const chunk of response.body){
      size+=chunk.length
      if(size>4000000)return {status:'format'}
      chunks.push(chunk)
    }
    const contentType=response.headers.get('content-type')||''
    const result={status:'ok',etag:response.headers.get('etag')||'',modified:response.headers.get('last-modified')||''}
    try{
      const body=new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))
      if(type==='github'&&/json/i.test(contentType))return {...result,releases:JSON.parse(body)}
      if(type==='web'&&/^text\/html\b/i.test(contentType))return {...result,text:cleanHTML(body)}
      return {status:'format'}
    }catch(e){return {status:e.message==='verify'?'verify':'format'}}
  }catch(e){return {status:e.name==='TimeoutError'?'timeout':'network'}}
}
function checker(session,send=probe){
  let running=false
  const controller=new AbortController()
  async function tick(id=''){
    if(running){if(id)throw Error('正在检查其他订阅，请稍后重试。');return []}
    running=true
    const replies=new Map(),changes=[]
    try{
      const jobs=session.handle('due',{id})
      for(const job of jobs){
        if(controller.signal.aborted||!session.handle('pending',job))continue
        const cacheKey=JSON.stringify([job.endpoint,job.etag,job.modified])
        if(!replies.has(cacheKey))replies.set(cacheKey,await send(job,controller.signal))
        if(controller.signal.aborted)break
        changes.push(session.handle('checked',{...job,...replies.get(cacheKey)}))
      }
      return changes
    }finally{running=false}
  }
  return {tick,close(){controller.abort()}}
}
const captureScript=mode=>fs.readFileSync(path.join(root,'ResearchCapture.js'),'utf8')+'('+JSON.stringify(mode)+')'
module.exports={openDesk,probe,checker,zipWord,cleanHTML,captureScript}
