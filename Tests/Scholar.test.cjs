'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {plan,combine,filter,cite,row}=require('../Resources/ResearchScholar.js')
const core=require('../Resources/ResearchCore.js')
const sample='10.1234/study.1'
const cr={DOI:sample,title:['Sample <i>work</i>'],type:'journal-article',
  author:[{given:'Jane',family:'Doe'}],published:{'date-parts':[[2021,5,4]]},
  'container-title':['A &amp; B'],volume:'2',issue:'3',page:'11-22','is-referenced-by-count':15}
const oa={id:'https://openalex.org/W1234567890',title:'Sample work',doi:'https://doi.org/10.1234/STUDY.1',
  authorships:[{author:{display_name:'Jane Doe'}}],publication_year:2021,type:'article',cited_by_count:7,
  primary_location:{source:{display_name:'A & B',type:'journal'}},open_access:{is_oa:true},is_retracted:false}
const keyword=plan({query:'Sample work'})
const byDOI=plan({query:sample})
const crossref=message=>({engine:'crossref',body:{status:'ok',message}})
const alex=body=>({engine:'alex',body})
const samples=(items,results)=>combine(keyword,[alex({results}),crossref({items})])

test('DOI input is canonical and cannot change the host, path base or parameters',()=>{
  for(const query of [' DOI: 10.1234/STUDY.1 ','https://doi.org/'+sample,'http://dx.doi.org/10.1234%2Fstudy.1'])
    assert.deepEqual(plan({query}),byDOI)
  assert.equal(byDOI.requests[0].url,'https://api.crossref.org/works/'+sample)
  assert.ok(byDOI.requests[1].url.startsWith('https://api.openalex.org/works/doi:'+sample+'?select='))
  assert.equal(plan({query:'10.1016/S0140-6736(20)30730-3'}).doi,'10.1016/s0140-6736(20)30730-3')
  for(const query of ['10.1234/../other','10.1234/bad?api_key=x','10.1234/%2f?a','10.1/a','doi:oops',
    'https://doi.org/10.1234/%252f','https://doi.org/10.1234/test#query','https://doi.org.example.org/10.1234/a'])
    assert.throws(()=>plan({query}),/DOI/)
})

