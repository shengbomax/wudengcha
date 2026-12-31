'use strict'
const fs=require('node:fs')
const path=require('node:path')

// All choices come from the running binary and its package, never a web page.
function currentTarget() {
  const os=process.platform,arch=process.arch
  if(os==='win32')return {os,arch,format:'exe'}
  if(os==='linux') {
    let format='tar.xz'
    if(process.resourcesPath) {
      const file=path.join(process.resourcesPath,'puer-format')
      if(fs.existsSync(file))format=fs.readFileSync(file,'utf8').trim()
    }
    return {os,arch,format}
  }
  throw Error('不支持的桌面系统。')
}
function packageName(version,{os,arch,format}) {
  if(!/^(0|[1-9]\d{0,5})(\.(0|[1-9]\d{0,5})){1,2}$/.test(version)||version!==version.trim())throw Error('版本号异常。')
  if(os==='win32'&&['x64','arm64','ia32'].includes(arch)&&format==='exe')
    return 'Puer-'+version+'-Windows-'+(arch==='ia32'?'x86':arch)+'.exe'
  if(os==='linux'&&['x64','arm64'].includes(arch)&&['deb','rpm','tar.xz'].includes(format))
    return 'Puer-'+version+'-Linux-'+arch+'.'+format
  throw Error('未找到适用于这台电脑的安装包。')
}
function description(host) {
  packageName('0.6.5',host)
  return (host.os==='linux'?'Linux':'Windows')+' '+({x64:'x64',arm64:'ARM64',ia32:'x86'})[host.arch]
}
module.exports={currentTarget,packageName,description}
