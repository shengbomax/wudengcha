'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const {spawn}=require('node:child_process')
const {AntigravityClient,antigravityAnswer,settings,Connections,verification,portals}=require('../analysis.cjs')

const help='--input-format --output-format stream-json --disable-slash-commands --sandbox --print-timeout --settings'
const result=(response,status='SUCCESS')=>JSON.stringify({event:'result',result:{status,response}})
const success=result('PUER_OK')

// Run child processes with real pipes on both Windows and macOS. No installed
// CLI, AI credentials, user profile contents or network connection are used.
function fixture({supported=true,loggedIn=true,replyScript}={}){
  const invocations=[]
  const client=new AntigravityClient(()=>process.execPath,(exe,args,options)=>{
    assert.equal(exe,process.execPath)
    assert.ok(!options.shell && options.windowsHide)
    assert.ok(!options.env.GITHUB_TOKEN && !options.env.GEMINI_API_KEY && !options.env.GOOGLE_API_KEY)
    assert.deepEqual(fs.readdirSync(options.cwd),[])
    invocations.push({args,cwd:options.cwd})
    let script
    if(args[0]==='--help'){
      assert.equal(options.env.HOME,options.cwd)
      assert.equal(options.env.USERPROFILE,options.cwd)
      assert.equal(options.env.LOCALAPPDATA,options.cwd)
      script='console.error('+JSON.stringify(supported?help:'--input-format --output-format')+')'
    }else if(args[0]==='login'){
      assert.deepEqual(args,['login','--status'])
      assert.equal(options.stdio,'ignore')
      script="console.log('synthetic-account');process.exitCode="+(loggedIn?0:1)
    }else{
      assert.deepEqual(args.slice(0,-1),['--input-format','stream-json','--output-format','stream-json',
        '--disable-slash-commands','--sandbox','--print-timeout','120s','--settings'])
      assert.deepEqual(JSON.parse(args.at(-1)).permissions.deny,
        ['read_file(*)','write_file(*)','command(*)','mcp(*)','read_url(*)','execute_url(*)'])
      assert.deepEqual(options.stdio,['pipe','pipe','ignore'])
      script=replyScript||`
        const raw=require('node:fs').readFileSync(0,'utf8')
        const row=JSON.parse(raw)
        if(raw.split('\\n').length!==2||row.event!=='user'||typeof row.message?.content!=='string')process.exit(2)
        console.log(JSON.stringify({event:'assistant',message:'partial'}))
        console.log(JSON.stringify({event:'result',result:{status:'SUCCESS',response:row.message.content}}))
      `
    }
    return spawn(exe,['-e',script,'--',...args],options)
  })
  return {client,invocations}
}
test('Antigravity cannot be configured with a renderer path or carry Gemini API keys',()=>{
  assert.equal(portals.antigravity,'https://antigravity.google/docs/cli/')
  assert.deepEqual(settings({brand:'antigravity',key:'fixture',model:'demo',exe:'fixture.cmd'}),
    {brand:'antigravity',label:'Gemini · Antigravity CLI'})
  assert.match(settings({brand:'gemini',key:'fixture',model:'demo'}).url,/^https:\/\/generativelanguage\.googleapis\.com\//)
})
test('Antigravity rejects missing and incompatible tools and signed-out profiles before sending any content',async()=>{
  const absent=new AntigravityClient(()=>null)
  assert.deepEqual(await absent.status(),{installed:false,compatible:false,loggedIn:false})
  await assert.rejects(absent.generate('synthetic'),/未找到/)
  const old=fixture({supported:false})
  await assert.rejects(old.client.generate('synthetic'),/受限/)
  assert.equal(old.invocations.length,1)
  const out=fixture({loggedIn:false})
  await assert.rejects(out.client.generate('synthetic'),/agy login/)
  assert.equal(out.invocations.length,2)
})
test('Antigravity uses one UTF-8 stdin event and a fresh working directory for every child',async()=>{
  const {client,invocations}=fixture()
  const prompt='中文报告「测试」🌐\n"& %PATH% | \r\n/command'
  assert.equal(await client.generate(prompt),prompt)
  assert.equal(new Set(invocations.map(r=>r.cwd)).size,3)
  assert.equal(invocations.length,3)
  for(const {args,cwd} of invocations){
    assert.doesNotMatch(args.join(' '),/中文报告|%PATH%/)
    assert.ok(!fs.existsSync(cwd))
  }
})
test('Antigravity requires one complete successful response, ignores progress and refuses malformed streams',()=>{
  assert.equal(antigravityAnswer('{"event":"progress"}\r\n'+success+'\r\n'),'PUER_OK')
  for(const output of ['',success+'\n'+success,'{"event":"progress"}','invalid',result('failed','FAILED'),
    result('   '),result('x'.repeat(48001)),success+'\n{}',result(null)])assert.throws(()=>antigravityAnswer(output),/完整单次/)
})
test('Antigravity cancellation, nonzero exit and excessive output are handled without returning partial text',async()=>{
  const aborted=new AbortController()
  aborted.abort()
  const cancelled=fixture()
  await assert.rejects(cancelled.client.generate('synthetic',aborted.signal),/停止/)
  assert.equal(cancelled.invocations.length,0)
  await assert.rejects(fixture({replyScript:"console.log('private-diagnostic');process.exitCode=4"}).client.generate('synthetic'),
    error=>/无法调用/.test(error.message)&&!error.message.includes('private-diagnostic'))
  await assert.rejects(fixture({replyScript:"process.stdout.write('x'.repeat(1000001))"}).client.generate('synthetic'),/过长/)
})
test('Antigravity and Gemini API coexist, automatic analysis stays opt-in and private rows are not sent',async()=>{
  const replies=[]
  const cloud=new Connections(async(config,prompt)=>{
    if(prompt===verification)return 'PUER_OK'
    replies.push({config,prompt})
    return '公园开放 [1]'
  })
  await cloud.verify({brand:'gemini',model:'demo',key:'fixture'})
  const {id}=await cloud.verify({brand:'antigravity'})
  assert.equal(cloud.list().length,2)
  assert.ok(cloud.list().every(row=>!row.automatic))
  const rows=[{title:'公开',snippet:'公园开放',url:'https://example.org/',engines:['bing']},
    {private:true,title:'private-note',url:'https://example.org/private'}]
  await assert.rejects(cloud.report(id,rows,{},undefined,true),/未授权/)
  const report=await cloud.report(id,rows,{})
  assert.equal(report.provider,'Gemini · Antigravity CLI')
  assert.equal(report.warning,'')
  assert.equal(replies.length,1)
  assert.doesNotMatch(JSON.stringify(replies),/private-note|fixture|example\.org/)
})
test('A changed tool location cannot receive the pending request',async()=>{
  let calls=0,started=0
  const client=new AntigravityClient(()=>++calls===1?process.execPath:null,()=>{started++})
  await assert.rejects(client.generate('synthetic'),/安装位置/)
  await assert.rejects(client.run(process.execPath,'unknown'),/安装位置/)
  assert.equal(started,0)
})
