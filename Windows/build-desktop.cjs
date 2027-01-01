'use strict'
const {spawnSync}=require('node:child_process')
const fs=require('node:fs')
const path=require('node:path')
const {packageName}=require('./platform.cjs')
const pkg=require('./package.json')
const input=process.argv[2]
const linux=input==='linux'
const arch=linux?process.arch:input
const os=linux?'linux':'win32'
if(process.platform!==os)throw Error('Use the matching desktop OS to package this target.')
if((linux&&!['arm64','x64'].includes(arch))||(!linux&&!['arm64','x64','ia32'].includes(arch)))throw Error('Unsupported desktop architecture')
const runtime=arch==='ia32'?'43.10.1':'45.8.3'
if(process.argv.length!==3&&(process.argv.length!==4||process.argv[3]!=='--prepare'))throw Error('Unexpected build arguments')
if(process.cwd()!==__dirname)throw Error('Build from the Windows client directory')
function prepareLock(){
  if(arch==='ia32'){
    const lock=require('./compat/package-lock.json')
    if(lock.packages['node_modules/electron'].version!==runtime||lock.version!==pkg.version)throw Error('Wrong compatibility lockfile')
    pkg.devDependencies.electron=runtime
    fs.copyFileSync('compat/package-lock.json','package-lock.json')
    fs.writeFileSync('package.json',JSON.stringify(pkg,null,2)+'\n')
  }
}
function packageClient(){
  if(require('electron/package.json').version!==runtime||pkg.devDependencies.electron!==runtime)throw Error('Unexpected Electron version')
  const artifact=linux?null:packageName(pkg.version,{os,arch,format:'exe'})
  const args=[require.resolve('electron-builder/cli.js'),...(linux?['--linux','dir']:['--win','nsis','-c.win.artifactName='+artifact]),'--'+arch,'--publish','never']
  const child=spawnSync(process.execPath,args,{cwd:__dirname,stdio:'inherit',shell:false})
  if(child.status!==0)throw Error('Desktop build failed')
  if(artifact&&!fs.existsSync(path.join(__dirname,'dist',artifact)))throw Error('Wrong output filename')
}
// Preparing the pinned lock never authorizes packaging. Only packageClient can invoke the builder.
if(process.argv.length===4)prepareLock()
else packageClient()
