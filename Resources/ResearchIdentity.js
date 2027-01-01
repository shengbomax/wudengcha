/* Private view. There is no automatic request when the page opens. */
'use strict'
const ResearchIdentity=(()=>{
  function regions(codes){
    const order=['CN','HK','MO','TW','US','GB','CA','SG','JP','KR','AU']
    const priority=k=>order.includes(k)?order.indexOf(k):100
    let display
    try{display=new Intl.DisplayNames(document.documentElement.lang==='en'?'en':'zh-Hans',{type:'region'})}catch{}
    const names=Object.entries(codes).map(([key,code])=>[key,code,display?.of(key)||key])
    return names.sort((a,b)=>priority(a[0])-priority(b[0])||a[2].localeCompare(b[2],document.documentElement.lang==='en'?'en':'zh'))
      .map(([key,code,name])=>'<option value="'+e(key)+'">'+e('+'+code+'　'+name)+'</option>').join('')
  }
  function mount(host,codes,provider,record=false,online=false){
    host.className='identityDesk'
    PuerMarkup.render(host,`
      <section class="titlebar"><h1>个人隐私查询</h1><button id="piClear" class="subtle" disabled>清空并撤回同意</button></section>
      <section class="piNotice" aria-labelledby="piNoticeTitle">
        <h2 id="piNoticeTitle">免责声明</h2>
        <p>我的查询功能基于GitHub开源项目，仅用于查询个人隐私数据，请勿用于非法用途</p>
        ${online?'<p id="piRecord">完成查询时，普尔查会将账号、时间、类型、已遮挡的号码或 IP 和完成状态保存到云端，供负责人核查。备案不含完整号码、完整 IP、位置或报告。清空页面不会删除备案，注销账号时一并移除。</p>':record?'<p id="piRecord">本机负责人可按账号查看查询时间、类型、脱敏号码或 IP 及完成状态。备案不含完整号码、完整 IP 或报告。清空本页不会删除备案，注销账号会一并移除。</p>':''}
        <label class="check"><input id="piConsent" type="checkbox" autocomplete="off">${online?'我仅查询本人信息，并同意将上述脱敏记录提交至云端。':record?'我仅查询本人的信息，并同意上述本机脱敏备案。':'我已阅读并同意，仅查询本人的公网 IP 和电话号码。'}</label>
      </section>
      <div class="piArea">
        <section class="piSearch">
          <h2>我的查询</h2>
          <fieldset id="piFields" disabled>
            <legend class="piAccessible">查询我的号码和出口</legend>
            <label for="piPhone">我的电话号码 <small>选填，只在本机查询</small></label>
            <div class="piPhone">
              <select id="piRegion" aria-label="国家或地区区号">${regions(codes)}</select>
              <input id="piPhone" type="tel" inputmode="tel" placeholder="手机号或国际号码" autocomplete="off" maxlength="44" spellcheck="false">
            </div>
            <div class="between piLocal">
              <button id="piShowPhone" class="inline small" aria-pressed="false">显示号码</button>
              <button id="piLocal" class="small" disabled>仅查电话号段</button>
            </div>
            <hr class="rule">
            <h3>我的公网 IP</h3>
            <p class="caption">点击查询后，ipify 会看到本次公网出口。普尔查会自动把该 IP 发给 ipwho.is 分析大致区域和网络运营商。两个服务都不会收到号码。</p>
            <button class="primary" id="piRun">${icon('search')}查询我的 IP 并分析</button>
            <button id="piRetry" hidden>仅重试 IP 归属分析</button>
          </fieldset>
          <button id="piStop" hidden>停止本次操作</button>
          <p id="piMessage" role="status" aria-live="polite"></p>
        </section>
        <section class="piResults" aria-labelledby="piReportTitle">
          <div class="between"><h2 id="piReportTitle">查询结果</h2>
            <button id="piExport" class="small" hidden>${icon('file')}导出 Word</button>
          </div>
          <div id="piAIArea" hidden>
            <div class="between"><h3>AI 隐私报告</h3>
              <button id="piPreview" class="gold">${icon('spark')}预览发送内容</button>
            </div>
            <p id="piAIHint" class="caption"></p>
          </div>
          <section id="piReview" hidden>
            <h3>确认发送给 <span id="piProvider"></span></h3>
            <p class="caption">下方是将交给 AI 的完整提示词，不含号码、IP、运营商名称和具体地区。联网服务可看到本次请求的出口。发送可能消耗你的额度。</p>
            <pre id="piPayload"></pre>
            <div class="actions end"><button id="piBack">暂不发送</button><button class="primary" id="piSend">确认发送并生成报告</button></div>
          </section>
          <div id="piBody"></div>
        </section>
      </div>`)
    const el=k=>host.querySelector('#pi'+k)
    const consent=el('Consent'),phone=el('Phone'),region=el('Region'),fields=el('Fields')
    function updateRegions(){
      const selected=region.value
      PuerMarkup.render(region,regions(codes))
      region.value=selected
    }
    if (window.PuerLocale) document.addEventListener('puerLanguageChanged',updateRegions)
    const container=el('Body'),message=el('Message'),review=el('Review')
    let sid='',epoch=0,closed=false,working='',snapshot=null,preview=null,visible=false,phoneDirty=false
    const isCurrent=t=>!closed&&t===epoch
    const say=(text='',error=false)=>{message.className=error?'warn':'good';message.textContent=text}
    const invoke=(op,data={})=>call('personal'+op,{sid,...data})
    const sections=items=>items.map(([heading,lines])=>
      '<section class="piSection"><h3>'+e(heading)+'</h3>'+lines.map(line=>'<p>'+e(line)+'</p>').join('')+'</section>').join('')
    function lock(){
      const unlocked=consent.checked&&!!sid
      fields.disabled=!unlocked||!!working||!!preview
      el('Clear').disabled=!consent.checked
      el('Stop').hidden=!['ip','lookup','ai'].includes(working)
      el('Local').disabled=!phone.value.trim()
      el('Export').disabled=!!working||!!preview
      el('Preview').disabled=!!working||!provider||!snapshot?.net||!snapshot?.num||phoneDirty
      const reveal=el('Reveal')
      if(reveal)reveal.disabled=!!working||!!preview
      const content=phone.value.trim()?'查询手机号和我的 IP':'查询我的 IP 并分析'
      PuerMarkup.render(el('Run'),icon('search')+content)
      el('ShowPhone').textContent=visible?'遮盖号码':'显示号码'
      el('ShowPhone').setAttribute('aria-pressed',String(visible))
      phone.classList.toggle('piMasked',!visible)
    }
    function resetPreview(){
      preview=null;review.hidden=true;el('Payload').textContent='';el('Provider').textContent=''
    }
    function paint(){
      const data=snapshot,report=data?.report
      const results=!!(data?.num||data?.exit)
      el('Retry').hidden=!data?.exit||!!data.net||['lookup','ip'].includes(working)
      el('Export').hidden=el('AIArea').hidden=!results
      el('ReportTitle').textContent=results?'个人隐私查询报告':'查询结果'
      if(data?.num&&data?.net)container.parentElement.scrollTop=0
      if(!results){
        PuerMarkup.render(container,`<div class="piEmpty">
          <p>在这里查看自己的网络和电话信息。</p>
          <dl><dt>公网 IP</dt><dd>自动获取出口地址，接着分析网络归属。</dd>
          <dt>电话号段</dt><dd>离线核对号码类型、参考地区、初始运营商和时区。</dd>
          <dt>隐私报告</dt><dd>两项查询完成后，可预览脱敏摘要，再决定是否使用 AI。</dd></dl>
          <p class="caption">${online?'离开后清空临时结果，云端保留脱敏备案。':record?'离开页面后将清空临时结果，保留本机脱敏备案。':provider?'本次内容不写入研究项目和检索记录。离开后自动清空。':'如需 AI 报告，建议先返回首页接入 AI。未接入也能查询并导出本机报告。'}</p></div>`)
        lock();return
      }
      const canAI=data.net&&data.num&&!phoneDirty
      PuerMarkup.render(container,`<p class="piLegal"><strong>免责声明</strong>　${e(report.notice)}</p>
        <div class="piSource">${report.provider?'AI 辅助 · '+e(report.provider):'本机整理 · 未发送给 AI'}</div>`+
        sections(report.details)+
        (report.advice.length?'<div id="piAdvice"><h2>AI 分析与建议</h2><p class="caption">根据脱敏摘要生成，请对照上方结果核实。</p>'+sections(report.advice)+'</div>':'')+
        '<section class="piSection"><h3>个人复查清单</h3><ul>'+report.tips.map(t=>'<li>'+e(t)+'</li>').join('')+'</ul></section>')
      if(data.exit){
        const item=container.querySelector('h3')
        const toggle=document.createElement('button')
        toggle.id='piReveal';toggle.className='inline small';toggle.textContent='显示地址'
        toggle.setAttribute('aria-pressed','false')
        const addr=document.createElement('span')
        addr.className='piAddress'
        item.append(toggle,addr)
        toggle.onclick=async()=>{
          const ticket=epoch,current=snapshot
          if(addr.textContent){
            addr.textContent='';toggle.textContent='显示地址';toggle.setAttribute('aria-pressed','false');return
          }
          try{
            const value=await invoke('Reveal')
            if(!isCurrent(ticket)||snapshot!==current||!toggle.isConnected)return
            addr.textContent=value;toggle.textContent='遮盖地址';toggle.setAttribute('aria-pressed','true')
          }catch{if(isCurrent(ticket))say('地址已清空，请重新查询。',true)}
        }
      }
      el('AIHint').textContent=!canAI?'完成我的 IP 归属分析和本人号码查询后可生成 AI 报告。':
        !provider?'如需 AI 解读，请先导出本机报告，再返回首页接入 AI。':
        '已选择 '+provider+'。完整号码、IP、具体区域、网络名称和查询时间不会放入提示词。'
      el('Preview').textContent=report.advice.length?'重新预览':'预览发送内容'
      lock()
    }
    function clear(){
      ++epoch
      const old=sid
      sid='';snapshot=null;visible=phoneDirty=false;working=''
      resetPreview()
      phone.value='';region.value='CN';consent.checked=false
      say();paint()
      if(old)call('personalClear',{sid:old}).catch(()=>{})
    }
    consent.onchange=async()=>{
      if(!consent.checked){clear();return}
      const ticket=++epoch
      working='opening';lock()
      try{
        const start=await call('personalOpen',record?{consent:true,acknowledgeRecord:true}:{consent:true})
        if(!isCurrent(ticket)){call('personalClear',{sid:start.sid}).catch(()=>{});return}
        sid=start.sid;snapshot=start;working=''
        lock();phone.focus()
      }catch{if(isCurrent(ticket)){clear();say('未能开启本次查询，请重新同意。',true)}}
    }
    el('Clear').onclick=()=>{clear();consent.focus()}
    el('ShowPhone').onclick=()=>{visible=!visible;lock()}
    function changed(){
      if(!sid||closed||working||preview)return
      say();phoneDirty=!!phone.value.trim()
      if(snapshot?.num){
        const ticket=++epoch
        snapshot={...snapshot,num:null,report:{...snapshot.report,provider:'',advice:[],details:snapshot.report.details.slice(0,snapshot.exit?1:0),tips:[]}}
        paint();el('Export').disabled=true
        invoke('Phone',{number:''}).then(x=>{if(isCurrent(ticket)){snapshot=x;paint()}}).catch(()=>{if(isCurrent(ticket))clear()})
      }else lock()
    }
    phone.oninput=changed;region.onchange=changed
    phone.onkeydown=event=>{if(event.key==='Enter'&&!event.isComposing&&phone.value.trim()){event.preventDefault();el('Local').click()}}
    function on(button,name,operation){
      el(button).onclick=async()=>{
        if(closed||!consent.checked||!sid||working||el(button).matches(':disabled')||el(button).hidden)return
        const ticket=++epoch
        visible=false;working=name;say();lock()
        async function request(op,input){
          const value=await invoke(op,input)
          if(!isCurrent(ticket))throw Error('已停止。')
          return value
        }
        try{await operation(request,ticket)}
        catch(error){
          if(!isCurrent(ticket))return
          resetPreview()
          const state=await invoke('State').catch(()=>null)
          if(!isCurrent(ticket))return
          if(!state){clear();say(error.message||'未能完成，请检查连接后重试。',true);return}
          snapshot=state;paint()
          say(error.message||'未能完成，请检查连接后重试。',true)
        }finally{if(isCurrent(ticket)){working='';el('Retry').hidden=!snapshot?.exit||!!snapshot.net;lock()}}
      }
    }
    async function readPhone(request){
      snapshot=await request('Phone',{number:phone.value.trim(),region:region.value})
      phoneDirty=false;paint()
    }
    async function lookup(request){
      working='lookup';say('已取得公网 IP，正在分析该地址的网络归属…')
      snapshot=await request('Analyse',{confirmed:true})
      paint();say(snapshot.num?'两项查询已完成。可以查看报告或预览 AI 发送内容。':'IP 分析完成。补充本人号码即可合并报告。')
    }
    on('Local','phone',async request=>{
      await readPhone(request);say('号段已在本机核对。')
    })
    on('Run','ip',async request=>{
      if(phone.value.trim())await readPhone(request)
      snapshot=snapshot?.num?{...snapshot,exit:null,net:null,report:{...snapshot.report,provider:'',details:snapshot.report.details.filter(x=>x[0]==='我的手机号'),advice:[],tips:[]}}:null
      paint();say('正在向 ipify 获取本次出口…')
      snapshot=await request('Mine',{confirmed:true})
      paint();await lookup(request)
    })
    on('Retry','lookup',lookup)
    on('Preview','preview',async request=>{
      preview=await request('Preview',{rev:snapshot.rev})
      el('Provider').textContent=preview.provider;el('Payload').textContent=preview.prompt
      review.hidden=false;el('AIArea').hidden=true;el('Back').focus({preventScroll:true});review.scrollIntoView({block:'start'})
    })
    el('Back').onclick=()=>{
      if(!preview||working)return
      resetPreview();invoke('Cancel').catch(()=>{});paint();say('未发送任何 AI 请求。')
    }
    on('Send','ai',async request=>{
      if(!preview)return
      const key=preview.key
      resetPreview();say('已提交脱敏摘要，正在等待 AI 生成报告…')
      snapshot=await request('Send',{key,confirmed:true})
      paint();say('AI 报告已生成，请核对后再导出。');el('Advice')?.scrollIntoView({block:'start'})
    })
    on('Export','export',async request=>{
      const saved=await request('Export',{rev:snapshot.rev})
      say(saved?'已导出遮盖后的 Word 报告，请妥善保管。':'已取消导出。')
    })
    el('Stop').onclick=async()=>{
      if(!working||closed)return
      const ticket=++epoch,isAI=working==='ai'
      working='stop';resetPreview();lock()
      await invoke('Cancel').catch(()=>{})
      if(!isCurrent(ticket))return
      const state=await invoke('State').catch(()=>null)
      if(!isCurrent(ticket))return
      snapshot=state;working='';paint();say(isAI?'已停止等待。已发出的请求无法撤回。':'本次查询已停止。')
    }
    paint()
    return ()=>{if(!closed){closed=true;if (window.PuerLocale) document.removeEventListener('puerLanguageChanged',updateRegions);clear();host.replaceChildren();host.className=''}}
  }
  return {mount}
})()
