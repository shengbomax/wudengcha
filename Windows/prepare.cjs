'use strict'
const fs = require('node:fs')
const path = require('node:path')
const dest = path.join(__dirname, 'assets')
fs.mkdirSync(dest, {recursive: true})
for (const file of [...fs.readdirSync(path.join(__dirname,'..','Resources')).filter(name=>/^Research\w*\.(?:js|css|html)$/.test(name)).map(name=>'Resources/'+name),'Resources/Maigret.json', 'Resources/Maigret-LICENSE.txt', 'Resources/CallingCodes.json','Resources/Phonenumbers-LICENSE.txt', 'Resources/templates.json', 'Resources/Westminster.png',
  ...['ChatGPT','Gemini','Antigravity','Qwen','Doubao','DeepSeek'].map(name=>'Resources/Provider-'+name+'.png'),
  'Tools/Artwork/Detective.png', 'Resources/Sherlock-LICENSE.txt', 'Resources/SearchCredits.txt', 'Resources/DetectDee-LICENSE.txt']) {
  fs.copyFileSync(path.join(__dirname, '..', file), path.join(dest, path.basename(file)))
}
const flags = path.join(__dirname, 'node_modules', 'flag-icons')
const codes = require('./assets/CallingCodes.json')
fs.mkdirSync(path.join(dest,'flags'),{recursive:true})
const license=fs.readdirSync(flags).find(file=>/^licen[sc]e(\.(md|txt))?$/i.test(file))
if(!license)throw Error('Missing flag-icons license')
fs.copyFileSync(path.join(flags,license),path.join(dest,'flag-icons-LICENSE.txt'))
const markupLicenses=['htmlparser2','css-select','domutils'].map(name=>{
  const source=path.join(__dirname,'node_modules',name,'LICENSE')
  return name+'\n'+fs.readFileSync(source,'utf8').trim()
})
fs.writeFileSync(path.join(dest,'markup-LICENSES.txt'),markupLicenses.join('\n\n')+'\n')
for (const region of Object.keys(codes)) {
  const name=region.toLowerCase()+'.svg'
  const original=path.join(flags,'flags','4x3',name)
  if(!/^[a-z]{2}(?:-[a-z]+)?[.]svg$/.test(name))throw Error('Invalid flag name')
  try{fs.copyFileSync(original,path.join(dest,'flags',name))}
  catch(error){if(error.code!=='ENOENT')throw error}
}

const root=path.resolve(__dirname,'..')
const read=(...parts)=>fs.readFileSync(path.join(root,...parts),'utf8')
function loadPublicConfig(){
  if(process.env.PUER_PUBLIC_JSON)return JSON.parse(process.env.PUER_PUBLIC_JSON)
  if(process.argv.includes('--public-stdin'))return JSON.parse(fs.readFileSync(0,'utf8'))
  const folder=path.join(root,'.build'), file=path.join(folder,'public.json')
  if(!process.env.PUER_PUBLIC_CONFIG||path.resolve(process.env.PUER_PUBLIC_CONFIG)!==file||
     fs.realpathSync.native(folder)!==folder)throw Error('Use .build/public.json or --public-stdin')
  // Inspect the open file and read that same descriptor, never a second
  // pathname lookup. On hosts without O_NOFOLLOW use the stdin/JSON modes.
  const {O_RDONLY,O_NOFOLLOW,O_NONBLOCK}=fs.constants
  if(!O_NOFOLLOW||!O_NONBLOCK)throw Error('Use --public-stdin on this platform')
  const fd=fs.openSync(file,O_RDONLY|O_NOFOLLOW|O_NONBLOCK)
  try{
    const st=fs.fstatSync(fd)
    if(!st.isFile()||st.size<2||st.size>65536)throw Error('Unexpected public configuration file')
    return JSON.parse(fs.readFileSync(fd,'utf8'))
  }finally{fs.closeSync(fd)}
}
const dictionary=new Map()
for(const file of ['Account','Client','Study','Windows']){
  for(const row of read('Localization',file+'.pairs').split(/\r?\n/)){
    if(!row.trim()||row.startsWith('#'))continue
    const sep=row.indexOf('|')
    if(sep>0){
      const key=row.slice(0,sep).replaceAll('\\n','\n')
      if(['__proto__','prototype','constructor'].includes(key))throw Error('Invalid locale key')
      dictionary.set(key,row.slice(sep+1).replaceAll('\\n','\n'))
    }
  }
}
fs.writeFileSync(path.join(dest,'PuerLocale.js'),read('Localization','Localize.js')+
  '('+JSON.stringify(Object.fromEntries(dictionary))+',window.puerHost?.language==="en"?"en":"zh");\n')
const inject=(html,src)=>html.replace('<script defer', '<script defer src="'+src+'"></script>\n<script defer')
fs.writeFileSync(path.join(dest,'Research.html'),inject(read('Resources','Research.html'),'PuerLocale.js'))
{
  const account=path.join(__dirname,'account'),service=path.join(__dirname,'service')
  fs.mkdirSync(account,{recursive:true});fs.mkdirSync(service,{recursive:true})
  for(const file of ['Account.css','font.css','OFL.txt'])
    fs.copyFileSync(path.join(root,'Accounts','UI',file),path.join(account,file))
  fs.copyFileSync(path.join(dest,'Detective.png'),path.join(account,'Detective.png'))
  fs.copyFileSync(path.join(dest,'ResearchMarkup.js'),path.join(account,'ResearchMarkup.js'))
  fs.copyFileSync(path.join(root,'Accounts','Cloud','Account.js'),path.join(account,'Account.js'))
  fs.writeFileSync(path.join(account,'Account.html'),inject(read('Accounts','UI','Account.html'),'../assets/PuerLocale.js'))
  for(const file of ['base','device','watch','receipts','cloud'])
    fs.copyFileSync(path.join(root,'Service',file+'.cjs'),path.join(service,file+'.cjs'))
  const sandbox=process.argv.includes('--fixture-ui')||(!process.env.PUER_PUBLIC_JSON&&!process.env.PUER_PUBLIC_CONFIG&&!process.argv.includes('--public-stdin'))
  const config=sandbox?require('../Tools/Fixture.cjs')():loadPublicConfig()
  if(!sandbox&&config.publicKey?.startsWith('fixture.'))throw Error('Cannot release a fixture')
  require('./service/cloud.cjs').gateway(config)
  fs.writeFileSync(path.join(service,'public.json'),JSON.stringify(config))
}
