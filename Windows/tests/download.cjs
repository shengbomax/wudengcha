'use strict'
// Cloud-only check. Do not reuse a logged-in browser profile, a GitHub token,
// or local build output. The installer copied to dist is the one just downloaded.
const fs=require('node:fs')
const path=require('node:path')
const {pipeline}=require('node:stream/promises')
const {releases,allowedRedirect,verifyFile}=require('../updater.cjs')

const product='https://puer.shengbomax.top/'
const home='https://shengbomax.top/puer/'
const origin=new URL(home).origin
const release=releases+'/download/0.6.5/'
const packages=[
  {platform:'mac',name:'Puer-0.6.5-macOS-universal2.dmg',hash:process.env.MAC_SHA256?.toLowerCase()},
  {platform:'windows',name:'Puer-0.6.5-Windows-x64.exe',hash:process.env.WINDOWS_SHA256?.toLowerCase()}
]
const source=['website','release','direct','desktop'].find(mode=>mode===process.env.DOWNLOAD_SOURCE)
let stage='configuration'
class CheckFailure extends Error {}
function check(ok,message){if(!ok)throw new CheckFailure(message)}

async function getRelease(name){
  let url=new URL(release+name)
  for(let i=0;i<5;i++){
    const reply=await fetch(url,{credentials:'omit',redirect:'manual',cache:'no-store',
      signal:AbortSignal.timeout(240000),headers:{'Accept-Encoding':'identity'}})
    if(reply.status===200)return reply
    await reply.body?.cancel()
    check([301,302,303,307,308].includes(reply.status)&&reply.headers.has('location'),'Public asset unavailable (HTTP '+reply.status+')')
    url=new URL(reply.headers.get('location'),url)
    check(allowedRedirect(url),'Unexpected redirect from public release')
  }
  throw new CheckFailure('Too many release redirects')
}
// Only derive website block checksums from an already verified public installer.
// This output contains hashes only. Executables stay on the Windows runner.
function windowsBlockHashes(filename,item){
  const {createHash}=require('node:crypto')
  const bytes=fs.readFileSync(filename)
  check(bytes.length===item.size&&createHash('sha256').update(bytes).digest('hex')===item.hash,
    'Windows installer changed before block verification')
  const chunkSize=8*1024*1024
  for(let start=0;start<bytes.length;start+=chunkSize){
    const block=bytes.subarray(start,start+chunkSize)
    console.log('Windows SHA256 block',start,block.length,createHash('sha256').update(block).digest('hex'))
  }
}
async function releaseFiles(root){
  stage='release Puer-0.6.5-SHA256SUMS.txt'
  const manifest=await getRelease('Puer-0.6.5-SHA256SUMS.txt')
  const lines=(await manifest.text()).trim().split(/\r?\n/).map(line=>line.trim().split(/\s+\*?/))
  for(const item of packages){
    const rows=lines.filter(row=>row[1]===item.name)
    check(rows.length===1&&rows[0].length===2&&rows[0][0].toLowerCase()===item.hash,'Digest manifest differs from verified build')
  }
  console.log('PASS anonymous public Puer-0.6.5-SHA256SUMS.txt matches both build hashes')
  for(const item of packages){
    stage='public release '+item.platform
    const response=await getRelease(item.name)
    item.size=Number(response.headers.get('content-length'))
    check(Number.isSafeInteger(item.size)&&item.size>0&&item.size<=512*1024*1024,'Unexpected release file length')
    const destination=path.join(root,item.name)
    await pipeline(response.body,fs.createWriteStream(destination,{flags:'wx'}))
    check(await verifyFile(destination,item),'Release length or SHA256 mismatch')
    console.log('PASS anonymous release',item.name,'bytes',item.size,'sha256',item.hash)
    if(source==='release' && item.platform==='windows')windowsBlockHashes(destination,item)
  }
}
// Confirm that each target can find the right asset without touching the other installers.
async function checkWindowsUpdate(root,windows){
  stage='anonymous Windows update from 0.5.2'
  const {latest,download}=require('../updater.cjs')
  const {request}=require('../network.cjs')
  let metadata
  const send=async (url,options)=>{
    if(metadata===undefined)metadata=await request(url,options)
    return metadata
  }
  const signal=AbortSignal.timeout(600000)
  const update=await latest('0.5.2',signal,send)
  check(update.available&&update.version==='0.6.5'&&update.size===windows.size&&update.hash===windows.hash,
    'Published upgrade does not match the verified Windows build')
  const catalog=require('../../Docs/desktop.json')
  for(const [key,asset] of Object.entries(catalog.packages)){
    if(key==='mac') continue
    const [os,cpu,ext]=key.split('-')
    const target={os:os==='linux'?'linux':'win32',arch:cpu==='x86'?'ia32':cpu||'x64',format:ext==='tar'?'tar.xz':ext||'exe'}
    const offer=await latest('0.6.4',signal,send,target)
    check(offer.available&&offer.name===asset.name&&offer.size===asset.size&&offer.hash===asset.sha256,'Wrong update: '+key)
  }
  const current=await latest('0.6.5',signal,send)
  check(current.version==='0.6.5'&&!current.available,'Installed version would repeat the upgrade')
  const result=await download(update,root,signal,()=>{})
  check(await verifyFile(result.file,windows),'Updater download differs from the Puer installer')
  console.log('PASS Windows 0.5.2 finds 0.6.5, compatibility bytes match, current version remains current')
}
function classify(raw,item){
  const url=new URL(raw)
  if(url.username||url.password||/\/(?:login|signin|sessions?|oauth|authorize|sso)(?:\/|$)/i.test(url.pathname))return 'blocked'
  if(url.origin===origin&&['https:','blob:'].includes(url.protocol))return 'site'
  if(url.href===release+item.name||url.href===release+item.name+'?v='+item.hash.slice(0,12)||allowedRedirect(url))return 'fallback'
  return 'blocked'
}
async function clickDownload(browser,root,item,guide){
  const key=item.key||item.platform
  const route=guide?item.platform+'/':''
  const rangedEndpoint=key==='windows'?'/puer/files/windows':'/puer/files/desktop'
  stage='anonymous '+(guide?'guide':'home')+' '+key
  console.log('Checking',stage)
  const context=await browser.newContext({acceptDownloads:true,locale:'zh-CN',serviceWorkers:'block'})
  try{
    const page=await context.newPage()
    const started=Date.now()
    let fallback=false,blocked=false,parts=0,unexpectedPage=false,entering=true
    // Edge may create a browser-owned download surface with no initial URL.
    // Reject any website popup, external navigation or authentication challenge.
    page.on('popup',()=>{unexpectedPage=true})
    function checkExtraPage(raw){
      if(!raw||raw==='about:blank')return
      const url=URL.parse(raw)
      if(!url||url.protocol!=='edge:'||url.hostname!=='downloads-hub')unexpectedPage=true
      console.log('Extra tab',url?.protocol||'unrecognized',url?.hostname||'')
    }
    function observe(raw){
      const kind=classify(raw,item)
      if(kind==='fallback')fallback=true
      if(kind==='blocked'){
        blocked=true
        const u=new URL(raw)
        console.log('Unexpected request origin',u.protocol,u.hostname)
      }
    }
    context.on('page',extra=>{
      if(extra===page)return
      checkExtraPage(extra.url())
      extra.on('framenavigated',frame=>checkExtraPage(frame.url()))
    })
    context.on('request',request=>{
      const url=new URL(request.url())
      // These browser-internal resources are requested by Edge's download UI.
      // They never carry website downloads. Still check every web URL.
      if(url.protocol==='edge:'&&['downloads-hub','resources','fileicon'].includes(url.hostname))return
      if(entering && url.origin===new URL(product).origin && !url.username && !url.password &&
         !request.headers().authorization && request.method()==='GET' &&
         /^\/(?:|[a-z]+[.](?:css|js|png)|fonts\/[a-z0-9-]+[.]woff2|screens\/[A-Za-z]+[.](?:jpg|png))$/.test(url.pathname))return
      observe(request.url())
      if(url.pathname===rangedEndpoint&&request.headers().range)parts++
    })
    context.on('response',response=>{
      if([401,407].includes(response.status())){
        blocked=true
        console.log('Authentication required',response.status())
      }
      if(new URL(response.url()).pathname===rangedEndpoint)
        console.log('Website response',response.status(),response.headers()['content-range']||'-',response.headers()['content-length']||'stream',response.headers()['x-puer-delivery']||'')
    })
    const landing=await page.goto(product,{waitUntil:'load',timeout:90000})
    check(landing?.status()===200&&page.url()===product&&!blocked,'Independent homepage unavailable')
    const intro=await page.locator('body').innerText()
    check(intro.includes('普尔查')&&intro.includes('0.6.5')&&!/雾灯查|归一查|wudengcha/i.test(intro),
      'Unexpected product branding on independent homepage')
    await page.locator('a.primary[href="#get"]').click()
    await page.waitForURL(product+'#get')
    const entry=page.locator('#get a[href="'+home+route+'"]')
    check(await entry.count()===1,'Missing independent homepage link')
    const [response]=await Promise.all([
      page.waitForResponse(r=>r.url()===home+route&&r.request().isNavigationRequest(),{timeout:90000}),
      entry.click({timeout:90000})
    ])
    await page.waitForLoadState('load',{timeout:90000})
    entering=false
    console.log('Checked independent entry',guide?item.platform:'download page')
    check(response?.status()===200&&page.url()===home+route&&!blocked,'Page unavailable or unexpected redirect')
    const buttons=page.locator('a[data-package]')
    const visible=await page.locator('body').innerText()
    check(visible.includes('普尔查') && visible.includes('0.6.5') && !/雾灯查|wudengcha/i.test(visible),'Stale product branding or version')
    check(await buttons.count()===(guide?({mac:1,windows:3,linux:6})[item.platform]:10),'Missing or duplicate download controls')
    const link=page.locator('a[data-package="'+key+'"]')
    if(!await link.isVisible()){
      const parent=link.locator('xpath=ancestor::details[1]')
      await parent.locator('summary').first().click()
    }
    check(await link.getAttribute('download')===item.name,'Unexpected download filename on page')
    const href=new URL(await link.getAttribute('href'),page.url())
    check(href.origin===origin&&href.pathname.startsWith('/puer/files/'),'The button must begin on the official site')
    if(guide){
      const panel=page.locator('#verify')
      if(await panel.getAttribute('open')===null)await panel.locator('summary').click()
      const display=panel.locator(['mac','windows','linux-x64-deb'].includes(key)?'#sha':'#sha-'+key)
      await display.waitFor({state:'visible',timeout:5000})
      const printed=(await display.innerText()).trim().toLowerCase()
      check(printed===item.hash&&(await display.textContent()).trim().toLowerCase()===item.hash,
        'Guide checksum differs from verified build: '+(printed.match(/^[a-f0-9]{64}$/)?.[0]||'invalid display'))
    }
    const [download]=await Promise.all([
      Promise.race([
        page.waitForEvent('download',{timeout:480000}),
        page.locator('[data-download-status]').filter({hasText:/下载中断|校验失败|暂时无法完成下载/})
          .waitFor({state:'visible',timeout:480000}).then(()=>{throw new CheckFailure('Site requires another click or reports a checksum failure')})
      ]),
      link.click({timeout:30000})
    ])
    observe(download.url())
    check(download.suggestedFilename()===item.name,'Unexpected filename offered by browser')
    const destination=path.join(root,(guide?'guide-':'home-')+item.name)
    await download.saveAs(destination)
    check(await download.failure()===null,'Browser download did not finish')
    check(await verifyFile(destination,item),'Browser file size or SHA256 differs from public release')
    check(!blocked,'Unexpected request origin or authentication step')
    for(const extra of context.pages())if(extra!==page)checkExtraPage(extra.url())
    check(!unexpectedPage,'Website opened another page')
    check(page.url()===home+route,'Page changed after click')
    check(!fallback,'Website switched to a fallback request')
    if(item.platform!=='mac')check(!fallback&&parts>0,
      'Expected same-site range transfer. fallback='+fallback+' parts='+parts)
    console.log('Verified download duration in seconds',stage,((Date.now()-started)/1000).toFixed(1))
    console.log('PASS',stage,item.name,'bytes',item.size,'sha256',item.hash,
      fallback?'public-release fallback':parts?'same-origin parts':'same-origin direct','parts',parts,'no login')
    return destination
  }finally{await context.close()}
}
async function main(){
  check(process.platform==='win32'&&process.env.GITHUB_ACTIONS==='true','Use a GitHub-hosted Windows runner')
  if(source==='desktop'){
    const group=process.env.PUER_GROUP
    const {version,packages:catalog}=require('../../Docs/desktop.json')
    check(version==='0.6.5' && ['windows','linux-x64','linux-arm64'].includes(group),'Unexpected desktop target')
    const root=fs.mkdtempSync(path.join(process.env.RUNNER_TEMP,'puer-desktop-'))
    const tested=Object.keys(catalog).filter(key=>key.startsWith(group+'-'))
    check(tested.length===(group==='windows'?2:3),'Incomplete desktop group')
    const {chromium}=require('playwright-core')
    const browser=await chromium.launch({channel:'chrome',headless:true})
    try{
      for(const key of tested){
        const item=catalog[key]
        check(/^Puer-0[.]6[.]5-[a-zA-Z0-9.-]+$/.test(item.name)&&/^[a-f0-9]{64}$/.test(item.sha256),'Unexpected package metadata')
        await clickDownload(browser,root,{key,platform:key.split('-')[0],hash:item.sha256,size:item.size,name:item.name},true)
      }
    }finally{await browser.close()}
    return
  }
  check(['website','release','direct'].includes(source)&&packages.every(p=>/^[a-f0-9]{64}$/.test(p.hash)),'Invalid source or SHA256')
  const root=fs.mkdtempSync(path.join(process.env.RUNNER_TEMP,'puer-public-'))
  await releaseFiles(root)
  const windows=packages.find(item=>item.platform==='windows')
  if(source==='release')await checkWindowsUpdate(root,windows)
  await verifyInstallInput(root,windows)
}
async function verifyDirect(root,windows){
  stage='same-origin Windows direct link'
  const direct=await fetch(home+'files/windows?v='+windows.hash.slice(0,12),{
    redirect:'error',credentials:'omit',signal:AbortSignal.timeout(600000)
  })
  console.log('Website direct response',direct.status,direct.headers.get('content-length')||'stream',direct.headers.get('x-puer-delivery')||'')
  check(direct.status===200&&direct.headers.get('content-disposition')?.includes(windows.name),'Invalid direct download')
  const target=path.join(root,'direct-'+windows.name)
  let received=0, progress=0
  await pipeline(direct.body,async function* (stream){
    for await(const chunk of stream){
      received+=chunk.length
      check(received<=windows.size,'Unexpected direct download size')
      if(received>=progress){
        console.log('Website direct bytes received',received)
        progress+=32*1024*1024
      }
      yield chunk
    }
  },fs.createWriteStream(target,{flags:'wx'}))
  check(await verifyFile(target,windows),'Direct link bytes differ from release')
  console.log('PASS full website link without JavaScript',windows.size,windows.hash)
  return target
}
async function verifyInstallInput(root,windows){
  let installer=path.join(root,windows.name)
  if(source==='direct')installer=await verifyDirect(root,windows)
  if(source==='website'){
    stage='browser startup'
    const {chromium}=require('playwright-core')
    const channel=process.env.TEST_BROWSER||'chrome'
    check(['chrome','msedge'].includes(channel),'Unknown browser')
    const browser=await chromium.launch({channel,headless:true})
    console.log('Browser version',channel,browser.version())
    let failures=0
    try{
      for(const guide of [false,true]){
        for(const item of packages){
          try{
            const file=await clickDownload(browser,root,item,guide)
            if(item===windows)installer=file
          }catch(err){
            console.log('FAIL',stage,err instanceof CheckFailure?err.message:err.name)
            failures++
          }
        }
      }
    }finally{await browser.close()}
    check(!failures,'One or more website clicks failed')
  }
  // All three routes must pass the identical pinned digest check before staging.
  stage='final verified Windows installer'
  check(await verifyFile(installer,windows),'Unverified installation input')
  const folder=path.join(__dirname,'..','dist')
  fs.mkdirSync(folder,{recursive:true})
  const target=path.join(folder,windows.name)
  fs.copyFileSync(installer,target,fs.constants.COPYFILE_EXCL)
  check(await verifyFile(target,windows),'Installer changed before installation')
  console.log('PASS installation input from',source)
}
main().catch(error=>{
  // Playwright and fetch exceptions can include short-lived signed asset URLs.
  console.error('FAIL',stage,error instanceof CheckFailure?error.message:[error.name,error.cause?.code||error.code||'Browser or network error'].join(' '))
  process.exitCode=1
})
