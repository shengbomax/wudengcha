'use strict'
// Privileged desktop adapter. The UI receives an allowlisted profile and
// masked records only. Credentials are never included in a renderer reply.
const {randomBytes,randomUUID,scrypt,timingSafeEqual}=require('node:crypto')
const derive=require('node:util').promisify(scrypt)
// Short-lived signup binding only. Login, cloud authentication and session tokens are unchanged.
async function signupProof(value,salt=randomBytes(16)) {
  const hash=await derive(value,salt,32,{N:131072,r:8,p:1,maxmem:160*1024*1024})
  return {salt,hash}
}
const {digest,Problem,requireThat,fields,openDatabase}=require('./base.cjs')
const {validMask}=require('./receipts.cjs')
const {deviceReleases}=require('./device.cjs')
const {createWatch}=require('./watch.cjs')
const isID=s=>typeof s==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(s)
const watches=new Set(['inbox','subscribe','mark-read','pause','resume','cancel','clear-watches','check','demo','evidence'])
const offline='云端账号服务暂不可用，请检查网络后重试。'
const expired=()=>new Problem(401,'登录已失效，请重新登录。','expired')
function address(value){
  const email=typeof value==='string'&&value.length<=254?value.trim():''
  const parts=email.split('@')
  const labels=parts.length===2?parts[1].split('.'):[]
  requireThat(!!parts[0]&&!/[\s\x00-\x1f]/.test(email)&&labels.length>1&&labels.every(Boolean),'请输入完整的邮箱地址。')
  return email.toLowerCase()
}
function password(value,creating=false){
  requireThat(typeof value==='string'&&value.length>0&&value.length<=256&&!value.includes('\0'),'请输入密码。')
  const normalized=value.normalize('NFC')
  if(creating)requireThat(/^[!-~]{15,64}$/.test(normalized)&&/[a-z]/.test(normalized)&&/[A-Z]/.test(normalized)&&/[0-9]/.test(normalized)&&/[^A-Za-z0-9]/.test(normalized),'请用 15 至 64 位大小写英文字母、数字和符号组合，不含空格。')
  return normalized
}
function validSession(v) {
  return typeof v==='string'&&v.length>8&&v.length<8192&&!/[\s\x00-\x1f]/.test(v)
}
function responseError(status,body,route) {
  const code=String(body?.error||body?.error_code||body?.code||'')
  const reason=String(body?.message||'')
  if(reason==='puer_registration_closed'||code==='signup_disabled')return new Problem(403,'暂未开放新注册。已有账号可直接登录。')
  if(reason==='puer_protected')return new Problem(403,'此账号受保护，无法执行该操作。')
  if(reason==='puer_expired')return expired()
  if(reason==='puer_invalid'||reason==='puer_changed')return new Problem(400,'记录已变化或输入无效，请刷新后重试。')
  if(status===429||reason==='puer_limited'||/rate_limit|too_many/.test(code))
    return new Problem(429,'请求过于频繁，请稍后再试。')
  if(code==='captcha_required')return new Problem(429,'需要进行安全验证，请稍后再试。')
  if(route.endsWith('/verification')&&status<500)return new Problem(400,'邮件暂时无法发送，请检查邮箱或稍后重试。')
  if(status>=500)return new Problem(503,offline,'offline')
  if(route.endsWith('/signin')||route.endsWith('/sudo'))return new Problem(401,'邮箱或密码不正确，或邮箱尚未验证。','invalid')
  if(reason==='puer_forbidden')return expired()
  if(route.endsWith('/verify'))return new Problem(400,'验证码错误或已过期，请检查邮箱或重新获取。')
  if(route.endsWith('/signup'))return new Problem(400,'无法完成注册。请检查邮箱、密码或尝试登录。')
  if(route.endsWith('/password')||route.endsWith('/reset'))return new Problem(400,'密码未更新，请使用不同的新密码后重试。')
  if(status===401||code==='bad_jwt'||code==='session_not_found')return expired()
  return new Problem(503,offline,'offline')
}

