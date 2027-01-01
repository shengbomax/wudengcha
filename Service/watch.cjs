'use strict'
const {randomUUID} = require('node:crypto')
const {requireThat, fields, digest, transaction} = require('./base.cjs')

const demoRepo = 'example/training-notes'
const repositories = [demoRepo,'cli/cli','nodejs/node','microsoft/vscode','swiftlang/swift',
  'react/react','vuejs/core','vercel/next.js']
const day = 86_400_000
const dailyKey = at => new Date(at + 8 * 3600_000).toISOString().slice(0,10)
const snapshotHash = r => digest(JSON.stringify([r.tag_name,r.name,r.body]))
// The device can save a bounded public excerpt on subscription, while the full
// digest still detects edits beyond the visible part of a long release.
const clip = rows => rows.map(r=>({...r,name:r.name.slice(0,250).toWellFormed(),
  body:r.body.slice(0,1500).toWellFormed(),releaseHash:snapshotHash(r)}))
const failures = {
  network:'连接未完成', limited:'GitHub 暂时限流', timeout:'请求超时',
  format:'发布记录格式异常', unavailable:'仓库暂时不可用'
}
const demoRows = step => {
  const first = {id:1,tag_name:'v1.0',name:'导出报告',draft:false,prerelease:false,
    body:step>=2?'v1.0 仅支持在线导出。':'v1.0 支持离线导出。'}
  return step===0 ? [first] : [{...first,id:2,tag_name:'v1.1',name:'夜间模式',body:'v1.1 新增夜间模式。'},first]
}
function normalize(input) {
  if (!Array.isArray(input) || input.length>100) return null
  const unique = new Set()
  const result = []
  for (const row of input) {
    if (!row || !Number.isSafeInteger(row.id) || row.id<=0 || unique.has(row.id) ||
        typeof row.draft!=='boolean' || typeof row.prerelease!=='boolean' ||
        typeof row.tag_name!=='string' || !row.tag_name || row.tag_name.length>256 ||
        (row.body!=null && typeof row.body!=='string') || (row.name!=null && typeof row.name!=='string')) return null
    if (row.draft || row.prerelease) continue
    unique.add(row.id)
    result.push({id:row.id,tag_name:row.tag_name,name:row.name||'',body:row.body||'',draft:false,prerelease:false})
  }
  return result
}
// Public responses only stay in the short-lived memory cache. Never trust a URL from a project.
async function github(repo, signal) {
  if (!repositories.includes(repo) || repo===demoRepo) return {error:'unavailable'}
  const timer = AbortSignal.timeout(15000)
  try {
    const result = await fetch('https://api.github.com/repos/'+repo+'/releases?per_page=100',{
      method:'GET', redirect:'error', credentials:'omit', cache:'no-store',
      signal:AbortSignal.any([timer,signal]), headers:{
        Accept:'application/vnd.github+json','User-Agent':'Puer-Release-Check/0.6.6'
      }
    })
    if (!result.ok || !/json/i.test(result.headers.get('content-type')||'')) {
      await result.body?.cancel()
      return {error:[403,429].includes(result.status)?'limited':'unavailable'}
    }
    const parts = []
    let size = 0
    for await (const chunk of result.body) {
      size+=chunk.length
      if (size>8_000_000) return {error:'format'}
      parts.push(chunk)
    }
    try { return {releases:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts)))} }
    catch { return {error:'format'} }
  } catch { return {error:timer.aborted?'timeout':'network'} }
}

