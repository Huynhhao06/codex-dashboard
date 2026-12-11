'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),{join}=require('node:path'),{tmpdir}=require('node:os');
const {LocalLogs}=require('../local-logs.cjs');
const at='2026-12-07T16:00:00Z';
const event=(type,payload,timestamp=at)=>({type,payload,timestamp});
const u=(n=100)=>({input_tokens:n,output_tokens:20,reasoning_output_tokens:8,cached_input_tokens:40,total_tokens:n+20});
const modern=(id,n=100,timestamp=at)=>event('token_usage_record',{response_id:id,usage:u(n),secret:'must-not-leak'},timestamp);
const meta=[event('session_meta',{id:'session',cwd:'private'}),event('turn_context',{turn_id:'turn',model:'test-model',effort:'high'})];
const json=rows=>rows.map(x=>JSON.stringify(x)+'\n').join('');
async function fixture(t){const home=await fs.mkdtemp(join(tmpdir(),'codex-log-test-'));t.after(()=>fs.rm(home,{recursive:true,force:true}));await fs.mkdir(join(home,'sessions'));const path=join(home,'sessions','test.jsonl');return {home,path,reader:new LocalLogs(home)};}
const query=l=>l.query({from:0,to:Date.parse('2027-01-01')});
test('modern usage wins over legacy, response IDs dedupe across archive, no content export',async t=>{
 const {home,path,reader}=await fixture(t);const rows=[...meta,modern('r1'),event('event_msg',{type:'token_count',info:{total_token_usage:u(),last_token_usage:u()}}),event('response_item',{content:'must-not-leak'})];
 await fs.writeFile(path,json(rows));await fs.mkdir(join(home,'archived_sessions'));await fs.writeFile(join(home,'archived_sessions','copy.jsonl'),json(rows));await reader.scan(true);
 const q=query(reader);assert.equal(q.total,1);assert.equal(q.totals.total_tokens,120);assert.equal(q.totals.output_tokens,20);assert.equal(q.rows[0].model,'test-model');assert(!JSON.stringify(q).includes('must-not-leak'));assert(!JSON.stringify(q).includes('private'));
});
test('incomplete append, repeat scan, truncation and deletion',async t=>{
 const {path,reader}=await fixture(t);const bytes=Buffer.from(json([...meta,modern('r1')]));await fs.writeFile(path,bytes.subarray(0,bytes.length-5));await reader.scan(true);assert.equal(query(reader).total,0);
 await fs.appendFile(path,bytes.subarray(bytes.length-5));await reader.scan(true);assert.equal(query(reader).total,1);await reader.scan(true);assert.equal(query(reader).total,1);
 await fs.writeFile(path,json([modern('r2',0)]));await reader.scan(true);assert.equal(query(reader).total,1);assert.equal(query(reader).totals.total_tokens,20);await fs.unlink(path);await reader.scan(true);assert.equal(query(reader).total,0);
});
test('legacy cumulative repeats do not double count; reset uses last usage',async t=>{
 const {path,reader}=await fixture(t);const legacy=(total,last)=>event('event_msg',{type:'token_count',info:{total_token_usage:total,last_token_usage:last}});
 const a=u(),b={input_tokens:200,output_tokens:40,reasoning_output_tokens:16,cached_input_tokens:80,total_tokens:240};
 await fs.writeFile(path,json([...meta,legacy(a,a),legacy(a,a),legacy(b,a),legacy(u(10),u(10))]));await reader.scan(true);const q=query(reader);assert.equal(q.total,3);assert.equal(q.totals.total_tokens,270);
});
test('UTC+7 midnight, missing versus zero values and pagination',async t=>{
 const {path,reader}=await fixture(t);await fs.writeFile(path,json([...meta,modern('before',10,'2026-12-06T16:59:59Z'),modern('midnight',0,'2026-12-06T17:00:00Z'),...Array.from({length:105},(_,i)=>modern('request-'+i)),event('token_usage_record',{response_id:'partial',usage:{total_tokens:10}})]));await reader.scan(true);
 assert.equal(reader.query({from:Date.parse('2026-12-06T17:00:00Z'),to:Date.parse('2026-12-06T17:00:01Z')}).totals.input_tokens,0);
 assert.equal(query(reader).totals.input_tokens,null);assert.equal(reader.query({offset:100}).rows.length,8);assert.equal(reader.query({search:'request-'}).matched,105);
});
test('missing log root is empty and large non-metadata lines do not block appends',async t=>{
 const {path,reader}=await fixture(t);await reader.scan(true);assert.equal(query(reader).total,0);
 await fs.writeFile(path,'x'.repeat(5*1024*1024));await reader.scan(true);await fs.appendFile(path,'x\n'+json([modern('after')]));await reader.scan(true);assert.equal(query(reader).total,1);
});

test('complete final record without newline',async t=>{
 const {path,reader}=await fixture(t);await fs.writeFile(path,JSON.stringify(modern('tail')));await reader.scan(true);assert.equal(query(reader).total,1);await fs.appendFile(path,'\n'+json([modern('next')]));await reader.scan(true);assert.equal(query(reader).total,2);assert.equal(query(reader).malformed,0);
});

