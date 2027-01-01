/* Offline only. Runs unmodified in both JSCore and Node. */
function replay(core,document,word,desk){
  const results=[],cases=Object.fromEntries(document.cases.map(c=>[c.id,c]))
  const assert=(ok,name)=>{if(!ok)throw Error('FAIL '+name)}
  const mustFail=(fn,name)=>{try{fn()}catch{return}throw Error('did not reject '+name)}
  const check=(name,fn)=>{fn(cases[name]?.input,cases[name]?.expected_0_3);results.push(name)}
  const apply=core.apply
  const project=()=>({...core.fresh(),id:'11111111-1111-4111-a111-111111111111'})
  const row=(url,title='Notice',engine='bing')=>({url,title,engine,word:'Project',rank:1})
  const record=(p,rows)=>apply(p,'_record',{rows,words:['Project']})
  function add(p,url='https://example.org/a',text='计划分阶段迁移。',engine='bing'){
    const [source]=record(p,[row(url,'Notice',engine)])
    assert(source,'save public source '+url)
    const body='原文开始 '+text+' 原文结束'
    const selection=core.excerpt(body,5,5+text.length)
    assert(selection.exact===text,'excerpt offsets')
    return apply(p,'_capture',{selection,url})
  }
  function claim(p,quote,text='计划分阶段迁移。',relation='支持'){
    const id=apply(p,'revise',{text,date:'2024-06-10',links:[{quote,version:1,relation}]})
    if(relation==='支持')apply(p,'confirm',{id,human:true,rev:1})
    return id
  }
  function watch(p,q){
    const id=apply(p,'watch',{type:'web',source:p.quotes.find(x=>x.id===q).source,quote:q,frequency:'day',consent:true})
    const sub=core.due(p,0,id)[0]
    const text=p.quotes.find(x=>x.id===q).exact
    const result=apply(p,'_check',{...sub,status:'ok',text:'原文开始 '+text+' 原文结束',etag:'v1'})
    assert(result.state==='baseline'&&!p.changes.length,'silent baseline')
    return sub
  }
  check('R01',(d,e)=>{
    const p=project()
    record(p,d.urls.map((url,i)=>row(url,d.word,d.engines[i])))
    assert(p.sources.length===e.groupsByInputIndex.length&&p.sources[0].observations.length===2&&
      p.sources.flatMap(s=>s.observations).length===e.observations,'R01')
    core.validate(p)
  })
  check('R02',(d,e)=>{
    const p=project()
    for(const [i,url] of d.urls.entries()){
      const q=add(p,url,'Article '+(i+1))
      claim(p,q,'Article '+(i+1))
    }
    const report=core.buildReport(p)
    const body=word(report)
    assert(report.refs.length===e.distinct_report_source_ids&&p.sources.length===e.distinct_local_sources,'R02')
    assert(d.urls.every(url=>body['word/_rels/document.xml.rels'].includes(url)),'R02 local references')
    const prompt=core.prompt(core.prepare(p,p.quotes.map(x=>x.id),[]))
    const privateHosts=d.urls.map(value=>value.split('/')[2].toLowerCase())
    assert(privateHosts.every(host=>!prompt.toLowerCase().includes(host))&&!prompt.includes('article='),'R02 cloud URL')
    for(const anchor of ['Source1','Source2','Claim1','Claim2'])assert(body['word/document.xml'].includes('w:anchor="'+anchor+'"'),'jump '+anchor)
  })
  check('R03',(d,e)=>{
    const p=project(),url=d.results[0].id
    record(p,[row(url)])
    assert(!p.sources.length,'R03 no blanket exception')
    record(p,[{...row(url,d.results[0].display_name,d.engine),trustedWork:true}])
    assert(p.sources[0]?.url===e.local_report_link&&!core.mask('1234567890').includes('1234567890'),'R03')
  })
  check('R04',(d,e)=>{
    const p=project()
    for(const engine of d.engines)record(p,[row(d.url,'Test',engine)])
    assert(p.sources.length===e.sources&&p.sources[0].observations.map(o=>o.engine).join()===e.origins.join(),'R04')
  })
  check('R05',(d,e)=>{
    const p=project()
    const diff=apply(p,'_csvPreview',{text:d.csv})
    assert(diff.added===1&&p.sources.length===0,'R05 non-mutating preview')
    apply(p,'_csv',{text:d.csv})
    const s=p.sources[0],old=s.legacy[0]
    assert(old.review===e.legacy_review&&old.origins.join()===e.legacy_sources.join()&&s.review==='未标记'&&!p.claims.length,'R05')
    mustFail(()=>apply(p,'_capture',{url:s.url,selection:core.excerpt('test',0,4)}),'R05 imported')
  })
  check('R06',(d,e)=>{
    const p=project(),q=add(p,'https://example.org/notice',d.public_title+' '+d.public_snippet)
    const material=core.prompt(core.prepare(p,[q],Object.values(d.query.clues)))
    assert(e.forbidden_substrings_in_model_payload.every(v=>!material.includes(v)&&p.quotes[0].exact.includes(v)),'R06')
  })
  for(const id of ['R07','R08','R09'])check(id,(d,e)=>{
    const p=project(),q=add(p,'https://example.org/a',d.evidence_summary)
    const audit=core.citationAudit(d.body,d.reference_ids.length)
    if(id==='R08')assert(audit.missing.length===e.missing_reference_count,id)
    if(id==='R09')assert(audit.invalid.join()===e.invalid_references.join(),id)
    const items=core.prepare(p,[q],[])
    const [c]=apply(p,'_draft',{items,answer:JSON.stringify([{text:d.body.replace(/\[\d+\]/g,''),date:'2024',reason:'测试',
      links:[{id:id==='R09'?2:1,relation:'支持'}]}])})
    mustFail(()=>apply(p,'confirm',{id:c,rev:1,human:true}),id+' blocked')
    assert(!core.buildReport(p,true).accepted.length&&core.buildReport(p,true).questions.length===1,id)
  })
  check('R10',d=>{
    const guard={public:true,top:true,html:true,opened:d.opened,current:d.current,capturedNav:d.captured_nav_id,currentNav:d.current_nav_id}
    assert(!core.captureAllowed(guard)&&!core.captureAllowed({...guard,current:d.opened}),'R10')
    assert(core.captureAllowed({...guard,current:d.opened,currentNav:d.captured_nav_id}),'R10 valid')
  })
  check('R11',(d,e)=>assert(core.locate(d,d.current_text).state===e.state,'R11'))
  check('R12',d=>{
    const p=project(),quotes={},claims={}
    for(const [cid,ids] of Object.entries(d.confirmed)){
      const key=ids[0]
      quotes[key]=add(p,'https://example.org/'+key,'事实 '+key)
      claims[cid]=claim(p,quotes[key],'事实 '+key)
    }
    apply(p,'_archive',{})
    const before=JSON.stringify(p.reports),sub=watch(p,quotes[d.changed[0]])
    const change=apply(p,'_check',{...sub,status:'ok',text:'原文开始 修改后 原文结束'})
    assert(change.affected.join()===claims.C1&&core.buildReport(p).accepted[0]?.id===claims.C2&&before===JSON.stringify(p.reports),'R12')
    core.validate(p)
  })
  check('R13',d=>{
    const p=project(),q=add(p),id=claim(p,q),sub=watch(p,q)
    const result=apply(p,'_check',{...sub,status:d.probe_result.E1})
    const report=core.buildReport(p)
    assert(result.state==='unavailable'&&!p.changes.length&&report.refs[0].unavailable&&report.accepted[0].unavailable&&report.accepted[0].id===id&&core.stateOf(p,p.claims[0])==='曾确认 · 检查受阻'&&core.summary(p).confirmed===0&&!!p.quotes[0].exact,'R13')
  })
  check('R14',(d,e)=>{
    const p=project()
    record(p,d.hits.map(([engine,word])=>({...row(d.final_url,'Notice',engine),word})))
    assert(p.sources.length===e.documents&&p.sources[0].observations.length===e.observations&&!p.relations.length,'R14')
  })
  check('R15',d=>{
    const p=project()
    d.urls.forEach(url=>add(p,url))
    assert(core.apply(p,'_view').duplicates.length===1&&p.sources.length===2,'R15')
    const id=apply(p,'relate',{fromType:'网址',toType:'网址',from:d.urls[0],to:d.urls[1],kind:'疑似转载',quote:p.quotes[0].id})
    assert(p.relations[0].status==='候选','no silent confirmation')
    apply(p,'undoRelation',{id})
    assert(p.relations[0].status==='已撤销','R15 undo')
  })
  check('R16',(d,e)=>{
    let calls=0
    const session=desk.create(core,()=>[],word)
    const ui=(action,data)=>session.handle('desktop',{action,data})
    const url='https://example.org/announcement'
    session.handle('record',{rows:[row(url)]})
    const guard={opened:url,current:url,capturedNav:1,currentNav:1,top:true,public:true,html:true}
    session.handle('capture',{guard,url,selection:core.excerpt('Example',0,7)})
    const q=session.handle('keep',{guard})
    session.handle('mask',{provider:'mock',ids:[q],clues:[]})
    mustFail(()=>session.handle('ready',{provider:'mock',texts:[]}),d.redaction)
    mustFail(()=>{session.handle('send',{provider:'mock',confirmed:d.consent});calls++},'R16 authorization')
    assert(calls===e.model_calls&&!!ui('revise',{text:'Example',links:[{quote:q,version:1,relation:'支持'}]}),'R16 manual')
  })
  return results
}
if(typeof module!=='undefined')module.exports=replay
