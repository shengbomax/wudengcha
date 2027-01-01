'use strict'
// Public names and synthetic web candidates. Paper identifiers are offline test doubles.
// The evaluator is separate from retrieval. No targets are added to actual search results.
const fixtures=require('../../Tests/Fixtures/Ranking.json')
function benchmark(core){
  const evaluated=[]
  for(const task of fixtures){
    const query=core.normalizedQuery({words:[task.word],scope:task.scope,task:task.task})
    const all=task.targets.concat(task.distractors)
    const ranks=task.order.map(order=>{
      const rows=order.map(i=>core.result({...all[i],trustedWork:all[i].engine==='alex'},all[i].engine,task.word,[]))
      const found=core.combine(rows,query)
      return task.targets.map(goal=>1+found.findIndex(r=>core.canonical(r.url)===core.canonical(goal.url)))
    })
    evaluated.push({word:task.word,group:task.partition,category:task.category,ranks,pass:ranks.flat().every(i=>i>0&&i<=5)})
  }
  return evaluated
}
if(require.main===module){
  if(process.argv.length!==2)throw Error('Benchmark accepts no external modules')
  const data=benchmark(require('../core.cjs'))
  console.log(JSON.stringify(data))
}
module.exports=benchmark
