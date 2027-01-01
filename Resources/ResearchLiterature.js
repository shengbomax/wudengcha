/* The research web view cannot access the network. It sends only a query or a
 * handle into the native process's current result set. All filters stay local. */
'use strict'
const ResearchLiterature=(()=>{
  const sourceNames={alex:'OpenAlex',crossref:'Crossref'}
  const origin=p=>p.engines.map(k=>sourceNames[k]).join(' · ')
  const authors=(p,max=3)=>p.authors.length?p.authors.slice(0,max).join('、')+(p.authors.length>max?' 等':''):'作者未收录'
  const info=p=>[p.year||'年份未知',p.type,p.venue].filter(Boolean).join(' · ')
  const flags=p=>[p.retracted?'已标记撤稿':'',p.warnings.length&&!p.retracted?'有更新提示':'',
    p.conflicts.length?'书目有差异':''].filter(Boolean).join(' · ')
  function details(paper,added){
    const risky=flags(paper)
    return `<div class="stack">
      <div class="between wrap"><span class="gold">${e(origin(paper))}</span><small>第 ${paper.number} 条</small></div>
      <h2 translate="no">${e(paper.title)}</h2>
      ${risky?`<div class="schAlert"><strong>${e(risky)}</strong>${paper.warnings.map(w=>'<p>'+e(w)+'</p>').join('')}
        ${paper.conflicts.length?'<p>请对照下方来源核实'+e(paper.conflicts.join('、'))+'。</p>':''}</div>`:''}
      <div class="stack tight">
        <p>${e(authors(paper,8))}</p><p class="caption">${e(info(paper))}</p>
        <p class="caption">${paper.doi?'DOI　'+e(paper.doi):'未收录 DOI，仅按 OpenAlex 编号辨识'}</p>
        <div class="row wrap caption">${paper.oa===true?'<span class="good">开放获取</span>':paper.oa===false?'未标为开放获取':'开放状态未知'}
        <span>${paper.citedBy==null?'暂无被引数据':sourceNames[paper.citedByEngine]+' 被引 '+paper.citedBy+' 次'}</span></div>
      </div>
      <div class="actions">
        <button class="primary" id="scholarOpen">${icon('open')}${paper.url.startsWith('https://doi.org/')?'打开 DOI 原站':'打开 OpenAlex'}</button>
        ${added?btn('source','查看已加资料','gold',added,'book'):'<button id="scholarAdd">'+icon('plus')+'加入项目资料</button>'}
      </div>
      <div class="stack tight schRefs">
        <div class="between"><h3>参考文献草稿</h3><button id="scholarCopy" class="inline small">复制引用</button></div>
        <p tabindex="0" id="scholarCitation">${e(paper.citation)}</p>
      </div>
      <div class="stack tight">
        <h3>逐源核对</h3>
        ${paper.records.map(r=>`<details class="schSource" ${risky?'open':''}><summary>${sourceNames[r.engine]}　·　${r.year||'年份未知'}　·　${r.citedBy==null?'被引未知':'被引 '+r.citedBy+' 次'}</summary>
          <p translate="no">${e(r.title)}</p><p>${e(authors(r,100))}</p>
          <p>${e([r.venue,r.rawType,r.volume&&'卷 '+r.volume,r.issue&&'期 '+r.issue,r.pages].filter(Boolean).join(' · '))}</p>
          <p>${e(r.url)}</p><p>${r.retracted?'有撤稿标记':r.retracted===false?'该索引未标记撤稿':'未提供明确撤稿状态'}</p></details>`).join('')}
        <p class="caption">索引可能互相引用。不同来源的被引数口径不同，缺少撤稿标记也不能排除撤稿。引用前请查阅原文和出版方公告。</p>
      </div>
    </div>`
  }
  function mount(root,changed){
    let active=true,generation=0,loading=false,adding=false,data=null,current=null
    const added=new Map()
    let token='',lastQuery=''
    const host=document.createElement('section')
    host.className='schDesk'
    PuerMarkup.render(host,`<div class="titlebar">
        <h1>学术检索</h1>
        <div class="row fill" role="search">
          <input id="scholarQuery" maxlength="280" aria-label="题名、主题、作者或 DOI" placeholder="输入论文题名、主题、作者或 DOI" autocomplete="off" spellcheck="false">
          <button id="scholarConnections" data-do="connections">来源状态</button>
          <button class="primary" id="scholarSubmit">${icon('search')}查文献</button>
        </div>
      </div>
      <div class="schProgress"><p id="scholarStatus" role="status" aria-live="polite">点击检索后，仅将检索词发送给 Crossref 和 OpenAlex。每个来源最多取前 20 条，不调用 AI。</p><div id="scholarRetry"></div></div>
      <div id="scholarResults" class="schBody">
        <section class="schIntro">
          <div class="stack">
            <h2>用 DOI 找到一篇论文</h2>
            <p>粘贴 DOI 或 doi.org 链接，核对两个索引是否指向同一篇文献。也可以从主题开始，按年份、作者和文献类型缩小范围。</p>
            <div class="actions"><button class="gold" id="scholarExample">填入示例 DOI</button><small>10.7717/peerj.4375</small></div>
          </div>
          <div class="stack">
            <h3>从书目到原文</h3>
            <p>逐项对照作者、刊物和撤稿提示。打开原站查看原文后，再决定是否把书目加入当前项目。</p>
            <p>选中的书目可以随资料清单导出 Word。原文选段和结论仍需单独核对。</p>
          </div>
        </section>
      </div>`)
    root.replaceChildren(host)
    const q=id=>host.querySelector('#scholar'+id)
    const query=q('Query'),submit=q('Submit'),area=q('Results'),state=q('Status')
    const show=(message,error=false)=>{state.textContent=message;state.classList.toggle('warn',error)}
    function updateRetry(){
      PuerMarkup.render(q('Retry'),loading||query.value!==lastQuery?'':(data?.statuses||[]).filter(s=>s.retryable)
        .map(s=>'<button class="small" data-engine="'+s.engine+'">补查 '+sourceNames[s.engine]+'</button>').join(''))
    }
    const setLoading=on=>{
      loading=on
      query.disabled=on
      updateRetry()
      if(q('Add'))q('Add').disabled=on
      PuerMarkup.render(submit,on?icon('close')+'停止':icon('search')+'查文献')
      area.setAttribute('aria-busy',String(on))
    }
    const emptyState=(head,hint)=>{PuerMarkup.render(area,'<div class="schBlank">'+empty('book',head,hint)+'</div>')}
    const statuses=()=>data.statuses.map(s=>sourceNames[s.engine]+'　'+s.status+(s.perSource?' · '+s.elapsed+' ms':'')).join('　 /　 ')
    const params=()=>({token:data.token,index:data.papers.indexOf(current),id:current.id})
    function select(paper){
      current=paper
      const detail=q('Detail')
      PuerMarkup.render(detail,details(paper,added.get(paper.id)))
      detail.scrollTop=0
      for(const button of q('List').children)button.setAttribute('aria-pressed',String(Number(button.dataset.paper)===paper.number))
      q('Open').onclick=()=>call('scholarOpen',params()).catch(err=>{if(active)note(err.message)})
      q('Copy').onclick=()=>{
        const selection=window.getSelection()
        selection.selectAllChildren(q('Citation'))
        let copied=false
        try{copied=document.execCommand('copy')}catch{}
        if(copied)selection.removeAllRanges()
        note(copied?'已复制参考文献草稿。':'已选中引用，请按 ⌘C 或 Ctrl+C 复制。')
      }
      const add=q('Add')
      if(add)add.disabled=loading
      if(add)add.onclick=async()=>{
        if(adding||!active)return
        adding=true;add.disabled=true;submit.disabled=true
        try{
          const id=await call('scholarAdd',params())
          added.set(paper.id,id)
          await changed()
          if(active&&current===paper){select(paper);note('已加入资料。书目尚未作为结论依据。')}
        }catch(err){if(active)note(err.message)}
        finally{adding=false;add.disabled=false;submit.disabled=false}
      }
    }
    function redraw(keep=false){
      const preserve=keep===true&&current
      const detail=q('Detail'),oldScroll=detail.scrollTop
      const opened=Array.from(detail.querySelectorAll('details[open] summary'),el=>el.textContent.split('　')[0])
      const activeItem=q('List').querySelector('[aria-pressed=true]')
      const relative=activeItem?activeItem.offsetTop-q('List').scrollTop:0
      const txt=id=>q(id).value.trim()
      const options={from:txt('From'),to:txt('To'),author:txt('Author'),type:txt('Type'),sort:txt('Sort'),
        oa:q('Oa').checked,hideRetracted:q('Exclude').checked}
      let list=[]
      try{list=ResearchScholar.filter(data.papers,options);q('Error').textContent=''}
      catch(err){q('Error').textContent=err.message}
      q('Count').textContent='显示 '+list.length+' / '+data.papers.length+' 篇'
      const container=q('List')
      PuerMarkup.render(container,list.map(row=>`<button class="item" data-paper="${row.number}">
        <small class="between"><span>${e(origin(row))}</span><span>${row.year||'年份未知'}</span></small>
        <strong translate="no">${e(row.title)}</strong><span class="caption">${e(authors(row))}</span>
        <small>${e([row.type,row.venue].filter(Boolean).join(' · '))}</small>
        ${flags(row)?'<span class="warn">'+e(flags(row))+'</span>':''}</button>`).join(''))
      container.scrollTop=0
      current=null
      if(!list.length){PuerMarkup.render(q('Detail'),empty('search','没有符合筛选条件的文献','试试清除筛选或放宽年份范围。'));return}
      for(const [i,button] of Array.from(container.children).entries())button.onclick=()=>select(list[i])
      const saved=preserve&&list.find(p=>p.id===preserve.id)
      select(saved||list[0])
      if(saved){
        for(const el of detail.querySelectorAll('details'))if(opened.includes(el.querySelector('summary')?.textContent.split('　')[0]))el.open=true
        detail.scrollTop=oldScroll
        const chosen=container.querySelector('[aria-pressed=true]')
        if(chosen)container.scrollTop=chosen.offsetTop-relative
      }
    }
    function display(keep=false){
      const papers=data.papers
      const any=data.statuses.some(s=>s.ok)
      show(statuses(),data.statuses.some(s=>!s.ok&&!s.pending))
      if(!papers.length&&data.statuses.some(s=>s.pending)){emptyState('正在等待另一来源','已有来源先返回，稍后会更新这一页。');return}
      if(!papers.length){
        emptyState(any?'没有找到匹配的文献':'暂时无法核对文献',any?'换一个关键词或检查 DOI 拼写。未收录不代表论文不存在。':'请检查网络或稍后重试。来源未返回有效数据，无法判断是否存在匹配。')
        return
      }
      const types=[...new Set(papers.map(p=>p.type))]
      if(keep===true&&q('Filters')){
        const type=q('Type')
        for(const name of types)if(!Array.from(type.options).some(o=>o.value===name))type.add(new Option(name,name))
        redraw(true)
        return
      }
      PuerMarkup.render(area,`<div class="schGrid">
        <aside id="scholarFilters" class="stack">
          <div class="between"><h3>筛选本批结果</h3><button id="scholarReset" class="inline small">重置</button></div>
          <div class="grid2">${textField('scholarFrom','起始年','','不限',4)}${textField('scholarTo','结束年','','不限',4)}</div>
          ${textField('scholarAuthor','作者','','姓名或姓氏',80)}
          ${drop('scholarType','文献类型',{'':'全部类型',...Object.fromEntries(types.map(t=>[t,t]))},'')}
          ${drop('scholarSort','排序',{relevance:'综合相关性',year:'最新发表',citations:'被引数从高到低'},'relevance')}
          ${check('scholarOa','仅开放获取')}${check('scholarExclude','隐藏已标记撤稿')}
          <p class="warn" role="alert" id="scholarError"></p>
          <small>同一 DOI 合并显示。双源被引数优先展示 OpenAlex，不相加。</small>
        </aside>
        <section class="schColumn"><div class="sidehead"><strong id="scholarCount"></strong><small>文献</small></div>
          <div id="scholarList" class="list"></div></section>
        <section id="scholarDetail" aria-label="书目详情"></section></div>`)
      q('Filters').oninput=redraw
      q('Reset').onclick=display
      redraw()
    }
    function accept(reply,ticket){
      if(!active||generation!==ticket||reply.token!==token||reply.version<=(data?.version??0))return
      data=reply
      display(true)
      if(typeof ResearchDiagnostic!=='undefined')ResearchDiagnostic.refresh()
    }
    async function search(retry=''){
      if(adding)return
      if(loading){
        const ticket=++generation
        submit.disabled=true
        try{if(token)accept(await call('scholarStop',{token}),ticket)
          else await call('scholarCancel')
        }catch{}
        finally{
          if(active&&ticket===generation){
            setLoading(false);submit.disabled=false
            if(data?.papers.length)show('已停止。保留已返回的书目。　'+statuses())
            else{show('已停止检索。');emptyState('检索已停止','可以修改检索词后重试。')}
          }
        }
        return
      }
      if(!retry){
        try{ResearchScholar.plan({query:query.value})}catch(err){note(err.message);query.focus();return}
        data=null;current=null;token='';added.clear()
        emptyState('正在核对书目','任一来源受限时，仍会显示另一来源的结果。')
      }else if(!data||query.value!==lastQuery)return
      const ticket=++generation
      setLoading(true)
      show(retry?'仅补查 '+sourceNames[retry]+'，保留其他来源…':'正在查询 Crossref 和 OpenAlex…')
      try{
        let engines=[retry]
        if(!retry){
          lastQuery=query.value
          const batch=await call('scholarBegin',{query:lastQuery})
          if(!active||generation!==ticket)return
          token=batch.token;engines=batch.engines
        }
        const settled=await Promise.allSettled(engines.map(async engine=>{
          const response=await call('scholarOne',{token,engine,retry:!!retry})
          accept(response,ticket)
        }))
        if(settled.some(r=>r.status==='rejected'))throw Error('部分来源未能完成，已保留可用结果。')
      }catch(err){
        if(active&&generation===ticket){
          show(err.message,true)
          if(!data?.papers.length)emptyState('检索未完成','请检查检索条件，稍后重试。')
        }
      }finally{if(active&&generation===ticket)setLoading(false)}
    }
    query.oninput=updateRetry
    q('Retry').onclick=ev=>{if(sourceNames[ev.target.dataset.engine])search(ev.target.dataset.engine)}
    q('Example').onclick=()=>{query.value='10.7717/peerj.4375';query.focus()}
    submit.onclick=()=>search()
    query.onkeydown=event=>{if(event.key==='Enter'&&!event.isComposing){event.preventDefault();search()}}
    query.focus()
    return ()=>{active=false;generation++;if(loading||data)call('scholarCancel').catch(()=>{});host.remove()}
  }
  return {mount}
})()
