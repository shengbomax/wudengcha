'use strict'
// Cloud only. Never include a query from the user, project, CLI or environment.
// Emit only constant descriptions and numeric HTTP codes. No response text,
// request addresses, headers, project content, exceptions or stack traces.
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const doi='10.7717/peerj.4375'
const sources={crossref:'Crossref',alex:'OpenAlex'}
const issues=new Map([
  ['请求过多或额度不足','rate limit or exhausted quota'],
  ['请核对授权和可用额度','authorization required or quota unavailable'],
  ['需要验证或发生跳转','verification or redirect required'],
  ['连接超时','timeout'],
  ['连接失败，请稍后重试','connection failure']
])
function report(message,level=''){
  console.log((level?'::'+level+'::':'')+message)
}
async function main(){
  assert.ok(process.platform==='win32'&&process.arch==='x64'&&process.env.GITHUB_ACTIONS==='true')
  const {openDesk}=require('../research.cjs')
  const {scholarResponse}=require('../network.cjs')
  const session=openDesk(':memory:')
  try{
    const {handle,desktop}=session
    const plan=handle('scholarPlan',{query:doi})
    assert.equal(plan.doi,doi)
    assert.deepEqual(plan.requests.map(item=>item.engine),Object.keys(sources))
    assert.equal(plan.requests[0].url,'https://api.crossref.org/works/'+doi)
    const alex='https://api.openalex.org/works/doi:'+doi+'?select='
    assert.ok(plan.requests[1].url.startsWith(alex)&&/^[a-z_,]+$/.test(plan.requests[1].url.slice(alex.length)))
    const signal=new AbortController().signal
    const responses=await Promise.all(plan.requests.map(item=>scholarResponse(item,signal)))
    const token=randomUUID()
    const {papers,statuses}=handle('scholarResults',{plan,responses,token})
    const matched=[]
    let invalid=false
    for(const {engine,error,httpStatus} of responses){
      const status=statuses.find(s=>s.engine===engine)
      const name=sources[engine]
      if(!error&&status?.ok&&status.count===1&&papers[0]?.records.some(r=>r.engine===engine&&r.doi===doi)){
        matched.push(engine)
        report('PASS '+name+' HTTP 200, exact DOI match')
        continue
      }
      const issue=issues.get(error)||(/^服务返回 HTTP 5\d\d$/.test(error)?'service unavailable':'')
      const code=httpStatus?' HTTP '+httpStatus:''
      if(issue&&!status?.ok)report('UNAVAILABLE '+name+code+', '+issue,'warning')
      else{
        invalid=true
        report('FAIL '+name+code+', invalid response or missing exact DOI','error')
      }
    }
    assert.ok(!invalid&&matched.length>0)
    assert.equal(papers.length,1)
    assert.equal(papers[0].doi,doi)
    assert.equal(desktop('view').project.sources.length,0)
    handle('scholarAdd',{token,index:0})
    const rows=desktop('view').project.sources
    assert.equal(rows.length,1)
    assert.deepEqual(rows[0].observations.map(o=>o.engine).sort(),matched.sort())
    report('PASS one merged record in an isolated project, verified sources '+matched.length+'/2')
  }finally{session.close()}
}
main().catch(()=>{
  console.error('::error::Live academic check failed. No response content logged.')
  process.exitCode=1
})
