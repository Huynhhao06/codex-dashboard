const {test}=require('node:test');
const assert=require('node:assert/strict');
const {journalStore,portalReport}=require('../journal-report.cjs');

test('web buckets stay identical and deleted rows do not shift filtered pagination across accounts',async()=>{
 const store=journalStore(':memory:');
 const items=Array.from({length:205},(_,i)=>({request:'req'+i,time:500-i,result:i%2?'error':'success',tokens:i}));
 const series={success:Array(60).fill(1),error:Array(60).fill(2)};
 const seen=[];
 const session={source:'device',scope:'one',overview:async params=>{
   seen.push(new URLSearchParams(params));
   const filtered=items.filter(row=>params.get('result')==='all'||row.result===params.get('result'));
   const page=Number(params.get('page'));
   return {start:1,end:3601,counts:{all:205,success:103,error:102},series,total:205,
     journalCount:filtered.length,usage:filtered.slice(page*100,(page+1)*100)};
 }};
 const q={mode:'now',filter:'all',search:'',offset:0,from:1000,to:3601000};
 const first=await portalReport(session,q,store);
 store.remove('one',first.rows.slice(0,2));store.remove('one',first.rows.slice(0,2));
 const second=await portalReport(session,{...q,offset:100},store);
 assert.equal(second.matched,203);assert.equal(second.rows[0].id,'req102');assert.deepEqual(second.series,series);
 assert.equal(second.filters.error,101);assert.equal(seen.at(-1).get('start'),'1');
 const other=await portalReport({...session,scope:'two'},q,store);assert.equal(other.matched,205);assert.equal(other.rows[0].id,'req0');
 const errors=await portalReport(session,{...q,filter:'error',offset:100},store);assert.deepEqual(errors.rows.map(r=>r.id),['req203']);
});
