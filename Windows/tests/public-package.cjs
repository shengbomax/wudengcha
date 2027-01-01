'use strict'
// Inspect the installed artifact on a disposable desktop runner. No private
// account, operator key, owner e-mail digest, or test login is required.
const path=require('node:path')
const fs=require('node:fs')
const assert=require('node:assert/strict')
const asar=require('@electron/asar')
// installed.ps1 first verifies the actual executable and selects its parent as cwd.
const root=process.platform==='linux'?'/opt/puer':process.cwd()
assert.ok(process.platform==='linux'||(process.platform==='win32'&&fs.lstatSync(path.join(root,'普尔查.exe')).isFile()))
assert.ok(!fs.lstatSync(root).isSymbolicLink()&&!fs.lstatSync(path.join(root,'resources')).isSymbolicLink())
const file=path.join(root,'resources','app.asar')
const names=asar.listPackage(file).map(s=>s.replaceAll('\\','/').replace(/^\/+/,''))
const forbidden=/(^|\/)(?:admin|cloud\/migrations|\.env|\.git|\.credentials)(\/|$)|\.(sql|sqlite|swift|key|pem|p12|pfx|db)$/i
for(const entry of [...fs.readdirSync(root,{recursive:true}),...names])
  assert.ok(!forbidden.test(entry.replaceAll('\\','/')),'Unexpected private component')
for(const part of ['account/Account.html','account/Account.js','account/ResearchMarkup.js','assets/ResearchMarkup.js','service/public.json','service/cloud.cjs','main.cjs','membership.cjs','platform.cjs','updater.cjs','public-markup.cjs','assets/markup-LICENSES.txt'])
  assert.ok(names.includes(part),'Missing desktop component')
const meta=JSON.parse(asar.extractFile(file,'package.json'))
assert.equal(meta.name,'puer')
assert.equal(meta.productName,'普尔查')
assert.equal(meta.version,require('../package.json').version)
for(const entry of ['analysis.cjs','main.cjs','assets/PuerLocale.js']){
  const body=asar.extractFile(file,entry).toString('utf8')
  assert.ok(body.includes('PUER_OK'),'Unmatched test phrase in '+entry)
}
console.log('PASS packaged Puer name, application metadata, locale and AI test prompt')
const cfg=JSON.parse(asar.extractFile(file,'service/public.json'))
require('../../Service/cloud.cjs').gateway(cfg)
console.log('PASS installed public client has anonymous configuration and no private files')
