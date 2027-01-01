/* Deliberately isolated from the research bridge. Inputs never become project data. */
'use strict'
const ResearchPrivacy=(()=>{
  const fields={
    phone:['手机号','检查公开联系页和简历，移除不必要的号码，或改用专门的工作号码。'],
    email:['邮箱','检查公开资料的联系设置。若收到异常登录提醒，请到服务官网核对账号活动。'],
    username:['用户名','核对是否为自己的账号，再检查公开昵称、头像和跨平台主页链接。'],
    ip:['IP 地址','检查公开日志和截图，分享前遮盖地址。共享网络和动态分配都会造成误判。']
  }
  const names={title:'标题',url:'网址',snippet:'摘要'}
  const clean=value=>String(value??'').normalize('NFKC').trim()
  const safe=(condition,message)=>{if(!condition)throw Error(message)}
  const digitString=text=>text.replace(/\D/g,'')
  const ipv4=text=>text.split('.').length===4&&text.split('.').every(part=>/^(0|[1-9]\d{0,2})$/.test(part)&&Number(part)<=255)
  function phoneRange(input){
    safe(input?.consent===true,'请先阅读并勾选隐私保护协议。')
    const phone=clean(input.phone)
    safe(phone,'请填写自己的手机号。')
    const code=String(input.code||''),digits=digitString(phone)
    const explicit=phone.startsWith('+')||digits.startsWith('00')
    const full=phone.startsWith('+')?digits:explicit?digits.slice(2):code+digits
    const local=full.slice(code.length)
    safe(/^[1-9]\d{0,2}$/.test(code)&&/^\+?[0-9 ().-]+$/.test(phone)&&full.startsWith(code)&&local.length>=5&&full.length<=15,
      '请检查区号与号码。国际号码需带 + 或 00，本地号码至少 5 位。')
    // Spaces can separate digits within one number. Only split on them when
    // every group is the same complete number, never a prefix of a longer ID.
    function repeatedEnd(part,n,value){
      if(n.length<=value.length||n.length%value.length||!n.startsWith(value)||
         n!==value.repeat(n.length/value.length))return 0
      let count=0,last=0,end=0
      for(const digit of part.matchAll(/\d/g)){
        if(count&&count%value.length===0){
          if(!/[ \t]/.test(part.slice(last,digit.index)))return 0
          if(!end)end=last
        }
        count++
        last=digit.index+1
      }
      return end
    }
    return text=>{
      // Standalone IPv4 addresses are not part of a neighbouring number.
      // Preserve offsets for the overlap check without changing the user's text.
      const line=text.normalize('NFKC').replace(/(?<![\w.])(?:\d{1,3}\.){3}\d{1,3}(?![\w.])/g,
        token=>ipv4(token)?','.repeat(token.length):token)
      for(const item of line.matchAll(/\+?[ (]{0,5}\d(?:[ ().\t-]{0,5}\d)*/g)){
        const part=item[0].trim(),n=digitString(part)
        if(ipv4(part))continue
        const start=item.index+item[0].length-part.length
        for(const value of part.startsWith('+')?[full]:[local,full,'00'+full]){
          if(n===value)return [start,start+part.length]
          const end=repeatedEnd(part,n,value)
          if(end)return [start,start+end]
        }
      }
      return null
    }
  }
  function phoneMatcher(input){
    const match=phoneRange(input)
    return text=>Boolean(match(text))
  }
  function compile(input){
    const checks=[]
    function add(key,masked,match){checks.push({key,masked,match})}
    const phone=clean(input.phone),email=clean(input.email),user=clean(input.username).replace(/^@/,''),ip=clean(input.ip)
    if(phone){
      const match=phoneRange(input)
      add('phone','+'+input.code+' •••• '+digitString(phone).slice(-2),match)
    }
    if(email){
      const pieces=email.length<=254?email.split('@'):[]
      const labels=pieces.length===2?pieces[1].split('.'):[]
      safe(labels.length>=2&&/^[a-z]{2,63}$/i.test(labels.pop())&&
        labels.every(label=>/^[a-z\d-]{1,63}$/i.test(label))&&
        pieces[0].split('.').every(word=>/^[\w%+-]+$/.test(word)),
        '请输入完整邮箱地址，如 name@example.org。')
      const value=email.toLowerCase()
      add('email',email[0]+'•••@•••',text=>containsToken(text.toLowerCase(),value,/[\w%+@.-]/))
    }
    if(clean(input.username)){
      safe(/^[\p{L}\p{N}_][\p{L}\p{N}_.-]{1,63}$/u.test(user),'用户名限 2 至 64 位，可含字母、汉字、数字、下划线、点和短横线。')
      const value=user.toLowerCase()
      add('username','@'+Array.from(user)[0]+'•••',text=>containsToken(text.toLowerCase(),value,/[\p{L}\p{N}_.@+-]/u,true))
    }
    if(ip){
      safe(ipv4(ip),'请输入完整的 IPv4 地址，如 192.0.2.10。')
      add('ip',ip.split('.').slice(0,2).join('.')+'.•••.•••',text=>containsToken(text,ip,/[\w.]/))
    }
    safe(checks.length,'请至少填写一项自己的信息。')
    return checks
  }
  function containsToken(text,value,edge,handle=false){
    let at=0
    while((at=text.indexOf(value,at))>=0){
      const end=at+value.length
      const left=handle&&text[at-1]==='@'?at-2:at-1
      const stop=text[end]==='.'&&!edge.test(text[end+1]||'')
      if(!edge.test(text[left]||'')&&(stop||!edge.test(text[end]||'')))return [at,end]
      at=end
    }
    return null
  }

  // The file is private to one mount. A late response cannot restore revoked data
  // or replace a more recent selection, even if permission was granted again.
  const maxFileBytes=1_000_000
  function fileSession(consented){
    let serial=0,text='',busy=false
    function clear(){serial++;text='';busy=false}
    function allowed(){safe(consented()===true,'请先阅读并勾选隐私保护协议。')}
    async function select(files){
      clear()
      allowed()
      safe(files?.length===1,'每次请选择一个文件。')
      const file=files[0]
      safe(/\.(?:txt|csv)$/i.test(file.name),'仅支持 UTF-8 编码的 TXT 或 CSV 文件。')
      safe(Number.isSafeInteger(file.size)&&file.size>0&&file.size<=maxFileBytes,'请选择非空且不超过 1 MB 的文件。')
      const ticket=serial
      busy=true
      let bytes
      try{
        bytes=new Uint8Array(await file.slice(0,maxFileBytes+1).arrayBuffer())
        if(serial!==ticket||consented()!==true)return false
        if(bytes.byteLength!==file.size||bytes.byteLength>maxFileBytes)throw Error()
        const decoded=new TextDecoder('utf-8',{fatal:true}).decode(bytes)
        if(!decoded.trim()||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(decoded))throw Error()
        text=decoded
        return true
      }catch{
        if(serial!==ticket||consented()!==true)return false
        throw Error('无法读取文件，请检查文件是否为非空的 UTF-8 文本。')
      }finally{
        bytes?.fill(0)
        if(serial===ticket)busy=false
      }
    }
    return {
      select,clear,
      get busy(){return busy},
      get loaded(){return !!text},
      scan(input,project){
        allowed()
        safe(!busy,'请等文件读取完成，或移除文件。')
        return inspectInputs(input,project,text)
      }
    }
  }
  function scan(input,project){return inspectInputs(input,project,'')}
  function inspectInputs(input,project={},fileText){
    safe(input?.consent===true,'请先阅读并勾选隐私保护协议。')
    const checks=compile(input)
    const paste=String(input.paste||'')
    safe(paste.length<=50000,'粘贴的内容超过 50,000 个字符，请分段核对。')
    const sources=input.useProject===true?project.sources||[]:[]
    safe(sources.length||paste.trim()||fileText,'请粘贴文字、选择文件或勾选当前项目资料。')
    const results=checks.map(({key,masked})=>({key,masked,count:0,locations:[]}))
    const priority={count:0,locations:[]}
    // Only the locations and names of the supplied fields leave the matcher.
    function inspect(raw,where,line){
      if(!raw)return
      const text=raw.normalize('NFKC')
      let label
      const found=[]
      checks.forEach(({key,match},index)=>{
        const span=match(text)
        if(!span)return
        label??=where+(line?' · 第 '+line+' 行':'')
        const result=results[index]
        result.count++
        if(result.locations.length<50)result.locations.push(label)
        // One token matching two field formats is not evidence of co-occurrence.
        if(!found.some(prev=>prev.start<span[1]&&span[0]<prev.end))
          found.push({key,start:span[0],end:span[1]})
      })
      if(found.length>1){
        priority.count++
        if(priority.locations.length<50)priority.locations.push({label,keys:found.map(x=>x.key)})
      }
    }
    // CSV is inert text. Count physical lines even inside quoted cells.
    function lines(raw,where,numbered=true){
      if(typeof raw!=='string'||!raw)return
      let start=0,line=1
      for(const end of raw.matchAll(/\r\n?|\n/g)){
        if(end.index>start)inspect(raw.slice(start,end.index),where,line)
        line++
        start=end.index+end[0].length
      }
      if(start<raw.length)inspect(raw.slice(start),where,numbered||line>1?line:0)
    }
    if(fileText)lines(fileText,'本机文件')
    if(paste.trim())lines(paste,'粘贴文本')
    if(sources.length){
      const indices=new Map()
      sources.forEach((s,i)=>{
        const where='资料第 '+(i+1)+' 条'
        indices.set(s.id,where)
        for(const [key,name] of Object.entries(names))lines(s[key],where+' · '+name,false)
      })
      for(const quote of project.quotes||[]){
        const where=indices.get(quote.source)
        if(where)lines(quote.exact,where+' · 选段 '+(/^E[1-9]\d*$/.test(quote.id)?quote.id:''),false)
      }
    }
    return {sources:sources.length,pasted:!!paste.trim(),file:!!fileText,priority,results}
  }

  function countryList(codes){
    const locale=window.PuerLocale?.code==='en'?'en':'zh-Hans'
    const labels=new Intl.DisplayNames([locale],{type:'region'})
    const first=['CN','HK','MO','TW','US','GB','CA','SG','JP','KR','AU']
    const rank=id=>first.includes(id)?first.indexOf(id):first.length
    return Object.keys(codes).filter(id=>/^[A-Z]{2}$/.test(id)&&/^\d{1,3}$/.test(codes[id]))
      .map(id=>({id,label:labels.of(id)||id})).sort((a,b)=>rank(a.id)-rank(b.id)||a.label.localeCompare(b.label,locale))
      .map(({id,label})=>`<option value="${id}">+${e(codes[id])}　${e(label)}</option>`).join('')
  }
  function tasks(priority){
    const items=[
      priority.count?'先核对同一行的多项信息，确认哪些属于本人。':'已回看原文，排除同名或相似号码。',
      '已移除非必要信息或限制可见范围。',
      '已重新核对修改后的资料。'
    ]
    return `<section id="privacyTasks">
      <div class="between"><h3>本次整改清单</h3><small id="privacyProgress">已完成 0 / ${items.length}</small></div>
      ${items.map(item=>`<label class="check"><input type="checkbox" autocomplete="off"><span>${e(item)}</span></label>`).join('')}
      <small>请在原资料中自行修改。勾选仅供这次核对，重新检查会重置。</small>
    </section>`
  }
  function report({sources,pasted,file,priority,results}){
    const matched=results.filter(r=>r.count).length
    const scope=[file?'本机文件':'',pasted?'粘贴文本':'',sources?sources+' 份项目资料':''].filter(Boolean).join('、')
    return `<h2>${matched?'有 '+matched+' 项信息需要核对':'所选资料中未找到匹配'}</h2>
      <p class="caption">已检查${scope}。同一处重复出现只计一次，同名或相同数字可能属于他人。未命中也无法排除其他地方存在泄露。</p>
      ${priority.count?`<section id="privacyPriority">
        <h3 class="warn">${icon('warn')} 优先核对　${priority.count} 行同时出现多项信息</h3>
        <p class="caption">请先确认这些信息是否属于你，再移除不需要公开的内容。出现在同一行无法证明属于同一人。</p>
        <details open><summary>查看位置${priority.count>priority.locations.length?'（仅列前 50 行）':''}</summary>
          <ul>${priority.locations.map(({label,keys})=>`<li>${e(label)}　${keys.map(key=>fields[key][0]).join('、')}</li>`).join('')}</ul>
        </details>
      </section>`:''}
      ${matched?tasks(priority):''}
      ${results.map(({key,masked,count,locations})=>`<article class="privacyFinding">
        <div class="between"><strong>${fields[key][0]}　${e(masked)}</strong>
        <span class="${count?'warn':'muted'}">${count?count+' 处匹配':'未匹配'}</span></div>
        ${count?`<p class="caption">${fields[key][1]}</p>
        <details open><summary>核对位置${count>locations.length?'（仅列前 50 处）':''}</summary>
        <ul>${locations.map(s=>'<li>'+e(s)+'</li>').join('')}</ul></details>`:''}
      </article>`).join('')}`
  }
  function counts(data){
    return Object.fromEntries([...data.results.map(r=>[r.key,r.count]),['priority',data.priority.count]])
  }
  function changes(before,data){
    const after=counts(data)
    const row=(key,label,unit)=>'<div class="between"><span>'+label+'</span><strong>'+before[key]+' → '+after[key]+' '+unit+'</strong></div>'
    return '<section id="privacyChanges"><h3>复查 · 上一稿 → 修改稿</h3>'+
      data.results.map(r=>row(r.key,fields[r.key][0],'处')).join('')+row('priority','多项同现','行')+
      '<small>同一字段每行只计一次。次数相同，内容或位置仍可能改变。下方只列修改稿中的位置。</small></section>'
  }
  function mount(root,project,codes,directory=[]){
    const host=document.createElement('section')
    const count=project.sources.length
    host.className='privacyDesk'
    PuerMarkup.render(host,`<div class="titlebar">
      <div><h1>本机资料自查</h1>
      <p class="caption">在本机核对自己的信息出现在哪些资料里。</p></div>
      <div class="actions">
        <button id="privacyReveal" hidden aria-pressed="false">${icon('eye')}显示输入</button>
        <button id="privacyClear" disabled>${icon('close')}清空并撤回同意</button>
      </div>
    </div>
    <div class="privacyWorkspace">
      <div class="privacyInputs">
        <div class="privacyModes" role="group" aria-label="自查方式">
          <button id="privacyText" aria-pressed="true">本人信息</button>
          <button id="privacyAccount" aria-pressed="false">本人账号报告</button>
        </div>
        <section id="privacyOwner" hidden>
          <h2>本人账号报告</h2>
          <p class="caption">仅供核对你已有的 Maigret 报告。支持 UTF-8 CSV、JSON、JSONL 和 NDJSON，最多 1 MB 或 5,000 条。</p>
          <input hidden type="file" id="accountFile" accept=".csv,.json,.jsonl,.ndjson" autocomplete="off">
          <button class="primary" id="accountPick" disabled>选择本人报告</button>
          <label>按核对状态筛选<select id="accountFilter" disabled>
            <option value="all">全部主页</option><option value="conflict">记录冲突</option>
            <option value="待核对">待核对</option><option value="本人确认">本人确认</option><option value="已排除">已排除</option>
          </select></label>
          <p class="caption">同一主页的记录会合并，冲突项排在最前。同名的不同主页独立保留。标记只代表你的判断。切换方式会清空本次内容。</p>
        </section>
        <div id="privacyScroll">
        <fieldset id="privacyFields" disabled>
          <legend>我的信息 <small>至少填一项</small></legend>
          <div class="privacyPair">
            <label>国家或地区<select id="privacyCountry">${countryList(codes)}</select></label>
            <label>手机号<input id="privacyPhone" autocomplete="off" inputmode="tel" placeholder="本地或国际号码" maxlength="40"></label>
          </div>
          <label>邮箱<input id="privacyEmail" autocomplete="off" autocapitalize="off" spellcheck="false" inputmode="email" placeholder="name@example.org" maxlength="254"></label>
          <div class="privacyPair">
            <label>用户名<input id="privacyUsername" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="@用户名" maxlength="65"></label>
            <label>IPv4 地址<input id="privacyIP" autocomplete="off" spellcheck="false" placeholder="192.0.2.10" maxlength="15"></label>
          </div>
          <hr class="rule">
          <label class="check" ${count?'':'hidden'}><input id="privacyUseProject" type="checkbox" ${count?'':'disabled'}>核对当前项目的 ${count} 份资料</label>
          <small>${count?'只检查标题、摘要、网址和已存原文选段。':'可粘贴文字或选择一份本人有权处理的文件。'}</small>
          <label>粘贴文本<textarea id="privacyPaste" rows="3" autocomplete="off" autocapitalize="off" spellcheck="false"
            placeholder="粘贴准备发布的简历、个人简介或日志片段，最多 50,000 字符"></textarea></label>
          <div class="privacyFileRow">
            <input id="privacyFile" hidden type="file" accept=".txt,.csv" autocomplete="off" aria-label="本机自查文件">
            <button id="privacyPick" class="small" type="button">${icon('files')}选择文件</button>
            <small id="privacyFileStatus" role="status">UTF-8 TXT / CSV · 最多 1 MB</small>
            <button id="privacyRemove" class="inline small" type="button" hidden>移除</button>
          </div>
        </fieldset>
        </div>
        <input hidden type="file" id="privacyRevision" accept=".txt,.csv" autocomplete="off" aria-label="修改稿">
        <div class="privacyAction">
          <button class="primary" id="privacyRun" disabled>${icon('search')}开始本机自查</button>
          <span id="privacyError" class="warn" role="alert"></span>
        </div>
      </div>
      <div class="privacyReview">
        <h2 id="privacyPolicyTitle">隐私保护协议</h2>
        <details id="privacyPolicy" open>
          <summary>阅读使用范围和数据处理说明</summary>
          <p><strong>只核对本人信息。</strong>请仅使用你有权处理的资料。禁止查询他人隐私、跟踪定位、骚扰、冒用身份或用于其他违法活动。请勿填入密码、验证码或密钥。</p>
          <p><strong>自查只在本机进行。</strong>所选文件仅在本机按行只读核对。本次输入和结果不会发给搜索引擎或 AI，也不会写入项目或报告。取消勾选、切换板块或关闭工作台会清空本次输入和结果，原有项目和剪贴板保持不变。</p>
          <p><strong>结果需人工核对。</strong>仅比对所选资料中的完整文字和号码，不查询泄露库或实时位置。匹配不能证明身份或泄露，未匹配也不能证明安全。</p>
        </details>
        <label class="check"><input id="privacyConsent" type="checkbox" autocomplete="off">我已阅读并同意隐私保护协议，确认只核对本人信息且有权使用所选资料。</label>
        <div id="privacyResults" aria-live="polite"></div>
        <section id="privacyReports" hidden>
          <div class="between"><p id="accountSummary" role="status"></p><button class="small" id="accountShow" hidden></button></div>
          <div id="accountRows"></div><div class="between" id="accountNav"></div>
        </section>
      </div>
    </div>`)
    root.replaceChildren(host)
    const by=id=>host.querySelector('#privacy'+id)
    const consent=by('Consent'),scope=by('UseProject'),fields=by('Fields'),run=by('Run'),clear=by('Clear')
    const result=by('Results'),error=by('Error')
    const reveal=by('Reveal'),file=by('File'),pick=by('Pick'),remove=by('Remove'),status=by('FileStatus')
    let account=false,baseline=null,generation=0
    const revision=by('Revision')
    const resetReport=ResearchSelf.mount(host,()=>consent.checked&&account,directory)
    const session=fileSession(()=>consent.checked&&!account)
    function mode(next){
      if(account===next)return
      account=next
      by('Scroll').hidden=fields.hidden=host.querySelector('.privacyAction').hidden=result.hidden=account
      by('Owner').hidden=by('Reports').hidden=!account
      by('Text').setAttribute('aria-pressed',String(!account))
      by('Account').setAttribute('aria-pressed',String(account))
      revoke()
      result.parentElement.scrollTop=0
    }
    by('Text').onclick=()=>mode(false)
    by('Account').onclick=()=>mode(true)
    const fileHint=status.textContent
    function showFile(){
      run.disabled=!consent.checked||session.busy
      remove.hidden=!session.loaded&&!session.busy
      PuerMarkup.render(pick,icon('files')+(remove.hidden?'选择文件':'更换文件'))
      status.textContent=session.busy?'正在本机读取…':session.loaded?'已选 1 份文件 · 按物理行核对':fileHint
    }
    function dropFile(){
      session.clear()
      file.value=''
      invalidate()
      showFile()
    }
    pick.onclick=()=>{if(consent.checked)file.click()}
    remove.onclick=()=>{dropFile();pick.focus()}
    file.onchange=async()=>{
      const items=Array.from(file.files||[])
      file.value=''
      if(!consent.checked||!items.length)return
      invalidate()
      const reading=session.select(items)
      showFile()
      try{
        if(await reading)showFile()
      }catch(err){
        if(consent.checked){showFile();error.textContent=err.message}
      }
    }
    revision.onchange=async()=>{
      const items=Array.from(revision.files||[])
      revision.value=''
      if(!consent.checked||account||!items.length||!baseline)return
      const previous=baseline
      invalidate()
      const id=generation
      const reading=session.select(items)
      showFile()
      try{
        if(await reading&&id===generation)check(previous)
      }catch(err){
        if(id===generation&&consent.checked)error.textContent=err.message
      }finally{showFile()}
    }
    result.onchange=()=>{
      const list=by('Tasks')
      if(list)by('Progress').textContent='已完成 '+list.querySelectorAll('input:checked').length+' / '+list.querySelectorAll('input').length
    }
    function shield(active){
      fields.classList.toggle('privacyShield',active)
      reveal.setAttribute('aria-pressed',String(!active))
      PuerMarkup.render(reveal,icon('eye')+(active?'显示输入':'遮盖输入'))
    }
    reveal.onclick=()=>shield(!fields.classList.contains('privacyShield'))
    function invalidate(){
      generation++
      baseline=null
      revision.value=''
      result.replaceChildren()
      error.textContent=''
    }
    function sync(){
      invalidate()
      resetReport()
      shield(false)
      reveal.hidden=true
      fields.disabled=run.disabled=account||!consent.checked
      clear.disabled=!consent.checked
      by('Policy').open=!consent.checked
      by('PolicyTitle').hidden=consent.checked
      scope.checked=!account&&consent.checked&&count>0
      by('Scroll').scrollTop=0
      if(!consent.checked){
        dropFile()
        for(const el of fields.querySelectorAll('input:not([type=checkbox]),textarea'))el.value=''
        by('Country').selectedIndex=0
      }
    }
    function revoke(){
      consent.checked=false
      sync()
    }
    function check(previous=null){
      if(account||!consent.checked)return
      invalidate()
      try{
        const data=session.scan({
          consent:consent.checked,useProject:scope.checked,code:codes[by('Country').value],
          phone:by('Phone').value,email:by('Email').value,username:by('Username').value,
          ip:by('IP').value,paste:by('Paste').value
        },project)
        PuerMarkup.render(result,(previous?changes(previous,data):'')+report(data))
        if(data.file&&!data.pasted&&!scope.checked){
          baseline=counts(data)
          const compare=document.createElement('button')
          compare.id='privacyCompare'
          compare.className='primary small'
          compare.textContent='选择修改版复查'
          compare.onclick=()=>{if(baseline&&consent.checked&&!account)revision.click()}
          const list=by('Tasks')
          if(list)list.append(compare)
          else result.append(compare)
        }else if(data.file){
          const hint=document.createElement('p')
          hint.className='caption'
          hint.textContent='只检查一份文件，取消项目资料并清空粘贴文本后，可选择修改版复查。'
          result.querySelector('h2').after(hint)
        }
        reveal.hidden=false
        shield(true)
        by('Policy').open=false
        result.parentElement.scrollTop=0
      }catch(err){error.textContent=err.message}
    }
    consent.onchange=sync
    clear.onclick=()=>{revoke();consent.focus()}
    run.onclick=()=>check()
    fields.oninput=invalidate
    fields.onkeydown=event=>{
      if(event.key==='Enter'&&!event.isComposing&&event.target.tagName==='INPUT'){
        event.preventDefault()
        check()
      }
    }
    revoke()
    function updateRegions(){
      const region=by('Country'),selected=region.value
      PuerMarkup.render(region,countryList(codes))
      region.value=selected
    }
    if(window.PuerLocale)document.addEventListener('puerLanguageChanged',updateRegions)
    window.addEventListener('pagehide',revoke)
    return ()=>{
      if(window.PuerLocale)document.removeEventListener('puerLanguageChanged',updateRegions)
      window.removeEventListener('pagehide',revoke)
      revoke()
      host.remove()
    }
  }
  return {mount,scan,phoneMatcher,fileSession,counts,changes}
})()
if(typeof module!=='undefined'&&module.exports)module.exports=ResearchPrivacy
