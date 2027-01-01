'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {scan,phoneMatcher,fileSession}=require('../Resources/ResearchPrivacy.js')
const codes=require('../Resources/CallingCodes.json')
const tel={consent:true,code:codes.US,phone:'+1 (202) 555-0142'}
const synthetic={...tel,username:'@ghost_example',email:'ghost+test@example.org',ip:'192.0.2.10'}

test('consent is explicit and checked before reading private fields or project data',()=>{
  for(const consent of [false,undefined,'true',1,null]){
    const input={consent,get phone(){throw Error('unexpectedly read input')}}
    assert.throws(()=>scan(input,{get sources(){throw Error('unexpectedly read project')}}),/协议/)
    assert.throws(()=>phoneMatcher(input),/协议/)
  }
})

test('country codes, international prefixes, punctuation and full-width digits are compared locally',()=>{
  for(const phone of ['2025550142','+12025550142','001 202 555 0142']){
    const matches=phoneMatcher({...tel,phone})
    for(const text of ['(202) 555-0142','＋１（２０２）５５５－０１４２','001 202 555 0142','tel:+1-202-555-0142','202.555.0142']){
      assert.equal(matches(text),true,text)
    }
    for(const text of ['+44 202 555 0142','20255501420','32025550142','+2025550142','202 555 01\n42']){
      assert.equal(matches(text),false,text)
    }
  }
  assert.equal(phoneMatcher({...tel,phone:'920210'})('192.0.2.10'),false)
})

test('space-separated IPs and repeated phone fields keep their own spans without matching longer numbers',async()=>{
  const ip=synthetic.ip
  for(const phone of ['2025550142','(202) 555-0142','+1 202-555-0142','001 202 555 0142','２０２５５５０１４２']){
    for(const gap of [' ','\t','　','   ']){
      for(const paste of [phone+gap+ip,ip+gap+phone,phone+gap+phone+gap+ip]){
        const out=scan({...tel,ip,paste})
        assert.deepEqual(out.results.map(row=>row.count),[1,1],paste)
        assert.deepEqual(out.priority.locations,[{label:'粘贴文本 · 第 1 行',keys:['phone','ip']}],paste)
      }
    }
  }
  const session=fileSession(()=>true)
  await session.select([new File(['2025550142 2025550142\n192.0.2.10 2025550142\n202 555 0142 192.0.2.10'],'test.txt')])
  const out=session.scan({...tel,ip})
  assert.deepEqual(out.results.map(row=>row.count),[3,2])
  assert.equal(out.priority.count,2)
  for(const invalid of ['20255501422025550142','2025550142-2025550142','2025550142 0','+44 2025550142','2025550142 20255501420','2025550142 20255501422025550142']){
    assert.equal(phoneMatcher(tel)(invalid),false,invalid)
  }
  assert.equal(phoneMatcher({...tel,phone:'920210'})('192.0.2.10 192.0.2.10'),false)
})

test('rejects missing, malformed and overly large inputs without echoing them',()=>{
  assert.throws(()=>scan({consent:true,paste:'text'}),/至少/)
  assert.throws(()=>scan({...tel,useProject:true}),/粘贴/)
  assert.throws(()=>scan({...tel,paste:'a'.repeat(50001)}),/50,000/)
  for(const bad of [{phone:'abc12345'},{code:codes.GB},{phone:'121'},{email:'wrong@example'},{email:'one..two@example.org'},{email:'t@example..org'},{email:'t@'+('a'.repeat(64))+'.org'},
       {username:'@'},{username:'*'}, {username:'a,b'},{ip:'192.0.2.300'},{ip:'192.0.02.10'}]){
    assert.throws(()=>scan({...tel,paste:'text',...bad}),err=>!err.message.includes(Object.values(bad)[0]))
  }
})

