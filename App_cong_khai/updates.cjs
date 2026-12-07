'use strict';
const {verify,createHash,randomUUID}=require('node:crypto');
const {createWriteStream}=require('node:fs');
const {mkdir,mkdtemp,rm}=require('node:fs/promises');
const {join}=require('node:path');
const {Transform,Readable}=require('node:stream');
const {pipeline}=require('node:stream/promises');

function verifyManifest(result,feed,target){
  const m=result.manifest;
  if(!m || typeof m!=='object' || !Object.hasOwn(feed.keys,m.keyId))throw Error('Chữ ký phát hành chưa được tin cậy.');
  const keys=['artifactUrl','arch','channel','keyId','minimumClientVersion','notes','platform','publishedAt','sha256','sizeBytes','version'];
  if(Object.keys(m).some(k=>!keys.includes(k)))throw Error('Bản phát hành có trường không được hỗ trợ.');
  const data=Object.fromEntries(keys.map(k=>[k,k==='notes'?m.notes??'':m[k]]));
  if(!verify(null,Buffer.from('v2:release-manifest:'+JSON.stringify(data)),feed.keys[m.keyId],Buffer.from(result.signature,'base64url')))throw Error('Chữ ký bản cập nhật sai.');
  const u=new URL(m.artifactUrl),ext={darwin:'.pkg',win32:'.msi'}[target.platform];
  if(!ext || u.protocol!=='https:' || u.origin!==feed.artifactOrigin || u.username || u.password || !u.pathname.toLowerCase().endsWith(ext) ||
    m.platform!==target.platform || m.arch!==target.arch || m.channel!=='stable' || !Number.isSafeInteger(m.sizeBytes) || m.sizeBytes<1 || m.sizeBytes>600*1024*1024 ||
    !/^[a-f0-9]{64}$/.test(m.sha256) || !/^\d{1,8}\.\d{1,8}\.\d{1,8}$/.test(m.version))throw Error('Gói cập nhật không phù hợp với máy.');
  const current=target.version.split('.').map(Number),next=m.version.split('.').map(Number);
  const part=next.findIndex((n,i)=>n!==current[i]);
  if(part<0 || next[part]<current[part])throw Error('Phiên bản đã cũ.');
  return ext;
}
function updateClient({origin,feed,directory,target,openInstaller}){
  let job,staged,status='Chưa phát hành kênh cập nhật đã ký.';
  async function check(){
    if(!feed || !Object.keys(feed.keys).length)return status;
    if(staged || job)return job??status;
    job=(async()=>{
      let dir;
      try{
        status='Đang kiểm tra bản cập nhật…';
        const query=new URLSearchParams({platform:target.platform,arch:target.arch,currentVersion:target.version,channel:'stable'});
        const r=await fetch(origin+'/api/v2/updates/latest?'+query,{redirect:'error',signal:AbortSignal.timeout(10000)});
        if(!r.ok)throw Error();const data=await r.json();
        if(data.updateAvailable!==true)return status='Đã dùng phiên bản mới nhất.';
        const ext=verifyManifest(data,feed,target),m=data.manifest;
        status='Đang tải bản '+m.version+'…';
        const artifact=await fetch(m.artifactUrl,{redirect:'error',signal:AbortSignal.timeout(180000)});
        if(!artifact.ok || !artifact.body)throw Error();
        await mkdir(directory,{recursive:true,mode:0o700});dir=await mkdtemp(join(directory,'release-'));
        const file=join(dir,randomUUID()+ext),hash=createHash('sha256');let bytes=0;
        const tally=new Transform({transform(chunk,enc,done){
          bytes+=chunk.length;
          if(bytes>m.sizeBytes)return done(Error('Sai kích thước.'));
          hash.update(chunk);done(null,chunk);
        }});
        await pipeline(Readable.fromWeb(artifact.body),tally,createWriteStream(file,{flags:'wx',mode:0o600}));
        if(bytes!==m.sizeBytes || hash.digest('hex')!==m.sha256)throw Error();
        staged={file,sha256:m.sha256};return status='Đã xác minh bản '+m.version+'. Sẵn sàng cài đặt.';
      }catch{if(dir)await rm(dir,{force:true,recursive:true});return status='Chưa xác minh được bản cập nhật. Thử lại sau.';}
    })().finally(()=>{job=null;});return job;
  }
  return {check,get status(){return status;},get ready(){return Boolean(staged);},async install(){
    if(!staged)throw Error('Chưa có bản đã xác minh.');
    const hash=createHash('sha256');
    for await(const chunk of require('node:fs').createReadStream(staged.file))hash.update(chunk);
    if(hash.digest('hex')!==staged.sha256){staged=null;throw Error('Gói cập nhật đã thay đổi.');}
    if(await openInstaller(staged.file))throw Error('Hệ điều hành chưa mở được bộ cài.');
  }};
}
module.exports={updateClient,verifyManifest};
