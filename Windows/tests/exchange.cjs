'use strict'
// This standalone command uses an empty, in-memory database and fixed data only.
const fs=require('node:fs')
const {openDesk}=require('../research.cjs')
function fixtures(){
  const s=openDesk(':memory:'),out=[]
  try{
    for(let i=1;i<=10;i++){
      s.desktop('new',{discard:true})
      const url='https://example.org/public?article='+i,exact='公开示例 '+i+' · 中文与 English'
      const row={engine:'bing',title:'合成案例 '+i,url,snippet:'Synthetic only',word:'Project'}
      s.handle('record',{rows:[row],words:['Project']})
      s.desktop('save',{name:'跨端样例 '+i,objective:'验证公开示例'})
      const guard={public:true,top:true,html:true,capturedNav:1,currentNav:1,opened:url,current:url}
      s.handle('capture',{guard,url,selection:{exact,start:0,end:exact.length}})
      const q=s.handle('keep',{guard})
      const id=s.desktop('revise',{text:exact,links:[{quote:q,version:1,relation:'支持'}]})
      s.desktop('confirm',{id,rev:1,human:true})
      const report=s.handle('word')
      s.handle('archive',{revision:report.revision})
      out.push(JSON.parse(s.handle('json')))
    }
  }finally{s.close()}
  return out
}
if(require.main===module){
  if(process.argv.length!==3||process.argv[2]!=='WindowsProjects.json')throw Error('Use the fixed fixture filename')
  const file=require('node:path').join(__dirname,'..','WindowsProjects.json')
  fs.writeFileSync(file,JSON.stringify(fixtures()),{flag:'wx',mode:0o600})
}
module.exports=fixtures
