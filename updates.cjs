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
function updateClient({origin,feed,directory,resultPath=join(directory,'..','update-result.json'),target,openInstaller,prepareInstaller,onAvailable=async()=>{},onReady=async()=>{},onStatus=()=>{},fetcher=fetch}){
 let job,staged,status=feed?'Tự cập nhật ngầm đang bật.':'Chưa phát hành kênh cập nhật đã ký.',restored=false,installing=false,availableResult=null,availableNotified=false,prepared=false,failedVersion=null,lastError='';
 const pendingPath=join(directory,'pending.json'),legacyRequiredPath=join(directory,'required.json');
 function setStatus(next){status=next;try{onStatus(status);}catch{}return status;}
 async function recordAvailable(result){
  verifyManifest(result,feed,target);
  const ver=result.manifest.version;
  if(availableResult?.manifest.version===ver&&availableNotified)return;
  availableResult=result;
  availableNotified=true;
  await onAvailable(result.manifest);
 }
 async function savePending(value){const tmp=pendingPath+'.'+randomUUID();await fs.writeFile(tmp,JSON.stringify(value),{mode:0o600,flag:'wx'});await fs.rename(tmp,pendingPath);}
 async function restore(){
  if(restored)return;restored=true;
  // Clean up any legacy blocking-modal files left over from <= 0.2.21
  await fs.unlink(legacyRequiredPath).catch(()=>{});
  await fs.unlink(resultPath).catch(()=>{});
  try{
   const stat=await fs.lstat(pendingPath);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>65536)return;
   const saved=JSON.parse(await fs.readFile(pendingPath,'utf8'));
   if(!/^[a-f0-9-]{36}\.(zip|pkg|msi)$/.test(saved.name||''))return;
   if(compare(saved.result?.manifest?.version,target.version)<=0){
    await fs.unlink(join(directory,saved.name)).catch(()=>{});
    await fs.unlink(pendingPath).catch(()=>{});return;
   }
   try{verifyManifest(saved.result,feed,target);}
   catch{
    await fs.unlink(join(directory,saved.name)).catch(()=>{});
    await fs.unlink(pendingPath).catch(()=>{});return;
   }
   await recordAvailable(saved.result);
   const file=join(directory,saved.name),st=await fs.lstat(file);
   if(!st.isFile()||st.isSymbolicLink()||st.size!==saved.result.manifest.sizeBytes||await digest(file)!==saved.result.manifest.sha256)return;
   staged={file,result:saved.result};
   const ver=saved.result.manifest.version;
   status='Bản '+ver+' đã sẵn sàng cho lần mở tiếp theo.';
  }catch{}
 }
 async function check(){
  if(!feed||!Object.keys(feed.keys||{}).length)return status;
  if(job)return job;
  job=(async()=>{
   await fs.mkdir(directory,{recursive:true,mode:0o700});
   if((await fs.lstat(directory)).isSymbolicLink())throw Error('Thư mục cập nhật không hợp lệ.');
   await restore();
   if(staged){
    const ver=staged.result.manifest.version;
    try{
     verifyManifest(staged.result,feed,target);
     if(prepareInstaller){
      await prepareInstaller(staged.file,staged.result.manifest);
     }
     prepared=true;
     failedVersion=null;lastError='';
     setStatus('Bản '+ver+' đã sẵn sàng cho lần mở tiếp theo.');
     await onReady(staged.result.manifest);return status;
    }catch(e){
     const staleFile=staged.file;staged=null;prepared=false;
     await fs.unlink(staleFile).catch(()=>{});
     await fs.unlink(pendingPath).catch(()=>{});
     failedVersion=ver;
     lastError=e.message||'Chưa chuẩn bị được bộ cài.';
    }
   }
   let file;
   try{
    const activeChannel=resolveChannel(target);
    const query=new URLSearchParams({platform:target.platform,arch:target.arch,currentVersion:target.version,channel:activeChannel});
    const r=await fetcher(origin+'/api/v2/updates/latest?'+query,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
    if(!r.ok)throw Error();const result=await jsonResponse(r);
    if(result.updateAvailable===false)return setStatus(result.paused?'Kênh cập nhật đang tạm dừng.':'Đã dùng phiên bản mới nhất.');
    if(result.updateAvailable!==true)throw Error('Phản hồi cập nhật không hợp lệ.');
    const ext=verifyManifest(result,feed,target),m=result.manifest;
    await recordAvailable(result);
    setStatus('Đang tải ngầm bản '+m.version+'…');
    const artifact=await fetcher(m.artifactUrl,{redirect:'error',signal:AbortSignal.timeout(300000)});
    if(!artifact.ok||!artifact.body)throw Error();
    file=join(directory,randomUUID()+ext);let bytes=0;const hash=createHash('sha256');
    const tally=new Transform({transform(chunk,enc,done){bytes+=chunk.length;if(bytes>m.sizeBytes)return done(Error('Sai kích thước.'));hash.update(chunk);done(null,chunk);}});
    await pipeline(Readable.fromWeb(artifact.body),tally,createWriteStream(file,{flags:'wx',mode:0o600}));
    if(bytes!==m.sizeBytes||hash.digest('hex')!==m.sha256)throw Error('Tệp cập nhật sai mã kiểm tra.');
    let prepErr=null;
    if(prepareInstaller){
     setStatus('Đang cài ngầm bản '+m.version+'…');
     try{await prepareInstaller(file,m);}catch(pe){prepErr=pe;}
    }
    if(prepErr){
     await fs.unlink(file).catch(()=>{});file=null;
     failedVersion=m.version;
     lastError=prepErr.message||'Chưa chuẩn bị được bộ cài.';
     return setStatus('Đã dùng bình thường (sẽ tự thử lại cập nhật sau).');
    }
    await savePending({name:basename(file),result});staged={file,result};
    prepared=true;failedVersion=null;lastError='';
    setStatus('Bản '+m.version+' đã sẵn sàng cho lần mở tiếp theo.');
    await onReady(m);return status;
   }catch(e){
    if(file&&!staged)await fs.unlink(file).catch(()=>{});
    return setStatus(staged?'Bản '+staged.result.manifest.version+' đã sẵn sàng cho lần mở tiếp theo.':'Tự cập nhật ngầm đang bật.');
   }
  })().catch(()=>setStatus('Tự cập nhật ngầm đang bật.')).finally(()=>{job=null;});return job;
 }
 function activeVersion(){return availableResult?.manifest.version||staged?.result.manifest.version||null;}
 return {
  check,
  // Updates are 100% silent and non-blocking (Chrome / Discord Side-by-Side model).
  get silent(){return true;},
  get required(){return false;},
  get requiredVersion(){return activeVersion();},
  get available(){return Boolean(activeVersion());},
  get failed(){const v=activeVersion();return Boolean(v&&failedVersion===v);},
  get lastError(){return lastError;},
  get dismissed(){return false;},
  get status(){return status;},
  get ready(){return Boolean(staged)&&prepared;},
  get version(){return staged?.result.manifest.version||null;},
  get channel(){return resolveChannel(target);},
  get stagedChannel(){return staged?.result?.manifest?.channel||availableResult?.manifest?.channel||null;},
  async setChannel(next){
   const normalized=next==='beta'?'beta':'stable';
   if(target&&typeof target==='object'&&typeof target.getChannel!=='function')target.channel=normalized;
   if(normalized==='stable'&&(staged?.result?.manifest?.channel==='beta'||availableResult?.manifest?.channel==='beta')){
    const oldFile=staged?.file;
    staged=null;availableResult=null;availableNotified=false;prepared=false;failedVersion=null;lastError='';
    if(oldFile)await fs.unlink(oldFile).catch(()=>{});
    await fs.unlink(pendingPath).catch(()=>{});
    setStatus('Đã chuyển về kênh Bản thường (Ổn định).');
   }
   return check();
  },
  async dismiss(){return true;},
  async install(options={}){
   if(installing)return false;if(!staged)throw Error('Chưa có bản đã xác minh.');installing=true;
   try{
    verifyManifest(staged.result,feed,target);
    if(await digest(staged.file)!==staged.result.manifest.sha256)throw Error('Gói cập nhật đã thay đổi.');
    await fs.unlink(resultPath).catch(()=>{});
    const result=await openInstaller(staged.file,staged.result.manifest,options);
    if(typeof result==='string'&&result)throw Error('Hệ điều hành chưa mở được bộ cài.');
    setStatus('Đang áp dụng bản cập nhật…');return true;
   }catch(e){
    installing=false;
    failedVersion=staged?.result?.manifest?.version||failedVersion;
    lastError=e.message||'Chưa cài được bản cập nhật.';
    setStatus('Đã dùng bình thường (sẽ tự thử lại cập nhật sau).');
    throw e;
   }
  }
 };
}
module.exports={updateClient,verifyManifest,compare,FIELDS};
