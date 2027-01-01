/* Shared by JavaScriptCore and Electron. No storage, DOM or network access.
 * Only the native bridge may fetch URLs returned by plan(). */
'use strict'
const ResearchScholar=(()=>{
  const limit=20
  const crossFields='DOI,title,author,published,issued,container-title,type,volume,issue,page,article-number,updated-by,update-to,is-referenced-by-count'
  const alexFields='id,title,doi,publication_year,authorships,primary_location,type,open_access,is_retracted,cited_by_count,biblio'
  const list=x=>Array.isArray(x)?x:[]
  const unique=xs=>[...new Set(xs)]
  const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)
  const flag=x=>typeof x==='boolean'?x:null
  const count=x=>Number.isSafeInteger(x)&&x>=0?x:null
  const year=x=>Number.isInteger(x)&&x>=1000&&x<=9999?x:null
  const controls=/[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g
  const entities={amp:'&',quot:'"',apos:"'",nbsp:' ',lt:'<',gt:'>'}
  const text=(v,n=180)=>typeof v==='string'?Array.from(v.slice(0,n*4)
    .replace(controls,' ').replace(/[\ud800-\udfff]/gu,'�')
    .replace(/&(amp|quot|apos|nbsp|lt|gt);/gi,(_,key)=>entities[key.toLowerCase()])
    // Plain text only. Keep a separator so removed markup never joins two fragments.
    .replace(/<\/?(?:[\w-]+:)?[a-z][\w-]*(?:\s[^<>]*)?\/?\s*>/gi,' ')
    .replace(/</g,'＜').replace(/>/g,'＞')
    .replace(/\s+/g,' ').trim()).slice(0,n).join(''):''
  const fold=v=>v.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase()
  const sensitive=/(?:@|\b(?:[0-9]{1,3}\.){3}[0-9]{1,3}\b|(?:[\da-f]{0,4}:){3,}|(?:^|\s)::[\da-f]{1,4}\b|(?:sk-|gh[pousr]_|github_pat_|AKIA)[a-z\d_-]{8,}|(?:api[_ -]?key|access[_ -]?token|password|secret|bearer|sessionid|密钥|密码)\s*[:= ]\s*\S+)/i
  const resolver=/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi\s*:\s*)/i
  // Accept ordinary Crossref DOI syntax only. Never follow a URL from metadata.
  function normalizeDOI(value){
    if(typeof value!=='string'||value.length>300)return ''
    let doi=value.trim().replace(resolver,'')
    if(/^https?:\/\//i.test(value.trim())){
      try{doi=decodeURIComponent(doi)}catch{return ''}
    }
    if(!/^10\.\d{4,9}\/[-._;()/:+a-z\d]+$/i.test(doi)||sensitive.test(doi)||
      /(?:^|\/)\.{1,2}(?:\/|$)|\/\/|\/$/.test(doi))return ''
    return doi.toLowerCase()
  }
  function plan(input){
    const raw=input?.query
    if(typeof raw!=='string'||!raw.trim())throw Error('请输入论文题名、主题、作者或 DOI。')
    if(raw.length>400||raw.search(controls)!==-1||/[\ud800-\udfff]/u.test(raw))
      throw Error('请缩短查询并移除不可见字符。')
    const value=raw.normalize('NFKC').trim().replace(/\s+/g,' ')
    const doi=normalizeDOI(value),query=doi||value
    if(Array.from(query).length>140)throw Error('检索词或 DOI 最多 140 字。')
    if(!doi){
      if(resolver.test(value)||/^10\.\d+\//.test(value)||/:\/\/|[<>\\]|%[a-f\d]{2}/i.test(value))
        throw Error('请检查 DOI 格式，或删除网址后用题名检索。')
      const numbers=value.replace(/\b(?:19|20)\d\d\s*\p{Pd}\s*(?:19|20)\d\d\b/gu,'')
      if(sensitive.test(value)||/(?:\p{Nd}[.\s()+\p{Pd}]*){7,}/u.test(numbers))
        throw Error('请移除电话、邮箱、网络地址或密钥。个人信息请使用隐私自查。')
    }
    const encoded=encodeURIComponent(query)
    return {query,doi,requests:[
      {engine:'crossref',url:'https://api.crossref.org/works'+(doi?'/'+doi:
        '?query.bibliographic='+encoded+'&rows='+limit+'&select='+crossFields)},
      {engine:'alex',url:'https://api.openalex.org/works'+(doi?'/doi:'+doi+'?':
        '?search='+encoded+'&per_page='+limit+'&')+'select='+alexFields}
    ]}
  }
  const types=new Map(Object.entries({
    'journal-article':'期刊论文','proceedings-article':'会议论文',article:'论文',review:'综述',
    'book-chapter':'图书章节',book:'图书',monograph:'专著',dissertation:'学位论文',preprint:'预印本',
    'posted-content':'在线稿件',report:'报告',dataset:'数据集',standard:'标准',editorial:'社论',
    erratum:'更正声明',retraction:'撤稿声明','peer-review':'评审意见',letter:'来信',software:'软件'
  }))
  function publicationType(raw,source,subtype){
    if(raw==='article'&&source==='journal')return '期刊论文'
    if(raw==='article'&&source==='conference')return '会议论文'
    if(raw==='posted-content'&&subtype==='preprint')return '预印本'
    return types.get(raw)||'其他'
  }
  function record(engine,item,rank){
    if(!object(item))return null
    const cr=engine==='crossref'
    const title=cr?text(list(item.title)[0],600):text(item.title,600)||text(item.display_name,600)
    const doi=normalizeDOI(cr?item.DOI:item.doi)
    const work=typeof item.id==='string'&&/^https:\/\/openalex\.org\/W[1-9]\d{0,19}$/.test(item.id)
    if(!title||(cr?!doi:!work))return null
    const url=cr?'https://doi.org/'+doi:item.id
    const rawType=text(item.type,50),source=item.primary_location?.source
    const type=publicationType(rawType,cr?'':source?.type,item.subtype)
    const warnings=[]
    const people=list(cr?item.author:item.authorships)
    const authors=people.slice(0,100).map(a=>cr?
      text(a?.name)||[text(a?.given,90),text(a?.family,90)].filter(Boolean).join(' '):
      text(a?.raw_author_name)||text(a?.author?.display_name)).filter(Boolean)
    if(people.length>100||item.authors_count>100)warnings.push('作者仅展示前 100 位。')
    if(authors.length<Math.min(people.length,100))warnings.push('部分作者资料缺失。')
    const date=v=>year(v?.['date-parts']?.[0]?.[0])
    const y=cr?date(item.published)||date(item.issued)||date(item['published-online'])||date(item['published-print']):year(item.publication_year)
    const venue=cr?text(list(item['container-title'])[0]):text(source?.display_name)
    const b=item.biblio,first=text(b?.first_page,35),last=text(b?.last_page,35)
    const pages=cr?text(item.page,75)||text(item['article-number'],75):first+(first&&last&&first!==last?'-'+last:'')
    const citedBy=count(cr?item['is-referenced-by-count']:item.cited_by_count)
    let retracted=cr?null:flag(item.is_retracted)
    if(cr){
      // updated-by belongs to the original work; update-to belongs to the notice.
      for(const update of list(item['updated-by'])){
        const kind=text(update?.type,45).toLowerCase()
        const related=normalizeDOI(update?.DOI)
        if(kind==='retraction')retracted=true
        const label=kind==='retraction'?'撤稿':kind==='withdrawal'?'撤回':kind==='correction'?'更正':
          kind==='expression-of-concern'?'关注声明':'更新'
        warnings.push('Crossref 记录了'+label+'通知'+(related?'（'+related+'）':'')+'。')
      }
      if(list(item['update-to']).some(u=>u?.type==='retraction'))warnings.push('本条是撤稿通知，请核对被撤论文。')
    }else if(retracted)warnings.push('OpenAlex 标记为已撤稿。')
    if(!retracted&&/^(?:retracted\b|withdrawn\b|已撤稿|已撤回)/i.test(title))warnings.push('标题含撤稿或撤回提示，请核实原文。')
    return {engine,rank,title,authors,year:y,venue,doi,url,type,rawType,oa:cr?null:flag(item.open_access?.is_oa),
      retracted,citedBy,volume:text(cr?item.volume:b?.volume,35),issue:text(cr?item.issue:b?.issue,35),pages,warnings:unique(warnings)}
  }
  function cite(p){
    const people=p.authors.slice(0,6).join(', ')+(p.authors.length>6?', et al.':'')
    const issue=p.issue?'('+p.issue+')':''
    const journal=[p.venue,(p.volume||'')+issue,p.pages].filter(Boolean).join(', ')
    const fields=[people,p.year?'('+p.year+')':'',p.title,journal].filter(Boolean)
    return (p.number?'['+p.number+'] ':'')+(p.retracted?'【已标记撤稿】':'')+
      (p.conflicts?.length?'【书目信息待核对】':'')+fields.map(s=>/[.。!?！？]$/.test(s)?s:s+'.').join(' ')+
      ' '+(p.doi?'https://doi.org/'+p.doi:p.url)
  }
  function merge(records,number){
    // Prefer the deposited record for bibliography and keep other versions visible.
    // Citation counts have different scopes, so never combine or add the two.
    const first=records[0],alex=records.find(r=>r.engine==='alex')
    const conflicts=[]
    for(const [key,label] of Object.entries({title:'题名',year:'年份',venue:'刊物',authors:'作者',volume:'卷',issue:'期',pages:'页码',retracted:'撤稿标记'})){
      const data=records.map(r=>key==='authors'?r.authors.join('|'):r[key]).filter(x=>x!==null&&x!=='')
      if(unique(data.map(x=>fold(String(x)))).length>1)conflicts.push(label)
    }
    // A generic OpenAlex "article" is compatible with journal / conference articles.
    const specific=unique(records.map(r=>r.type).filter(t=>!['论文','在线稿件','其他'].includes(t)))
    if(specific.length>1)conflicts.push('类型')
    const citationSource=alex?.citedBy!=null?alex:records.find(r=>r.citedBy!=null)
    const paper={...first,id:first.doi||first.url,number,records,engines:unique(records.map(r=>r.engine)),
      conflicts,warnings:unique(records.flatMap(r=>r.warnings)),oa:alex?.oa??null,
      retracted:records.some(r=>r.retracted)?true:alex?.retracted??null,
      citedBy:citationSource?.citedBy??null,citedByEngine:citationSource?.engine||''}
    if(!conflicts.length&&alex){
      for(const field of ['year','venue','volume','issue','pages'])if(!paper[field])paper[field]=alex[field]
      if(!paper.authors.length)paper.authors=alex.authors
    }
    paper.citation=cite(paper)
    return paper
  }
  function combine(request,responses){
    const {query,doi,requests}=plan(request)
    const groups=new Map()
    const statuses=requests.map(({engine})=>{
      const response=list(responses).find(r=>r?.engine===engine)
      const failed=status=>({engine,ok:false,status,count:0})
      if(!response||response.error)return failed(text(response?.error,90)||'未收到响应')
      const body=response.body,cr=engine==='crossref',payload=cr?body?.message:body
      const items=doi?[payload]:cr?payload?.items:payload?.results
      if(!object(payload)||!Array.isArray(items)||body.error||(cr&&body.status&&body.status!=='ok'))return failed('来源返回格式异常')
      const seen=new Set()
      let rejected=0
      for(const [i,item] of items.slice(0,limit).entries()){
        const r=record(engine,item,i+1)
        if(!r||(doi&&r.doi!==doi)){rejected++;continue}
        const key=r.doi||r.url
        if(!groups.has(key))groups.set(key,[])
        const group=groups.get(key)
        if(!seen.has(key)||r.retracted===true&&!group.some(o=>o.engine===engine&&o.retracted))group.push(r)
        seen.add(key)
      }
      if(rejected&&!seen.size)return failed(doi?'未返回相同 DOI 的有效条目':'未返回有效书目')
      return {engine,ok:true,count:seen.size,status:(seen.size?'收到 '+seen.size+' 条':'未检索到结果')+(rejected?'，跳过 '+rejected+' 条无效记录':'')}
    })
    // Exact titles come first, then reciprocal rank fusion with equal source weights.
    // A duplicate index entry is not independent evidence.
    const needle=fold(query)
    const score=rows=>unique(rows.map(r=>r.engine)).reduce((s,k)=>s+1/(60+rows.find(r=>r.engine===k).rank),
      rows.some(r=>fold(r.title)===needle)?1:0)
    const papers=[...groups.values()].sort((a,b)=>score(b)-score(a)).map((rs,i)=>merge(rs,i+1))
    return {papers,statuses}
  }
  function filter(papers,options={}){
    const {from,to,type,oa,hideRetracted,author,sort}=options
    for(const y of [from,to])if(y!=null&&y!==''&&!/^[1-9]\d{3}$/.test(String(y)))throw Error('请填写四位年份。')
    if(from&&to&&Number(from)>Number(to))throw Error('起始年份不能晚于结束年份。')
    const needle=fold(String(author||''))
    const out=papers.filter(p=>(!from||p.year!=null&&p.year>=Number(from))&&(!to||p.year!=null&&p.year<=Number(to))&&
      (!type||type===p.type)&&(!oa||p.oa===true)&&(!hideRetracted||!p.retracted)&&
      (!needle||p.records.some(r=>r.authors.some(a=>fold(a).includes(needle)))))
    const field=sort==='year'?'year':sort==='citations'?'citedBy':''
    if(field)out.sort((a,b)=>(b[field]??-1)-(a[field]??-1)||a.number-b.number)
    return out
  }
  function row(paper,query){
    const word=plan({query}).query
    const snippet=[...paper.warnings,paper.citation].join(' ')
    const observations=paper.records.map(r=>({engine:r.engine,word,rank:r.rank,title:r.title,url:paper.url,
      snippet:[...r.warnings,r.doi&&r.engine==='alex'?r.url:'',cite(r)].filter(Boolean).join(' ')}))
    return {url:paper.url,title:paper.title,snippet,engine:paper.engine,trustedWork:paper.engine==='alex',word,observations}
  }
  // Only the privileged process owns this session. Each call returns a snapshot
  // with a monotonically increasing revision. Renderer arguments never supply a URL.
  function session(now=Date.now){
    const until=new Map()
    let job=null
    function current(token){
      if(!job||job.token!==token)throw Error('本次检索已停止。')
      return job
    }
    function start(request,token){
      const spec=plan(request)
      if(!token)throw Error('检索标识无效。')
      job={spec,token,started:now(),version:0,pending:new Map(),finished:new Map(),history:[],blocked:new Map(),stopped:false}
      for(const {engine} of spec.requests){
        if(until.get(engine)>job.started)job.blocked.set(engine,until.get(engine))
      }
      return {token,engines:spec.requests.map(r=>r.engine)}
    }
    function take({token,engine,retry}){
      const j=current(token)
      const request=j.spec.requests.find(r=>r.engine===engine)
      const previous=j.finished.get(engine)
      if(!request||j.stopped||j.pending.has(engine)||Boolean(retry)!==!!previous||
          (previous&&(!previous.retryable||previous.attempt>=2)))throw Error('当前来源不可补查。')
      if(j.blocked.has(engine))return null
      j.pending.set(engine,{offset:Math.max(0,now()-j.started),attempt:previous?2:1})
      return request
    }
    function complete({token,response}){
      const j=current(token),engine=response?.engine,attempt=j.pending.get(engine)
      if(!attempt||j.stopped)throw Error('来源已停止或结果已过期。')
      const end=now()
      const elapsed=Number.isSafeInteger(response.elapsed)&&response.elapsed>=0?response.elapsed:Math.max(0,end-j.started-attempt.offset)
      const code=response.httpStatus,limited=code===429||/过多|限流|额度不足/.test(response.error||'')
      if(limited)until.set(engine,Math.max(end+60000,Number.isSafeInteger(response.until)?response.until:0))
      const retryable=!!response.error&&!limited&&(code>=500&&code<=599||!code&&/连接失败|超时|无法访问服务|网络连接失败/.test(response.error))
      const err=limited?'来源限流，冷却中':code===404?'未找到该文献':code===401||code===403?'访问受限，请稍后再试':response.error
      const parsed={engine,body:response.body,error:err}
      const check=combine(j.spec,[parsed]).statuses.find(s=>s.engine===engine)
      const at=now()
      const entry={...check,...attempt,elapsed,when:new Date(end).toISOString(),perSource:true,
        local:Math.max(0,at-end)+(Number.isSafeInteger(response.local)?Math.max(0,response.local):0),retryable}
      j.history.push(entry)
      j.finished.set(engine,{...entry,parsed})
      j.pending.delete(engine)
      return snapshot(token)
    }
    function snapshot(token,stop=false){
      const j=current(token)
      if(stop){j.stopped=true;j.pending.clear()}
      const papers=combine(j.spec,Array.from(j.finished.values(),v=>v.parsed)).papers
      const statuses=j.spec.requests.map(({engine})=>{
        const done=j.finished.get(engine)
        if(done&&!j.pending.has(engine)){
          const {parsed,...entry}=done
          return {...entry,retryable:entry.retryable&&entry.attempt===1&&!j.stopped}
        }
        const limited=j.blocked.has(engine)
        const status=limited?'冷却中，未发送':j.stopped?'已停止':done?'正在补查':'等待返回'
        return {engine,status,ok:false,count:0,pending:!limited&&!j.stopped}
      })
      return {token,query:j.spec.query,papers,statuses,version:++j.version,attempts:j.history.slice(),
        started:new Date(j.started).toISOString(),ended:new Date(now()).toISOString()}
    }
    return {start,take,complete,snapshot,clear:()=>{job=null}}
  }
  return {plan,combine,filter,cite,row,session}
})()
if(typeof module!=='undefined')module.exports=ResearchScholar