test('counts exact matches per line and never returns the personal values or surrounding text',()=>{
  const paste=[
    'xghost+test@example.org 20255501420 ghost_example2 192.0.2.100',
    '202-555-0142, +1 202-555-0142',
    'GHOST+TEST@EXAMPLE.ORG.',
    'suppressed-context @Ghost_Example',
    '192.0.2.10:443',
    'ghost_example@example.org',
    'a@ghost_example.org',
    'ghost+test@example.org.net 1.192.0.2.10'
  ].join('\r\n')
  const result=scan({...synthetic,paste})
  assert.deepEqual(result.results.map(i=>i.count),[1,1,1,1])
  assert.deepEqual(result.results.map(i=>i.locations[0]),[2,3,4,5].map(i=>'粘贴文本 · 第 '+i+' 行'))
  assert.doesNotMatch(JSON.stringify(result),/202|555|0142|ghost|example|192\.0\.2|suppressed-context/i)
})

test('project inspection is optional and read-only with source order and quote references',()=>{
  const project={
    sources:[{id:'S1',url:'https://example.org/ghost_example',title:'202-555-0142',snippet:'192.0.2.10',note:synthetic.email},
      {id:'S8',url:'https://example.org/secret',title:'Profile',snippet:'@ghost_example'}],
    quotes:[{id:'E9',source:'S8',exact:synthetic.email},{id:'E10',source:'S7',exact:synthetic.email}]
  }
  const original=structuredClone(project)
  const found=scan({...synthetic,useProject:true},project)
  assert.deepEqual(found.results.map(i=>i.locations),[
    ['资料第 1 条 · 标题'],['资料第 2 条 · 选段 E9'],['资料第 1 条 · 网址','资料第 2 条 · 摘要'],['资料第 1 条 · 摘要']
  ])
  assert.deepEqual(project,original)
  assert.equal(found.pasted,false)
  assert.equal(found.sources,2)
  assert.doesNotMatch(JSON.stringify(found),/202|555|0142|ghost|example|192\.0\.2|secret/i)
  const skipped=scan({...synthetic,paste:'unrelated'},project)
  assert.equal(skipped.sources,0)
  assert.ok(skipped.results.every(i=>!i.count))
})

test('caps the evidence list while retaining complete counts',()=>{
  const result=scan({...tel,paste:'202-555-0142\n'.repeat(3000)})
  assert.equal(result.results[0].locations.length,50)
  assert.equal(result.results[0].count,3000)
})

test('privacy module has no networking, storage, bridge, analytics or clipboard integration',()=>{
  const fs=require('node:fs')
  const code=fs.readFileSync(require.resolve('../Resources/ResearchPrivacy.js'),'utf8')
  assert.doesNotMatch(code,/\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|localStorage|sessionStorage|indexedDB|console|navigator|document\.cookie|studio|webkit|postMessage|call|require)\b/)
})

const localFile=(body,name='not-for-display.csv')=>new File([body],name,{type:'text/plain'})

test('CSV stays inert, quoted newlines count separately, and results omit filenames and third-party fields',async()=>{
  const session=fileSession(()=>true)
  const csv='\ufeffname,contact\r\n"@ghost_example\r\n2025550142",third@example.org\r\n\n'+
    '=FORMULA(),ghost+test@example.org,192.0.2.10,hidden-neighbor\r@ghost_example'
  assert.equal(await session.select([localFile(csv)]),true)
  const found=session.scan({...synthetic,paste:'2025550142,@ghost_example',useProject:true},{
    sources:[{id:'S1',title:'@ghost_example',snippet:'192.0.2.10'}]
  })
  assert.deepEqual(found.results.map(r=>r.count),[2,1,4,2])
  assert.deepEqual(found.results[0].locations,['本机文件 · 第 3 行','粘贴文本 · 第 1 行'])
  assert.deepEqual(found.priority,{count:2,locations:[
    {label:'本机文件 · 第 5 行',keys:['email','ip']},
    {label:'粘贴文本 · 第 1 行',keys:['phone','username']}
  ]})
  assert.doesNotMatch(JSON.stringify(found),/not-for-display|FORMULA|third|hidden-neighbor|ghost|example|202555|192\.0\.2/i)
  session.clear()
  assert.equal(session.loaded,false)
  assert.throws(()=>session.scan(synthetic),/选择文件/)
})

