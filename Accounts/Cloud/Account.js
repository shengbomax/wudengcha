'use strict'
;(() => {
  const $ = id => document.getElementById(id)
  const esc = input => String(input??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[x])
  const value = id => $(id)?.value || ''
  const version='0.6.5'
  const lang=window.PuerLocale?'<button type="button" class="small language" data-action="language" data-language>English</button>':''
  const time = ms => !ms ? '尚无记录' : new Date(ms).toLocaleString(window.PuerLocale?.code==='en'?'en-US':'zh-CN',{month:'long',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})
  const icons = {
    mail:'M3 5H21V19H3ZM3 6L12 13L21 6',
    lock:'M5 10H19V21H5ZM8 10V7A4 4 0 0 1 16 7V10M12 14V17',
    shield:'M12 2L20 5V11C20 17 15 20 12 22C9 20 4 17 4 11V5ZM9 12L11 14L15 9',
    eye:'M2 12Q12 -3 22 12Q12 27 2 12ZM15 12A3 3 0 1 1 9 12A3 3 0 1 1 15 12',
    hidden:'M3 3L21 21M9 5Q16 3 22 12Q21 14 19 16M6 6L2 12Q8 21 16 18M9 10Q7 15 14 15',
    device:'M4 4H20V16H4ZM2 20H22',
    user:'M16 8A4 4 0 1 1 8 8A4 4 0 1 1 16 8M4 21V19Q4 15 12 15Q20 15 20 19V21',
    exit:'M11 4H4V20H11M10 12H22M17 7L22 12L17 17',
    bell:'M4 17H20L18 14V9A6 6 0 0 0 6 9V14ZM12 3V2M10 20Q12 23 14 20',
    box:'M3 14L6 4H18L21 14V20H3ZM3 14H9L10 16H14L15 14H21',
    back:'M20 12H4M11 5L4 12L11 19', close:'M5 5L19 19M19 5L5 19',
    check:'M4 12L10 18L20 6', plus:'M4 12H20M12 4V20',
    refresh:'M20 10A8 8 0 0 0 5 8L3 11M3 5V11H9M4 14A8 8 0 0 0 19 16L21 13M21 19V13H15',
    book:'M3 4Q8 3 12 5Q17 3 21 4V20Q17 19 12 21Q8 19 3 20ZM12 5V21'
  }
  const icon = (name, cls='') => icons[name]?`<svg aria-hidden="true" class="ic ${cls}" viewBox="0 0 24 24"><path d="${icons[name]}"/></svg>`:''
  const btn = (action,label,style='',symbol='',id='') => `<button type="button" class="${style}" data-action="${action}" data-id="${esc(id)}">${icon(symbol)}${esc(label)}</button>`
  const submit = label => `<button type="submit" class="ts-button primary">${esc(label)}</button>`
  const errorArea = '<p class="error" role="alert" aria-live="assertive"></p>'
  const hint = '15 至 64 位，含大小写英文字母、数字和符号。'
  const demoRepo = 'example/training-notes'
  let mode='login', email='', profile, view='watches', box, devices=[], busy=false, messageTimer
  let codeRequested=false, currentAction='', currentID='', lastControl, inGuest=false
  const labels={watches:'我的订阅',notices:'提醒收件箱',security:'账号与安全'}
  function clearNote() {
    clearTimeout(messageTimer)
    $('notice').hidden=true
  }
  function note(text) {
    clearNote()
    $('notice').textContent=text
    $('notice').hidden=false
    messageTimer=setTimeout(()=>$('notice').hidden=true,4300)
  }
  async function api(action,data={}) {
    const req={action,data}
    const raw=window.puerAccount ? await window.puerAccount.call(req) :
      await window.webkit.messageHandlers.puerAccount.postMessage(req)
    const reply=typeof raw==='string'?JSON.parse(raw):raw
    if (!reply?.ok) {
      const err = Error(reply?.error || '操作未完成，请重试。')
      err.code=reply?.code
      throw err
    }
    return reply.value
  }
  function report(err) {
    if (err.code==='cancelled') return
    const text=/^[\u3400-\u9fff]/.test(err.message) ? err.message : '云端账号服务暂不可用，请检查网络后重试。'
    const error=($('dialog').open?$('dialog'):$('root')).querySelector('.error')
    if (error) {error.textContent=text;error.scrollIntoView({block:'nearest'})}
    else note(text)
  }
  async function perform(work) {
    if (busy) return
    busy=true
    const active=document.activeElement
    const region=$('dialog').open?$('dialog'):$('root')
    const buttons=[...region.querySelectorAll('button:not(:disabled)')]
    for (const el of buttons) el.disabled=true
    region.setAttribute('aria-busy','true')
    const error=region.querySelector('.error')
    if (error) error.textContent=''
    const delay=setTimeout(()=>{if (busy) note('正在处理，请稍候…')},850)
    try {await work()} catch(err) {report(err)}
    finally {
      clearTimeout(delay)
      if ($('notice').textContent===(window.PuerLocale?.translate('正在处理，请稍候…')||'正在处理，请稍候…')) $('notice').hidden=true
      for (const el of buttons) if (el.isConnected) el.disabled=false
      region.removeAttribute('aria-busy')
      busy=false
      if (active?.isConnected && document.activeElement===document.body) active.focus({preventScroll:true})
    }
  }
  const emailField=()=>`<div class="field"><label class="label" for="email">邮箱地址</label>
    <div class="inputBox">${icon('mail')}<input id="email" name="email" type="email" placeholder="name@example.com" value="${esc(email)}" maxlength="254" spellcheck="false" autocapitalize="none" autocomplete="username" required></div></div>`
  function secretField(id,label,placeholder,options={}) {
    const current=id==='current'||(id==='password'&&mode==='login'&&!profile)
    const auto=current?'current-password':'new-password'
    return `<div class="field"><div class="between"><label class="label" for="${id}">${label}</label>${options.forgot?btn('reset','忘记密码？','link'):''}</div>
      <div class="inputBox">${icon('lock')}<input id="${id}" name="${id}" type="password" placeholder="${placeholder}" maxlength="256" autocomplete="${auto}" spellcheck="false" required>
        <button type="button" class="soft" data-action="reveal" data-id="${id}" aria-label="显示${label}" aria-pressed="false">${icon('eye')}</button></div>
      ${options.hint?'<small>'+hint+'</small>':''}</div>`
  }
  const passwords=()=>secretField('password','设置密码','请输入新密码',{hint:true})+
    secretField('repeat','确认密码','再次输入密码')
  function authScreen(next='login',message='') {
    clearNote()
    mode=next;profile=null
    const login=mode==='login',reset=mode==='reset',create=mode==='register'
    const title=login?'登录普尔查':reset?'重设密码':'注册普尔查账号'
    const words=login?'使用邮箱和密码，继续你的研究。':reset?'向注册邮箱发送验证码，设置新密码。':'先设置密码，再到邮箱查收验证码。'
    const code=`<div class="field"><label class="label" for="code">邮箱验证码</label>
      <div class="codeRow"><input id="code" name="code" placeholder="6 位数字" inputmode="numeric" pattern="[0-9]{6}" autocomplete="one-time-code" maxlength="6" required>
        ${btn('send-code',codeRequested?'重新获取':'获取验证码')}</div>
      <div id="mailbox" class="mailNote between" role="status" ${codeRequested?'':'hidden'}>
        <span class="caption">请查收验证邮件，验证码 10 分钟内有效。</span></div></div>`
    PuerMarkup.render($('root'),`<section class="auth">
      <div class="scene"><div class="brand"><strong>普尔查</strong><span>puer</span></div>
        <p class="motto">从零散线索中，<br>找到值得相信的出处。</p></div>
      <div class="panel ${login?'':'compact'}">
        <div class="top between"><span class="row">${icon('device')}云端账号</span>
          <div class="row">${login?'<span>'+version+'</span>':btn('login','返回登录','clear','back')}${lang}</div></div>
        <div class="formArea">
          <div><h1 class="ts-title">${title}</h1><p>${words}</p></div>
          <form id="authForm" novalidate>
            ${emailField()}
            ${login ? secretField('password','密码','请输入密码',{forgot:true}) :
              (create ? passwords()+code : code+passwords())}
            ${errorArea}
            ${submit(login?'登录':!codeRequested?'发送邮箱验证码':reset?'重设密码':'注册并登录')}
          </form>
          ${login?`<div class="switch">还没有账号？${btn('register','注册账号','link')}</div>
            ${btn('guest',inGuest?'返回访客工作台':'以访客身份使用','secondary','device')}`:''}
        </div>
        <footer>${login?'本机会保持登录。访客仅可检索公开关键词，不能查询电话和 IP。':reset?'修改密码后，其他设备需要重新登录。':'邮箱和登录设备存于云端。电话及 IP 查询另行征求同意。项目保存在本机。'}</footer>
      </div></section>`)
    $('email').addEventListener('input',()=>{
      if (!codeRequested) return
      codeRequested=false
      const submit=$('authForm')?.querySelector('[type=submit]')
      if(submit)submit.textContent='发送邮箱验证码'
      if ($('mailbox')) {
        $('mailbox').hidden=true
        $('code').value=''
        document.querySelector('[data-action="send-code"]').textContent='获取验证码'
      }
    })
    $(email&&login?'password':'email').focus({preventScroll:true})
    if (message) note(message)
    document.body.dataset.ready='true'
  }
  function address() {
    const field=$('email')
    if (!field.value.trim()||!field.validity.valid||!field.value.trim().split('@').pop().includes('.')) {
      field.focus()
      throw Error('请输入完整的邮箱地址。')
    }
    return field.value.trim()
  }
  function newPassword() {
    const text=value('password').normalize('NFC')
    if (!/^[!-~]{15,64}$/.test(text)||!/[a-z]/.test(text)||!/[A-Z]/.test(text)||!/[0-9]/.test(text)||!/[^A-Za-z0-9]/.test(text)) {
      $('password').focus()
      throw Error('请用 15 至 64 位大小写英文字母、数字和符号组合，不含空格。')
    }
    if (text!==value('repeat').normalize('NFC')) { $('repeat').focus();throw Error('两次密码不一致。') }
    return text
  }
  async function authenticate() {
    email=address()
    if (mode==='login') {
      if (!value('password')) {$('password').focus();throw Error('请输入密码。')}
      await api('login',{email,password:value('password')})
    } else if (mode==='register') {
      if (!codeRequested) return sendCode()
      if (!/^\d{6}$/.test(value('code'))) {$('code').focus();throw Error('请填写邮箱中的 6 位验证码。')}
      await api('register',{email,password:newPassword(),code:value('code')})
    } else {
      if (!codeRequested) return sendCode()
      if (!/^\d{6}$/.test(value('code'))) {$('code').focus();throw Error('请填写邮箱中的 6 位验证码。')}
      await api('reset',{email,code:value('code'),password:newPassword()})
      codeRequested=false
      return authScreen('login','密码已重设，其他设备已退出。请用新密码登录。')
    }
    $('authForm').reset()
    document.body.dataset.entered='true'
  }
  async function sendCode() {
    email=address()
    codeRequested=false
    $('mailbox').hidden=true
    $('code').value=''
    if(mode==='register')await api('registration-code',{email,password:newPassword()})
    else await api('reset-code',{email})
    if ($('email').value.trim()!==email) return
    codeRequested=true
    $('mailbox').hidden=false
    $('authForm').querySelector('[type=submit]').textContent=mode==='register'?'注册并登录':'重设密码'
    document.querySelector('[data-action="send-code"]').textContent='重新获取'
    $('code').focus()
  }
  function reveal(button) {
    const field=$(button.dataset.id)
    const show=field.type==='password'
    field.type=show?'text':'password'
    button.setAttribute('aria-pressed',String(show))
    button.setAttribute('aria-label',(show?'隐藏':'显示')+document.querySelector('label[for="'+field.id+'"]').textContent)
    PuerMarkup.render(button,icon(show?'hidden':'eye'))
    field.focus()
  }
  function closeDialog() {
    if ($('dialog').open) $('dialog').close()
    $('dialog').replaceChildren()
    currentAction=''; currentID=''
    if (lastControl?.isConnected) lastControl.focus({preventScroll:true})
  }
  function dialog(action,title,body,apply,style='primary',id='') {
    clearNote()
    currentAction=action;currentID=id
    const d=$('dialog')
    PuerMarkup.render(d,`<header class="between"><h2 id="dialogTitle">${esc(title)}</h2>
      <button type="button" aria-label="关闭" class="soft" data-action="dismiss">${icon('close')}</button>
      </header><form id="dialogForm" class="stack dialogForm" novalidate>
      ${body}${errorArea}<footer>${btn('dismiss',apply?'取消':'完成','soft')}
      ${apply?`<button class="${style}" type="submit">${esc(apply)}</button>`:''}</footer></form>`)
    if (!d.open) d.showModal()
    d.scrollTop=0
    d.querySelector('input,select')?.focus()
  }
  function confirm(label) {
    return `<label class="confirmation"><input id="confirm" type="checkbox" required><span>${esc(label)}</span></label>`
  }
  function subscriptionForm(repo) {
    if (box.watches.length>=box.maximum) throw Error('每个账号最多试用 3 个仓库，请先取消一条订阅。')
    const options=box.repositories.filter(x=>!box.watches.some(w=>w.repo===x))
    dialog('subscribe','添加仓库订阅',`<label class="field"><span>选择正式版本来源</span>
      <select id="repo">${options.map(r=>`<option value="${esc(r)}" ${repo===r?'selected':''}>${r===demoRepo?'演示仓库 · 完全离线':esc(r)}</option>`).join('')}</select></label>
      <p id="destination" class="caption"></p>
      <p>订阅、版本摘要和提醒仅保存在这台电脑。第一次成功检查后，本机会保留公开说明片段，供你核对。</p>
      ${confirm('同意记录当前状态，并在本机服务运行时每天检查一次。')}`,'确认订阅')
    const explain=()=>{
      $('confirm').checked=false
      $('destination').textContent=value('repo')===demoRepo?
        '使用虚构的发布记录，先建立基线，再模拟发布新版本和修改旧版说明。':
        '只向 api.github.com 查询 '+value('repo')+' 的最近 100 条发布记录，忽略草稿和预发布版本。GitHub 可见请求的网络出口。'
    }
    $('repo').onchange=explain
    explain()
  }
  function watchEntry(w) {
    const demo=w.repo===demoRepo, id=w.id
    const status=(!w.active?'dim':w.lastOK&&w.lastOK===w.lastTry?'good':'danger')
    return `<article class="entry"><div class="between"><h3>${esc(demo?'演示仓库':w.repo)}</h3>
      <span class="${status}">${esc(w.status)}</span></div>
      <p class="caption">${demo?'离线示例　':'GitHub　'}${w.latest?'最新版本 '+esc(w.latest)+'　':''}${w.lastTry?'上次检查 '+time(w.lastTry):'尚未检查'}</p>
      ${w.active&&w.nextTry?`<small>下次检查　${time(w.nextTry)}${w.lastOK!==w.lastTry?'　上次成功 '+time(w.lastOK):''}</small>`:''}
      <div class="actions">
        ${demo&&w.active&&w.step<2?btn('demo',w.step===0?'模拟发布 v1.1':'模拟改写 v1.0','small primary','',id):''}
        ${w.active&&w.baseline?btn('review','到项目复核','small','book',id):''}
        ${w.active?btn('check','立即检查','small','refresh',id)+btn('pause','暂停','small','',id):btn('resume','恢复检查','small primary','',id)}
        ${btn('cancel','取消订阅','small soft','',id)}</div></article>`
  }
  function watchView() {
    if (!box.watches.length) return `<div class="empty">
      ${icon('bell','large')}<h2>订阅项目的正式版本</h2>
      <p>选择一个公开 GitHub 仓库。先记下当前版本，发布新版本或修改旧版说明时，再把变化放进收件箱。</p>
      <div class="actions">${btn('add','添加订阅','primary','plus')}${btn('example','试用离线示例')}</div>
      <p class="caption">每个账号最多 3 个仓库。关闭应用后暂停检查，下次打开时补查。</p></div>`
    return `<div class="between"><p class="caption">已订阅 ${box.watches.length} / ${box.maximum}　每天检查一次</p>
      <div class="actions">${btn('refresh','刷新','small soft','refresh')}
        ${box.watches.length<box.maximum?btn('add','添加订阅','small primary','plus'):''}</div></div>
      ${box.watches.map(watchEntry).join('')}
      <p class="caption">关闭应用后暂停检查，重开时补查。提醒仅在本机收件箱显示。</p>`
  }
  function noticeView() {
    if (!box.notices.length) return `<div class="empty">${icon('box','large')}<h2>还没有变更提醒</h2>
      <p>第一次检查只记录当前版本。出现新的正式版本，或发布说明被修改后，你会在这里看到差异。</p>
      ${btn('watches','查看订阅','primary','bell')}</div>`
    return `<div class="between"><div class="caption">未读 ${box.unread} 条　最近 ${box.notices.length} 条记录</div>
      <div class="actions">${btn('refresh','刷新','small soft','refresh')}${box.unread?btn('mark','全部已读','small','check','all'):''}</div></div>
      ${box.notices.map(n=>`<article class="entry"><div class="between">
        <h3 class="${!n.readAt?'unread':''}">${esc(n.kind)}　${esc(n.tag)}</h3>
        <small>${time(n.happened)}</small></div>
        <p class="caption">${n.repo===demoRepo?'演示仓库':esc(n.repo)}　${n.kind==='发现新版本'?'新增版本不影响已引用的旧版。':'请回到项目查看原句是否发生变化。'}</p>
        <div class="actions">${box.watches.find(w=>w.id===n.watch)?.active?btn('review','到项目复核','small','book',n.watch):''}
        ${!n.readAt?btn('mark','标为已读','small','check',n.id):'<small>已读</small>'}</div></article>`).join('')}
      <h2>每日摘要</h2>${box.digests.map(d=>`<p class="caption">${esc(d.day)}　${esc(d.status)}</p>`).join('')}
      <p class="caption">每天按北京时间汇总一次，提醒保存在本机收件箱。</p>`
  }
  const setting=(heading,body,action,label,danger=false)=>`<div class="entry">
    <div class="between"><h3>${esc(heading)}</h3>${btn(action,label,'small'+(danger?' danger':''))}</div>
    <p class="caption">${esc(body)}</p></div>`
  function securityView() {
    return `<h2>登录凭据</h2>
      <div class="entry"><div class="between"><h3 translate="no">${esc(profile.email)}</h3><span class="good">邮箱已验证</span></div>
      <p class="caption">可以用同一邮箱在 Mac、Windows 和 Linux 登录。共用电脑时请主动退出登录。</p></div>
      <div class="entry"><h3>查询备案</h3><p class="caption">经你同意后，负责人可在云端按账号查看时间、类型、已遮挡的号码或 IP 及状态。备案不含完整号码、完整 IP 或报告，注销时一并移除。</p></div>
      ${setting('登录密码','更改后，其他设备需要重新登录。','change-password','修改密码')}
      <h2>已登录的设备</h2>
      ${devices.map(d=>`<div class="entry"><div class="between"><h3 class="row">${icon('device')}${esc(d.device)}${d.current?' · 当前设备':''}</h3>
        ${d.current?btn('logout','退出登录','small'):btn('revoke','撤销登录','small danger','',d.id)}</div>
        <p class="caption">登录于 ${time(d.created)}　最近活动 ${time(d.lastSeen)}</p></div>`).join('')}
      <h2>账号数据</h2>
      ${box.watches.length?setting('清除订阅与提醒','停止全部账号订阅，保留本机研究项目。','clear-watches','清除记录',true):''}
      ${setting('注销账号','删除云端账号、设备登录和脱敏备案。项目仍在本地，注销前请先导出。','close-account','注销账号',true)}`
  }
  function render(preserve=false) {
    const old=preserve?$('body')?.scrollTop:0
    PuerMarkup.render($('root'),`<section class="account">
      <aside class="sidebar"><div class="who"><img src="Detective.png" alt="">
        <div><h2>普尔查账号</h2><p>${esc(profile.email)}</p></div></div>
        <nav class="tabs" aria-label="账号中心">
          ${Object.entries(labels).map(([key,name])=>`<button type="button" data-action="${key}" ${key===view?'aria-current="page"':''}>
            ${icon({watches:'bell',notices:'box',security:'shield'}[key])}${name}${key==='notices'&&box.unread?'<b>'+box.unread+'</b>':''}</button>`).join('')}
        </nav><footer class="caption">云端账号　${version}</footer>${lang}${btn('logout','退出登录','logout','exit')}</aside>
      <section class="content"><header class="between"><h1 tabindex="-1">${labels[view]}</h1>${btn('back','返回检索','soft','back')}</header>
      <div id="body">${view==='notices'?noticeView():view==='security'?securityView():watchView()}</div></section></section>`)
    $('body').scrollTop=old||0
    document.body.dataset.ready='true'
  }
  async function refresh(next=view) {
    const keep=view===next
    if(!keep)clearNote()
    const data=await api('inbox')
    if (next==='security') {
      profile=(await api('profile')).profile
      devices=(await api('devices')).devices
    }
    view=next
    box=data
    render(keep)
  }
  function ask(action,id) {
    const current=secretField('current','当前密码','请输入当前密码')
    const w=box?.watches.find(w=>w.id===id)
    switch (action) {
      case 'logout':return dialog(action,'退出当前账号？','<p>已保存的项目留在此账号的独立目录中。临时检索、未保存的清单和 AI 连接会关闭。</p>','退出登录')
      case 'close-account':return dialog(action,'永久注销这个账号？',`<p>将移除 ${esc(profile.email)} 的云端账号、所有设备登录、脱敏备案和本机订阅。已保存的本机项目文件保留，但重新注册无法打开它们。</p>
        <p class="danger">请先导出需要保留的项目。此操作无法撤销。</p>${current}${confirm('我已备份需要的项目，确认注销。')}`,'确认注销','danger')
      case 'change-password':return dialog(action,'修改登录密码',current+passwords()+'<p class="caption">修改后，其他设备需要重新登录。</p>','保存新密码')
      case 'revoke':return dialog(action,'撤销这台设备的登录？','<p>该设备需重新登录才能使用账号服务。已保存的本机文件不受影响。</p>','确认撤销','danger',id)
      case 'clear-watches':return dialog(action,'清除全部订阅和提醒？','<p>所有账号订阅都将停止，同时移除提醒和摘要。本机项目会保留。</p>','确认清除','danger')
      case 'cancel':return dialog(action,'取消这条订阅？',`<p>停止检查 ${esc(w.repo)}，同时移除这条订阅的提醒。本机项目和复核记录会保留。</p>`,'确认取消','danger',id)
      case 'review':return dialog(action,'在本机核对原文',`<p>${w.repo===demoRepo?
        '第一次打开会新建一个演示项目，里面有 v1.0 的原摘录和示例结论。可以在「订阅」查看差异，去「结论」核对影响。':
        '获取公开版本说明，在已关联的本机项目里比对原文。首次复核会优先关联当前已保存项目里的同一仓库，否则新建复核项目。受影响的已确认结论会标记为待复核。'}</p>
        <p class="caption">只更新本机项目，不会上传摘录或结论。切换项目时会保留已保存的内容。</p>`,'打开复核项目','primary',id)
    }
  }
  async function applyDialog() {
    const action=currentAction,id=currentID
    if ($('confirm')&&!$('confirm').checked) throw Error('请阅读并勾选确认项。')
    if ($('current')&&!value('current')) {$('current').focus();throw Error('请输入当前密码。')}
    const current=value('current')
    if (action==='review') {
      await api('review',{id})
      closeDialog()
      return
    }
    if (action==='logout'||action==='close-account') {
      await api(action, action==='logout'?{}:{current,confirmed:true})
      closeDialog()
      return
    }
    if (action==='change-password') {
      await api(action,{current,password:newPassword()})
      closeDialog();await refresh()
      return note('密码已修改，其他设备已退出。')
    }
    if (action==='revoke') {
      await api(action,{id});closeDialog();await refresh();return note('已撤销登录。')
    }
    if (action==='saved') return closeDialog()
    const args=action==='subscribe'?{repo:value('repo'),consent:true}:action==='clear-watches'?{confirmed:true}:{id,confirmed:true}
    const state=await api(action,args)
    closeDialog()
    box=state
    render(true)
    note(action==='subscribe'?state.result||'已添加订阅。':action==='cancel'?'已取消订阅。':'订阅和提醒已清除。')
  }
  async function dispatch(control) {
    const action=control.dataset.action, id=control.dataset.id
    switch (action) {
      case 'language': {
        const code=window.PuerLocale.code==='en'?'zh':'en'
        await api('language',{code})
        window.PuerLocale.select(code)
        if(profile)render(true)
        return
      }
      case 'login':case 'register':case 'reset':
        email=value('email').trim();codeRequested=false
        authScreen(action)
        await api('discard-code').catch(()=>{})
        return
      case 'guest':case 'back':return api(action)
      case 'send-code':return sendCode()
      case 'dismiss':return closeDialog()
      case 'retry':return init()
      case 'security': case 'notices': case 'watches':return refresh(action)
      case 'refresh':return refresh()
      case 'example':return subscriptionForm(demoRepo)
      case 'add':return subscriptionForm(box.repositories.find(x=>x!==demoRepo&&!box.watches.some(w=>w.repo===x)))
      case 'mark':case 'pause':case 'resume':case 'demo':case 'check':
        box=await api(action==='mark'?'mark-read':action,{id})
        render(true)
        if (box.result) note(box.result)
        return
      default:return ask(action,id)
    }
  }
  document.addEventListener('click',event=>{
    const control=event.target.closest('button[data-action]')
    if (!control||busy) return
    if (control.dataset.action==='reveal') return reveal(control)
    if (!$('dialog').open) lastControl=control
    perform(()=>dispatch(control))
  })
  document.addEventListener('submit',event=>{
    event.preventDefault()
    perform(event.target.id==='authForm'?authenticate:applyDialog)
  })
  $('dialog').addEventListener('cancel',event=>{event.preventDefault();if (!busy) closeDialog()})
  document.addEventListener('keydown',event=>{
    if (event.key!=='Escape'||busy||$('dialog').open) return
    if (profile) perform(()=>api('back'))
    else if (mode!=='login') {codeRequested=false;authScreen('login');perform(()=>api('discard-code'))}
    else if (inGuest) perform(()=>api('back'))
  })
  function offline(info={}) {
    PuerMarkup.render($('root'),`<section class="starting stack"><h1>暂时无法打开账号服务</h1>
      <p>已保存的项目会保留。可以稍后重试。</p><div class="actions">${lang}${btn('retry','重新连接','primary')}
      ${info.signedIn?btn('logout','退出登录'):btn('guest','以访客身份使用')}
      ${info.hasWorkspace?btn('back','返回工作台'):''}</div></section>`)
    document.body.dataset.ready='true'
  }
  async function init() {
    try {
      const info=await api('state')
      if(info.resuming)return
      if (info.offline) return offline(info)
      profile=info.profile
      inGuest=!!info.guest
      if (!profile) return authScreen()
      view=Object.hasOwn(labels,info.page)?info.page:'watches'
      await refresh(view)
    } catch {offline({signedIn:!!profile,hasWorkspace:!!profile||inGuest})}
  }
  init()
})()
