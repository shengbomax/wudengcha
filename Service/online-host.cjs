'use strict'
// This helper is launched only via anonymous pipes. Native code owns the
// keychain. A vault message is never passed to WebKit or written to disk.
const {createCloud}=require('./cloud.cjs')
const readline=require('node:readline')
async function main(){
  if(process.stdin.isTTY||process.stdout.isTTY||process.argv.length!==2)return
  process.umask(0o077)
  const directory=process.cwd()
  const dir=require('node:fs').lstatSync(directory)
  if(!dir.isDirectory()||dir.uid!==process.getuid()||require('node:path').basename(directory)!=='Service')return
  const config=require('./public.json')
  let app,delta,initial
  const vault={
    read(){const v=initial;initial=null;return v},
    save(value){initial=null;delta=value}
  }
  const lines=readline.createInterface({input:process.stdin,crlfDelay:Infinity})
  try{
    for await(const line of lines){
      try{
        if(line.length>20000)throw Error()
        const req=JSON.parse(line)
        if(!app){
          initial=req.resume
          app=createCloud({config,device:'Mac',directory,vault})
        }
        const reply=await app.call(req.action,req.data,req.expectedOwner)
        process.stdout.write(JSON.stringify({reply,delta})+'\n')
        delta=undefined
      }catch{process.stdout.write('{"reply":{"ok":false,"code":"offline","error":"云端服务暂不可用，请重试。"}}\n')}
    }
  }finally{await app?.close()}
}
main().catch(()=>{process.exitCode=1})
