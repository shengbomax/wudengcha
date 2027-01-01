'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {promises:fs}=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const update=require('../updater.cjs')
const {packageName}=require('../platform.cjs')
const win={os:'win32',arch:'x64',format:'exe'}
const parseRelease=(data,version)=>update.parseRelease(data,version,win)
const latest=(version,signal,send)=>update.latest(version,signal,send,win)
const name='Puer-0.10-Windows-x64.exe'
const url=update.releases+'/download/0.10/'+name
const asset={name,browser_download_url:url,state:'uploaded',size:3,digest:'sha256:ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'}
const feed={tag_name:'0.10',draft:false,prerelease:false,assets:[asset]}
const patchName='Puer-0.6.6-Windows-x64.exe'
const patchURL=update.releases+'/download/0.6.6/'+patchName
const patchFeed={...feed,tag_name:'0.6.6',assets:[{...asset,name:patchName,browser_download_url:patchURL}]}
test('Earlier editions recognize the 0.6.6 Windows patch without a downgrade or repeat prompt',async()=>{
  const pkg=require('../package.json'),lock=require('../package-lock.json')
  assert.equal(pkg.version,patchFeed.tag_name)
  assert.equal(packageName(pkg.version,win),patchName)
  assert.equal(lock.version,pkg.version)
  assert.equal(lock.packages[''].version,pkg.version)
  for(const installed of ['0.3','0.4','0.4.0','0.4.1','0.5','0.5.0','0.5.1','0.5.2','0.6.0','0.6.1','0.6.2','0.6.3','0.6.4','0.6.5']){
    const info=await latest(installed,undefined,async()=>JSON.stringify(patchFeed))
    assert.deepEqual(info,{available:true,version:patchFeed.tag_name,name:patchName,url:patchURL,size:asset.size,hash:asset.digest.slice(7)})
  }
  assert.equal(parseRelease(patchFeed,pkg.version).available,false)
  assert.equal(parseRelease({...patchFeed,tag_name:'0.4'},pkg.version).available,false)
  assert.throws(()=>parseRelease({...patchFeed,assets:[{...asset,name:'Wudengcha-0.4-Windows-x64.exe'}]},'0.4'))
})
test('Stable release metadata fixed to Windows x64',async()=>{
  const version=await latest('0.9.0',undefined,async target=>{assert.equal(target,'https://api.github.com/repos/shengbomax/puer/releases/latest');return JSON.stringify(feed)})
  assert.ok(version.available);assert.ok(!update.newer('0.10','0.10.0'))
  assert.ok(!parseRelease(feed,'0.11.0').available)
  for (const diff of [{prerelease:true},{draft:true},{tag_name:'0.2-rc1'},{assets:[]},{assets:[asset,asset]}]) {
    assert.throws(()=>parseRelease({...feed,...diff},'0.2'))
  }
  for (const invalid of [{size:0},{size:1e10},{digest:null},{name:'unrelated.dmg'},{browser_download_url:url+'?foo'}]){
    assert.throws(()=>parseRelease({...feed,assets:[{...asset,...invalid}]},'0.2'))
  }
})
test('Fail closed on untrusted redirect targets',()=>{
  assert.ok(update.allowedRedirect(new URL('https://release-assets.githubusercontent.com/example')))
  for(const value of ['file:///tmp/example','https://objects.githubusercontent.com.example.org/file','https://me@objects.githubusercontent.com/file']){
    assert.ok(!update.allowedRedirect(new URL(value)))
  }
})
// Staging uses three synthetic text bytes on every host.
test('Windows staging rejects corrupt, short, long and redirected bodies',async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'wdc-test-'))
  const info=parseRelease(patchFeed,'0.4')
  const run=fn=>update.download(info,root,new AbortController().signal,()=>{},fn,win)
  try{
    for(const sample of ['a','abd','abcd'])await assert.rejects(run(async()=>new Response(sample)))
    await assert.rejects(run(async()=>new Response(null,{status:302,headers:{location:'https://example.org'}})))
    assert.deepEqual(await fs.readdir(root),[])
    const file=await run(async()=>new Response('abc'))
    assert.ok(await update.verifyFile(file.file,info))
    await fs.writeFile(file.file,'xyz')
    assert.ok(!await update.verifyFile(file.file,info))
  }finally{await fs.rm(root,{force:true,recursive:true})}
})

const hosts=[win,...['arm64','ia32'].map(arch=>({...win,arch})),
  ...['x64','arm64'].flatMap(arch=>['deb','rpm','tar.xz'].map(format=>({os:'linux',arch,format})))]
const assets=hosts.map(host=>{
  const name=packageName('0.6.6',host)
  return {...asset,name,browser_download_url:update.releases+'/download/0.6.6/'+name}
})
test('Platform routing is one-to-one, including Windows x86 and Linux package formats',()=>{
  assert.equal(update.releases,'https://github.com/shengbomax/puer/releases')
  assert.equal(new Set(assets.map(x=>x.name)).size,9)
  assert.equal(assets[2].name,'Puer-0.6.6-Windows-x86.exe')
  for(const [i,host] of hosts.entries()){
    const result=update.parseRelease({...patchFeed,assets},'0.6.1',host)
    assert.equal(result.name,assets[i].name)
    const moved=assets.map(item=>({...item,browser_download_url:item.browser_download_url.replace('/puer/','/puer-other/')}))
    assert.throws(()=>update.parseRelease({...patchFeed,assets:moved},'0.6.1',host))
    assert.throws(()=>update.parseRelease({...patchFeed,assets:assets.filter((_,j)=>i!==j)},'0.6.1',host))
    assert.throws(()=>update.parseRelease({...patchFeed,assets:[...assets,assets[i]]},'0.6.1',host))
  }
  for(const bad of [{...win,arch:'arm'},{...win,format:'deb'},{...hosts[4],format:'../evil'}])assert.throws(()=>packageName('0.6.6',bad))
})
test('A download for a different architecture cannot reach the network',async()=>{
  const info=update.parseRelease({...patchFeed,assets},'0.6.1',win)
  let attempted=false
  await assert.rejects(update.download(info,os.tmpdir(),new AbortController().signal,()=>{},()=>{attempted=true},hosts[1]))
  assert.equal(attempted,false)
})
