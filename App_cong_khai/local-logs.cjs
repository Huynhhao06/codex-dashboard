'use strict';
// Public, read-only projection of local Codex logs. No network calls or message bodies.
const fs=require('node:fs');
const fsp=require('node:fs/promises');
const {join}=require('node:path');
const {homedir}=require('node:os');
const FIELDS=['input_tokens','output_tokens','reasoning_output_tokens','total_tokens','cached_input_tokens'];
const clean=v=>typeof v==='string'?v.replace(/[\x00-\x1f]/g,'').slice(0,160):null;
function usage(u){
 if(!u || typeof u!=='object')return null;
 const out={};for(const k of FIELDS)out[k]=Number.isSafeInteger(u[k])&&u[k]>=0?u[k]:null;
 if(out.total_tokens===null && out.input_tokens!==null && out.output_tokens!==null)out.total_tokens=out.input_tokens+out.output_tokens;
 return out.total_tokens===null?null:out;
}
function state(){return {offset:0,session:null,turn:null,model:null,effort:null,previous:null,records:[],modernTurns:new Set(),seenLegacy:new Set(),epoch:0,malformed:0};}
function consume(s,e){
 const p=e.payload;if(!p||typeof p!=='object')return;
 if(e.type==='session_meta'){s.session=clean(p.id||p.session_id);return;}
 if(e.type==='turn_context'){s.turn=clean(p.turn_id);s.model=clean(p.model);s.effort=clean(p.effort);return;}
 const at=Date.parse(e.timestamp);if(!Number.isFinite(at))return;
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
 s.records.push({id:id||[s.session,turn,at,...FIELDS.map(k=>u[k])].join(':'),at:new Date(at).toISOString(),turn,model:clean(p.model)||s.model,effort:s.effort,source,usage:u});
}
async function filesUnder(dir,out=[]){
 let entries;try{entries=await fsp.readdir(dir,{withFileTypes:true});}catch(e){if(e.code==='ENOENT')return out;throw e;}
 for(const e of entries){const p=join(dir,e.name);if(e.isDirectory())await filesUnder(p,out);else if(e.isFile()&&e.name.endsWith('.jsonl'))out.push(p);}
 return out;
}
class LocalLogs{
 constructor(home=process.env.CODEX_HOME||join(homedir(),'.codex')){this.home=home;this.files=new Map();this.rows=[];this.lastScan=0;this.pending=null;this.errors=0;}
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
     if(!dropping&&index>start){try{consume(s,JSON.parse(data.subarray(start,index).toString('utf8')));}catch{s.malformed++;}}
     s.offset+=index+1-start;start=index+1;dropping=false;
    }
    tail=data.subarray(start);
    // Large prompt/tool lines are not usage metadata; bound memory and skip to newline.
    if(tail.length>4*1024*1024||dropping){s.offset+=tail.length;tail=Buffer.alloc(0);dropping=true;}
   }
   // Accept a complete final JSON value without newline; retry incomplete tails on append.
   if(!dropping&&tail.length){try{const event=JSON.parse(tail.toString('utf8'));consume(s,event);s.offset+=tail.length;}catch{}}
   // Keep an incomplete final line for next append; never parse partial JSON.
   s.dropping=dropping;s.size=stat.size;s.mtime=stat.mtimeMs;
  }catch{this.errors++;}}
  const unique=new Map();
  for(const s of this.files.values())for(const r of s.records){if(r.source==='token_count_delta'&&s.modernTurns.has(r.turn||''))continue;if(!unique.has(r.id))unique.set(r.id,r);}
  this.rows=[...unique.values()].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));this.lastScan=Date.now();
 }
 query(q={}){
  const now=Date.now(),from=Number.isFinite(q.from)?q.from:now-3600000,to=Number.isFinite(q.to)?q.to:now;
  const recent=this.rows.filter(r=>Date.parse(r.at)>=from&&Date.parse(r.at)<to),totals={},buckets=Array(60).fill(0);
  for(const k of FIELDS){const values=recent.map(r=>r.usage[k]);totals[k]=values.length&&values.every(v=>v!==null)?values.reduce((a,b)=>a+b,0):null;}
  if(to>from)for(const r of recent)buckets[Math.min(59,Math.floor((Date.parse(r.at)-from)*60/(to-from)))]+=r.usage.total_tokens;
  const term=String(q.search||'').slice(0,160).toLocaleLowerCase('vi');
  const matches=this.rows.filter(r=>[r.id,r.model,r.effort,r.at].join(' ').toLocaleLowerCase('vi').includes(term));
  const offset=Number.isSafeInteger(q.offset)&&q.offset>=0?q.offset:0;
  return {totals,buckets,latest:recent[0]||null,count:recent.length,rows:matches.slice(offset,offset+100),matched:matches.length,total:this.rows.length,files:this.files.size,errors:this.errors,malformed:[...this.files.values()].reduce((n,s)=>n+s.malformed,0),checkedAt:this.lastScan};
 }
}
module.exports={LocalLogs,consume,state,usage};