// Gateway and public app id come from the signed distribution. Never accept
// them from a webview, CLI switch, stored project, redirect or user input.
function gateway(config,send=fetch){
  const {origin,publicKey}=config
  const invalid=()=>{throw Error('Invalid public deployment')}
  if(!/^https:\/\/[a-z0-9-]{4,80}\.api\.tcloudbasegateway\.com$/.test(origin)||
    !validSession(publicKey)||publicKey.split('.').length!==3||Object.keys(config).sort().join(',')!=='origin,publicKey')invalid()
  let claims
  try{claims=JSON.parse(Buffer.from(publicKey.split('.')[1],'base64url').toString())}catch{invalid()}
  const project=new URL(origin).hostname.split('.')[0]
  if(claims.role!=='anon'||claims.scope!=='anonymous'||claims.is_anonymous!==true||
      claims.is_system_admin!==false||claims.project_id!==project||!(claims.exp>Date.now()/1000))invalid()
  const transportID=randomUUID()
  return async (route,data,token,method='POST')=>{
    if(project==='fixture' && send===fetch)throw Error('离线账号示例不连接服务器，请使用访客模式。')
    if(!/^\/(?:auth\/v1\/[a-z/]+|v1\/rdb\/rest\/rpc\/puer_[a-z]+)$/.test(route))invalid()
    const headers={'content-type':'application/json','accept':'application/json','x-device-id':transportID,
      'x-request-id':randomUUID()}
    if(route.startsWith('/v1/rdb/')){
      headers.apikey=publicKey
      headers.authorization='Bearer '+(token||publicKey)
    }else if(token)headers.authorization='Bearer '+token
    const res=await send(origin+route,{method,body:data===undefined?undefined:JSON.stringify(data),headers,
      signal:AbortSignal.timeout(8600),redirect:'error',cache:'no-store',credentials:'omit'})
    if(res.status===204)return {}
    const chunks=[]
    let bytes=0
    for await(const part of res.body||[]){
      bytes+=part.length
      if(bytes>256000)throw new Error('Size')
      chunks.push(part)
    }
    if(res.ok&&!bytes)return {}
    let body
    try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{throw new Problem(503,offline,'offline')}
    if(!res.ok||body?.error)throw responseError(res.status,body,route)
    if(!body||typeof body!=='object'||Array.isArray(body))throw Error('Bad response')
    return body
  }
}
function createCloud({config,device,directory,vault,send,now=Date.now,source}){
  const request=gateway(config,send)
  if(!['Mac','Windows','Linux'].includes(device))throw Error('Unsupported platform')
  const rpc=(op,payload={},session=ticket,token)=>request('/v1/rdb/rest/rpc/puer_client',{op,payload,ticket:session},token)
  const auth=(op,data,token,method)=>request('/auth/v1/'+op,data,token,method)
  const signin=(email,password)=>auth('signin',{username:email,password})
  const release=token=>auth('revoke',{token}).catch(()=>{})
  let profile,ticket,challenge,loaded=false,db,watch,local,ticking,checked=0
  let queue=Promise.resolve(),closed=false
  function clearChallenge(){
    challenge?.binding?.hash.fill(0)
    challenge=null
  }
  const wipe=()=>{
    ticket=undefined;profile=undefined;checked=0;clearChallenge()
  }
  async function detach(){
    wipe();loaded=true
    await vault.save(null)
  }
  function validate(data){
    const p=data?.profile
    requireThat(isID(p?.id)&&p.proof==='verified'&&p.email&&Number.isSafeInteger(p.created),'账号身份无法确认。')
    if(profile&&p.id!==profile.id)throw expired()
    return {id:p.id,email:address(p.email),created:p.created,proof:'verified'}
  }
  async function accept(response){
    const token=response.access_token
    if(!validSession(token))throw expired()
    const fresh=randomBytes(32).toString('hex')
    let result
    try {
      result=validate(await request('/v1/rdb/rest/rpc/puer_login',{device_name:device,ticket_hash:digest(fresh)},token))
    }finally{await release(token)}
    try {await vault.save(fresh)}catch{
      await rpc('logout',{},fresh).catch(()=>{})
      throw new Problem(503,'无法安全保存登录状态，请检查系统凭据存储。')
    }
    profile=result;ticket=fresh;clearChallenge();checked=now()
    return {profile}
  }
  async function load(){
    if(!loaded){
      const item=await vault.read()
      if(typeof item==='string'&&/^[0-9a-f]{64}$/.test(item))ticket=item
      loaded=true
    }
    if(!ticket)return false
    if(!profile)await confirm()
    return true
  }
  async function confirm(){
    profile=validate(await rpc('profile'))
    checked=now()
    return {profile}
  }
  function localWatches(){
    if(!db){
      db=openDatabase(directory)
      local=deviceReleases(directory)
      watch=createWatch({db,now,source})
    }
    // Nothing from the credential store or registration email is needed for
    // the local release reader. The per-user FK only stores a random UUID.
    db.prepare("INSERT OR IGNORE INTO users(id,email,password,created,email_proof) VALUES(?,?,'',?,'verified')").run(profile.id,profile.id,profile.created)
  }
  async function watchAction(op,data){
    if(now()-checked>45000)await confirm()
    localWatches()
    const id=profile.id
    if(op==='inbox'&&!ticking)ticking=watch.tick(id).catch(()=>{}).finally(()=>{ticking=null})
    const value=await watch.call(op,data,id)
    if(op==='subscribe'&&Array.isArray(value.initial))local.save(id,value.changed,data.repo,value.initial)
    if(op==='evidence'&&value.original===null)value.original=local.read(id,data.id,value.repo)
    if(op==='cancel')local.remove(id,data.id)
    if(op==='clear-watches')local.remove(id)
    delete value.initial
    return value
  }
  async function handle(action,data,expectedOwner) {
    if(closed)throw new Problem(503,offline,'offline')
    if(action==='logout'){
      if(expectedOwner&&profile&&profile.id!==expectedOwner)throw expired()
      const discard=loaded?ticket:await vault.read()
      await detach()
      if(discard)await rpc('logout',{},discard).catch(()=>{})
      return {loggedOut:true}
    }
    if(action==='local-code'||action==='recovery')throw new Problem(400,'不支持的账号操作。')
    if(action==='discard-code'){clearChallenge();return {}}
    const present=await load()
    if(expectedOwner&&profile?.id!==expectedOwner)throw expired()
    if(action==='state')return {mode:'cloud',profile:profile||null}
    if(!present){
      if(!['registration-code','register','reset-code','reset','login'].includes(action))throw expired()
      const email=address(data.email)
      if(action==='login')return accept(await signin(email,password(data.password)))
      if(action==='registration-code'||action==='reset-code'){
        const signup=action==='registration-code'
        const userPassword=signup?password(data.password,true):null
        clearChallenge()
        if(signup&&!(await request('/v1/rdb/rest/rpc/puer_registration',{})).accepting)
          throw new Problem(403,'暂未开放新注册。已有账号可直接登录。')
        const response=await auth('verification',{email,target:signup?'ANY':'USER',usage:signup?'email':'recovery'})
        if(!validSession(response.verification_id))throw new Problem(503,offline,'offline')
        challenge={email,kind:signup?'register':'reset',until:now()+Math.min(600,Math.max(1,Number(response.expires_in)||600))*1000,
          id:response.verification_id,exists:response.is_user===true,binding:signup?await signupProof(userPassword):null}
        return {sent:true}
      }
      if(challenge&&now()>=challenge.until)clearChallenge()
      requireThat(challenge&&challenge.kind===action&&challenge.email===email,
        '请先获取当前邮箱的验证码。')
      requireThat(typeof data.code==='string'&&/^\d{6}$/.test(data.code),'请填写邮箱中的 6 位验证码。')
      const next=password(data.password,true)
      if(action==='register'){
        const {salt,hash}=challenge.binding
        const proof=await signupProof(next,salt)
        const matches=timingSafeEqual(hash,proof.hash)
        proof.hash.fill(0)
        if(!matches)clearChallenge()
        requireThat(matches,'密码已更改，请重新获取验证码。')
      }
      const verified=await auth('verification/verify',{verification_id:challenge.id,verification_code:data.code})
      if(!validSession(verified.verification_token))throw new Problem(400,'验证码错误或已过期，请检查邮箱或重新获取。')
      const verification_token=verified.verification_token
      const exists=challenge.exists
      clearChallenge()
      if(action==='register'){
        if(exists)throw new Problem(409,'此邮箱已注册，请直接登录或重设密码。')
        return accept(await auth('signup',{email,password:next,verification_token,verification_code:data.code}))
      }
      await auth('reset',{email,new_password:next,verification_token})
      return {reset:true}
    }
    if(action==='profile')return confirm()
    if(watches.has(action))return watchAction(action,data)
    if(action==='devices'){
      const result=await rpc('devices')
      requireThat(Array.isArray(result.devices),'无法读取设备清单。')
      return {devices:result.devices.filter(d=>isID(d.id)).map(({id,device,created,lastSeen,current})=>({
        id,device:['Mac','Windows','Linux'].includes(device)?device:'桌面客户端',created:Number(created),lastSeen:Number(lastSeen),current:!!current
      }))}
    }
    if(action==='revoke'){
      requireThat(isID(data.id),'无效设备。')
      await rpc('revoke',{id:data.id})
      return {done:true}
    }
    if(action==='lookup-receipt'){
      fields(data,['id','kind','masked','outcome'])
      const {id,kind,masked,outcome}=data
      requireThat(isID(id)&&validMask(kind,masked)&&(kind==='phone'?outcome==='matched':['analysed','detected'].includes(outcome)),
        '未能保存云端查询备案，请重试。')
      const result=await rpc(action,{id,kind,masked,outcome})
      requireThat(result.recorded===true,'未能保存云端查询备案，请重试。')
      return {recorded:true}
    }
    if(action==='change-password'||action==='close-account'){
      const next=action==='change-password'?password(data.password,true):null
      if(!next)requireThat(data.confirmed===true,'请确认注销。')
      const owner=profile.id
      const signed=await signin(profile.email,password(data.current))
      const fresh=signed.access_token
      if(!validSession(fresh))throw expired()
      try{
        if(action==='close-account'){
          requireThat((await rpc(action,{confirmed:true},ticket,fresh)).closed===true,'无法注销，请稍后重试。')
          await detach()
          if(db){db.prepare('DELETE FROM users WHERE id=?').run(owner);local.remove(owner)}
          return {closed:true}
        }
        const {sudo_token}=await auth('user/sudo',{password:password(data.current)},fresh)
        if(!validSession(sudo_token))throw expired()
        await auth('user/password',{new_password:next,sudo_token},fresh,'PATCH')
      }finally{await release(fresh)}
      const email=profile.email
      await detach()
      try{
        await accept(await signin(email,next))
        await rpc('others')
      }catch{throw expired()}
      return {changed:true}
    }
    throw new Problem(400,'不支持的账号操作。')
  }
  function call(action,data={},expectedOwner=''){
    const task=queue.then(async()=>{
      try{return {ok:true,value:await handle(action,data,expectedOwner)}}
      catch(err){
        if(err instanceof Problem&&err.code==='expired'&&(!expectedOwner||!profile||expectedOwner===profile.id))
          await detach().catch(()=>{})
        return err instanceof Problem?{ok:false,code:err.code,error:err.message}:{ok:false,error:offline,code:'offline'}
      }
    })
    queue=task.catch(()=>{})
    return task
  }
  return {call,async close(){
    closed=true;await queue;watch?.close();await ticking;local?.close();db?.close();wipe()
  }}
}
module.exports={createCloud,gateway}
