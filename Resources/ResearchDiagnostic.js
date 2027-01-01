/* The privileged desk projects attempts into a small, closed vocabulary.
   Only the fixed service directory and numeric measurements reach this view. */
'use strict'
const ResearchDiagnostic=(()=>{
  const hosts=new Map([['bing','www.bing.com'],['duck','html.duckduckgo.com'],['github','api.github.com'],
    ['alex','api.openalex.org'],['crossref','api.crossref.org'],['baidu','www.baidu.com'],['so','www.so.com']])
  const ms=n=>Number.isSafeInteger(n)&&n>=0&&n<=86400000?n:null
  function clean(attempts){
    const rows=[]
    for(const a of Array.isArray(attempts)?attempts:[]){
      if(!a||!hosts.has(a.engine)||a.private||a.browserOnly||a.sent!==true&&a.perSource!==true||ms(a.elapsed)===null)continue
      if(a.sent===false)continue
      const state=String(a.status||'')
      const count=ms(a.count)??0
      const ok=a.ok===true
      const label=ok?(count?(/部分/.test(state)?'部分返回 ':'返回 ')+count+' 条':'返回 0 条'):
        /限流|冷却|过多|额度/.test(state)?'来源限流 · 稍后再试':
        /验证|受限|权限|密钥|授权/.test(state)?'验证或授权受限':
        /超时/.test(state)?'请求超时':/404|未找到该文献/.test(state)?'未找到该文献':
        /格式|解析|书目|异常|无效|过大/.test(state)?'响应无法解析':
        /已停止/.test(state)?'已停止':/离线/.test(state)?'当前离线':'连接或服务异常'
      rows.push({engine:a.engine,ok,label,attempt:Math.min(99,ms(a.attempt)||1),offset:ms(a.offset)??0,
        elapsed:ms(a.elapsed),local:ms(a.local),wait:ms(a.wait),manual:a.manual===true})
    }
    return rows.slice(-60).sort((a,b)=>a.offset-b.offset)
  }
  function timeline(rows){
    if(!rows.length)return '<p class="caption">本轮还没有已完成的公开请求。</p>'
    const span=Math.max(1,...rows.map(r=>r.offset+r.elapsed+(r.local??0)))
    const x=v=>Math.round(1000*v/span)
    return '<div class="timeHead"><small>发出请求的来源</small><small>0 → '+span+' ms</small><small>结果与耗时</small></div>'+
      rows.map(r=>'<article class="timeItem">'+
      '<div><strong>'+e(titles[r.engine])+'</strong><small>'+hosts.get(r.engine)+'</small></div>'+
      '<div><svg viewBox="0 0 1000 12" preserveAspectRatio="none" aria-hidden="true"><rect x="'+x(r.offset)+'" width="'+Math.max(3,x(r.elapsed))+'" height="12" rx="4" class="'+(r.ok?'barGood':'barWarn')+'"></rect></svg>'+
      '<small>'+(r.manual?'手动补查 · ':'')+(r.attempt>1?'重试 '+(r.attempt-1)+' · ':'')+
        (r.attempt>1?'起点 +'+r.offset:'排队 '+r.offset)+' ms'+(r.wait!=null?' · 等待 '+r.wait+' ms':'')+'</small></div>'+
      '<div><strong class="'+(r.ok?'':'warn')+'">'+e(r.label)+'</strong><small>请求 '+r.elapsed+' ms'+(r.local!==null?' · 本机 '+r.local+' ms':'')+'</small></div></article>').join('')
  }
  function formatIP(ip){
    if(typeof ip!=='string'||ip.length>45||!/^[a-fA-F0-9:.]+$/.test(ip))return null
    if(ip.includes(':')){
      try{
        const parsed=new URL('https://['+ip+']/')
        const canonical=parsed.hostname.slice(1,-1)
        if(!canonical.includes(':')||canonical==='::'||canonical==='::1')return null
        return {version:6,masked:(canonical.split(':')[0]||'••')+':••••:…',address:canonical}
      }catch{return null}
    }
    const octets=ip.split('.')
    return octets.length===4&&octets.every(s=>/^(?:0|[1-9]\d{0,2})$/.test(s)&&Number(s)<=255)&&!['0','127'].includes(octets[0])?
      {version:4,masked:octets.slice(0,2).join('.')+'.•••.•••',address:ip}:null
  }
  function usage(old,next){
    const elapsed=next?.time-old?.time,cpu=next?.cpu-old?.cpu
    return {cpu:elapsed>0&&cpu>=0&&Number.isFinite(cpu/elapsed)?(100*cpu/elapsed).toFixed(1)+'%':'不可用',
      memory:next?.rss>0&&Number.isFinite(next.rss)?(next.rss/1048576).toFixed(1)+' MiB':'不可用'}
  }
  let active=null
  function refresh(){return active?.refresh()}
  function close(){active?.close()}
  function open(){
    close()
    const box=document.getElementById('connections')
    PuerMarkup.render(box,'<div class="dialogBar"><h2 id="diagTitle">来源状态</h2><button id="diagClose" class="subtle">关闭</button></div>'+
      '<div class="stack dialogBody"><section class="diagSection"><h3>本次连接</h3>'+
      '<p class="caption">只列本次公开检索的初始请求域名。网页预览、私人来源、AI 和未发出的请求均不计入。每组从本轮开始计时，耗时包含服务端响应时间。</p>'+
      '<div id="diagRows" aria-live="polite"></div></section>'+
      '<p class="caption">查询本人的出口 IP 或电话号段，请返回首页打开「个人隐私查询」。</p>'+
      '<details class="diagSection" id="diagDetails"><summary>运行详情</summary><p class="caption">仅统计普尔查主进程，不含独立网页进程。CPU 以单核 100% 为基准，可超过 100%。收起即停止采样。</p>'+
      '<p id="diagStats" role="status"></p></details></div>')
    const q=id=>box.querySelector('#diag'+id)
    const details=q('Details'),stats=q('Stats')
    let sampleID=0,timer=null,readID=0
    function stop(){sampleID++;clearTimeout(timer);stats.textContent=''}
    const panel={
      async refresh(){
        const id=++readID
        try{
          const {general,academic}=await call('connections')
          if(active!==panel||id!==readID)return
          PuerMarkup.render(q('Rows'),'<h4>综合检索 · 最近一轮</h4>'+timeline(general)+
            (academic?.length?'<h4>学术检索 · 当前一轮</h4>'+timeline(academic):''))
        }catch{if(active===panel&&id===readID)q('Rows').textContent='暂时无法读取本轮状态。'}
      },
      close(){
        if(active!==panel)return
        active=null;stop()
        box.oncancel=null;box.onclose=null
        if(box.open)box.close()
        box.replaceChildren()
        window.removeEventListener('pagehide',close)
      }
    }
    active=panel
    q('Close').onclick=close
    box.oncancel=ev=>{ev.preventDefault();close()}
    box.onclose=()=>{if(!box.open)panel.close()}
    window.addEventListener('pagehide',close)
    details.ontoggle=()=>{
      stop()
      if(!details.open||active!==panel)return
      let previous=null
      const generation=sampleID
      const sample=async()=>{
        if(active!==panel||!details.open||generation!==sampleID)return
        const current=await call('runtimeStats').catch(()=>null)
        if(active!==panel||!details.open||generation!==sampleID)return
        const {cpu,memory}=usage(previous,current)
        stats.textContent='CPU　'+(!previous&&current?'采样中…':cpu)+'　 · 　常驻内存　'+memory
        previous=current
        timer=setTimeout(sample,1200)
      }
      sample()
    }
    box.showModal();panel.refresh()
  }
  return {clean,open,close,refresh,formatIP,usage}
})()
if(typeof module!=='undefined')module.exports=ResearchDiagnostic