test('co-occurrence is scoped to a physical line, never different records or overlapping tokens',()=>{
  const apart=scan({...synthetic,paste:'2025550142\n192.0.2.10\r\nghost+test@example.org\r\n@ghost_example'})
  assert.equal(apart.priority.count,0)
  const together=scan({...synthetic,paste:'2025550142,2025550142,192.0.2.10,ghost+test@example.org,@ghost_example'})
  assert.deepEqual(together.priority.locations[0].keys,['phone','email','username','ip'])
  const repeated=scan({...tel,username:'2025550142',paste:'2025550142, 2025550142'})
  assert.equal(repeated.priority.count,0)
  const multi=scan({...synthetic,useProject:true},{sources:[{id:'S1',title:'2025550142\n192.0.2.10'}]})
  assert.equal(multi.priority.count,0)
})

test('file consent, mandatory identifiers, one-file limit, extension, byte ceiling and UTF-8 validation',async()=>{
  let yes=false
  const session=fileSession(()=>yes)
  await assert.rejects(session.select({get length(){throw Error('touched before consent')}}),/协议/)
  yes=true
  await assert.rejects(session.select([localFile('a'),localFile('b')]),/一个/)
  await assert.rejects(session.select([localFile('abc','example.csv.exe')]),/TXT/)
  await assert.rejects(session.select([localFile('')]),/非空/)
  await assert.rejects(session.select([localFile('界'.repeat(333334))]),/1 MB/)
  await assert.rejects(session.select([localFile(new Uint8Array([0xc3,0x28]))]),/UTF-8/)
  await assert.rejects(session.select([localFile('a\x00b')]),/UTF-8/)
  await assert.rejects(session.select([localFile('\uFEFF  \n')]),/非空/)
  assert.equal(await session.select([localFile('A'.repeat(1000000),'FIXTURE.TXT')]),true)
  assert.throws(()=>session.scan({consent:true}),/至少/)
  assert.throws(()=>session.scan({...tel,consent:false}),/协议/)
  yes=false
  assert.throws(()=>session.scan(tel),/协议/)
  session.clear()
  yes=true
  assert.throws(()=>session.scan(tel),/选择文件/)
})

test('revoke, replace and invalid selections discard previous files and stale asynchronous completions',async()=>{
  let yes=true
  const session=fileSession(()=>yes)
  function deferred(){
    let resolve,reject
    const promise=new Promise((ok,fail)=>{resolve=ok;reject=fail})
    const item={size:10,name:'confidential.csv',slice(){return {arrayBuffer:()=>promise}}}
    return {item,resolve:()=>resolve(new TextEncoder().encode('2025550142').buffer),reject:()=>reject(Error('private-path'))}
  }
  for(const action of ['revoke','replace','replace-with-error']){
    const pending=deferred()
    const old=session.select([pending.item])
    assert.equal(session.busy,true)
    assert.throws(()=>session.scan(synthetic),/等文件/)
    if(action==='revoke'){
      yes=false
      session.clear()
      yes=true
      pending.resolve()
    }else if(action==='replace'){
      await session.select([localFile('192.0.2.10')])
      pending.resolve()
    }else{
      await assert.rejects(session.select([localFile('oops','bad.pdf')]),/TXT/)
      pending.reject()
    }
    assert.equal(await old,false)
    assert.equal(session.busy,false)
    assert.equal(session.loaded,action==='replace')
    if(session.loaded)assert.deepEqual(session.scan(synthetic).results.map(i=>i.count),[0,0,0,1])
  }
})

test('file location lists stay bounded while all repeated lines count',async()=>{
  const session=fileSession(()=>true)
  await session.select([localFile('2025550142,192.0.2.10\n'.repeat(3000))])
  const found=session.scan(synthetic)
  assert.equal(found.priority.count,3000)
  assert.equal(found.priority.locations.length,50)
  assert.equal(found.results[0].locations.length,50)
  assert.equal(found.results[0].count,3000)
})