test('public journal completeness filters and all-time total preserve the range summary',async t=>{
 const {path,reader}=await fixture(t);await fs.writeFile(path,json([modern('full'),event('token_usage_record',{response_id:'partial',usage:{total_tokens:9}})]));await reader.scan(true);
 const q=reader.query({from:0,to:Date.parse('2027-01-01'),filter:'partial'});assert.equal(q.matched,1);assert.equal(q.rows[0].id,'partial');assert.equal(q.allTimeTotal,129);assert.equal(q.filters.complete,1);assert.equal(q.totals.total_tokens,129);
});

test('chart error markers count explicit local failures, dedupe copies and never alter token totals',async t=>{
 const {home,path,reader}=await fixture(t);
 const records=[...meta,modern('ok'),event('event_msg',{type:'error',message:'private-error-content'}),event('event_msg',{type:'turn_aborted'}),event('response_item',{type:'function_call_output',output:'error in tool'})];
 await fs.writeFile(path,json(records));await fs.mkdir(join(home,'archived_sessions'));await fs.writeFile(join(home,'archived_sessions','copy.jsonl'),json(records));await reader.scan(true);
 const q=query(reader);assert.equal(q.errorCount,1);assert.equal(q.errorBuckets.reduce((a,b)=>a+b,0),1);assert.equal(q.totals.total_tokens,120);assert(!JSON.stringify(q).includes('private-error-content'));
 assert.equal(reader.query({from:Date.parse(at)+1,to:Date.parse(at)+1000}).errorCount,0);
});

test('web-shaped request chart separates confirmed success, failure and unknown without changing token accounting',async t=>{
 const {path,reader}=await fixture(t);await fs.writeFile(path,json([...meta,modern('confirmed'),event('event_msg',{type:'task_complete',turn_id:'turn'}),event('turn_context',{turn_id:'unknown-turn'}),modern('unknown'),event('event_msg',{type:'error',response_id:'failed-response',turn_id:'failed-turn'})]));await reader.scan(true);const q=query(reader);
 assert.equal(q.series.success.reduce((a,b)=>a+b),1);assert.equal(q.series.error.reduce((a,b)=>a+b),1);assert.equal(q.series.unknown.reduce((a,b)=>a+b),1);assert.equal(q.requestCount,3);assert.equal(q.totals.total_tokens,240);
});

test('selected chart interval filters and paginates journal without changing full chart or all-time usage',async t=>{
 const {path,reader}=await fixture(t),start=Date.parse(at);
 const records=Array.from({length:103},(_,i)=>modern('selected-'+i,100,new Date(start+i).toISOString()));
 await fs.writeFile(path,json([...records,modern('before',100,new Date(start-1).toISOString()),modern('end-boundary',100,new Date(start+60000).toISOString())]));await reader.scan(true);
 const base={from:start-3600000,to:start+3600000},full=reader.query(base),q={...base,selectionFrom:start,selectionTo:start+60000};
 const first=reader.query(q),second=reader.query({...q,offset:100});
 assert.equal(first.matched,103);assert.equal(first.rows.length,100);assert.equal(second.rows.length,3);assert.equal(first.filters.all,103);
 assert(![...first.rows,...second.rows].some(r=>r.id==='before'||r.id==='end-boundary'));
 assert.deepEqual(first.series,full.series);assert.deepEqual(first.totals,full.totals);assert.equal(first.allTimeTotal,full.allTimeTotal);
 assert.equal(reader.query({...q,search:'end-boundary'}).matched,0);assert.equal(reader.query(base).matched,105);
});

test('multi-step tool turns mark all completed steps success, never back-poison completed usage rows with unlinked error events, and omit empty ghost task_complete rows',async t=>{
 const {path,reader}=await fixture(t);
 const t0=Date.parse(at);
 const records=[
  event('session_meta',{id:'sess-multi'}),
  event('turn_context',{turn_id:'turn-multi',model:'gpt-6.2-sol',effort:'xhigh'}),
  modern('step-1',120,new Date(t0+1000).toISOString()),
  modern('step-2',140,new Date(t0+2000).toISOString()),
  modern('step-3',160,new Date(t0+3000).toISOString()),
  event('event_msg',{type:'task_complete',turn_id:'turn-multi'},new Date(t0+3100).toISOString()),
  event('turn_context',{turn_id:'turn-later-err',model:'gpt-6.2-sol',effort:'xhigh'}),
  modern('completed-before-err',200,new Date(t0+5000).toISOString()),
  event('event_msg',{type:'error',turn_id:'turn-later-err',message:'transient disconnect'},new Date(t0+6000).toISOString()),
  event('event_msg',{type:'task_complete',turn_id:'orphan-turn'},new Date(t0+7000).toISOString()),
 ];
 await fs.writeFile(path,json(records));
 await reader.scan(true);
 const q=reader.query({from:t0,to:t0+20000,journal:true});
 const byId=new Map(q.rows.map(r=>[r.id,r]));
 assert.equal(byId.get('step-1')?.result,'success');
 assert.equal(byId.get('step-2')?.result,'success');
 assert.equal(byId.get('step-3')?.result,'success');
 assert.notEqual(byId.get('completed-before-err')?.result,'error','Completed token_usage_record must NEVER be overwritten to error by unlinked event_msg: error');
 assert.equal(q.rows.some(r=>r.source==='local-event' && r.result==='success'),false,'Orphan task_complete must not create ghost empty journal rows');
});
