'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {createCloud,gateway}=require('../../Service/cloud.cjs')
const {randomBytes,randomUUID,createHash}=require('node:crypto')
const {mkdtempSync,rmSync}=require('node:fs')
const {tmpdir}=require('node:os')
const path=require('node:path')
const hash=v=>createHash('sha256').update(v).digest('hex')
const t=()=>randomBytes(32).toString('hex')
function cfg(overrides={}){
  const claims={role:'anon',scope:'anonymous',is_anonymous:true,is_system_admin:false,project_id:'fixture',exp:Date.now()/1000+120,...overrides}
  return {origin:'https://fixture.api.tcloudbasegateway.com',publicKey:'test.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.unsigned'}
}
function runner(ctx){
  const folder=mkdtempSync(path.join(tmpdir(),'PuerCloudTests-'))
  const profile={id:randomUUID(),created:Date.now(),email:'example@example.test',proof:'verified'}
  const passwords='Unshared!'+randomBytes(12).toString('hex')+'9'
  const access=t(),challenge=t(),code=String(require('node:crypto').randomInt(100000,1000000)),verification=t()
  let accepting=true,offline=false,existing=false,verified=false
  const states=new Map(),calls=[],ses=new Map(),events=[],apps=[]
  const send=async (url,opt)=>{
    const route=new URL(url).pathname
    assert.equal(opt.redirect,'error')
    assert.equal(opt.cache,'no-store')
    assert.ok(opt.signal)
    const body=JSON.parse(opt.body)
    const reply=(v,status=200)=>new Response(JSON.stringify(v),{status})
    if(offline)throw new Error('not reachable')
    calls.push(route)
    if(route==='/v1/rdb/rest/rpc/puer_registration')return reply({accepting})
    if(route==='/auth/v1/verification'){
      assert.equal(body.email,profile.email);assert(!body.password)
      return reply({verification_id:challenge,expires_in:600,is_user:existing})
    }
    if(route==='/auth/v1/verification/verify'){
      if(body.verification_id!==challenge||body.verification_code!==code)return reply({error:'invalid_code'},400)
      verified=true;return reply({verification_token:verification})
    }
    if(route==='/auth/v1/signup'){
      assert.ok(verified&&body.verification_token===verification&&body.password===passwords)
      return reply({access_token:access,refresh_token:t()})
    }
    if(route==='/auth/v1/signin'){
      if(body.password!==passwords||body.username!==profile.email)return reply({error:'invalid_request'},400)
      return reply({access_token:access})
    }
    if(route==='/auth/v1/reset'){
      assert.equal(body.verification_token,verification)
      return reply({})
    }
    if(route==='/auth/v1/revoke')return reply({})
    if(route==='/v1/rdb/rest/rpc/puer_login'){
      assert.equal(opt.headers.authorization,'Bearer '+access)
      assert.deepEqual(Object.keys(body).sort(),['device_name','ticket_hash'])
      assert.match(body.ticket_hash,/^[a-f0-9]{64}$/)
      ses.set(body.ticket_hash,{device:body.device_name,id:randomUUID(),created:Date.now(),lastSeen:Date.now()})
      return reply({profile:{...profile,unsafe:access}})
    }
    if(route==='/v1/rdb/rest/rpc/puer_client'){
      const {op,payload,ticket}=body
      const current=ses.get(hash(ticket))
      if(!current)return reply({code:'DATABASE_P0001',message:'puer_expired'},400)
      if(op==='profile')return reply({profile})
      if(op==='devices')return reply({devices:[...ses.values()].map(x=>({...x,current:x===current}))})
      if(op==='logout'){ses.delete(hash(ticket));return reply({done:true})}
      if(op==='revoke'){for(const [k,v] of ses)if(v.id===payload.id)ses.delete(k);return reply({done:true})}
      if(op==='lookup-receipt'){events.push(payload);return reply({recorded:true})}
    }
    throw Error('Unexpected route')
  }
  const use=(device='Mac')=>{
    const app=createCloud({device,config:cfg(),directory:folder,send,vault:{
      read(){return states.get(device)},
      save(value){if(value)states.set(device,value);else states.delete(device)}
    }})
    apps.push(app)
    return async (action,parameters={},owner)=>{
      const reply=await app.call(action,parameters,owner)
      const value=JSON.stringify(reply)
      for(const item of [access,challenge,verification,passwords,...states.values()])assert(!value.includes(item))
      return reply
    }
  }
  ctx.after(async()=>{for(const a of apps)await a.close();rmSync(folder,{recursive:true,force:true})})
  return {use,states,calls,events,ses,profile,code,login:{email:profile.email,password:passwords},
    offline(v){offline=v},accept(v){accepting=v},existing(v){existing=v}}
}
test('A fresh email code is mandatory and the cloud identity is allowlisted',async ctx=>{
  const r=runner(ctx),mac=r.use()
  assert.equal((await mac('state')).value.profile,null)
  assert.equal((await mac('register',{...r.login,code:r.code})).ok,false)
  r.accept(false)
  assert.equal((await mac('registration-code',r.login)).ok,false)
  assert.equal(r.calls.length,1)
  r.accept(true)
  assert.deepEqual(await mac('registration-code',r.login),{ok:true,value:{sent:true}})
  assert.equal((await mac('local-code')).ok,false)
  assert.equal((await mac('register',{...r.login,code:'000000'})).ok,false)
  assert.equal((await mac('register',{...r.login,email:'another@example.test',code:r.code})).ok,false)
  const result=await mac('register',{...r.login,code:r.code})
  assert.deepEqual(result.value.profile,r.profile)
  assert(r.ses.has(hash(r.states.get('Mac'))))
})
test('Linux sessions retain the platform label and can be revoked without affecting Mac or Windows',async ctx=>{
  const r=runner(ctx),mac=r.use(),windows=r.use('Windows'),linux=r.use('Linux')
  assert.throws(()=>r.use('Linux x64'),/Unsupported platform/)
  for(const api of [mac,linux,windows])assert.ok((await api('login',r.login)).ok)
  const devices=(await linux('devices')).value.devices
  assert.deepEqual(devices.map(d=>d.device).sort(),['Linux','Mac','Windows'])
  const current=devices.find(d=>d.current)
  assert.equal(current.device,'Linux')
  await mac('revoke',{id:current.id})
  assert.equal((await linux('profile')).code,'expired')
  for(const api of [mac,windows])assert.ok((await api('profile')).ok)
})
test('Mac and Windows share a verified account, independent sessions, offline recovery, revoke and sign-out',async ctx=>{
  const r=runner(ctx),mac=r.use(),windows=r.use('Windows')
  assert.equal((await mac('login',{...r.login,password:'wrong'})).ok,false)
  assert.ok((await mac('login',r.login)).ok)
  assert.ok((await windows('login',r.login)).ok)
  const next=r.use()
  r.offline(true)
  assert.equal((await next('state')).code,'offline')
  assert(r.states.has('Mac'));r.offline(false)
  assert.deepEqual((await next('state')).value.profile,r.profile)
  const devices=(await next('devices')).value.devices
  assert.equal(devices.length,2)
  assert.equal(devices.find(x=>x.current).device,'Mac')
  await next('revoke',{id:devices.find(x=>!x.current).id})
  assert.equal((await windows('profile')).code,'expired')
  assert(!r.states.has('Windows'))
  assert.ok((await next('logout')).ok)
  assert.equal((await r.use()('state')).value.profile,null)
  assert.equal(r.ses.size,0)
})
test('Receipt allowlist rejects full numbers, IPs, hidden fields and cross-account writes without network traffic',async ctx=>{
  const r=runner(ctx),mac=r.use()
  await mac('login',r.login)
  const id=randomUUID(),phone={kind:'phone',masked:'+1 20••••23',id,outcome:'matched'}
  const n=r.calls.length
  for(const data of [{...phone,masked:'+12025550123'},{...phone,kind:'ipv4',masked:'192.0.2.1',outcome:'detected'},{...phone,context:'text'},{...phone,owner:randomUUID()}]){
    assert.equal((await mac('lookup-receipt',data)).ok,false)
  }
  assert.equal((await mac('lookup-receipt',phone,randomUUID())).ok,false)
  assert.equal(r.calls.length,n)
  assert.ok((await mac('lookup-receipt',phone,r.profile.id)).ok)
  assert.deepEqual(r.events,[phone])
  r.offline(true)
  assert.equal((await mac('lookup-receipt',phone)).ok,false)
  assert.ok((await mac('logout')).ok)
  assert(!r.states.has('Mac'))
})
test('Password recovery and registration challenges cannot be interchanged',async ctx=>{
  const r=runner(ctx),mac=r.use()
  const data={...r.login,code:r.code}
  await mac('reset-code',r.login)
  assert.equal((await mac('register',data)).ok,false)
  assert.ok((await mac('reset',data)).value.reset)
  assert.equal((await mac('reset',data)).ok,false)
  r.existing(true)
  await mac('registration-code',r.login)
  assert.equal((await mac('register',data)).ok,false)
  assert(!r.states.size)
})
test('Gateway rejects admin credentials, other projects, injected endpoints and privileged routes',async()=>{
  for(const config of [cfg({role:'service_role'}),cfg({is_system_admin:true}),cfg({scope:'admin'}),cfg({exp:1}),cfg({project_id:'another'}),{...cfg(),extra:1},{...cfg(),origin:'https://example.test'}])
    assert.throws(()=>gateway(config))
  await assert.rejects(gateway(cfg())('/auth/v1/signin?bad=1'))
})

test('Changed signup details invalidate the pending check without submitting a code',async ctx=>{
  const r=runner(ctx),desktop=r.use('Linux')
  assert.ok((await desktop('registration-code',r.login)).ok)
  const calls=r.calls.length
  const changed={...r.login,password:r.login.password+'X',code:r.code}
  assert.equal((await desktop('register',changed)).ok,false)
  assert.equal((await desktop('register',{...r.login,code:r.code})).ok,false)
  assert.equal(r.calls.length,calls)
  assert.equal(r.states.size,0)
  assert.ok((await desktop('registration-code',r.login)).ok)
  assert.ok((await desktop('discard-code')).ok)
  assert.equal((await desktop('register',{...r.login,code:r.code})).ok,false)
  assert.ok((await desktop('registration-code',r.login)).ok)
  assert.deepEqual((await desktop('register',{...r.login,code:r.code})).value.profile,r.profile)
})
