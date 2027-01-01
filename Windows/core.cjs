'use strict'
const {isIP} = require('node:net')
const {randomUUID} = require('node:crypto')

const {core:rules,privacy}=require('./resources.cjs')
const names=Object.freeze(rules.titles)
const defaultSources=['bing','duck','alex','baidu','so']
// Crossref belongs to the dedicated literature search; recordings may still
// contain it when users revisit, save or export a paper from the workbench.
const searchSources=Object.freeze([...defaultSources,'github','google'])
const hidden = '【已遮盖】'
const clean = (v, n=320) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim().slice(0,n) : ''
const fold = s => clean(s,5000).normalize('NFKC').toLowerCase()
const mask = value => String(value)
  .replace(/(https?:\/\/[^\s?#]+)[?#][^\s]+/gi,'$1')
  .replace(/[\w.!#$%&'*+/=?^_{|}~-]+@[\w-]+(?:\.[\w-]+)+/gi,hidden)
  .replace(/(?<![0-9])(?:\d{1,3}\.){3}\d{1,3}(?![0-9])/g,hidden)
  .replace(/(?<!\d)(?:\+?\d[\s().-]?){10,19}[Xx]?(?!\d)/g,hidden)
  .replace(/(?:sk-|ghp_|github_pat_|AKIA)[A-Za-z0-9_-]{10,}/gi,hidden)
  .replace(/(?:api[_-]?key|access[_-]?token|password|secret|bearer)\s*[:= ]\s*\S+/gi,hidden)

function validDomain(host){
  if(host.length>253)return false
  const parts=host.split('.')
  if(parts.length<2||!/^[a-z]{2,63}$/i.test(parts.pop()))return false
  return parts.every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
}
function publicUrl(value) {
  if (typeof value !== 'string' || value.length>4096 || /[\s\\\0-\x1f]/.test(value)) return null
  try {
    const u = new URL(value)
    const h = u.hostname
    if (u.protocol!=='https:' || u.port || u.username || u.password || isIP(h) ||
        !validDomain(h) ||
        /(?:^|\.)(?:local|localhost|lan|internal|home|arpa|intranet|invalid|test|onion)$/i.test(h)) return null
    return u
  } catch {return null}
}
function stripped(value) {
  const u=publicUrl(value)
  if (!u) return ''
  u.search='';u.hash=''
  try { if (mask(decodeURIComponent(u.pathname))!==decodeURIComponent(u.pathname)) return u.origin+'/' } catch {return u.origin+'/'}
  return u.href
}
function canonical(value) {
  return publicUrl(value) ? rules.identity(value):''
}
function terms(values) {
  if (!Array.isArray(values) || values.length>3) throw Error('请输入一至三个关键词。')
  const seen = new Set()
  const items = []
  for (const value of values) {
    if (typeof value!=='string' || value.length>100 || /[\r\n\0]/.test(value)) throw Error('每个关键词限一行，最多 100 字。')
    const term=clean(value,100)
    if (!term || seen.has(fold(term))) continue
    if (mask(term)!==term||term.normalize('NFKC').split(/[^a-fA-F0-9:.]+/).some(s=>isIP(s))||/^[+()\d. -]+$/.test(fold(term))&&fold(term).replace(/\D/g,'').length>=7)
      throw Error('请移除敏感信息。查询本人电话或 IP，请打开「个人隐私查询」。')
    seen.add(fold(term));items.push(term)
  }
  if (!items.length) throw Error('先输入关键词，辅助说明可以留空。')
  return items
}
function normalizedQuery(input) {
  const words=terms(input.words)
  const engines=[...new Set((Array.isArray(input.engines)?input.engines:defaultSources).filter(e=>searchSources.includes(e)))]
  const clues=input.clues || {}
  const phone=clean(clues.phone,30),country=clean(clues.country,4),phoneConsent=clues.phoneConsent===true
  if(phone)privacy.phoneMatcher({consent:phoneConsent,phone,code:country})
  const task=['organization','repository','academic'].includes(input.task)?input.task:'general'
  const scope=/^[a-z0-9-]{1,39}$/i.test(input.scope||'')?input.scope:''
  return {words,engines,task,scope,exact:input.exact===true,direction:clean(input.direction,1000),
    clues:{phone,country,phoneConsent,
      place:clean(clues.place,60),organization:clean(clues.organization,60),exclude:clean(clues.exclude,180)},
    qualifier:phrase(input.qualifier)}
}
function phrase(v) {
  if (typeof v!=='string' || v.length>70 || mask(v)!==v || !/^[\p{L}\p{M}\d .+#_-]*$/u.test(v) || /https?|www\./i.test(v)) return ''
  return clean(v,70)
}
function qualifierFromAI(answer) {
  let value
  try {value=JSON.parse(answer.replace(/^```(?:json)?\s*/,'').replace(/\s*```$/,''))} catch {}
  const result=phrase(value?.qualifier)
  if(!result) throw Error('未得到简短、安全的辅助词。可以调整说明或直接搜索。')
  return result
}
function sherlockSite(url, word, templates) {
  if (!url || !word || /[/\\]/.test(word)) return ''
  const host=url.hostname.replace(/^www\./,'')
  if (host==='github.com' && /^(about|topics|explore|login|signup|search|settings|features|pricing|marketplace|orgs|users|issues|pulls|sponsors|collections|trending|contact)$/i.test(word)) return ''
  let path
  try { path=fold(decodeURIComponent(url.pathname)).replace(/\/$/,'') } catch {return ''}
  if (path.includes('//') || path.includes('\\')) return ''
  return templates.find(([,domain,pattern])=>domain===host && pattern.includes('{}') &&
    fold(pattern.split('{}').join(word)).replace(/\/$/,'')===path)?.[0] || ''
}
function result(row,engine,word,templates) {
  const url=publicUrl(row.url)
  if (!url || !canonical(row.url) || !clean(row.title) || !Object.hasOwn(names,engine)) return null
  const profile=engine==='alex' ? '' : sherlockSite(url,word,templates)
  const id=randomUUID(),title=clean(row.title,240),snippet=clean(row.snippet,500),href=rules.cleanLink(url.href)
  const trustedWork=engine==='alex'&&row.trustedWork===true&&rules.work.test(row.url)
  return {id,title,url:href,snippet,trustedWork,repositoryID:engine==='github'?row.repositoryID:undefined,fork:row.fork===true,
    observations:[{engine,word,rank:row.rank||1,title,snippet,url:href,event:id}],browserOnly:engine==='google',
    engines:[engine],words:[word],profile,kind:clean(row.kind,24)}
}
function revisitResult(source,templates){
  const first=source.observations[0]
  const word=first?.word||source.title
  const engines=[...new Set(source.observations.map(o=>o.engine).filter(engine=>Object.hasOwn(names,engine)))]
  const row=result(source,engines[0],word,templates)
  if(!row)throw Error('无法打开这份资料。')
  row.browserOnly=false
  row.engines=engines
  row.observations=source.observations
  row.trustedDoi=source.kind==='doi'&&engines.includes('crossref')&&rules.isSafeLink(row.url,'doi')
  if(row.trustedDoi||row.trustedWork)row.kind='学术文献'
  return {row,word}
}
// Keep the reversible adjustment out of renderer payloads, exports and history
// serialization. Revoking consent also removes its influence from open results.
const phoneWeight=new WeakMap()
const byRelevance=(a,b)=>b.score-a.score||(canonical(a.url)<canonical(b.url)?-1:1)
function forgetPhoneMatches(rows){
  let changed=false
  for(const row of rows){
    if(!phoneWeight.has(row))continue
    row.score-=phoneWeight.get(row)
    phoneWeight.delete(row)
    row.localMatches--
    if(!row.localMatches)row.reasons=row.reasons.filter(reason=>reason!=='本机线索匹配')
    changed=true
  }
  if(changed)rows.sort(byRelevance)
  return changed
}
function combine(entries, query) {
  const unique=new Map()
  for(const row of entries) {
    if (!row) continue
    const key=canonical(row.url)
    if(!key) continue
    const item=unique.get(key)
    if(!item) {unique.set(key,{...row,observations:[...(row.observations||[])]});continue}
    for(const o of row.observations||[])if(!item.observations.some(x=>o.event&&x.event===o.event))item.observations.push(o)
    item.trustedWork||=row.trustedWork
    item.repositoryID||=row.repositoryID
    item.fork||=row.fork
    for(const field of ['words','engines'])item[field]=[...new Set([...item[field],...row[field]])]
    if(!item.profile) item.profile=row.profile
    if(!item.kind)item.kind=row.kind
    if(row.snippet.length>item.snippet.length)item.snippet=row.snippet
  }
  const {clues:c,direction}=query
  const matchesPhone=c.phone?privacy.phoneMatcher({consent:c.phoneConsent,phone:c.phone,code:c.country}):null
  const exclude=fold(c.exclude).split(/[\s,，;；、]+/).filter(Boolean)
  const hints=fold(direction).split(/[\s,，;；、。]+/).filter(w=>w.length>1)
  const fav=/(源码|开发|仓库|github|source code)/i.test(direction)
  const docs=/(论文|文献|学术|paper)/i.test(direction)
  const rows=[...unique.values()]
  for (const row of rows) {
    const text=fold(row.title+' '+row.snippet)
    row.excluded=exclude.some(t=>text.includes(t)) || /排除教程/.test(direction) && /教程|tutorial/i.test(text)
    const mentioned=row.words.some(t=>text.includes(fold(t)) || fold(row.url).includes(fold(t)))
    let score=(row.profile ? 100:0)+(mentioned?18:0)+row.engines.length*4+row.words.length*3
    if(row.kind==='公开仓库' && fav)score+=35
    if(row.engines.includes('alex') && docs)score+=35
    row.localMatches=0
    for(const t of [c.place,c.organization]) if(t && text.includes(fold(t)))row.localMatches++
    const phoneMatch=matchesPhone&&(matchesPhone(row.title)||matchesPhone(row.snippet))
    if(phoneMatch)row.localMatches++
    score+=row.localMatches*20 + Math.min(18,hints.filter(h=>text.includes(h)).length*6)
    const outcome=rules.rank(row,query.task,query.words,query.scope)
    row.reasons=outcome.reasons;row.rule=outcome.rule
    if(row.localMatches)row.reasons.push('本机线索匹配')
    const weight=n=>Math.min(20,Math.round(n*.12))
    row.score=outcome.score+weight(score)+(row.profile?10:0)
    if(phoneMatch)phoneWeight.set(row,weight(score)-weight(score-20))
  }
  return rows.sort(byRelevance)
}
function evidence(rows,clues={}) {
  const protectedValues=[clues.place,clues.organization,clues.phone?.normalize('NFKC').replace(/\D/g,''),clues.exclude,...(clues.historical||[])].filter(Boolean)
  return rows.filter(row=>!row.private&&!row.direct&&!row.browserOnly&&!!publicUrl(row.url)&&row.engines?.length&&row.engines.every(e=>Object.hasOwn(names,e)))
    .slice(0,20).map((row,i)=>{
      const url=rules.cleanLink(row.url),trusted=row.engines.includes('alex')&&row.trustedWork&&rules.work.test(row.url)||
        row.engines.includes('crossref')&&row.trustedDoi&&rules.isSafeLink(url,'doi')
      return {number:i+1,title:rules.checkedMask(clean(row.title,220),protectedValues),snippet:rules.checkedMask(clean(row.snippet,390),protectedValues),
        url:trusted||rules.isSafeLink(url)?url:stripped(row.url),source:row.engines.map(e=>names[e]).join('、')}
    })
}
function maskSpans(text,spans) {
  if (!Array.isArray(spans) || spans.length>5000) throw Error('脱敏服务响应异常，未发送给 AI。')
  const chars=Array.from(text)
  let next=0,out=''
  for(const span of [...spans].sort((a,b)=>a.start-b.start)) {
    const {start,end}=span || {}
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start||end>chars.length) throw Error('脱敏范围无效，未发送给 AI。')
    if(end<=next)continue
    out+=chars.slice(next,start).join('')+hidden;next=end
  }
  return out+chars.slice(next).join('')
}
function citations(text,length) {
  const {invalid,missing}=rules.citationAudit(text,length)
  return invalid.length||missing.length||!text.trim()||/(?:全部|所有|当天).{0,15}(?:完成|完毕)/.test(text)?
    '摘要速览只读索引。部分语句缺少出处、编号越界或可能过度推断，请逐句核对。':''
}
function quoteCSV(value) {
  const cell=clean(value,4096)
  return '"'+(/^[=+@-]/.test(cell)?"'":'')+cell.replaceAll('"','""')+'"'
}
function toCSV(rows) {
  const header=['标题','网址','摘要','来源','核对状态','旧标记','desk_sources']
  const body=rows.filter(r=>!r.private && publicUrl(r.url)).map(r=>[r.title,r.url,r.snippet,r.engines.map(k=>names[k]).join(' / '),r.review || '待核对',r.legacyReview||'',(r.legacySources||[]).join('|')])
  return '\uFEFF'+[header,...body].map(row=>row.map(quoteCSV).join(',')).join('\r\n')+'\r\n'
}
module.exports={clean,fold,mask,publicUrl,stripped,canonical,terms,normalizedQuery,qualifierFromAI,phrase,
  sherlockSite,result,revisitResult,combine,forgetPhoneMatches,evidence,maskSpans,citations,names,defaultSources,searchSources,toCSV}
