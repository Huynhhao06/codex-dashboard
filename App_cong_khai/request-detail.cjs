'use strict';
// Local-only, on-demand reading. Renderer supplies a request ID, never a path.
const fs=require('node:fs');
const fsp=require('node:fs/promises');
const {relative,isAbsolute,resolve,join}=require('node:path');
const PAGE_SIZE=64*1024,MAX_RANGE=64*1024*1024;
const HIDDEN='[Đã ẩn thông tin xác thực]';
let cached=null,cacheTimer=null;
const secretKey=/(?:^|[-_.])(?:authorization|cookie|password|passwd|pass|secret|api[-_.]?key|access[-_.]?token|refresh[-_.]?token|id[-_.]?token|session[-_.]?token|private[-_.]?key|encrypted[-_.]?content)$/i;
function redactString(value){
 let text=value;
 if(/^[\s]*[\[{]/.test(text)){try{return JSON.stringify(redact(JSON.parse(text)));}catch{}}
 return text.replace(/-----BEGIN (?:[A-Z ]*PRIVATE KEY)-----[\s\S]*?-----END (?:[A-Z ]*PRIVATE KEY)-----/g,HIDDEN)
  .replace(/\b(?:sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{12,}|lk_[a-f\d]{20,}|gh[pousr]_[A-Za-z\d]{20,}|github_pat_[A-Za-z\d_]{20,})\b/g,HIDDEN)
  .replace(/\beyJ[A-Za-z\d_-]{8,}\.[A-Za-z\d_-]+\.[A-Za-z\d_-]+\b/g,HIDDEN)
  .replace(/\b(Bearer|Basic)\s+[A-Za-z\d+/_=.-]+/gi,'$1 '+HIDDEN)
  .replace(/((?:["']?)(?:authorization|proxy-authorization|cookie|set-cookie|password|passwd|client_secret|api_key|access_token|refresh_token|id_token|session_token|private_key)(?:["']?)\s*[:=]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s,;\n}]+)/gi,'$1'+HIDDEN)
  .replace(/([?&](?:token|key|secret|password)=)[^&#\s]+/gi,'$1'+HIDDEN)
  .replace(/(--(?:api-key|token|password|secret)\s+)(?:"[^"]*"|'[^']*'|\S+)/gi,'$1'+HIDDEN);
}
function redact(value,depth=0){
 if(depth>100)return '[Cấu trúc vượt 100 cấp; không hiển thị]';
 if(typeof value==='string')return redactString(value);
 if(Array.isArray(value))return value.map(v=>redact(v,depth+1));
 if(value && typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,secretKey.test(k.replace(/([a-z])([A-Z])/g,'$1-$2').replace(/_/g,'-'))?HIDDEN:redact(v,depth+1)]));
 return value;
}
function category(event){
 const p=event.payload||{},type=p.type||'';
 if(event.type==='turn_context')return 'context';
 if(event.type==='token_usage_record'||type==='token_count')return 'usage';
 if(/error|failed|abort/.test(type))return 'error';
 if(event.type==='response_item'){
  if(/call_output$/.test(type))return 'tool-result';
  if(/call$/.test(type))return 'tool-call';
  if(type==='reasoning')return 'reasoning';
  if(p.role==='assistant'||type==='agent_message')return 'response';
  if(type==='message')return 'input';
 }
 if(type==='agent_message')return 'response';
 if(type==='user_message')return 'input';
 return 'event';
}
function responseText(events){
 const output=events.filter(e=>['response','tool-call','tool-result','error','reasoning'].includes(e.category));
 return output.map(e=>{
  const p=e.payload,title={response:'Phản hồi', 'tool-call':'Gọi công cụ','tool-result':'Kết quả công cụ',error:'Lỗi',reasoning:'Tóm tắt suy luận'}[e.category];
  const value=p.content??p.output??p.arguments??p.input??p.message??p.summary??p;
  return `${title}${p.name?' · '+p.name:''}${p.call_id?' · '+p.call_id:''}\n${typeof value==='string'?value:JSON.stringify(value,null,2)}`;
 }).join('\n\n');
}
async function readRequestDetail(source,q={}){
 const {path,home,row,range,ino}=source;
 const root=await fsp.realpath(home),real=await fsp.realpath(path),rel=relative(root,real);
 if(rel.startsWith('..')||isAbsolute(rel)||real!==join(root,relative(resolve(home),resolve(path))))throw Error('Đường dẫn nhật ký không hợp lệ.');
 const handle=await fsp.open(path,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
 let events=[],warnings=[],cacheKey;
 try{
  const stat=await handle.stat();
  if(!stat.isFile()||stat.ino!==ino||stat.size<range.end)throw Error('Nhật ký đã thay đổi. Hãy tải lại danh sách.');
  cacheKey=JSON.stringify([real,ino,stat.size,stat.mtimeMs,range.start,range.end,row.id]);
  if(cached?.key===cacheKey)return page(cached,q);
  if(range.end-range.start>MAX_RANGE)throw Error('Khoảng nhật ký vượt 64 MiB. Không tải một phần để tránh hiển thị thiếu nội dung.');
  const buffer=Buffer.alloc(range.end-range.start);let offset=0;
  while(offset<buffer.length){const {bytesRead}=await handle.read(buffer,offset,buffer.length-offset,range.start+offset);if(!bytesRead)throw Error('Nhật ký đã thay đổi.');offset+=bytesRead;}
  for(const line of buffer.toString('utf8').split('\n')){
   if(!line.trim())continue;
   let e;try{e=JSON.parse(line);}catch{warnings.push('Có dòng JSON không hợp lệ trong khoảng nhật ký này.');continue;}
   if(!e.payload||typeof e.payload!=='object')continue;
   if(e.payload.turn_id&&row.turn&&e.payload.turn_id!==row.turn)continue;
   if(e.payload.response_id&&e.payload.response_id!==row.id)continue;
   if(e.type==='session_meta'||e.type==='compacted'||e.type==='world_state')continue;
   const kind=category(e);
   // Internal transport metadata can carry opaque authorization state, not debug content.
   const {internal_chat_message_metadata_passthrough,...payload}=e.payload;
   events.push(redact({at:e.timestamp??null,type:e.type,category:kind,payload}));
  }
 }finally{await handle.close();}
 const summary={record:redact(row),eventCount:events.length,counts:events.reduce((out,e)=>(out[e.category]=(out[e.category]||0)+1,out),{}),
  correlation:'local-interval',scope:'Các sự kiện cục bộ giữa hai bản ghi token của cùng lượt. Nhật ký không chứa toàn bộ yêu cầu HTTP hoặc mã trạng thái từ máy chủ.',
  warnings:[...new Set(warnings)]};
 cached={key:cacheKey,summary,events,texts:{}};clearTimeout(cacheTimer);cacheTimer=setTimeout(()=>{cached=null;},30000);cacheTimer.unref();
 return page(cached,q);
}
function page(data,q){
 const {summary,events,texts}=data;
 const document={...summary,events};
 const view=['data','response','json'].includes(q.view)?q.view:'json';
 const text=texts[view]??(texts[view]=view==='response'?responseText(events):JSON.stringify(view==='data'?events:document,null,2));
 const offset=Number.isSafeInteger(q.offset)&&q.offset>=0?q.offset:0;
 if(offset>text.length)throw Error('Vị trí nội dung không hợp lệ.');
 // Avoid splitting a surrogate pair across IPC pages.
 let end=Math.min(text.length,offset+PAGE_SIZE);if(end<text.length&&/[\uD800-\uDBFF]/.test(text[end-1]))end--;
 return {...summary,view,text:text.slice(offset,end),offset,nextOffset:end<text.length?end:null,totalCharacters:text.length};
}
module.exports={readRequestDetail,redact,category,PAGE_SIZE};
