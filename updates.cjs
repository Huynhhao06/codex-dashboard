'use strict';
const {verify,createHash,randomUUID}=require('node:crypto');
const {createWriteStream,createReadStream,constants}=require('node:fs');
const fs=require('node:fs/promises');
const {join,basename}=require('node:path');
const {Transform,Readable}=require('node:stream');
const {pipeline}=require('node:stream/promises');
const VERSION=/^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;
const CHANNELS=new Set(['stable','beta']);
const FIELDS=['artifactUrl','arch','channel','keyId','minimumClientVersion','notes','platform','publishedAt','sha256','sizeBytes','version'];
async function renameWithRetry(from,to,{io=fs,retries=12,delayMs=150}={}){
 for(let i=0;;i++){
  // libuv's same-volume rename replaces atomically on Windows as well as POSIX.
  try{return await io.rename(from,to);}
  catch(e){
   if(i>=retries||!['EPERM','EACCES','EBUSY','ENOTEMPTY'].includes(e?.code))throw e;
   await new Promise(r=>setTimeout(r,delayMs));
  }
 }
}
async function atomicWriteJson(file,value,io=fs){
 const tmp=file+'.'+randomUUID();
 try{
  await io.writeFile(tmp,JSON.stringify(value)+'\n',{mode:0o600,flag:'wx',flush:true});
  await renameWithRetry(tmp,file,{io});
 }finally{
  await io.unlink(tmp).catch(()=>{});
 }
}
function resolveChannel(target){
 const raw=typeof target?.getChannel==='function'?target.getChannel():target?.channel;
 return raw==='beta'?'beta':'stable';
}
function compare(a,b){if(!VERSION.test(a)||!VERSION.test(b))throw Error('Phiên bản không hợp lệ.');const aa=a.split('.').map(Number),bb=b.split('.').map(Number);for(let i=0;i<3;i++)if(aa[i]!==bb[i])return Math.sign(aa[i]-bb[i]);return 0;}
function verifyManifest(result,feed,target){
 const m=result?.manifest;
 if(!m||typeof m!=='object'||!feed?.keys||!Object.hasOwn(feed.keys,m.keyId)||typeof result.signature!=='string')throw Error('Chữ ký phát hành chưa được tin cậy.');
 if(Object.keys(m).some(k=>!FIELDS.includes(k))||FIELDS.some(k=>k!=='notes'&&!Object.hasOwn(m,k)))throw Error('Bản phát hành có trường không được hỗ trợ.');
 const data=Object.fromEntries(FIELDS.map(k=>[k,k==='notes'?m.notes??'':m[k]])),signature=Buffer.from(result.signature,'base64url');
 if(signature.length!==64||!verify(null,Buffer.from('v2:release-manifest:'+JSON.stringify(data)),feed.keys[m.keyId],signature))throw Error('Chữ ký bản cập nhật sai.');
 const u=new URL(m.artifactUrl),extension=u.pathname.endsWith('.zip')?'.zip':{darwin:'.pkg',win32:'.msi'}[target.platform];
 const reqChannel=resolveChannel(target);
 const channelAllowed=reqChannel==='beta'?(m.channel==='beta'||m.channel==='stable'):m.channel==='stable';
 if(!['darwin','win32'].includes(target.platform)||!['arm64','x64'].includes(target.arch)||!extension||!u.pathname.endsWith(extension)||u.protocol!=='https:'||u.origin!==feed.artifactOrigin||u.username||u.password||u.hash||u.search||
  m.platform!==target.platform||m.arch!==target.arch||!CHANNELS.has(m.channel)||!channelAllowed||!Number.isSafeInteger(m.sizeBytes)||m.sizeBytes<1||m.sizeBytes>600*1024*1024||
  !/^[a-f0-9]{64}$/.test(m.sha256)||!Number.isFinite(Date.parse(m.publishedAt))||Date.parse(m.publishedAt)>Date.now()+300000||
  compare(m.version,target.version)<=0||compare(target.version,m.minimumClientVersion)<0)throw Error('Gói cập nhật không phù hợp với máy hoặc cần nâng cấp bản nền.');
 return extension;
}
async function digest(file){
 const hash=createHash('sha256');for await(const c of createReadStream(file,{flags:constants.O_RDONLY|(constants.O_NOFOLLOW||0)}))hash.update(c);return hash.digest('hex');
}
async function jsonResponse(response){
 let bytes=0,chunks=[];if(!response.body)throw Error('Empty response');
 for await(const c of response.body){bytes+=c.length;if(bytes>65536)throw Error('Manifest quá lớn.');chunks.push(c);}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function updateClient({origin,feed,directory,resultPath=join(directory,'..','update-result.json'),target,openInstaller,prepareInstaller,discardInstaller,onAvailable=async()=>{},onReady=async()=>{},onStatus=()=>{},fetcher=fetch}){
 const enabled=Boolean(feed&&Object.keys(feed.keys||{}).length);
 const idle=enabled?'Tự cập nhật ngầm đang bật.':'Chưa phát hành kênh cập nhật đã ký.';
 const pendingPath=join(directory,'pending.json'),legacyRequiredPath=join(directory,'required.json');
 let job,controller,staged,availableResult,status=idle,failedVersion,lastError='';
 let restored=false,prepared=false,installing=false,channel=resolveChannel(target),refresh=false;
 function setStatus(next){status=next;try{onStatus(status);}catch{}return status;}
 const readyStatus=()=>setStatus('Bản '+staged.result.manifest.version+' đã sẵn sàng cho lần mở tiếp theo.');
 const allowed=result=>result?.manifest.channel==='stable'||(result?.manifest.channel==='beta'&&resolveChannel(target)==='beta');
 const activeVersion=()=>allowed(availableResult)?availableResult.manifest.version:allowed(staged?.result)?staged.result.manifest.version:null;
 async function recordAvailable(result){
  verifyManifest(result,feed,target);
  if(availableResult?.signature===result.signature)return;
  await onAvailable(result.manifest);
  availableResult=result;
 }
 async function forget(file){
  if(file)await fs.unlink(file).catch(()=>{});
  await fs.unlink(pendingPath).catch(()=>{});
 }
 async function verifiedBytes(file,m){
  const st=await fs.lstat(file);
  return st.isFile()&&!st.isSymbolicLink()&&st.size===m.sizeBytes&&await digest(file)===m.sha256;
 }
 async function restore(){
  if(restored)return;
  await fs.unlink(legacyRequiredPath).catch(()=>{});
  await fs.unlink(resultPath).catch(()=>{});
  let file;
  try{
   const stat=await fs.lstat(pendingPath);
   if(!stat.isFile()||stat.isSymbolicLink()||stat.size>65536)throw Error('Tệp chờ cập nhật không hợp lệ.');
   const saved=JSON.parse(await fs.readFile(pendingPath,'utf8'));
   if(typeof saved.name!=='string'||!/^[a-f0-9-]{36}\.(zip|pkg|msi)$/.test(saved.name))throw Error('Tên tệp không hợp lệ.');
   file=join(directory,saved.name);
   // Read a signed beta solely to undo its launcher pointer if the user has opted out.
   const ext=verifyManifest(saved.result,feed,{...target,getChannel:()=> 'beta'});
   if(!saved.name.endsWith(ext)||!await verifiedBytes(file,saved.result.manifest))throw Error('Gói cập nhật đã thay đổi.');
   staged={file,result:saved.result};
  }catch(error){
   if(['EPERM','EBUSY','EACCES'].includes(error.code))throw error;
   await forget(file);
  }
  restored=true;
 }
 async function dropDisabledBeta(){
  if(resolveChannel(target)!=='stable')return;
  const beta=staged?.result.manifest.channel==='beta'?staged.result:availableResult?.manifest.channel==='beta'?availableResult:null;
  if(!beta)return;
  await discardInstaller?.(beta.manifest);
  if(staged?.result.manifest.channel==='beta'){
   await forget(staged.file);
   staged=null;prepared=false;
  }
  availableResult=staged?.result;
  failedVersion=null;lastError='';
  setStatus('Đã chuyển về kênh Bản thường (Ổn định).');
 }
 async function download(m,ext,signal){
  const timeout=AbortSignal.any([signal,AbortSignal.timeout(300000)]);
  setStatus('Đang tải ngầm bản '+m.version+'…');
  const artifact=await fetcher(m.artifactUrl,{redirect:'error',signal:timeout});
  timeout.throwIfAborted();
  if(!artifact.ok||!artifact.body)throw Error('Không tải được bản cập nhật.');
  const file=join(directory,randomUUID()+ext),hash=createHash('sha256');
  let bytes=0;
  const tally=new Transform({transform(chunk,enc,done){
   bytes+=chunk.length;
   if(bytes>m.sizeBytes)return done(Error('Sai kích thước.'));
   hash.update(chunk);done(null,chunk);
  }});
  try{
   await pipeline(Readable.fromWeb(artifact.body),tally,createWriteStream(file,{flags:'wx',mode:0o600}),{signal:timeout});
   if(bytes!==m.sizeBytes||hash.digest('hex')!==m.sha256)throw Error('Tệp cập nhật sai mã kiểm tra.');
   return file;
  }catch(error){
   await fs.unlink(file).catch(()=>{});
   throw error;
  }
 }
 async function stage(candidate,signal){
  const {file,result}=candidate,m=result.manifest;
  signal.throwIfAborted();
  await recordAvailable(result);
  signal.throwIfAborted();
  if(prepareInstaller){
   setStatus('Đang cài ngầm bản '+m.version+'…');
   await prepareInstaller(file,m,{signal});
  }
  signal.throwIfAborted();
  verifyManifest(result,feed,target);
  if(candidate!==staged)await atomicWriteJson(pendingPath,{name:basename(file),result});
  const old=staged;
  staged=candidate;prepared=true;failedVersion=null;lastError='';
  if(old&&old.file!==file)await fs.unlink(old.file).catch(()=>{});
  signal.throwIfAborted();
  readyStatus();
  await onReady(m);
  return status;
 }
 async function run(signal){
  await fs.mkdir(directory,{recursive:true,mode:0o700});
  if((await fs.lstat(directory)).isSymbolicLink())throw Error('Thư mục cập nhật không hợp lệ.');
  await restore();
  signal.throwIfAborted();
  await dropDisabledBeta();
  signal.throwIfAborted();
  if(staged&&!prepared){
   try{await stage(staged,signal);}
   catch(error){
    signal.throwIfAborted();
    await forget(staged.file);
    failedVersion=staged.result.manifest.version;
    staged=null;prepared=false;lastError=error.message;
   }
  }
  if(staged&&!refresh)return readyStatus();
  const query=new URLSearchParams({platform:target.platform,arch:target.arch,currentVersion:target.version,channel});
  const response=await fetcher(origin+'/api/v2/updates/latest?'+query,{redirect:'error',cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});
  if(!response.ok)throw Error('Không đọc được thông tin bản cập nhật.');
  const result=await jsonResponse(response);
  signal.throwIfAborted();
  refresh=false;
  if(result.updateAvailable===false){
   if(staged)return readyStatus();
   availableResult=null;failedVersion=null;lastError='';
   return setStatus(result.paused?'Kênh cập nhật đang tạm dừng.':'Đã dùng phiên bản mới nhất.');
  }
  if(result.updateAvailable!==true)throw Error('Phản hồi cập nhật không hợp lệ.');
  const ext=verifyManifest(result,feed,target),m=result.manifest;
  if(staged&&compare(m.version,staged.result.manifest.version)<=0)return readyStatus();
  const file=await download(m,ext,signal);
  try{return await stage({file,result},signal);}
  catch(error){
   if(staged?.file!==file)await fs.unlink(file).catch(()=>{});
   signal.throwIfAborted();
   failedVersion=m.version;
   lastError=error.message||'Chưa chuẩn bị được bộ cài.';
   return setStatus('Đã dùng bình thường (sẽ tự thử lại cập nhật sau).');
  }
 }
 async function check(){
  if(!enabled||installing)return status;
  if(job)return job;
  controller=new AbortController();
  const {signal}=controller;
  job=run(signal).catch(error=>{
   if(signal.aborted)return status;
   if(staged&&!allowed(staged.result)){
    failedVersion=staged.result.manifest.version;lastError=error.message;
    return setStatus('Chưa thể chuyển kênh cập nhật. Ứng dụng sẽ thử lại.');
   }
   return prepared&&staged?readyStatus():setStatus(idle);
  }).finally(()=>{job=null;controller=null;});
  return job;
 }
 return {
  check,
  get silent(){return true;},
  get required(){return false;},
  get requiredVersion(){return activeVersion();},
  get available(){return Boolean(activeVersion());},
  get failed(){const v=activeVersion();return Boolean(v&&failedVersion===v);},
  get lastError(){return lastError;},
  get dismissed(){return false;},
  get status(){return status;},
  get ready(){return prepared&&allowed(staged?.result);},
  get version(){return allowed(staged?.result)?staged.result.manifest.version:null;},
  get channel(){return resolveChannel(target);},
  get stagedChannel(){return allowed(staged?.result)?staged.result.manifest.channel:allowed(availableResult)?availableResult.manifest.channel:null;},
  async setChannel(next){
   const normalized=next==='beta'?'beta':'stable';
   if(typeof target.getChannel!=='function')target.channel=normalized;
   if(channel!==normalized){
    channel=normalized;refresh=true;
    // One writer at a time, including when a download ignores abort until its next chunk.
    controller?.abort();
    await job;
    if(channel!==normalized)return status;
   }
   return check();
  },
  async dismiss(){return true;},
  async install(options={}){
   if(installing)return false;
   const candidate=staged;
   if(!candidate||!prepared)throw Error('Chưa có bản đã xác minh.');
   installing=true;
   const {file,result}=candidate;
   try{
    verifyManifest(result,feed,target);
    if(!await verifiedBytes(file,result.manifest))throw Error('Gói cập nhật đã thay đổi.');
    await fs.unlink(resultPath).catch(()=>{});
    if(staged!==candidate)throw Error('Bản cập nhật đã thay đổi.');
    verifyManifest(result,feed,target);
    const opened=await openInstaller(file,result.manifest,options);
    if(typeof opened==='string'&&opened)throw Error('Hệ điều hành chưa mở được bộ cài.');
    setStatus('Đang áp dụng bản cập nhật…');return true;
   }catch(e){
    installing=false;
    failedVersion=result.manifest.version;
    lastError=e.message||'Chưa cài được bản cập nhật.';
    setStatus('Đã dùng bình thường (sẽ tự thử lại cập nhật sau).');
    throw e;
   }
  }
 };
}
module.exports={updateClient,verifyManifest,compare,FIELDS,atomicWriteJson,renameWithRetry};