function createWatch({db, now, source=github}) {
  const pending = new Map(), recent = new Map(), scheduled = new Set()
  const abort = new AbortController()
  const get = (owner,id) => db.prepare('SELECT * FROM watches WHERE owner=? AND id=?').get(owner,id)
  const rows = owner => db.prepare('SELECT * FROM watches WHERE owner=? ORDER BY created,id').all(owner)
  function list(owner) {
    const watches = rows(owner).map(row => ({
      id:row.id, repo:row.repo, active:!!row.active, lastTry:row.last_try, lastOK:row.last_ok,
      nextTry:row.active?row.next_try:null,status:row.status,
      baseline:row.seen!==null, step:row.demo, latest:JSON.parse(row.seen || '[]')[0]?.tag || ''
    }))
    const notices = db.prepare(`SELECT n.id,n.happened,n.kind,n.tag,n.read_at AS readAt,w.repo,w.id AS watch
      FROM notices n JOIN watches w ON n.watch=w.id WHERE w.owner=? ORDER BY n.happened DESC,n.rowid DESC LIMIT 100`).all(owner)
    const unread = db.prepare(`SELECT COUNT(*) AS n FROM notices n JOIN watches w ON n.watch=w.id
      WHERE w.owner=? AND n.read_at IS NULL`).get(owner).n
    const digests = db.prepare('SELECT day,created,status FROM digests WHERE owner=? ORDER BY day DESC LIMIT 7').all(owner)
    return {watches,notices,unread,digests,repositories,maximum:3}
  }
  function request(row, manual) {
    if (row.repo===demoRepo) return Promise.resolve({releases:demoRows(row.demo)})
    const key = row.repo
    const cached = recent.get(key)
    if (cached && now()-cached.time < (manual?15_000:5*60_000)) return cached.value
    if (!pending.has(key)) {
      const job = Promise.resolve().then(() => source(key, abort.signal))
        .catch(() => ({error:'network'}))
        .then(value => {
          if (!abort.signal.aborted && value && !value.error) {
            const releases=normalize(value.releases)
            if (releases) recent.set(key,{time:now(),value:{releases}})
          }
          return value
        }).finally(() => pending.delete(key))
      pending.set(key, job)
    }
    return pending.get(key)
  }
  const stillActive = row => {
    const current = get(row.owner,row.id)
    return current && current.active && current.revision===row.revision
  }
  function apply(row, result) {
    if (abort.signal.aborted) return {ignored:true}
    return transaction(db, () => {
      if (!stillActive(row)) return {ignored:true}
      const at = now(), releases = normalize(result?.releases)
      if (!releases || result.error) {
        const status = failures[result?.error] || failures.format
        db.prepare('UPDATE watches SET status=?,last_try=?,next_try=? WHERE id=?').run(status,at,at+3600_000,row.id)
        return {status,error:true}
      }
      const prior = row.seen===null ? null : JSON.parse(row.seen)
      const fresh = releases.map(r => ({
        id:r.id,tag:r.tag_name,hash:snapshotHash(r)
      }))
      let count = 0
      if (prior) for (const item of fresh) {
        const old = prior.find(p => p.id===item.id)
        if (old && old.hash===item.hash) continue
        db.prepare('INSERT INTO notices(id,watch,happened,kind,tag) VALUES (?,?,?,?,?)')
          .run(randomUUID(),row.id,at,old?'版本说明已修改':'发现新版本',item.tag)
        count++
      }
      if (count) {
        // A local digest records delivery once per account/day and never sends a message.
        db.prepare('INSERT OR IGNORE INTO digests VALUES(?,?,?,?)').run(row.owner,dailyKey(at),at,'已放入本机收件箱')
      }
      const seen = [...fresh,...(prior||[]).filter(p=>!fresh.some(r=>r.id===p.id))].slice(0,500)
      const status = !prior ? '已记录初始版本' : count ? '发现 '+count+' 项变化' : '没有变化'
      db.prepare(`UPDATE watches SET status=?,last_try=?,last_ok=?,next_try=?,seen=?,revision=revision+1
        WHERE id=?`).run(status,at,at,at+day,JSON.stringify(seen),row.id)
      return {status,count,releases}
    })
  }
  async function check(row, manual=false) {
    if (!row?.active) return {ignored:true}
    return apply(row, await request(row,manual))
  }
  async function tick(owner) {
    for (const [key,cached] of recent) if (now()-cached.time>=5*60_000) recent.delete(key)
    // Snapshot the revision before I/O. A pause, cancel, later check or deletion wins over a late reply.
    const due = db.prepare('SELECT * FROM watches WHERE active=1 AND next_try<=? ORDER BY repo').all(now())
    const jobs = due.filter(r => (!owner || r.owner===owner) && !scheduled.has(r.id)).map(r => {
      scheduled.add(r.id)
      return check(r).finally(() => scheduled.delete(r.id))
    })
    return Promise.all(jobs)
  }
  function purge(owner) {
    db.prepare(`DELETE FROM digests WHERE owner=? AND NOT EXISTS(
      SELECT 1 FROM notices n JOIN watches w ON w.id=n.watch WHERE w.owner=digests.owner
      AND date(n.happened/1000,'unixepoch','+8 hours')=digests.day)`).run(owner)
  }
  async function call(action,data,owner) {
    if (action==='inbox') { fields(data,[]); return list(owner) }
    if (action==='subscribe') {
      fields(data,['repo','consent'])
      requireThat(data.consent===true && repositories.includes(data.repo),'请选择开放试用的仓库并确认订阅范围。')
      const row = transaction(db, () => {
        const all = rows(owner)
        requireThat(!all.some(w=>w.repo===data.repo),'已订阅该仓库，请管理已有订阅。',409)
        requireThat(all.length<3,'每个账号最多保存 3 个仓库。',409)
        const id = randomUUID()
        db.prepare('INSERT INTO watches(id,owner,repo,created,next_try,status) VALUES(?,?,?,?,?,?)')
          .run(id,owner,data.repo,now(),now(),'正在记录初始版本')
        return get(owner,id)
      })
      const outcome = await check(row)
      return {...list(owner),changed:row.id,result:outcome.status,
        initial:row.repo!==demoRepo&&outcome.releases?clip(outcome.releases):undefined}
    }
    if (action==='mark-read') {
      fields(data,['id'])
      const id = data.id
      requireThat(typeof id==='string' && id,'请选择提醒。')
      const n = db.prepare(`UPDATE notices SET read_at=COALESCE(read_at,?)
        WHERE (id=? OR ?='all') AND watch IN (SELECT id FROM watches WHERE owner=?)`).run(now(),id,id,owner)
      requireThat(n.changes>0 || id==='all','找不到这条提醒。',404)
      return list(owner)
    }
    if (action==='clear-watches') {
      fields(data,['confirmed'])
      requireThat(data.confirmed===true,'请先确认清除订阅和提醒。')
      transaction(db, () => {
        db.prepare('DELETE FROM watches WHERE owner=?').run(owner)
        purge(owner)
      })
      return list(owner)
    }
    fields(data, action==='cancel'?['id','confirmed']:['id'])
    const row = typeof data.id==='string' && get(owner,data.id)
    requireThat(row,'这条订阅不存在或已取消。',404)
    switch (action) {
      case 'pause':
      case 'resume': {
        const active = action==='resume'
        db.prepare('UPDATE watches SET active=?,revision=revision+1,next_try=?,status=? WHERE id=? AND owner=?')
          .run(active?1:0, now(), active?'已恢复':'已暂停', row.id,owner)
        if (active) await check(get(owner,row.id))
        break
      }
      case 'cancel':
        requireThat(data.confirmed===true,'请先确认取消订阅。')
        transaction(db, () => {
          db.prepare('DELETE FROM watches WHERE id=? AND owner=?').run(row.id,owner)
          purge(owner)
        })
        break
      case 'demo':
      case 'check':
      case 'evidence': {
        requireThat(row.active,'请先恢复订阅。')
        if (action==='demo') {
          requireThat(row.repo===demoRepo && row.seen && row.demo<2,'演示已完成，可取消后重新订阅。')
          db.prepare('UPDATE watches SET demo=demo+1,revision=revision+1 WHERE id=?').run(row.id)
        }
        const checked = await check(get(owner,row.id), true)
        requireThat(!checked.ignored,'订阅已变化，请刷新。',409)
        if (action==='evidence') {
          requireThat(!checked.error, '暂时无法读取版本说明，请稍后重试。',503)
          // Only a compact public excerpt is passed to the native project tool.
          return {repo:row.repo, releases:clip(checked.releases),
            original:row.repo===demoRepo?clip(demoRows(0)):null, lastOK:get(owner,row.id)?.last_ok}
        }
        return {...list(owner),changed:row.id,result:checked.status}
      }
      default: requireThat(false,'不支持的订阅操作。',404)
    }
    return list(owner)
  }
  return {call,tick,close(){abort.abort();recent.clear()}}
}
module.exports = {createWatch,repositories,demoRepo,demoRows,github,normalize}