test('no metadata, credentials, local clues or extra parameters enter keyword requests',()=>{
  const q='机器学习 &test=1 #results'
  const p=plan({query:q,phone:'202-555-0100',token:'omitted',url:'https://example.org'})
  assert.equal(p.doi,'')
  for(const {url} of p.requests){
    assert.match(url,/^https:\/\/api\.(?:openalex|crossref)\.org\/works\?/)
    assert.ok(url.includes(encodeURIComponent(q)))
    assert.doesNotMatch(url,/omitted|example|555|&test=|#results|api_key/i)
  }
  assert.doesNotThrow(()=>plan({query:'Economic policy 2014-2024'}))
  for(const query of [null,'','a'.repeat(141),'a\u202e','bad\ud800','newline\nhere',
    'contact +1 (202) 555-0100','２０２－５５５－０１００','٢٠٢–٥٥٥–٠١٠٠','u@example.org','192.0.2.1','::1',
    'x@sample.net','api_key=placeholder','https://example.org/a','10.1234/secret:token']){
    assert.throws(()=>plan({query}))
  }
})

test('DOI singleton is exact even when a provider merges a different version',()=>{
  const {papers,statuses}=combine(byDOI,[alex({...oa,doi:'10.1234/elsewhere'}),crossref(cr)])
  assert.deepEqual(statuses.map(v=>v.ok),[true,false])
  assert.equal(papers.length,1)
  assert.deepEqual(papers[0].engines,['crossref'])
  assert.equal(papers[0].oa,null)
  assert.equal(papers[0].retracted,null)
  assert.equal(papers[0].citedByEngine,'crossref')
  assert.equal(combine(byDOI,[alex({...oa,doi:null}),crossref({...cr,DOI:'10.1234/new'})]).papers.length,0)
})

test('matching identifiers merge, normalized book data and separate citation counts survive',()=>{
  const {papers,statuses}=samples([cr,cr],[oa])
  assert.deepEqual(statuses.map(v=>v.count),[1,1])
  assert.equal(papers.length,1)
  const p=papers[0]
  assert.deepEqual(p.conflicts,[])
  assert.deepEqual(p.engines,['crossref','alex'])
  assert.deepEqual(p.records.map(r=>r.citedBy),[15,7])
  assert.deepEqual(p.records.map(r=>r.url),['https://doi.org/'+sample,oa.id])
  assert.equal(p.citedBy,7)
  assert.equal(p.citedByEngine,'alex')
  assert.equal(p.oa,true)
  assert.equal(p.type,'期刊论文')
  assert.equal(p.citation,'[1] Jane Doe. (2021). Sample work. A & B, 2(3), 11-22. https://doi.org/'+sample)
  assert.equal(cite(p),p.citation)
  assert.deepEqual(combine(byDOI,[crossref(cr),alex(oa)]).papers,papers)
})

test('same title alone, different DOI and unregistered OpenAlex work stay separate',()=>{
  const {papers}=samples([cr,{...cr,DOI:'10.1234/sample.2'}],[{...oa,doi:null}])
  assert.equal(papers.length,3)
  assert.equal(new Set(papers.map(p=>p.id)).size,3)
  assert.equal(papers.find(p=>!p.doi).url,oa.id)
  assert.ok(papers.every(p=>p.engines.length===1))
})

test('an exact title outranks a partial match in two indexes, and type disagreements remain visible',()=>{
  const {papers}=samples([{...cr,title:['Partial']},{...cr,DOI:'10.1234/exact'}],
    [{...oa,title:'Partial',type:'preprint'}])
  assert.equal(papers[0].doi,'10.1234/exact')
  assert.deepEqual(papers[1].conflicts,['类型'])
})

test('retraction warning dominates false flags, survives citation and never labels a notice as retracted',()=>{
  const notice={DOI:'10.1234/notice',type:'retraction'}
  const {papers:[p]}=samples([{...cr,'updated-by':[notice]}],[{...oa,title:'Other title',publication_year:2022}])
  assert.equal(p.retracted,true)
  assert.deepEqual(p.conflicts,['题名','年份','撤稿标记'])
  assert.match(p.citation,/撤稿.*待核对/)
  assert.match(p.warnings.join(' '),/10\.1234\/notice/)
  assert.deepEqual(filter([p],{hideRetracted:true}),[])
  assert.match(row(p,keyword.query).snippet,/撤稿/)
  const {papers:[n]}=samples([{...cr,'update-to':[notice]}],[])
  assert.equal(n.retracted,null)
  assert.match(n.warnings[0],/本条是撤稿通知/)
  const {papers:[open]}=samples([], [{...oa,is_retracted:true}])
  assert.equal(open.retracted,true)
  assert.match(open.warnings[0],/OpenAlex/)
})

test('failures, malformed payloads, an empty index and incomplete metadata are distinguishable',()=>{
  const {papers,statuses}=combine(keyword,[{engine:'crossref',error:'检索超时'},alex({results:[{id:oa.id,title:'Only title'}]})])
  assert.equal(statuses[0].ok,false)
  assert.equal(statuses[0].status,'检索超时')
  assert.equal(statuses[1].ok,true)
  const [p]=papers
  assert.equal(p.year,null)
  assert.equal(p.citedBy,null)
  assert.equal(p.oa,null)
  assert.equal(p.retracted,null)
  assert.doesNotMatch(p.citation,/undefined|null|\(0\)/)
  assert.deepEqual(samples([],[]).statuses.map(v=>[v.ok,v.count]),[[true,0],[true,0]])
  const invalid=samples([{title:['x'],DOI:'10.1234/test?x'}],[{...oa,id:oa.id+'?tracking=1'}])
  assert.deepEqual(invalid.statuses.map(v=>v.ok),[false,false])
  assert.equal(invalid.papers.length,0)
  assert.deepEqual(combine(keyword,[alex([])]).statuses.map(v=>v.ok),[false,false])
})

test('stable numbering and local filters never turn an unknown value into a match',()=>{
  const {papers}=samples([cr,{title:['Book'],DOI:'10.1234/book',type:'book','is-referenced-by-count':0}],
    [oa,{...oa,doi:null,id:'https://openalex.org/W2',publication_year:2024,cited_by_count:55,
      type:'preprint',open_access:{is_oa:false},authorships:[]}])
  assert.equal(filter(papers,{from:'2021',to:2021,author:'doe',type:'期刊论文',oa:true})[0].doi,sample)
  assert.equal(filter(papers,{type:'预印本'})[0].year,2024)
  assert.equal(filter(papers,{oa:true}).length,1)
  assert.equal(filter(papers,{to:2021}).length,1)
  assert.deepEqual(filter(papers,{sort:'year'}).map(p=>p.year),[2024,2021,null])
  assert.deepEqual(filter(papers,{sort:'citations'}).map(p=>p.citedBy),[55,7,0])
  assert.deepEqual(papers.map(p=>p.number),[1,2,3])
  assert.throws(()=>filter(papers,{from:2025,to:2024}),/起始年份/)
  assert.throws(()=>filter(papers,{from:'year'}),/四位年份/)
})

test('saved research row preserves source provenance and validated OpenAlex URL',()=>{
  const {papers:[p]}=samples([cr],[oa])
  const source=row(p,keyword.query)
  assert.deepEqual(source.observations.map(o=>o.engine),['crossref','alex'])
  assert.ok(source.observations[1].snippet.includes(oa.id))
  assert.equal(source.trustedWork,false)
  const {papers:[only]}=samples([],[oa])
  const local=core.fresh()
  core.apply(local,'_record',{task:'academic',words:[keyword.query],rows:[row(only,keyword.query)]})
  assert.equal(local.sources[0].kind,'alex')
  assert.equal(local.sources[0].url,oa.id)
  core.validate(local)
})

test('selected paper alone reaches the project, and its warnings survive JSON and Word',()=>{
  const {create}=require('../Resources/ResearchDesk.js')
  const word=require('../Resources/ResearchWord.js')
  const {handle}=create(core,()=>{throw Error('no disk access')},word)
  const request=handle('scholarPlan',{query:keyword.query})
  const doi='10.1234/1234567890123'
  const notice={DOI:'10.1234/notice',type:'retraction'}
  const key={token:'fixture',index:0}
  handle('scholarResults',{...key,plan:request,responses:[
    crossref({items:[{...cr,DOI:doi,'updated-by':[notice]},cr]}),alex({results:[{...oa,doi}]})]})
  assert.equal(JSON.parse(handle('json')).sources.length,0)
  assert.throws(()=>handle('desktop',{action:'scholarAdd',data:key}))
  assert.throws(()=>handle('scholarAdd',{...key,index:42}))
  const id=handle('scholarAdd',{...key,url:'https://example.org/',title:'forged'})
  assert.equal(handle('scholarAdd',key),id)
  const local=JSON.parse(handle('json'))
  core.validate(local)
  assert.equal(local.sources.length,1)
  assert.equal(local.rounds.length,1)
  assert.equal(local.quotes.length,0)
  assert.equal(local.claims.length,0)
  const [s]=local.sources
  assert.equal(s.id,id)
  assert.equal(s.kind,'doi')
  assert.equal(s.url,'https://doi.org/'+doi)
  assert.deepEqual(s.observations.map(o=>o.engine),['crossref','alex'])
  assert.match(s.bibliography,/撤稿/)
  assert.match(s.bibliography,/Jane Doe/)
  assert.match(handle('word').parts['word/document.xml'],/撤稿/)
  handle('scholarClear')
  assert.throws(()=>handle('scholarAdd',key))
})

test('Bibliographic text separates markup and never joins fragments into a new tag',()=>{
  const title=['First&lt;i&gt;part&lt;/i&gt;next <b>piece</b> A < B > C']
  const record=samples([{...cr,title}],[]).papers[0]
  assert.equal(record.title,'First part next piece A ＜ B ＞ C')
  const incomplete=samples([{...cr,title:['&lt;unfinished']}],[]).papers[0]
  assert.doesNotMatch(incomplete.title,/[<>]/)
})
