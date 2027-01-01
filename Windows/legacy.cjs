'use strict'
const path=require('node:path')
const fs=require('node:fs')
const {randomUUID}=require('node:crypto')
// An explicit, one-time, local copy. Never silently assign a shared 0.5 library
// to the first remote account, and never replace a populated destination.
async function offerLegacy({source,target,folder,ask}){
  const marker=path.join(folder,'legacy-library-copied')
  if(fs.existsSync(target)||!fs.existsSync(source))return false
  const original=fs.lstatSync(source)
  if(!original.isFile()||!original.size||original.isSymbolicLink())return false
  const {DatabaseSync,backup}=require('node:sqlite')
  const temporary=target+'.'+randomUUID()+'.copy'
  fs.mkdirSync(path.dirname(target),{recursive:true,mode:0o700})
  fs.mkdirSync(folder,{recursive:true,mode:0o700})
  // This directory listing only avoids a redundant prompt. Reserve the import
  // atomically after consent and verification, immediately before the exclusive copy.
  if(fs.readdirSync(folder).includes('legacy-library-copied')||!(await ask()))return false
  let lock,db,committed=false
  try{
    const current=fs.lstatSync(source)
    if(!current.isFile()||current.ino!==original.ino||current.dev!==original.dev)return false
    db=new DatabaseSync(source,{readOnly:true,timeout:2000})
    db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=1')
    if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' and name='projects'").get())throw Error('旧版项目库无法读取。')
    await backup(db,temporary)
    const test=new DatabaseSync(temporary,{readOnly:true})
    try {
      test.exec('PRAGMA trusted_schema=OFF')
      if(test.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('项目副本没有通过检查。')
      test.prepare('SELECT id,body FROM projects LIMIT 0').all()
    }finally{test.close()}
    try{lock=fs.openSync(marker,'wx',0o600)}
    catch(error){if(error.code==='EEXIST')return false;throw error}
    try{fs.copyFileSync(temporary,target,fs.constants.COPYFILE_EXCL)}
    catch(error){if(error.code==='EEXIST')return false;throw error}
    committed=true
    fs.writeSync(lock,'1')
    fs.fsyncSync(lock)
    return true
  }finally{
    if(lock!==undefined){
      fs.closeSync(lock)
      if(!committed)fs.rmSync(marker,{force:true})
    }
    db?.close()
    for(const ext of ['','-wal','-shm','-journal'])fs.rmSync(temporary+ext,{force:true})
  }
}
module.exports={offerLegacy}
