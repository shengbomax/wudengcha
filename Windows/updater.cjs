'use strict'
const {createHash}=require('node:crypto')
const {promises:fs}=require('node:fs')
const path=require('node:path')
const {request,json}=require('./network.cjs')
const {packageName,currentTarget}=require('./platform.cjs')
const api='https://api.github.com/repos/shengbomax/puer/releases/latest'
const releases='https://github.com/shengbomax/puer/releases'
const versionPattern=/^(0|[1-9]\d{0,5})(\.(0|[1-9]\d{0,5})){1,2}$/
function newer(a,b) {
  if(!versionPattern.test(a)||!versionPattern.test(b))throw Error('版本号异常。')
  const l=a.split('.').map(Number),r=b.split('.').map(Number)
  for(let i=0;i<3;i++)if((l[i]||0)!==(r[i]||0))return (l[i]||0)>(r[i]||0)
  return false
}
function parseRelease(data,version,target=currentTarget()) {
  const tag=data?.tag_name
  if(data?.draft!==false||data?.prerelease!==false||typeof tag!=='string'||!versionPattern.test(tag)||tag.trim()!==tag) throw Error('无法核实稳定版本。')
  if (!newer(tag,version))return {version:tag,available:false}
  const name=packageName(tag,target)
  const files=Array.isArray(data.assets)?data.assets.filter(a=>a?.name===name):[]
  const asset=files[0]
  const url=releases+'/download/'+tag+'/'+name
  if(files.length!==1||asset.state!=='uploaded'||asset.browser_download_url!==url||
    !Number.isSafeInteger(asset.size)||asset.size<1||asset.size>512*1024*1024||
    typeof asset.digest!=='string'||!/^sha256:[a-f0-9]{64}$/.test(asset.digest))throw Error('安装包来源或校验信息异常，已停止更新。')
  return {version:tag,available:true,name,url,size:asset.size,hash:asset.digest.slice(7)}
}
function allowedRedirect(url) {
  return url.protocol==='https:' && !url.port && !url.username && !url.password && !url.hash &&
    ['release-assets.githubusercontent.com','objects.githubusercontent.com','github-releases.githubusercontent.com'].includes(url.hostname)
}
async function latest(version,signal,send=request,target=currentTarget()) {
  return parseRelease(json(await send(api,{signal,limit:512000,accept:'application/vnd.github+json'})),version,target)
}
async function verifyFile(file,info) {
  const stat=await fs.lstat(file)
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size!==info.size)return false
  const sum=createHash('sha256')
  for await(const chunk of require('node:fs').createReadStream(file))sum.update(chunk)
  return sum.digest('hex')===info.hash
}
async function download(info,tempRoot,signal,onProgress,get=fetch,target=currentTarget()) {
  if(!info.available || info.name!==packageName(info.version,target) ||
    !versionPattern.test(info.version)||info.url!==releases+'/download/'+info.version+'/'+info.name)throw Error('安装包路径无效。')
  const folder=await fs.mkdtemp(path.join(tempRoot,'PuerUpdate-'))
  const file=path.join(folder,info.name)
  try {
    let url=new URL(info.url),reply
    const timeout=AbortSignal.timeout(600000)
    const cancel=AbortSignal.any([signal,timeout])
    for(let i=0;i<=3;i++) {
      reply=await get(url,{redirect:'manual',credentials:'omit',cache:'no-store',signal:cancel,
        headers:{Accept:'application/octet-stream','User-Agent':'Puer-Desktop/0.6.5'}})
      if(reply.status===200)break
      await reply.body?.cancel()
      if(![301,302,303,307,308].includes(reply.status)||!reply.headers.has('location'))throw Error()
      url=new URL(reply.headers.get('location'),url)
      if(!allowedRedirect(url))throw Error()
    }
    if(reply.status!==200||Number(reply.headers.get('content-length'))>info.size)throw Error()
    const output=await fs.open(file,'wx',0o600)
    let received=0,last=0
    try {
      for await(const chunk of reply.body) {
        cancel.throwIfAborted()
        received+=chunk.byteLength
        if(received>info.size)throw Error()
        await output.writeFile(chunk)
        const percent=Math.floor(100*received/info.size)
        if(percent>last)onProgress(last=percent)
      }
      await output.sync()
    } finally {await output.close()}
    if(received!==info.size || !await verifyFile(file,info))throw Error()
    return {file,folder}
  } catch {
    await fs.rm(folder,{recursive:true,force:true}).catch(()=>{})
    throw Error(signal.aborted?'更新已取消。':'下载失败或 SHA-256 不符。当前程序未变，请重试。')
  }
}
module.exports={latest,parseRelease,download,verifyFile,allowedRedirect,newer,releases}
