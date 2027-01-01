/* Local research workspace. No remote resources, page scripts or HTML imports. */
'use strict'
const $=id=>document.getElementById(id)
const all=selector=>Array.from(document.querySelectorAll(selector))
const e=value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;')
const val=id=>$(id)?.value.trim()||''
const tick=id=>$(id)?.checked===true
const when=time=>time?String(time).slice(0,16).replace('T',' ')+' UTC':'尚未检查'
const date=time=>String(time||'').slice(0,10)
const find=(arr,id)=>arr.find(o=>o.id===id)
const latest=c=>c.versions[c.versions.length-1]
const titles={bing:'必应',duck:'DuckDuckGo',alex:'OpenAlex',crossref:'Crossref',baidu:'百度',so:'360 搜索',github:'GitHub',google:'Google 搜索'}
const names={privacy:'资料自查',scholar:'学术检索',sources:'资料',relations:'关系',claims:'结论',subscriptions:'订阅'}
const marks=['未标记','相关','无关','待核对'],typeNames=['组织','项目','仓库','网址','作品']
const freq={day:'每天一次',week:'每周一次',manual:'仅手动检查'}
const symbols={
  book:'M12 5C9 3 5 3 2 4V19Q7 17 12 20Q17 17 22 19V4Q17 2 12 5V20',
  files:'M3 5H10L12 8H21V20H3ZM4 12H20',
  link:'M8 16H6A4 4 0 0 1 6 8H10M16 8H18A4 4 0 1 1 18 16H14M7 12H17',
  list:'M3 5L5 7L8 3M11 5H21M3 12L5 14L8 10M11 12H21M4 19H7M11 19H21',
  bell:'M4 17H20L18 14V9A6 6 0 0 0 6 9V14ZM10 20Q12 23 14 20M12 1V3',
  file:'M5 2H15L20 7V22H5ZM15 2V7H20M8 12H16M8 16H16',
  edit:'M3 21L4 16L17 3Q19 1 21 4L21 6L8 19ZM14 6L18 10M12 21H22',
  save:'M4 3H17L21 7V21H4ZM9 3V9H16V3M8 21V14H17V21',
  eye:'M2 12Q12 -3 22 12Q12 27 2 12ZM15 12A3 3 0 1 1 9 12A3 3 0 1 1 15 12',
  plus:'M5 12H19M12 5V19',check:'M21 12A9 9 0 1 1 3 12A9 9 0 0 1 21 12ZM8 12L11 15L16 9',
  open:'M12 4H4V20H20V13M11 13L21 3M15 3H21V9',
  back:'M5 7H14A6 6 0 0 1 14 19H9M9 2L4 7L9 12',
  warn:'M2 20L12 3L22 20ZM12 9V13M12 16V17',
  search:'M17 10A7 7 0 1 1 3 10A7 7 0 0 1 17 10ZM15 15L22 22',
  spark:'M12 2L14 9L21 12L14 14L12 21L10 14L3 12L10 9ZM20 3V7M18 5H22',
  close:'M5 5L19 19M5 19L19 5',clock:'M21 12A9 9 0 1 1 3 12A9 9 0 0 1 21 12ZM12 6V12L16 15'
}
const icon=key=>symbols[key]?`<svg viewBox="0 0 24 24" class="icon" aria-hidden="true"><path d="${symbols[key]}"/></svg>`:''
const btn=(action,label,kind='',id='',glyph='',disabled=false)=>`<button data-do="${e(action)}" data-id="${e(id)}" class="${kind}" ${disabled?'disabled':''}>${icon(glyph)}${e(label)}</button>`
const options=(items,selected)=>Object.entries(Array.isArray(items)?Object.fromEntries(items.map(v=>[v,v])):items)
  .map(([k,v])=>`<option value="${e(k)}" ${selected===k?'selected':''}>${e(v)}</option>`).join('')
