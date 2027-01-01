'use strict'
const path=require('node:path')
const fs=require('node:fs')
const {randomUUID}=require('node:crypto')
const {isIP}=require('node:net')
const guestActions=new Set(['start','search','preview','history','account','language','hide','cancel','openPage','bounds'])
const signIn='请登录后使用此功能。'
const restricted='访客只可使用关键词查询。查询电话或 IP 请先登录。'
function restrictedGuestQuery(raw,member=false) {
  if(typeof raw!=='string'||Buffer.byteLength(raw)>5020)return true
  let s=raw
  for(let i=0;i<3;i++){
    if(!/%[\da-f]{2}/i.test(s))break
    try{s=decodeURIComponent(s)}catch{return true}
  }
  s=s.normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu,'').replaceAll('。','.')
  if(/(?:file|tel|ftp|mailto):|%[\da-f]{2}/i.test(s)||!member&&/https?:/i.test(s))return true
  let digits=0
  for(const char of s){
    if(/\p{Nd}/u.test(char)){if(++digits>=7)return true}
    else if(!/[\s+().·•\-–—‐‑]/u.test(char))digits=0
  }
  if(/(?<!\p{Nd})(?:\p{Nd}{1,3}\s*\.\s*){3}\p{Nd}{1,3}(?!\p{Nd})/u.test(s))return true
  if(s.includes(':')&&s.split(/[^a-f\d:.]/i).some(part=>isIP(part)))return true
  const intent=s.toLowerCase().replace(/[\s_-]+/g,'')
  return /(?:ipify|ipwho\.is|whatismyip|whatsmyip|myip(?:v[46])?(?![a-z])|ip(?:v[46])?(?:address)?(?:lookup|checker|location|geolocation|tracker|finder)|(?:lookup|find|check|trace)(?:public)?ip(?:v[46])?(?![a-z])|(?:mobile|phone)(?:number)?(?:lookup|search|tracker)|(?:我的|本机|公网|出口|查询|查)ip(?:v[46])?(?![a-z])|ip(?:v[46])?(?:地址)?(?:归属|查询|定位)|(?:手机|电话)号(?:码)?(?:归属|查询)|(?:查询|查)(?:手机|电话)号)/.test(intent)
}
function permission(name,data,member,defaults){
  if(member){
    if(['search','plan','suggest'].includes(name)){
      const words=Array.isArray(data?.words)?data.words:[]
      const direct=typeof words[0]==='string'&&/^https:\/\//i.test(words[0].trim())&&!words.slice(1).some(Boolean)
      const personal=value=>typeof value==='string'&&restrictedGuestQuery(value,true)
      if((!direct&&(words.some(personal)||personal(words.join(' '))))||personal(data?.qualifier)||
        personal(data?.direction)||
        data?.clues?.phone||data?.clues?.phoneConsent)
          throw Error('查询本人电话或 IP，请打开「个人隐私查询」。')
    }
    return data
  }
  if(!guestActions.has(name))throw Error(signIn)
  if(name!=='search')return data
  const words=data?.words
  if(!Array.isArray(words)||words.length<1||words.length>3||words.some(x=>restrictedGuestQuery(x)||Buffer.byteLength(x)>320)||
    restrictedGuestQuery(words.join(' '))||data.direction||data.scope||data.qualifier||
    Object.values(data.clues||{}).some(Boolean))throw Error(restricted)
  // Build a fresh request. No AI, personal-service or hidden clue fields.
  return {words:words.slice(),engines:defaults.slice(),task:'general',clues:{}}
}
// A transport failure does not mean the member was revoked. Use object
// identity too: a stale reply must not end a new login to the same account.
function monitorSessions(current,send,revoke,update){
  let checking=false,stopped=false
  async function check(){
    const owner=current()
    if(!owner||checking||stopped)return
    try{
      checking=true
      const reply=await send('inbox',{},owner.id)
      if(stopped||current()!==owner)return
      if(reply.code==='expired')return revoke()
      if(reply.ok&&Number.isSafeInteger(reply.value?.unread))update(reply.value.unread)
    }catch{}finally{checking=false}
  }
  const timer=setInterval(check,60000)
  timer.unref()
  return {check,close(){stopped=true;clearInterval(timer)}}
}
function sessionStore(folder,secure,platform=process.platform){
  const slot=path.join(folder,'desktop.bin')
  const pending=path.join(folder,'signed-out')
  const init=()=>fs.mkdirSync(folder,{recursive:true,mode:0o700})
  const available=()=>secure.isEncryptionAvailable()&&(platform!=='linux'||['gnome_libsecret','kwallet','kwallet5','kwallet6','gnome-libsecret'].includes(secure.getSelectedStorageBackend?.()))
  const requireStorage=()=>{if(!available())throw Error('请先解锁系统凭据存储。')}
  // Never use Electron's basic_text fallback. On machines with no keyring,
  // keep a new login in this process only. Do not replace an existing vault.
  let ephemeral=null
  const forget=()=>{
    init()
    try{fs.writeFileSync(pending,'1',{flag:'wx',mode:0o600,flush:true})}
    catch(error){if(error.code!=='EEXIST')throw error}
    fs.rmSync(slot,{force:true})
    fs.rmSync(pending,{force:true})
  }
  function read(){
    if(ephemeral)return ephemeral
    if(fs.existsSync(pending)){forget();return null}
    let fd
    try{fd=fs.openSync(slot,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)|(fs.constants.O_NONBLOCK||0))}
    catch(error){if(error.code==='ENOENT')return null;throw error}
    try{
      requireStorage()
      const file=fs.fstatSync(fd),link=fs.lstatSync(slot)
      const invalid=()=>Error('登录状态无效，请退出后重试。')
      if(!file.isFile()||!link.isFile()||file.dev!==link.dev||file.ino!==link.ino||file.size>16384||file.size===0)throw invalid()
      const content=Buffer.alloc(file.size+1)
      const size=fs.readSync(fd,content,0,content.length,0)
      if(size!==file.size)throw invalid()
      const token=secure.decryptString(content.subarray(0,size))
      return /^[a-f0-9]{64}$/.test(token)?token:null
    }finally{fs.closeSync(fd)}
  }
  function save(token){
    if(!token){ephemeral=null;forget();return}
    if(!/^[a-f0-9]{64}$/.test(token))throw Error('无法安全保存登录状态。')
    if(platform==='linux'&&!available()&&!fs.existsSync(slot)){
      ephemeral=token
      return
    }
    requireStorage()
    ephemeral=null
    init()
    const temp=slot+'.'+randomUUID()+'.tmp'
    try{
      fs.writeFileSync(temp,secure.encryptString(token),{flag:'wx',mode:0o600,flush:true})
      fs.renameSync(temp,slot)
      fs.rmSync(pending,{force:true})
    }finally{fs.rmSync(temp,{force:true})}
  }
  return {read,save,get temporary(){return !!ephemeral}}
}
function localeStore(folder) {
  const file=path.join(folder,'interface-language')
  let code='zh'
  try{if(fs.readFileSync(file,'utf8')==='en')code='en'}catch{}
  return {
    get code(){return code},
    get arguments(){return ['--puer-language='+code]},
    set(next){
      if(!['zh','en'].includes(next))throw Error('无法切换语言。')
      fs.mkdirSync(folder,{recursive:true,mode:0o700})
      fs.writeFileSync(file,next,{mode:0o600})
      code=next
      return code
    }
  }
}
module.exports={monitorSessions,permission,restrictedGuestQuery,sessionStore,localeStore}
