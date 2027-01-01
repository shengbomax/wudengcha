/* In-memory review of a report chosen by its owner. No I/O or links to the desktop bridge. */
'use strict'
const ResearchSelf=(()=>{
  const bad=()=>{throw Error('无法识别本人报告。请选择 Maigret 的 CSV、JSON、JSONL 或 NDJSON 文件。')}
  const limit=5000
  const clean=s=>typeof s==='string'?s.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,80):''
  function csv(text){
    const rows=[]
    let line=[],value='',quoted=false
    for(let i=0;i<=text.length;i++){
      const c=text[i]
      if(c==='"'){
        if(quoted&&text[i+1]==='"'){value+='"';i++}
        else quoted=!quoted
      }else if(i===text.length||!quoted&&/[,\n\r]/.test(c)){
        if(line.length>=180)bad()
        line.push(value);value=''
        if(c===',')continue
        if(line.some(v=>v.trim()))rows.push(line)
        line=[]
        if(rows.length>limit+1)bad()
        if(c==='\r'&&text[i+1]==='\n')i++
      }else value+=c
    }
    if(quoted||!rows.length)bad()
    const keys=rows.shift().map(k=>k.trim().toLowerCase())
    if(!keys.includes('url_user')||keys.indexOf('url_user')!==keys.lastIndexOf('url_user'))bad()
    return rows.map(r=>[Object.fromEntries(keys.map((k,i)=>[k,r[i]])),''])
  }
  function entries(text,ext){
    if(ext==='csv')return csv(text)
    if(!['json','jsonl','ndjson'].includes(ext))bad()
    try{
      const val=ext==='json'?JSON.parse(text):text.split(/\r\n?|\n/).filter(x=>x.trim()).map(x=>JSON.parse(x))
      if(Array.isArray(val))return val.map(item=>[item,''])
      if(!val||typeof val!=='object')bad()
      if(val.url_user||val.status?.url)return [[val,'']]
      return Object.entries(val).map(([key,item])=>[item,key])
    }catch{bad()}
  }
  function read(text,ext,directory=[]){
    if(typeof text!=='string'||text.length>1000000)bad()
    const input=entries(text.replace(/^\ufeff/,'').trim(),ext)
    if(input.length>limit)throw Error('报告超过 5,000 条，请分批核对。')
    const sites=new Map(directory.map(([h,n])=>[h,clean(n)]))
    const groups=new Map()
    let skipped=0,merged=0
    for(const [i,[item,hint]] of input.entries()){
      const status=item?.status
      const raw=item?.url_user??status?.url
      if(typeof raw!=='string'||raw.length>2048||!/^https?:\/\/[^\s\\]+$/i.test(raw)){skipped++;continue}
      let link
      try{link=new URL(raw)}catch{skipped++;continue}
      if(link.username||link.password||link.port||!link.hostname.includes('.')||link.hostname.length>253){skipped++;continue}
      const host=link.hostname
      const site=sites.get(host)||sites.get(host.replace(/^www\./,''))||'报告中的平台'
      const reportName=clean(item.sitename??status?.site_name??item.name??hint)
      // Keep meaningful query / fragment differences distinct. Never render them.
      link.pathname=link.pathname.replace(/\/+$/,'')||'/'
      const key=link.href
      const rawState=String(status?.status??status??item.exists??'').toLowerCase().trim()
      const verdict=['true','claimed','yes','检测到'].includes(rawState)?'有记录':
        ['false','available','no','未发现'].includes(rawState)?'未发现':'未知'
      if(!groups.has(key))groups.set(key,{site,reportName,host,path:link.pathname,labels:[],records:[],mark:'待核对'})
      else merged++
      const row=groups.get(key)
      if(!row.labels.includes(verdict))row.labels.push(verdict)
      row.records.push({at:i+1,verdict})
    }
    if(!groups.size)bad()
    const rows=[...groups.values()]
    for(const row of rows)row.conflict=row.labels.includes('有记录')&&row.labels.includes('未发现')
    rows.sort((a,b)=>Number(b.conflict)-Number(a.conflict)||a.site.localeCompare(b.site,'zh'))
    return {rows,skipped,merged}
  }

  function mount(root,allowed,list){
    const pick=root.querySelector('#accountPick'),file=root.querySelector('#accountFile')
    const out=root.querySelector('#accountRows'),note=root.querySelector('#accountSummary')
    const footer=root.querySelector('#accountNav'),filters=root.querySelector('#accountFilter')
    let seq=0,report=null,page=0,reveal=false
    const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
    function reset(){
      seq++;file.value='';report=null;page=0;reveal=false;filters.value='all'
      out.replaceChildren();footer.replaceChildren()
      note.textContent='仅核对你主动选择的本人报告。不会访问报告中的网址。'
      pick.disabled=!allowed()
      root.querySelector('#accountShow').hidden=true
      filters.disabled=true
    }
    function render(){
      if(!report||!allowed())return
      const rows=report.rows
      const selected=rows.map((r,i)=>i).filter(i=>filters.value==='all'||(filters.value==='conflict'?rows[i].conflict:rows[i].mark===filters.value))
      const size=10,pages=Math.max(1,Math.ceil(selected.length/size))
      page=Math.min(page,pages-1)
      const marked=rows.filter(r=>r.mark!=='待核对').length
      note.textContent=rows.length+' 个主页 · '+rows.filter(r=>r.conflict).length+' 项冲突 · 已核对 '+marked+' 项 · 合并 '+report.merged+' 条 · 跳过 '+report.skipped+' 条'
      const show=root.querySelector('#accountShow')
      show.hidden=false
      show.textContent=reveal?'遮盖网址':'显示域名与路径'
      show.setAttribute('aria-pressed',String(reveal))
      filters.disabled=false
      PuerMarkup.render(out,selected.slice(page*size,page*size+size).map(i=>{
        const r=rows[i],marks=['待核对','本人确认','已排除']
        const preview=reveal?r.host+r.path:'主页 '+(i+1)+' · 地址已遮盖'
        return '<article class="ownedRow"><div><strong>'+esc(reveal&&r.reportName&&r.site==='报告中的平台'?r.reportName:r.site)+'</strong> <span class="'+(r.conflict?'warn':'muted')+'">'+
          (r.conflict?'记录冲突':esc(r.labels.join(' / ')))+'</span><p>'+esc(preview)+'</p><details><summary>报告中 '+r.records.length+' 条记录</summary>'+
          r.records.map(x=>'<small>第 '+x.at+' 条　'+x.verdict+'</small>').join('')+'</details></div>'+
          '<select aria-label="主页 '+(i+1)+' 核对状态" data-at="'+i+'">'+marks.map(v=>'<option value="'+e(v)+'"'+(r.mark===v?' selected':'')+'>'+v+'</option>').join('')+'</select></article>'
      }).join('')||'<p>此筛选条件下没有主页。</p>')
      PuerMarkup.render(footer,'<button type="button" data-step="-1" '+(page?'':'disabled')+'>上一页</button><small>第 '+(page+1)+' / '+pages+' 页</small><button type="button" data-step="1" '+(page+1<pages?'':'disabled')+'>下一页</button>')
    }
    file.onchange=async()=>{
      const files=Array.from(file.files||[])
      if(!allowed()||!files.length){file.value='';return}
      reset()
      const id=seq,one=files[0]
      const ext=one.name.split('.').pop().toLowerCase()
      if(files.length!==1||!/\.(?:csv|json|ndjson|jsonl)$/i.test(one.name)||!one.size||one.size>1000000){
        note.textContent='请选择一份非空且不超过 1 MB 的 UTF-8 报告。';return
      }
      pick.disabled=true;note.textContent='正在本机读取…'
      let bytes
      try{
        bytes=new Uint8Array(await one.slice(0,1000001).arrayBuffer())
        if(seq!==id||!allowed())return
        if(bytes.length!==one.size)bad()
        report=read(new TextDecoder('utf-8',{fatal:true}).decode(bytes),ext,list)
        render()
      }catch{
        if(id===seq&&allowed()){reset();note.textContent='未读到有效报告。请核对文件格式、网址列和 UTF-8 编码，每份最多 5,000 条。'}
      }finally{
        bytes?.fill(0)
        if(id===seq)pick.disabled=!allowed()
      }
    }
    pick.onclick=()=>{if(allowed())file.click()}
    filters.onchange=()=>{page=0;render()}
    root.querySelector('#accountShow').onclick=()=>{reveal=!reveal;render()}
    out.onchange=ev=>{
      const i=Number(ev.target.dataset.at)
      if(!allowed()||!report?.rows[i]||!['待核对','本人确认','已排除'].includes(ev.target.value))return
      report.rows[i].mark=ev.target.value
      render()
      out.querySelector('[data-at="'+i+'"]')?.focus({preventScroll:true})
    }
    footer.onclick=ev=>{if(ev.target.dataset.step){page+=Number(ev.target.dataset.step);render();out.closest('.privacyReview').scrollTop=0}}
    reset()
    return reset
  }
  return {read,mount}
})()
if(typeof module!=='undefined')module.exports=ResearchSelf