const textField=(id,label,value='',hint='',cap=120)=>`<label>${e(label)}<input id="${id}" value="${e(value)}" placeholder="${e(hint)}" maxlength="${cap}" autocomplete="off"></label>`
const textArea=(id,label,value='',hint='',cap=480)=>`<label>${e(label)}<textarea id="${id}" rows="3" maxlength="${cap}" placeholder="${e(hint)}">${e(value)}</textarea></label>`
const check=(id,label,checked=false)=>`<label class="check"><input type="checkbox" id="${id}" ${checked?'checked':''}>${e(label)}</label>`
const drop=(id,label,items,selected)=>`<label>${e(label)}<select id="${id}">${options(items,selected)}</select></label>`
const title=(glyph,label)=>`<h3 class="eyebrow">${icon(glyph)} ${e(label)}</h3>`
const line='<hr class="rule">'
const disabledHint='请返回检索，从公开结果右侧选中文本，再点「原文核对」。'
const empty=(glyph,name,body,buttons='')=>`<div class="empty">${icon(glyph)}<h2>${e(name)}</h2><p>${e(body)}</p><div class="actions">${buttons}</div></div>`
const status=text=>`<span class="status ${['可采用','人工确认','监测中','相关'].includes(text)?'good':['存在冲突','待复核','已暂停','待核对','检查受阻','曾确认 · 检查受阻'].includes(text)?'warn':'gold'}">${e(text)}</span>`
let vm,p,tab='sources',selected={},timer,busy=false
let picked=new Set()
const selectedItem=()=>find(p[tab],selected[tab])||p[tab][0]
const call=async(action,data={})=>{
  const req={action,data:JSON.parse(JSON.stringify(data))}
  const raw=window.studio?await window.studio.call(req):await window.webkit.messageHandlers.studio.postMessage(req)
  const response=typeof raw==='string'?JSON.parse(raw):raw
  if(!response?.ok)throw Error(response?.error||'操作未完成，请重试。')
  return response.value
}
function note(message){
  const area=$('message')
  clearTimeout(timer)
  ;($('dialog').open?$('dialog'):document.body).append(area)
  area.hidden=false;area.textContent=message;timer=setTimeout(()=>{area.hidden=true},5200)
}
function close(){
  const box=$('dialog')
  document.body.append($('message'));$('message').hidden=true
  if(box.open)box.close()
}
function modal(name,body,buttons='',wide=false){
  const box=$('dialog')
  document.body.append($('message'))
  $('message').hidden=true
  box.className=wide?'wide':''
  PuerMarkup.render(box,`<div class="dialogBar"><h2 id="dialogTitle">${e(name)}</h2><button data-do="close" aria-label="关闭" class="subtle">${icon('close')}</button></div>
    <div class="stack dialogBody">${body}</div>${buttons?'<div class="dialogFoot actions end">'+buttons+'</div>':''}`)
  if(!box.open)box.showModal()
  box.scrollTop=0
}
async function loadState(){
  vm=await call('view',{directory:!vm?.directory}).then(next=>({...next,directory:next.directory??vm?.directory??[]}))
  p=vm.project
  picked=new Set([...picked].filter(id=>p.quotes.some(q=>q.id===id&&q.state==='current'&&q.remote)))
  if(vm.summary.alerts>0&&tab==='subscriptions')selected.subscriptions=selected.subscriptions||p.changes.find(n=>!n.read)?.sub
}
async function refresh(){
  await loadState()
  render()
}
let cleanup
function navigation(){
  if(window.PuerLocale && !$('langToggle')) {
    const toggle=document.createElement('button')
    toggle.id='langToggle'
    toggle.className='small'
    toggle.dataset.language=''
    toggle.textContent=window.PuerLocale.code==='en'?'中文':'English'
    $('connection').after(toggle)
    toggle.onclick=async()=>{
      const code=window.PuerLocale.code==='en'?'zh':'en'
      try{await call('language',{code});window.PuerLocale.select(code)}
      catch{note('无法切换语言。')}
    }
  }
  if(vm.localPreview)document.querySelector('.ver').textContent=document.querySelector('.ver').textContent+' 本机测试'
  $('connection').textContent=vm.provider?'已连接 '+vm.provider:'手动核对'
  const privateView=vm.route==='identity'
  const pages=privateView?{identity:'手机与 IP',privacy:'本机资料自查'}:names
  document.querySelector('header .section').textContent=privateView?'个人隐私查询':'研究工作台'
  $('tabs').setAttribute('aria-label',privateView?'个人隐私查询':'研究项目')
  PuerMarkup.render($('tabs'),Object.entries(pages).map(([id,label])=>`<button data-do="tab" data-id="${id}" class="${tab===id?'on':''}" aria-pressed="${tab===id}">${label}${Array.isArray(p[id])?'<span class="count">'+(id==='subscriptions'&&vm.summary.alerts?'● '+vm.summary.alerts:p[id].length)+'</span>':''}</button>`).join(''))
}
function teardown(){
  cleanup?.()
  cleanup=null
}
function render(){
  teardown()
  navigation()
  const main=$('main')
  main.replaceChildren()
  if(tab==='identity'){
    $('connection').textContent=vm.provider?'已选择 '+vm.provider:'未接入 AI'
    PuerMarkup.render($('footer'),'<span>'+(vm.recordLookups?'离开后清空临时结果，保留脱敏备案':'离开本页会清空查询和报告')+'</span><span>流程参考 GhostTrack · 仅限本人</span>')
    cleanup=ResearchIdentity.mount(main,vm.codes,vm.provider||'',vm.recordLookups===true,vm.cloudAccounts===true)
    return
  }
  if(tab==='privacy'){
    $('connection').textContent='仅本机'
    PuerMarkup.render($('footer'),'<span>离开本页会清空本次自查信息</span><span><span>当前项目</span>　'+projectLabel(p)+'</span>')
    cleanup=ResearchPrivacy.mount(main,p,vm.codes,vm.directory)
    return
  }
  if(tab==='scholar'){
    $('connection').textContent='公开索引'
    PuerMarkup.render($('footer'),'<span>书目仅供回查，双源收录不代表两份独立证据。</span><span class="truncate">'+projectLabel(p)+'<span>'+(p.id?' · 添加后自动保存':' · 添加后请到资料页保存')+'</span></span>')
    cleanup=ResearchLiterature.mount(main,async()=>{
      await loadState()
      if(tab==='scholar')navigation()
    })
    return
  }
  let view
  switch(tab){
    case 'relations':view=relationsView();break
    case 'claims':view=claimsView();break
    case 'subscriptions':view=watchesView();break
    default:tab='sources';view=sourcesView()
  }
  PuerMarkup.render($('main'),`<section class="titlebar">
    <div class="fill"><div class="row"><h1 class="truncate" ${p.id?'translate="no"':''} title="${e(p.objective||p.name)}">${projectLabel(p)}</h1>${btn('name',p.id?'编辑':'保存为项目','inline small','','save')}</div>
    <div class="stats"><span>${p.sources.length} 份资料</span>·<span>${p.quotes.length} 个选段</span>·<b>${vm.summary.confirmed} 条可采用</b>·<span>${vm.summary.pending} 条待处理</span></div></div>
    <div class="actions">${btn('manage','项目库','','','files')}${btn('batch',picked.size?'选段分析 '+picked.size:'选段分析','','','spark')}${btn('report','预览报告','gold','','file')}</div>
    </section>
    <div class="workspace"><aside>${view[0]}</aside><section><div class="panel">${view[1]}</div></section><section><div class="panel">${view[2]}</div></section></div>`)
  PuerMarkup.render($('footer'),`<div class="row">${icon(p.id?'save':'clock')} ${p.id?'已保存在本机':'临时研究，退出前请保存'}<span class="sep"></span>${btn('connections','来源状态','inline')}${btn('rounds','检索记录 '+p.rounds.length,'inline')}${btn('history','历史报告 '+p.reports.length,'inline')}</div>
  <div class="row">${p.objective?'<span translate="no" class="truncate">'+e(p.objective.slice(0,44))+'</span>':''}${btn('library','查找与复用','inline','','search')}</div>`)
  if($('narrow'))$('narrow').oninput=()=>{let term=val('narrow').toLowerCase();all('.list .item').forEach(el=>{el.hidden=!el.textContent.toLowerCase().includes(term)})}
  $('main').querySelector('.active')?.scrollIntoView({block:'nearest'})
}
function projectLabel(project){
  return project.id||project.name!=='临时研究'?'<span translate="no">'+e(project.name)+'</span>':e(project.name)
}
function side(glyph,label,items,actions,placeholder='当前还没有记录'){
  return `<div class="sidehead"><div class="row">${icon(glyph)}${e(label)}</div><small>${p[tab].length}</small></div>
  ${p[tab].length>4?'<div class="filter"><input id="narrow" type="search" aria-label="筛选列表" placeholder="筛选当前列表"></div>':''}
  <div class="list">${items||'<div class="blank">'+e(placeholder)+'</div>'}</div>
  <div class="controls">${actions}</div>`
}
function item(row,top,heading,sub){
  return `<button class="item ${selectedItem()===row?'active':''}" data-do="choose" data-id="${e(row.id)}">${top}<strong class="clamp" translate="no">${e(heading)}</strong><small class="truncate">${e(sub)}</small></button>`
}
const sourceLink=s=>s.key==='https://github.com/example/training-notes'&&p.subscriptions.some(w=>w.source===s.id&&w.accountReview)?'<span class="caption">离线演示 · 虚构资料</span>':btn('external',s.url,'inline link',s.id,'open')
const quoteBody=q=>`<blockquote><span class="context">${e(q.prefix)}</span><span class="quoteText">${e(q.exact)}</span><span class="context">${e(q.suffix)}</span></blockquote>`
function quoteCard(q,relation='',actions=true){
  const src=find(p.sources,q.source)
  const duplicate=vm.duplicates.some(g=>g.includes(q.id))
  return `<article class="evidence"><div class="between"><b>${e(src.site)}</b><small>${e(q.id)} · v${q.version} · ${e(date(q.when))}</small></div>
    <div class="row wrap">${relation?status(relation):''}${q.state!=='current'?status(q.superseded?'历史选段':'待复核'):''}${!q.remote?'<small>仅本机</small>':''}${duplicate?'<small class="warn">疑似转载 · 独立性未知</small>':''}</div>
    ${quoteBody(q)}${q.checkFailed?'<span class="warn">最近检查受阻，上次成功 '+e(when(q.lastCheck))+'</span>':''}
    ${sourceLink(src)}
    ${actions?'<div class="actions">'+btn('newClaim','撰写结论','small',q.id,'edit')+(q.remote&&q.state==='current'?btn('watchQuote','订阅选段','small',q.id,'bell'):'')+btn('relationQuote','建立关系','small',q.id)+'</div>':''}</article>`
}
function sourcesView(){
  const s=selectedItem()
  const left=side('files','来源资料',p.sources.map(o=>item(o,status(o.review),o.title,o.site+' · '+o.observations.length+' 次命中')).join(''),
    btn('load','导入项目或 CSV','inline','','files')+btn('library','复用资料','inline','','search'),'检索结果会收集在这里。')
  if(!s)return [left,empty('search','从公开出处开始','返回检索，输入关键词。选中结果后，在右侧网页选一段能支持结论的原文。',btn('exit','返回检索','primary')),
    empty('book','接着上次的研究','打开已保存的项目，可离线阅读选段和报告。',btn('manage','打开研究项目','gold'))]
  const quotes=p.quotes.filter(q=>q.source===s.id).slice().reverse()
  const isRepo=s.kind==='repository'&&s.origin==='public'
  const hits=s.observations.map(o=>`<div class="entry stack tight"><b>${e(titles[o.engine])}　第 ${e(o.rank)} 条</b><small>${e(o.word)} · ${e(o.round)} · ${e(o.rule)}</small><p translate="no">${e(o.title)}</p><p class="caption" translate="no">${e(o.snippet)}</p><small>${e((o.reasons||[]).join(' · '))}</small></div>`).join('')
  const legacy=s.legacy.map(l=>`<div class="entry">旧标记　${e(l.review||'无')}<p class="caption">${e(l.origins?.join(' / '))}</p></div>`).join('')
  const mid=`${title('book',s.site)}<h2 translate="no">${e(s.title)}</h2>${sourceLink(s)}
    <p class="caption">${s.snippet?'<span translate="no">'+e(s.snippet)+'</span>':'无索引摘要'}${s.externalID?'<br>平台编号　'+e(s.externalID):''}</p>
    <details><summary>${s.observations.length} 次命中 · 只计 1 份资料</summary>${hits||'<p>本机资料，未记录网络命中。</p>'}</details>${legacy}
    ${line}${drop('review','资料相关性',marks,s.review)}${textArea('note','个人备注 · 仅保存在项目中',s.note,'记录要回查的日期、版本或疑点',2000)}
    <div class="actions">${btn('annotate','保存标记','primary',s.id)}${btn('newRelation','建立关系','',s.id,'link')}${isRepo?btn('watchRepo','订阅正式版本','gold',s.id,'bell'):''}</div>`
  const right=`<div class="between wrap">${title('book','原文与上下文')}${s.origin==='public'?btn('revisit','在应用内重看','small',s.id,'eye'):''}</div>${quotes.length?quotes.map(q=>quoteCard(q)).join(''):empty('edit','还没有摘录',s.origin==='public'?disabledHint:'导入的材料仅保存在本机。请重新检索并从公开结果中摘录。',s.origin==='public'?btn('revisit','打开原网页','gold',s.id):btn('exit','返回检索','gold'))}`
  return [left,mid,right]
}
function claimsView(){
  const c=selectedItem()
  const left=side('list','核对清单',p.claims.map(x=>item(x,status(vm.states[x.id]),latest(x).text,x.id+' · 第 '+latest(x).rev+' 版 · '+latest(x).links.length+' 个选段')).join(''),
    btn('newClaim','写一条结论','inline','','plus')+btn('batch','选段分析','inline','','spark'),'手写一条结论，或让 AI 根据选段生成初稿。')
  if(!c)return [left,empty('edit','先写一句能核对的话','每条结论分别关联原文。即使没有接入 AI，也可以手动完成核对。',btn('newClaim','新建结论','primary')),
    p.quotes.length?title('book','最近的摘录')+quoteCard(p.quotes[p.quotes.length-1]):empty('book','请先选择依据',disabledHint,btn('tab','查看资料','gold','sources'))]
  const v=latest(c),state=vm.states[c.id]
  const versions=c.versions.slice().reverse().map(x=>`<div class="entry"><small>第 ${x.rev} 版 · ${e(when(x.when))} · ${x.ai?'AI 初稿':'人工撰写'}</small>
    <p translate="no">${e(x.text)}</p><div class="caption">${e(x.reason||'初始版本')} · ${e(x.links.map(l=>l.quote+' '+l.relation).join('、'))}</div></div>`).join('')
  const decisions=c.decisions.slice().reverse().map(x=>`<small>${e(when(x.when))} · v${x.rev} · ${e(x.status)}</small><br>`).join('')
  const feedback=c.recheck||v.blocked||({'曾确认 · 检查受阻':'上次确认于 '+when(c.decisions.at(-1)?.when)+'。暂时无法核实最新版，保留历史记录，恢复后再比对。',检查受阻:'暂时无法核实原文，请待来源恢复后再确认。',待确认:'请读完原句、时间和限制条件，再决定是否采用。',存在冲突:'请对照不同来源，修订结论或更正冲突关系。',依据不足:'还没有原文明确支持这句话。',可采用:'已经人工确认。修改这句话或换版后需要重新核对。'})[state]
  const mid=`<div class="between">${title('edit',c.id+' · '+(v.ai?'AI 初稿':'人工撰写'))}${status(state)}</div>
    <h2 translate="no" class="claim">${e(v.text)}</h2><div class="caption">适用时间　${e(v.date||'未注明')}　·　第 ${v.rev} 版</div>
    ${v.reason?'<p translate="no">'+e(v.reason)+'</p>':''}
    <div class="note ${v.blocked||c.recheck?'warn':''}">${e(feedback)}</div>
    <details><summary>查看修订与确认记录</summary>${versions}${decisions}</details>
    <div class="actions spread">${btn('editClaim','修订','',c.id,'edit')}
    ${c.confirmed?btn('withdraw','撤销采用','',c.id,'back'):btn('confirm','人工确认','primary',c.id,'check',state!=='待确认')}</div>`
  const right=title('book','原文证据与出处')+(v.links.map(l=>quoteCard(find(p.quotes,l.quote),l.relation)).join('')||empty('book','尚未关联原文','点击修订，从本项目选取原句。',btn('editClaim','选择依据','gold',c.id)))
  return [left,mid,right]
}
function relationsView(){
  const r=selectedItem()
  const left=side('link','来源关系',p.relations.map(x=>item(x,status(x.status),x.from+' → '+x.to,x.kind+' · '+x.date)).join(''),
    btn('newRelation','新增关系','inline','','plus'),'记录组织、仓库、网址和作品之间可核对的联系。')
  if(!r)return [left,empty('link','用原文说明关系','例如，仓库记录的所有者字段可以说明该仓库属于哪个组织。',btn('newRelation','新增关系','primary')),
    empty('book','名称相近仍需核对','平台标识、仓库路径、分叉关系和原文都可以留作依据。')]
  const s=find(p.sources,r.source),q=find(p.quotes,r.quote)
  const related=p.claims.filter(c=>latest(c).links.some(l=>r.quote?l.quote===r.quote:find(p.quotes,l.quote)?.source===s.id))
  return [left,`<div class="between">${title('link','关系方向')}${status(r.status)}</div>
    <h2>${e(r.from)}</h2><p class="gold">${e(r.fromType+'　→　'+r.kind+'　→　'+r.toType)}</p><h2>${e(r.to)}</h2>
    <p class="muted">${e(r.date)}${r.replaces?' · 修正自 '+e(r.replaces):''}</p>${line}
    <h3>使用同一依据的结论</h3>${related.map(c=>btn('goClaim',latest(c).text,'inline',c.id)).join('')||'<p class="muted">暂时没有关联结论。</p>'}
    <div class="actions">${r.status!=='已撤销'?(r.status!=='人工确认'?btn('reviewRelation','人工确认','primary',r.id):'')+btn('editRelation','更正','',r.id)+btn('undoRelation','撤销关系','',r.id):''}</div>`,
    title('book','关系依据')+`<h3 translate="no">${e(s.title)}</h3><p translate="no">${e(r.basis)}</p>`+(q?quoteCard(q,'',false):sourceLink(s))]
}
function watchesView(){
  const s=selectedItem()
  const alerts=id=>p.changes.filter(n=>n.sub===id&&!n.read).length
  const state=w=>status(w.accountReview?'本机复核':w.state)
  const left=side('bell','订阅管理',p.subscriptions.map(w=>item(w,state(w)+(alerts(w.id)?'　● '+alerts(w.id):''),find(p.sources,w.source).title,
    w.accountReview?'账号订阅 · 本机复核':(w.type==='github'?'发布记录':w.quote)+' · '+freq[w.frequency])).join(''),btn('tab','从资料中订阅','inline','sources','plus'),'尚未订阅。每个项目可启用 10 项。')
  if(!s)return [left,empty('bell','只跟踪重要变化','在资料中选择网页原文或 GitHub 仓库。明确同意后，才会按计划检查。',btn('tab','选择资料','primary','sources')),
    empty('clock','在应用内查看提醒','应用运行期间检查到期项，重开后补查一次。订阅不会调用 AI 或发送系统通知。')]
  const src=find(p.sources,s.source),q=find(p.quotes,s.quote)
  const changes=p.changes.filter(n=>n.sub===s.id).reverse().map(n=>`<div class="evidence"><div class="between"><b class="${n.failure?'warn':'gold'}">${e(n.reason)}</b>
    ${!n.read?btn('read','已读','small',n.id):''}</div><small>${e(when(n.when))}</small>
    ${n.before?'<small>旧版</small><blockquote>'+e(n.before)+'</blockquote>':''}
    ${n.after?'<small>本次检查</small><blockquote>'+e(n.after)+'</blockquote>':''}
    ${s.accountReview&&n.before&&n.before===n.after?'<p class="caption">两次展示的片段相同。请打开仓库的发布记录，核对完整说明和格式变化。</p>':''}
    ${!n.failure?'<p class="caption">影响已确认结论 '+n.affected.length+' 条</p>':''}
    ${n.affected.map(id=>btn('goClaim',latest(find(p.claims,id)).text,'inline',id)).join('')}</div>`).join('')
  const mid=`<div class="between">${title('bell',q?'关注的选段 '+s.quote:'GitHub 发布记录')}${state(s)}</div>
    <h2 translate="no">${e(src.title)}</h2>${sourceLink(src)}
    <div class="note ${s.failures?'warn':''}">${e(s.lastState)}</div>
    <div class="stack tight"><small>最近尝试　${e(when(s.lastAttempt))}</small><small>上次成功　${e(when(s.lastSuccess))}</small>
    <small>${s.accountReview?'从账号订阅手动导入的版本记录':e(freq[s.frequency])+(s.prerelease?' · 包含预发布':'')+' · 仅在应用运行时检查'}</small></div>
    ${s.accountReview?'<p class="caption">此处保留复核记录。要更新差异，请在订阅该仓库的账号中点击「到项目复核」。</p>':s.state!=='已取消'?drop('frequency','检查频率',freq,s.frequency)+`<div class="actions">
    ${btn('frequency','保存频率','small',s.id)}${s.state==='监测中'?btn('checkNow','立即检查','primary',s.id)+btn('pause','暂停','',s.id):btn('resume','恢复','gold',s.id)}
    ${btn('cancelWatch','取消订阅','subtle',s.id)}</div>`:''}`
  return [left,mid,title('clock','变化对照')+(changes||'<p class="muted">还没有变化提醒。</p>')+(q?quoteCard(q,'',false):'')]
}
function nameDialog(copy=false){
  modal(copy?'另存项目副本':p.id?'编辑研究项目':'保存为本机项目',
    textField('projectName','项目名称',copy?p.name+' · 副本':p.name==='临时研究'?'':p.name,'如 Swift 仓库迁移核对',100)+
    textArea('objective','研究目标',p.objective,'这次要核实哪几个问题？',600)+
    `<p class="caption">${copy?'副本的订阅会暂停。':''}保存后，同一项目内的检索、摘录和决定会自动写入本机。可随时从项目库新建临时研究。</p>`,
    btn('close','取消')+btn(copy?'saveCopy':'saveName','保存项目','primary','','save'))
  $('projectName').focus()
}
function editClaim(id,initialQuote){
  if(!p.quotes.length&&!p.sources.length)throw Error('请先检索并保存至少一份资料。')
  const c=find(p.claims,id),v=c?latest(c):null
  const links=v?.links||[]
  const rows=p.quotes.filter(q=>q.state==='current'&&!q.superseded).map(q=>{
    const selected=links.find(l=>l.quote===q.id)?.relation|| (q.id===initialQuote?'支持':'')
    return `<div class="fieldgroup"><div class="between"><span>${e(q.id)} · ${e(find(p.sources,q.source).site)}</span>
      <label>证据关系<select class="relation" data-quote="${e(q.id)}">${options({'':'不引用',支持:'支持',冲突:'冲突',仅提及:'仅提及',不足:'不足'},selected)}</select></label>
      </div>${quoteBody(q)}</div>`
  }).join('')
  modal(c?'修订 '+id+' · 第 '+(v.rev+1)+' 版':'写一条结论',
    textArea('claimText','结论 · 每次只核对一句话',v?.text,'准确写出事实，保留时间、适用条件和限制。')+
    textField('claimDate','适用时间',v?.date,'如 2024 年 6 月 10 日或指定版本',100)+
    textField('claimReason',c?'修订理由 · 必填':'记录理由','','说明原文能证明什么',400)+
    (c?'<p class="caption">过去的版本和确认记录将保留。本次修改需重新人工确认。</p>':'')+
    title('book','关联原文')+(rows||'<p>可以先记下问题，补齐原文前不会进入正式正文。</p>'),
    btn('close','取消')+btn('saveClaim','保存待核结论','primary',id||''),true)
  $('claimText').focus()
}
function relationDialog(id,source,quote){
  if(!p.sources.length)throw Error('请先检索或导入资料。')
  const r=find(p.relations,id),s=find(p.sources,r?.source||source)||p.sources[0]
  const sourceMap=Object.fromEntries(p.sources.map(v=>[v.id,v.id+'  '+v.title.slice(0,54)]))
  const quoteMap=Object.fromEntries(p.quotes.filter(v=>v.state==='current').map(v=>[v.id,v.id+'  '+v.exact.slice(0,48)]))
  modal(r?'更正关系':'新增关系',
    `<div class="grid2">${drop('fromType','起点类型',typeNames,r?.fromType||'网址')}${textField('from','起点',r?.from||s.url,'',320)}
    ${drop('toType','终点类型',typeNames,r?.toType)}${textField('to','终点',r?.to,'项目、组织名或标准标识',320)}
    ${textField('kind','关系方向',r?.kind||'指向','如 属于、分叉自、疑似转载',60)}${textField('relationDate','依据日期',r?.date||date(new Date().toISOString()))}</div>`+
    drop('rSource','平台来源',sourceMap,s.id)+drop('rQuote','引用原文',{'':'使用平台字段',...quoteMap},r?.quote||quote)+
    textField('basis','平台字段或补充说明',r?.basis,'例如 owner.login = swiftlang',300)+
    '<p class="caption">选择原文后以该段所属页面为准。保存为候选关系，再人工确认。</p>',
    btn('close','取消')+btn('saveRelation','保存候选','primary',id||''))
}
function watchDialog(id,repo=false,resume=false){
  if(!p.id){nameDialog();note('请先保存项目，再从资料中选择订阅。');return}
  const old=resume?find(p.subscriptions,id):null
  const q=repo?null:find(p.quotes,old?.quote||id),s=find(p.sources,old?.source||q?.source||id)
  const target=repo?s.url.replace(/^https:\/\/github\.com\/(.*?)\/?$/,'https://api.github.com/repos/$1/releases?per_page=100'):q.url
  modal(resume?'恢复订阅':repo?'订阅 GitHub 正式版本':'订阅所选原文',
    `<h3 translate="no">${e(s.title)}</h3><p class="caption">请求地址</p><p>${e(target)}</p>`+
    (q?quoteBody(q):check('pre','包含预发布版本',!!old?.prerelease))+
    drop('watchFrequency','检查频率',freq,old?.frequency||'day')+
    '<p class="caption">只向上述目标请求公开内容，站点会收到你的网络地址。首次成功记录基线。后续仅在应用运行时检查并在这里提醒。不会把内容交给 AI。</p>',
    btn('close','取消')+btn(resume?'resumeApproved':repo?'watchRepoApproved':'watchQuoteApproved',resume?'同意并恢复':'同意并订阅','primary',id,'bell'))
  if(resume&&$('pre'))$('pre').disabled=true
}
function captureDialog(){
  const cap=vm.capture,s=find(p.sources,cap.source)
  const prior=Object.fromEntries(p.quotes.filter(q=>q.source===s.id&&!q.superseded).map(q=>[q.id,q.id+'  '+q.exact.slice(0,42)]))
  modal(cap.selection?'核对所选原文':'从本页正文中选择原文',
    `<div class="between"><b>${e(s.site)}</b><small>保存至　${e(p.name)} · ${p.id?'本机':'临时'}</small></div><p class="caption">${e(cap.url)}</p>`+
    (cap.selection?quoteBody(cap.selection):`<textarea id="textSource" aria-label="本页正文" readonly>${e(cap.text)}</textarea><div id="selectedText" class="muted">拖动选择 1 至 600 字，只保留选区和少量上下文。</div>`)+
    (Object.keys(prior).length?drop('replaceQuote','保存方式',{'':'新增独立选段',...Object.fromEntries(Object.entries(prior).map(([k,v])=>[k,'替换并保留旧版 · '+v]))}):'')+
    '<p class="caption">请核对上下文及否定词。只有在下一步主动选段并确认，才会向 AI 发送内容。</p>',
    btn('cancelSensitive','取消')+btn('keep','仅保存选段','primary','','save'),true)
  if($('textSource')){
    let token=0
    const update=async()=>{
      const source=$('textSource'),n=++token
      if(!source)return
      const {selectionStart:start,selectionEnd:end}=source
      if(!end||end===start)return
      try{
        const q=await call('extract',{start,end})
        if(n===token&&$('selectedText'))PuerMarkup.render($('selectedText'),quoteBody(q))
      }catch(err){if($('selectedText'))$('selectedText').textContent=err.message}
    }
    $('textSource').onselect=update
  }
}
function batchDialog(){
  const items=p.quotes.filter(q=>q.remote&&q.state==='current'&&!q.superseded&&find(p.sources,q.source).origin==='public')
  const list=items.map(q=>`<label class="check entry"><input type="checkbox" class="batch" value="${q.id}" ${picked.has(q.id)?'checked':''}>
    <span><b>${q.id} · ${e(find(p.sources,q.source).site)}</b><br>${e(q.exact)}</span></label>`).join('')
  modal('选择原文交给 AI',
    `<p>本次使用　<b class="gold">${e(vm.provider||'未连接')}</b></p>`+
    (!vm.provider?'<p class="note">先返回检索，选择「接入 AI」并完成验证，也可以继续手动撰写结论。</p>':'')+
    '<p class="caption">每批最多 10 段，每段最多 600 字。仅允许从公开检索中直接提取的选段。导入、跨项目复用和已失效的摘录都不会发送。</p>'+
    (vm.presidio?`<div class="note">下一步会先向已配置的 Presidio 服务 ${e(vm.presidio)} 发送经过本机遮盖的选段，完成脱敏后再由你核对发送给 AI 的内容。</div>`:'')+
    (list||'<p>当前没有可发送的选段。'+disabledHint+'</p>'),
    btn('close','暂不发送')+btn('prepareAI',vm.presidio?'同意脱敏并预览':'预览发送内容','primary','','eye',!items.length||!vm.provider))
}
function reportDialog(report,historical=false){
  const list=report.accepted.map((c,i)=>`<div class="entry"><h3>${c.unavailable?'<span class="warn">历史结论，检查受阻</span> ':''}${i+1}　${e(c.text)} ${c.numbers.map(n=>btn('ref','['+n+']','inline',String(n))).join('')}</h3><small>${e(c.date||'适用时间未注明')} · ${e(c.id)} 第 ${c.rev} 版 · 确认于 ${e(when(c.confirmed))}</small></div>`).join('')
  const refs=report.refs.map((r,i)=>`<div class="evidence" id="ref${i+1}"><b>[${i+1}]　${e(r.title)}</b>
    <blockquote>${e(r.exact)}</blockquote>${btn('external',r.url,'inline link',r.source,'open')}<small>${e(r.quote)} 第 ${r.version} 版 · 摘于 ${e(when(r.when))}
    ${r.unavailable?' · 最近检查受阻，上次成功 '+e(when(r.lastCheck)):''}</small></div>`).join('')
  const materials=report.materials.map(m=>`<div class="entry"><b translate="no">${e(m.title)}</b>${m.bibliography?'<p class="caption">'+e(m.bibliography)+'</p>':''}<br>${btn('external',m.url,'inline',m.source,'open')}</div>`).join('')
  modal(historical?'历史报告 · '+date(report.when):list?'可采用报告':'资料清单',
    `<h2 translate="no">${e(report.name)}</h2><p class="caption">${e(report.objective)}</p>`+
    (report.imported?'<p class="note warn">导入的历史快照，未在本机复核。</p>':'')+
    (list?list+title('book','来源与原文')+refs:'<p class="note">目前没有符合条件的结论。可以先导出资料清单，核对后再生成正文。</p>'+materials)+
    (historical?'':check('pending','另附未决问题，与正式正文分开',!!report.questions.length))+
    report.questions.map(q=>`<div class="entry">${status(q.status)}　${e(q.text)}</div>`).join(''),
    btn('close','返回')+btn('exportWord','导出 Word','primary',historical?report.id:'','file',!!report.imported||!(list||materials)),true)
  if($('pending'))$('pending').onchange=async()=>reportDialog(await call('preview',{pending:tick('pending')}))
}
async function manage(archive=false){
  const projects=archive?await call('archived'):vm.projects
  const entries=projects.map(o=>`<div class="entry between"><div class="fill"><h3><span translate="no">${e(o.name)}</span> ${p.id===o.id?'<small class="good">当前</small>':''}</h3>
    ${o.broken?'':`<p class="caption">${o.sources} 份资料　·　${o.confirmed} 条可采用　·　${o.pending} 条待处理　${o.alerts?' · '+o.alerts+' 条提醒':''}</p><small>更新于 ${e(when(o.updated))}</small>`}</div>
    <div class="actions">${archive?btn('unarchive','恢复项目','small',o.id):
    (p.id===o.id?'':btn('archiveProject','归档','subtle small',o.id))+btn('recover','上一版','small',o.id)+(o.broken||p.id===o.id?'':btn('open','打开','gold',o.id))}</div></div>`).join('')
  modal(archive?'已归档项目':'本机项目库',
    (archive?'':`<div class="actions">${btn('name',p.id?'编辑项目':'保存为项目','gold','','save')}${p.id?btn('copy','另存副本'):''}${btn('load','导入 JSON 或 CSV')}${btn('exportJSON','导出项目 JSON')}</div>
    <div class="caption">保存后自动记录检索。上一版恢复为单独副本。归档会暂停后台检查，可随时恢复。</div>`)+
    (entries||'<p class="muted">这里还没有项目。</p>'),
    (archive?btn('manage','返回项目库'):btn('archived','查看归档','subtle')+btn('new','新建临时研究','primary','','plus')),true)
}
function switchProject(action,id){
  if(p.id||!p.sources.length&&!p.rounds.length&&!p.claims.length)return switchNow(action,id)
  modal('保留当前临时研究吗？','<p>切换后未保存的检索、摘录和结论将从这次会话中清除。</p>',
    btn('close','取消')+btn('discard'+action,'放弃临时内容并继续','',id)+btn('name','先保存项目','primary'))
}
async function switchNow(action,id){
  await call(action,{id,discard:true,confirmed:true})
  selected={};tab='sources';picked.clear();close();await refresh()
  if(p.claims.length){
    const first=p.claims.find(o=>vm.states[o.id]!=='可采用')
    if(first){tab='claims';selected.claims=first.id;render()}
  }
}
async function libraryDialog(){
  modal('查找与复用',`<div class="grid2">${textField('keyword','标题、网址、选段或备注','','输入关键词')}
    ${drop('projectFilter','项目',{'':'全部本机项目',...Object.fromEntries(vm.projects.map(o=>[o.id,o.name]))})}
    ${textField('site','域名','','如 github.com')}${textField('org','组织或项目','','如 swiftlang')}
    <label>收录日期<input type="date" id="foundDate"></label>${drop('reviewFilter','资料相关性',{'':'全部',...Object.fromEntries(marks.map(k=>[k,k]))})}</div>
    <div class="between"><p class="caption">只复制选定的资料和摘录。原有结论、确认和订阅不会转入。</p>${btn('searchLib','查找','gold','','search')}</div><div id="matches"></div>`,btn('close','完成'),true)
  await searchLibrary()
}
async function searchLibrary(){
  const rows=await call('library',{keyword:val('keyword'),org:val('org'),state:val('reviewFilter'),project:val('projectFilter'),site:val('site'),date:val('foundDate')})
  if(!$('matches'))return
  PuerMarkup.render($('matches'),rows.map(r=>`<div class="entry between"><div class="fill"><b translate="no">${e(r.title)}</b><div class="caption">${e(r.name)} · ${r.excerpts} 个选段 · ${e(r.review)}</div><small>${e(r.url)}</small></div>
    ${r.project===p.id?btn('source','查看','',r.id):btn('reuse','复用到当前项目','gold',r.project+'/'+r.id)}</div>`).join('')||'<p class="muted">没有符合条件的已保存资料。</p>')
}
function importDialog(result){
  if(!result)return
  if(result.kind==='csv'){
    modal('预览清单差异',`<p>新增 ${result.added} 条，合并 ${result.merge} 条，跳过 ${result.skipped} 条。</p>
    <p class="caption">保留旧标记及来源。导入内容仅供本机核对，原文件保持不变。</p>`+
    result.examples.map(x=>`<div class="entry"><b translate="no">${e(x.title)}</b><br><small>${e(x.url)}　${e(x.oldReview)}</small></div>`).join(''),
    btn('cancelSensitive','取消')+btn('mergeCSV','确认导入','primary','','',!result.count))
  }else modal('预览交换项目',`<h3 translate="no">${e(result.name)}</h3><p>${result.sources} 份资料　·　${result.quotes} 个摘录　·　${result.reports} 份历史报告</p>
    <p class="note">作为临时项目打开，原文件保持不变。已有的 ${result.subscriptions} 项订阅不会联网，原结论需在本机重新确认。</p>`,
    btn('cancelSensitive','取消')+btn('importNow','确认打开','primary'))
}
function rounds(){
  const list=p.rounds.slice().reverse().map(r=>`<details class="entry"><summary>${e(r.words.join(' / '))}　·　${r.sources.length} 份资料  ${r.supplement?' · 补查':''}</summary>
  <small>${e(when(r.started))}　·　${e(r.rule)}　·　${e(({general:'综合',organization:'组织',repository:'仓库',academic:'学术'})[r.task])}</small>
  ${r.attempts.map(a=>`<div class="entry"><b>${e(titles[a.engine])}</b>　${e(a.word)}　${e(a.status)}<br><small>第 ${e(a.attempt)} 次　·　${r.task==='academic'&&!a.perSource?'旧记录 · 整轮耗时 ':''}${e(a.elapsed)} ms</small></div>`).join('')}</details>`).join('')
  modal('已确认的检索记录',list||'<p>暂无检索记录。</p>',btn('close','返回'))
}
function historyDialog(){
  modal('历史报告',p.reports.slice().reverse().map(h=>`<button class="item" data-do="past" data-id="${h.id}"><b translate="no">${e(h.name)}</b><span>${h.accepted.length} 条结论 · ${h.refs.length} 个引用 · ${e(when(h.when))}${h.imported?' · 导入':''}</span></button>`).join('')||
    '<p>导出 Word 时保留项目内的版本快照。后续修改不会改写旧报告。</p>',btn('close','返回'))
}
async function execute(action,id){
  const c=find(p.claims,id)
  const go=(view,target)=>{tab=view;if(target)selected[view]=target;close();render()}
  const commit=async(op,d,message,view,select)=>{
    const value=await call(op,d)
    if(view){tab=view;selected[view]=select||value}
    close();await refresh();if(message)note(message)
    return value
  }
  switch(action){
    case 'connections':if(tab!=='privacy')ResearchDiagnostic.open();return
    case 'tab':
      if(id===tab||typeof id!=='string')return
      if(vm.route==='identity'?!['identity','privacy'].includes(id):!Object.hasOwn(names,id))return
      return go(id)
    case 'choose':return go(tab,id)
    case 'goClaim':return go('claims',id)
    case 'source':return go('sources',id)
    case 'exit':teardown();return call('exit')
    case 'close':
      if($('textSource')||$('dialog').querySelector('[data-do=sendAI],[data-do=keep],[data-do=mergeCSV],[data-do=importNow]'))await call('cancel')
      close();return
    case 'cancelSensitive':await call('cancel');close();return
    case 'external':case 'revisit':return call(action,{id})
    case 'manage':return manage()
    case 'archived':return manage(true)
    case 'name':return nameDialog()
    case 'copy':return nameDialog(true)
    case 'saveName':case 'saveCopy':
      return commit('save',{name:val('projectName'),objective:val('objective'),asCopy:action==='saveCopy'},'项目已保存到本机。')
    case 'new':case 'open':case 'recover':case 'importNow':return switchProject(action,id)
    case 'discardopen':case 'discardnew':case 'discardimportNow':case 'discardrecover':return switchNow(action.slice(7),id)
    case 'archiveProject':{
      const deps=await call('dependencies',{id})
      return modal('归档这个项目？','<p>可从已归档列表恢复。归档期间不检查订阅，恢复后继续原有计划。</p>'+
        (deps.length?'<p>这些项目已复用其中的资料，副本将保留。</p>'+deps.map(v=>`<p>${e(v.name)} · ${e(v.source)} → ${e(v.local)}</p>`).join(''):'<p>没有其他项目引用它。</p>'),
        btn('close','取消')+btn('archiveApproved','确认归档','primary',id))
    }
    case 'archiveApproved':case 'unarchive':
      await commit(action==='unarchive'?'restoreProject':'archiveProject',{id,confirmed:true});return manage()
    case 'rounds':return rounds()
    case 'history':return historyDialog()
    case 'library':return libraryDialog()
    case 'searchLib':return searchLibrary()
    case 'reuse':{
      const [project,source]=id.split('/')
      return commit('reuse',{project,source},'资料已复用。结论需重新判断。','sources')
    }
    case 'load':return importDialog(await call('pickFile'))
    case 'mergeCSV':return commit('importNow',{confirmed:true},'清单与原标记已导入。','sources',p.sources[0]?.id)
    case 'exportJSON':
      if(await call('exportJSON'))note('项目已导出，请妥善保管其中的个人备注。')
      return
    case 'annotate':return commit('annotate',{id,note:val('note'),review:val('review')},'资料标记已保存。')
    case 'keep':{
      const source=$('textSource')
      const qid=await commit('keep',{replaces:val('replaceQuote'),start:source?.selectionStart,end:source?.selectionEnd},'已保存原文。','sources',vm.capture.source)
      picked.add(qid);render();return
    }
    case 'newClaim':return editClaim('',id)
    case 'editClaim':return editClaim(id)
    case 'saveClaim':{
      const links=all('select.relation').filter(el=>el.value).map(el=>{
        const quote=el.dataset.quote
        return {quote,version:find(p.quotes,quote).version,relation:el.value}
      })
      return commit('revise',{id,rev:c?latest(c).rev:0,reason:val('claimReason'),date:val('claimDate'),text:val('claimText'),links},'已保存。请对照原文后单独确认。','claims')
    }
    case 'confirm':
      return modal('采用这句结论？',`<h3>${e(latest(c).text)}</h3>`+latest(c).links.filter(l=>l.relation==='支持').map(l=>quoteBody(find(p.quotes,l.quote))).join('')+
        '<p class="caption">确认时间、措辞和证据都准确后，这句话将纳入新报告。</p>',btn('close','继续核对')+btn('approveClaim','确认采用','primary',id,'check'))
    case 'approveClaim':return commit('confirm',{id,rev:latest(c).rev,human:true},'已纳入可采用报告。')
    case 'withdraw':return commit('withdraw',{id},'已从新报告撤回，历史报告保持原样。')
    case 'newRelation':return relationDialog('',id,'')
    case 'editRelation':return relationDialog(id)
    case 'relationQuote':return relationDialog('',find(p.quotes,id).source,id)
    case 'saveRelation':return commit('relate',{from:val('from'),fromType:val('fromType'),to:val('to'),toType:val('toType'),
      kind:val('kind'),source:val('rSource'),date:val('relationDate'),quote:val('rQuote'),basis:val('basis'),replaces:id},'已保存候选关系。','relations')
    case 'reviewRelation':case 'undoRelation':case 'read':return commit(action,{id})
    case 'watchQuote':return watchDialog(id)
    case 'watchRepo':return watchDialog(id,true)
    case 'resume':return watchDialog(id,find(p.subscriptions,id).type==='github',true)
    case 'watchRepoApproved':case 'watchQuoteApproved':{
      const repo=action==='watchRepoApproved'
      const obj={type:repo?'github':'web',source:repo?id:find(p.quotes,id).source,quote:repo?'':id,
        prerelease:tick('pre'),consent:true,frequency:val('watchFrequency')}
      const sub=await commit('watch',obj,'正在记录初始版本…','subscriptions')
      await call('checkNow',{id:sub});await refresh()
      return note(find(p.subscriptions,sub).lastState)
    }
    case 'resumeApproved':return commit('adjust',{id,action:'resume',consent:true,frequency:val('watchFrequency')},'已恢复订阅。')
    case 'cancelWatch':return modal('停止订阅？','<p>取消后不会再检查。以前的记录会保留，之后也可以重新订阅。</p>',btn('close','保留')+btn('cancelApproved','确认取消','gold',id))
    case 'cancelApproved':return commit('adjust',{id,action:'cancel'},'订阅已取消。')
    case 'pause':return commit('adjust',{id,action:'pause'},'订阅已暂停。')
    case 'frequency':return commit('adjust',{id,frequency:val('frequency')},'检查频率已更新。')
    case 'checkNow':
      note('正在复查已授权的来源…');await call('checkNow',{id});await refresh();return note(find(p.subscriptions,id).lastState)
    case 'batch':return batchDialog()
    case 'prepareAI':{
      const ids=all('.batch:checked').map(x=>x.value)
      picked=new Set(ids)
      const data=await call('prepareAI',{ids,presidio:!!vm.presidio})
      return modal('预览本次发送',`<p>将交给 <b class="gold">${e(data.provider)}</b>，共 ${data.count} 个选段。</p>
      <pre>${e(data.prompt)}</pre><p class="caption">只同意这一次，可能消耗云端额度。关闭后不会继续发送，已发送的内容无法从本机撤回。</p>`,
      btn('cancelSensitive','取消')+btn('sendAI','同意并生成初稿','primary','','spark'),true)
    }
    case 'sendAI':{
      modal('AI 正在核对选段','<progress></progress><p>等待云端回复。收到后会检查引用编号、原文版本和证据关系。</p>',btn('stopAI','停止等待'))
      const ids=await call('sendAI',{confirmed:true})
      close();tab='claims';selected.claims=ids[0];picked.clear();await refresh()
      return note(ids.length?'已生成 '+ids.length+' 条初稿，需逐句核对。':'所选材料尚不足以形成结论。')
    }
    case 'report':return reportDialog(await call('preview'))
    case 'past':return reportDialog(await call('preview',{id}),true)
    case 'ref':$('ref'+id)?.scrollIntoView({behavior:'smooth'});return
    case 'exportWord':{
      const ok=await call('exportWord',{id,pending:tick('pending'),revision:vm.revision})
      if(ok){close();await refresh();note('已导出 Word 文档。')}
      return
    }
  }
}
let waitingAI=false
async function run(action,id=''){
  if(busy){
    if(waitingAI&&(action==='stopAI'||action==='close')){await call('stopAI').catch(()=>{});close()}
    return
  }
  busy=true;waitingAI=action==='sendAI'
  try{await execute(action,id)}
  catch(error){
    if(waitingAI){close();await refresh().catch(()=>{})}
    note(error.message||'未能完成操作。')
  }finally{busy=false;waitingAI=false}
}
document.addEventListener('click',event=>{
  const button=event.target.closest('button[data-do]')
  if(button&&!button.disabled)run(button.dataset.do,button.dataset.id||'')
})
$('dialog').addEventListener('cancel',event=>{event.preventDefault();run('close')})
document.addEventListener('keydown',event=>{
  if(event.isComposing||$('connections').open)return
  if(event.key==='Escape'&&!$('dialog').open){event.preventDefault();run('exit')}
  if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='s'&&!$('dialog').open){event.preventDefault();if(tab!=='privacy'&&tab!=='identity'&&tab!=='scholar')run('name')}
  if(event.key==='Enter'&&event.target.id==='keyword'){event.preventDefault();run('searchLib')}
})
window.addEventListener('pagehide',teardown)
async function start(){
  await loadState()
  if(!vm.capture&&['identity','privacy','scholar'].includes(vm.route))tab=vm.route
  render()
  if(vm.capture)captureDialog()
  else if(vm.route==='connections')ResearchDiagnostic.open()
  else if(vm.route==='manage')await manage()
  else if(vm.route==='subscriptions'){tab='subscriptions';render()}
  else if(vm.route==='claims'){tab='claims';render()}
  document.body.dataset.ready='true'
}
start().catch(err=>{note(err.message);$('main').textContent='项目未载入，请返回检索再试一次。'})
