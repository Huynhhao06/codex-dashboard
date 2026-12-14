'use strict';
// Public, read-only projection of local Codex logs. Message bodies are loaded locally on demand only.
const fs=require('node:fs');
const fsp=require('node:fs/promises');
const {join}=require('node:path');
const {homedir}=require('node:os');
const FIELDS=['input_tokens','output_tokens','reasoning_output_tokens','total_tokens','cached_input_tokens'];
const clean=v=>typeof v==='string'?v.replace(/[\x00-\x1f]/g,'').slice(0,160):null;
const rowAt=r=>typeof r._at==='number'?r._at:Date.parse(r.at);
function usage(u){
 if(!u || typeof u!=='object')return null;
 const out={};for(const k of FIELDS)out[k]=Number.isSafeInteger(u[k])&&u[k]>=0?u[k]:null;
 if(out.total_tokens===null && out.input_tokens!==null && out.output_tokens!==null)out.total_tokens=out.input_tokens+out.output_tokens;
 return out.total_tokens===null?null:out;
}
function state(){return {locations:new Map(),modernStart:0,legacyStart:0,offset:0,session:null,turn:null,model:null,effort:null,previous:null,records:[],failures:[],terminals:[],modernTurns:new Set(),seenLegacy:new Set(),epoch:0,malformed:0};}
function consume(s,e,location){
 const p=e.payload;if(!p||typeof p!=='object')return;
 if(e.type==='session_meta'){s.session=clean(p.id||p.session_id);return;}
 if(e.type==='turn_context'){if(location){s.modernStart=location.start;s.legacyStart=location.start;}s.turn=clean(p.turn_id);s.model=clean(p.model);s.effort=clean(p.effort);return;}
 const at=Date.parse(e.timestamp);if(!Number.isFinite(at))return;
 const errorType=e.type==='event_msg'?p.type:e.type;
 if(['error','response.failed','response_failed','turn_failed','task_failed'].includes(errorType)){
  const identity=clean(p.response_id)||clean(p.turn_id)||s.turn||'unknown';
  const item={id:[s.session,identity,at,errorType].join(':'),at,turn:clean(p.turn_id)||s.turn,response:clean(p.response_id),result:'error'};s.failures.push(item);s.terminals.push(item);return;
 }
 if(['task_complete','turn_completed','response.completed'].includes(errorType)){s.terminals.push({id:[s.session,clean(p.response_id)||s.turn,at,errorType].join(':'),at,turn:clean(p.turn_id)||s.turn,response:clean(p.response_id),result:'success'});return;}
 let u,id,source,turn=clean(p.turn_id)||s.turn;
 if(e.type==='token_usage_record'){
  u=usage(p.usage);if(!u)return;
  id=clean(p.response_id);source='token_usage_record';s.modernTurns.add(turn||'');
 }else if(e.type==='event_msg' && p.type==='token_count'){
  const info=p.info,total=usage(info?.total_token_usage),last=usage(info?.last_token_usage);if(!total)return;
  if(s.previous&&total.total_tokens<s.previous.total_tokens){s.epoch++;s.seenLegacy.clear();}
  const signature=FIELDS.map(k=>total[k]).join(':');if(s.seenLegacy.has(signature))return;
  s.seenLegacy.add(signature);
  if(s.previous && total.total_tokens>=s.previous.total_tokens){
   u={};for(const k of FIELDS)u[k]=total[k]!==null&&s.previous[k]!==null?Math.max(0,total[k]-s.previous[k]):null;
  }else u=last; // Do not import a fork's historical cumulative total as new work.
  s.previous=total;if(!u||!u.total_tokens)return;
  source='token_count_delta';id='legacy:'+s.session+':'+s.epoch+':'+signature;
 }else return;
 const row={id:id||[s.session,turn,at,...FIELDS.map(k=>u[k])].join(':'),at:new Date(at).toISOString(),turn,model:clean(p.model)||s.model,effort:s.effort,source,usage:u};
 Object.defineProperty(row,'_at',{value:at});
 s.records.push(row);
 if(location){const key=source==='token_usage_record'?'modernStart':'legacyStart';s.locations.set(row.id,{start:s[key],end:location.end});s[key]=location.end;}
}
async function filesUnder(dir,out=[]){
 let entries;try{entries=await fsp.readdir(dir,{withFileTypes:true});}catch(e){if(e.code==='ENOENT')return out;throw e;}
 for(const e of entries){const p=join(dir,e.name);if(e.isDirectory())await filesUnder(p,out);else if(e.isFile()&&e.name.endsWith('.jsonl'))out.push(p);}
 return out;
}
class LocalLogs{
 constructor(home=process.env.CODEX_HOME||join(homedir(),'.codex')){this.home=home;this.files=new Map();this.rows=[];this.lastScan=0;this.pending=null;this.errors=0;this.emittedLedgerIds=new Set();}
 async scan(force=false){
  if(this.pending)return this.pending;if(!force&&Date.now()-this.lastScan<5000)return;
  this.pending=this._scan().finally(()=>{this.pending=null;});return this.pending;
 }
 async _scan(){
  const paths=[...await filesUnder(join(this.home,'sessions')),...await filesUnder(join(this.home,'archived_sessions'))];
  const live=new Set(paths);for(const p of this.files.keys())if(!live.has(p))this.files.delete(p);
  this.errors=0;
  for(const path of paths){try{
   const stat=await fsp.stat(path);let s=this.files.get(path);
   if(!s||s.ino!==stat.ino||stat.size<s.size||(stat.size===s.size&&stat.mtimeMs!==s.mtime)){s=state();s.ino=stat.ino;this.files.set(path,s);}
   if(s.size===stat.size&&s.mtime===stat.mtimeMs)continue;
   let tail=Buffer.alloc(0),dropping=s.dropping||false;
   if(stat.size>s.offset)for await(const chunk of fs.createReadStream(path,{start:s.offset,end:stat.size-1,highWaterMark:64*1024})){
    const data=tail.length?Buffer.concat([tail,chunk]):chunk;let start=0,index;
    while((index=data.indexOf(10,start))!==-1){
     if(!dropping&&index>start){
      const lineBuf=data.subarray(start,index);
      let endTrim=lineBuf.length;
      while(endTrim>0&&(lineBuf[endTrim-1]===13||lineBuf[endTrim-1]===32||lineBuf[endTrim-1]===9))endTrim--;
      const fastSkip=endTrim>2048&&lineBuf[0]===123&&lineBuf[endTrim-1]===125&&
       /"type"\s*:\s*"(?:compacted|response_item|world_state)"/.test(lineBuf.subarray(0,256).toString('utf8'));
      if(!fastSkip){
       try{consume(s,JSON.parse(lineBuf.toString('utf8')),{start:s.offset,end:s.offset+index+1-start});}catch{s.malformed++;}
      }
     }
     s.offset+=index+1-start;start=index+1;dropping=false;
    }
    tail=data.subarray(start);
    // Large prompt/tool/compacted lines are not usage metadata; bound memory and skip to newline.
    const skipLarge=tail.length>16384&&/"type"\s*:\s*"(?:compacted|response_item|world_state)"/.test(tail.subarray(0,256).toString('utf8'));
    if(skipLarge||tail.length>4*1024*1024||dropping){s.offset+=tail.length;tail=Buffer.alloc(0);dropping=true;}
   }
   // Accept a complete final JSON value without newline; retry incomplete tails on append.
   if(!dropping&&tail.length){try{const event=JSON.parse(tail.toString('utf8'));consume(s,event,{start:s.offset,end:s.offset+tail.length});s.offset+=tail.length;}catch{}}
   // Keep an incomplete final line for next append; never parse partial JSON.
   s.dropping=dropping;s.size=stat.size;s.mtime=stat.mtimeMs;
  }catch{this.errors++;}}
  const unique=new Map();
  for(const s of this.files.values())for(const r of s.records){if(r.source==='token_count_delta'&&s.modernTurns.has(r.turn||''))continue;if(!unique.has(r.id))unique.set(r.id,r);}
  this.rows=[...unique.values()].sort((a,b)=>rowAt(b)-rowAt(a));this.lastScan=Date.now();
 }
 async detail(q={}){
  const {readRequestDetail}=require('./request-detail.cjs');
  if(!q||typeof q!=='object'||typeof q.id!=='string'||q.id.length>1024)throw Error('Mã yêu cầu không hợp lệ.');
  const row=this.rows.find(r=>r.id===q.id);if(!row)throw Error('Yêu cầu không còn trong nhật ký.');
  for(const [path,s] of this.files){const range=s.locations.get(row.id);if(range)return readRequestDetail({path,home:this.home,row,range,ino:s.ino},q);}
  throw Error('Không tìm thấy nội dung yêu cầu.');
 }
 query(q={}){
  const now=Date.now(),from=Number.isFinite(q.from)?q.from:now-3600000,to=Number.isFinite(q.to)?q.to:now;
  const errorBuckets=Array(60).fill(0),failures=new Map();
  for(const s of this.files.values())for(const e of s.failures)if(e.at>=from&&e.at<to)failures.set(e.id,e);
  if(to>from)for(const e of failures.values())errorBuckets[Math.min(59,Math.floor((e.at-from)*60/(to-from)))]++;
  const recent=this.rows.filter(r=>{const t=rowAt(r);return t>=from&&t<to;}),totals={},buckets=Array(60).fill(0);
  for(const k of FIELDS){const values=recent.map(r=>r.usage[k]);totals[k]=values.length&&values.every(v=>v!==null)?values.reduce((a,b)=>a+b,0):null;}
  if(to>from)for(const r of recent)buckets[Math.min(59,Math.floor((rowAt(r)-from)*60/(to-from)))]+=r.usage.total_tokens;
  const requests=new Map(recent.map(row=>[row.id,{at:rowAt(row),result:'unknown'}]));
  const byResponse=new Map(recent.map(row=>[row.id,row])),byTurn=new Map();
  for(const row of recent){if(!row.turn)continue;const rows=byTurn.get(row.turn)||[];rows.push({row,at:rowAt(row)});byTurn.set(row.turn,rows);}
  for(const rows of byTurn.values()){
   if(rows.length>1){
    for(let i=1;i<rows.length;i++){
     const cur=requests.get(rows[i].row.id);
     if(cur&&cur.result==='unknown')cur.result='success';
    }
   }
  }
  const terminals=new Map();for(const st of this.files.values())for(const e of st.terminals)terminals.set(e.id,e);
  for(const e of [...terminals.values()].sort((a,b)=>a.at-b.at)){
   if(e.at<from||e.at>=to)continue;
   if(e.response){
    const row=byResponse.get(e.response);
    requests.set(row?.id||e.id,{at:row?rowAt(row):e.at,result:e.result});
   }else if(e.result==='success'&&e.turn){
    const turnRows=(byTurn.get(e.turn)||[]).filter(x=>x.at<=e.at+1000);
    if(turnRows.length){
     for(const x of turnRows){
      const cur=requests.get(x.row.id);
      if(!cur||cur.result!=='error')requests.set(x.row.id,{at:x.at,result:'success'});
     }
    }else{
     requests.set(e.id,{at:e.at,result:e.result});
    }
   }else{
    requests.set(e.id,{at:e.at,result:e.result});
   }
  }
  // Calendar views need exact day/week boundaries, not rounded 60-bin samples.
  const bins=q.trend?7:60;
  const series={success:Array(bins).fill(0),error:Array(bins).fill(0),unknown:Array(bins).fill(0)};
  if(to>from)for(const e of requests.values())series[e.result][Math.min(bins-1,Math.floor((e.at-from)*bins/(to-from)))]++;
  const journalRows = q.journal ? [...requests.entries()]
   .filter(([id,event])=>byResponse.has(id)||event.result==='error')
   .map(([id,event])=>{
    const row=byResponse.get(id);
    const out={...(row||{id,usage:{},source:'local-event'}),at:new Date(event.at).toISOString(),result:event.result};
    Object.defineProperty(out,'_at',{value:event.at});
    return out;
  }).sort((a,b)=>rowAt(b)-rowAt(a)||b.id.localeCompare(a.id)) : this.rows;
  const dismissed=new Set(q.dismissed||[]);
  const needle=String(q.search||'').toLowerCase();
  const hasSel=Number.isFinite(q.selectionFrom);
  const filters={all:0,complete:0,partial:0,success:0,error:0},matches=[];
  for(const row of journalRows){
   if(dismissed.has(row.id))continue;
   if(hasSel){const t=rowAt(row);if(t<q.selectionFrom||t>=q.selectionTo)continue;}
   if(needle && !row.id.toLowerCase().includes(needle))continue;
   const isComp=FIELDS.every(k=>row.usage[k]!=null);
   filters.all++;
   if(isComp)filters.complete++;else filters.partial++;
   if(row.result==='success')filters.success++;else if(row.result==='error')filters.error++;
   const match=(q.filter==='complete'&&isComp)||(q.filter==='partial'&&!isComp)||
    (!['complete','partial'].includes(q.filter)&&(!['success','error'].includes(q.filter)||row.result===q.filter));
   if(match)matches.push(row);
  }
  const allTimeTotal=this.rows.length?this.rows.reduce((n,r)=>n+r.usage.total_tokens,0):null;
  let newLedgerRows;
  if(q.includeLedger){
   newLedgerRows=[];
   for(const r of this.rows){
    if(!this.emittedLedgerIds.has(r.id)&&Number.isSafeInteger(r.usage?.total_tokens)&&r.usage.total_tokens>0){
     const atMs=rowAt(r);
     if(Number.isFinite(atMs)){this.emittedLedgerIds.add(r.id);newLedgerRows.push([r.id,r.usage.total_tokens,atMs]);}
    }
   }
  }
  const offset=Number.isSafeInteger(q.offset)&&q.offset>=0?q.offset:0;
  return {totals,buckets,series,requestCount:requests.size,errorBuckets,errorCount:failures.size,filters,allTimeTotal,latest:recent[0]||null,count:recent.length,rows:matches.slice(offset,offset+100),matched:matches.length,total:this.rows.length,files:this.files.size,errors:this.errors,malformed:[...this.files.values()].reduce((n,s)=>n+s.malformed,0),checkedAt:this.lastScan,...(newLedgerRows?{newLedgerRows}:{})};
 }
}
module.exports={LocalLogs,consume,state,usage};
