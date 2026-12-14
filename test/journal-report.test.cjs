const {test}=require('node:test');
const assert=require('node:assert/strict');
const {journalStore,portalReport,mergeUsageReport}=require('../journal-report.cjs');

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

test('cross-OS mergeUsageReport increments allTimeTotal accurately without double-counting and preserves totals across deleted local files and Windows WSL2 sessions',async()=>{
 const store=journalStore(':memory:');
 const serverSinceSec=1760000000;
 const serverSinceMs=serverSinceSec*1000;

 const r1=mergeUsageReport({
  local:{
   allTimeTotal:2612106161+98929,
   totals:{input_tokens:98458,output_tokens:471,reasoning_output_tokens:390,total_tokens:98929},
   latest:{id:'resp_mac_1',at:new Date(serverSinceMs+5000).toISOString(),model:'gpt-5',effort:'xhigh',usage:{input_tokens:98458,output_tokens:471,reasoning_output_tokens:390,total_tokens:98929}},
   newLedgerRows:[
    ['resp_hist_1',2612106161,serverSinceMs-86400000],
    ['resp_mac_1',98929,serverSinceMs+5000],
   ],
  },
  remote:{
   remoteSummary:{
    deviceUsed:98929,
    deviceSinceMs:serverSinceMs,
    totals:{input_tokens:98458,output_tokens:471,reasoning_output_tokens:390,total_tokens:98929},
    latest:{id:'99db539e01bbcbaf233dd345',at:new Date(serverSinceMs+5000).toISOString(),model:'gpt-5',effort:'xhigh',usage:{input_tokens:98458,output_tokens:471,reasoning_output_tokens:390,total_tokens:98929}},
    source:'share-abc',
   },
  },
  query:{from:serverSinceMs,to:serverSinceMs+3600000},
  journalMasks:store,
 });
 assert.equal(r1.allTimeTotal,2612106161+98929);

 const r2=mergeUsageReport({
  local:{
   allTimeTotal:2612106161+98929,
   totals:{input_tokens:98458,output_tokens:471,reasoning_output_tokens:390,total_tokens:98929},
   latest:{id:'resp_mac_1',at:new Date(serverSinceMs+5000).toISOString(),model:'gpt-5',effort:'xhigh',usage:{input_tokens:98458,output_tokens:471,reasoning_output_tokens:390,total_tokens:98929}},
   newLedgerRows:[],
  },
  remote:{
   remoteSummary:{
    deviceUsed:98929+50000,
    deviceSinceMs:serverSinceMs,
    totals:{input_tokens:148000,output_tokens:929,reasoning_output_tokens:400,total_tokens:148929},
    latest:{id:'wsl_req_2',at:new Date(serverSinceMs+15000).toISOString(),model:'gpt-5',effort:'high',usage:{input_tokens:49542,output_tokens:458,reasoning_output_tokens:10,total_tokens:50000}},
    source:'share-abc',
   },
  },
  query:{from:serverSinceMs,to:serverSinceMs+3600000},
  journalMasks:store,
 });
 assert.equal(r2.allTimeTotal,2612106161+98929+50000);
 assert.equal(r2.totals.total_tokens,148929);
 assert.equal(r2.latest.usage.total_tokens,50000);

 const r3=mergeUsageReport({
  local:{allTimeTotal:98929,totals:null,latest:null,newLedgerRows:[]},
  remote:null,
  query:{from:serverSinceMs,to:serverSinceMs+3600000},
  journalMasks:store,
  proxyState:{deviceUsed:98929+50000,deviceSinceMs:serverSinceMs,linked:true},
 });
 assert.equal(r3.allTimeTotal,2612106161+98929+50000);
});

test('T6b: mergeUsageReport deduplicates 1-to-1 proxied turns while surfacing unproxied direct/passthrough turns transparently',async()=>{
 const store=journalStore(':memory:');
 const t0=1796833000000;
 const merged=mergeUsageReport({
  local:{
   rows:[
    // Unproxied passthrough turn 3 minutes after last portal turn (must NOT be hidden!)
    {id:'resp_unproxied_leak_1',at:new Date(t0+180000).toISOString(),result:'success',model:'gpt-6.2-astra',usage:{input_tokens:207500,output_tokens:400,total_tokens:207900}},
    // Proxied turn matching portal req_portal_1 within 2s & same input_tokens (must NOT be duplicated!)
    {id:'resp_proxied_ok_1',at:new Date(t0+1800).toISOString(),result:'success',model:'gpt-6.2-astra',usage:{input_tokens:163527,output_tokens:154,total_tokens:163681}},
   ],
   totals:{input_tokens:371027,output_tokens:554,total_tokens:371581},
   allTimeTotal:371581,
   newLedgerRows:[],
  },
  remote:{
   scope:'one',
   from:t0-60000,
   to:t0+300000,
   filters:{all:1,success:1,error:0},
   matched:1,
   requestCount:1,
   rows:[
    {id:'c45ddee68c14c7b4eedbc403',at:new Date(t0).toISOString(),result:'success',source:'portal',portalSource:'share-872c0652b1d0e4fd',http:200,model:'gpt-6.2-astra',usage:{input_tokens:163527,output_tokens:154,total_tokens:163681}},
   ],
   remoteSummary:{deviceUsed:163681,deviceSinceMs:t0-60000,source:'share-872c0652b1d0e4fd'},
  },
  query:{from:t0-60000,to:t0+300000,filter:'all',offset:0},
  journalMasks:store,
 });

 assert.equal(merged.rows.length,2,'Matched proxied turn must appear once and unproxied local turn must remain visible');
 assert.equal(merged.rows[0].id,'resp_unproxied_leak_1');
 assert.equal(merged.rows[0].source,'local-direct');
 assert.equal(merged.rows[0].portalSource,'direct-unproxied');
 assert.equal(merged.rows[0].bypassedProxy,true);
 assert.equal(merged.rows[1].id,'c45ddee68c14c7b4eedbc403');
 assert.equal(merged.rows[1].source,'portal');
 assert.equal(merged.matched,2);
 assert.equal(merged.filters.all,2);
});
