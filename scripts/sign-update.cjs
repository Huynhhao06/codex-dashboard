'use strict';
// Run locally after build. The private key stays off the server and outside the repo.
const fs=require('node:fs/promises');
const {constants}=require('node:fs');
const {join}=require('node:path');
const crypto=require('node:crypto');
const {renameWithRetry,compare}=require('../updates.cjs');
const {version,productName}=require('../package.json');
const {updateFeed}=require('../release-config.json');
const dist=join(__dirname,'..','dist');
const platforms=[
 ['darwin','arm64','Codex-Dashboard-mac-arm64.zip','mac'],
 ['win32','x64','Codex-Dashboard-windows-x64.zip','windows'],
];

async function describe(name,optional=false){
 const file=join(dist,name);
 const initial=await fs.lstat(file).catch(error=>{
  if(optional&&error.code==='ENOENT')return null;
  throw error;
 });
 if(!initial)return null;
 if(!initial.isFile()||!initial.size||initial.size>600*1024*1024)throw Error('Invalid artifact '+name);
 const handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
 try{
  const digest=crypto.createHash('sha256');
  let bytes=0;
  for await(const chunk of handle.createReadStream({autoClose:false})){
   bytes+=chunk.length;
   digest.update(chunk);
  }
  const final=await fs.lstat(file);
  if(bytes!==initial.size||['dev','ino','size','mtimeMs','ctimeMs'].some(k=>initial[k]!==final[k])){
   throw Error('Artifact changed during signing '+name);
  }
  return {name,bytes,sha256:digest.digest('hex')};
 }finally{await handle.close();}
}

async function writeMetadata(stage,metadata,feed){
 const data=join(dist,'release.json'),previous=join(stage,'previous.json');
 for(const [name,contents] of [['release.json',metadata],['updates.json',feed]]){
  await fs.writeFile(join(stage,name),JSON.stringify(contents,null,2)+'\n',{flag:'wx',flush:true});
  const old=await fs.lstat(join(dist,name)).catch(e=>{if(e.code!=='ENOENT')throw e;});
  if(old&&!old.isFile())throw Error('Expected a regular file for '+name);
  if(old&&name==='release.json')await fs.copyFile(data,previous,constants.COPYFILE_EXCL);
 }
 const hadPrevious=await fs.stat(previous).then(()=>true,e=>{if(e.code==='ENOENT')return false;throw e;});
 // Replace the feed last. If it is locked, restore the download metadata too.
 await renameWithRetry(join(stage,'release.json'),data);
 try{await renameWithRetry(join(stage,'updates.json'),join(dist,'updates.json'));}
 catch(error){
  try{
   if(hadPrevious)await renameWithRetry(previous,data);
   else await fs.unlink(data);
  }catch(rollback){
   const failure=new AggregateError([error,rollback],'Could not restore release metadata. Retained '+stage);
   failure.retainStage=true;
   throw failure;
  }
  throw error;
 }
}

async function signUpdate(){
 const channel=process.env.CODEX_RELEASE_CHANNEL??'stable';
 if(!['stable','beta'].includes(channel))throw Error('CODEX_RELEASE_CHANNEL must be stable or beta.');
 const file=process.env.CODEX_RELEASE_PRIVATE_KEY;
 if(!file)throw Error('Set CODEX_RELEASE_PRIVATE_KEY to the offline Ed25519 key file.');
 const privateKey=crypto.createPrivateKey(await fs.readFile(file));
 if(privateKey.asymmetricKeyType!=='ed25519')throw Error('Expected an Ed25519 signing key.');
 const publicKey=crypto.createPublicKey(privateKey).export({format:'pem',type:'spki'});
 const keyId=Object.keys(updateFeed.keys).find(id=>updateFeed.keys[id]===publicKey);
 if(!keyId)throw Error('Signing key is not trusted by this app.');
 const origin=new URL(updateFeed.artifactOrigin);
 if(origin.protocol!=='https:'||origin.origin!==updateFeed.artifactOrigin)throw Error('Invalid artifact origin.');
 const minimumClientVersion='0.2.6';
 if(compare(version,minimumClientVersion)<0)throw Error('Invalid release version.');
 const sign=(domain,value)=>crypto.sign(null,Buffer.from(domain+JSON.stringify(value)),privateKey).toString('base64url');
 const publishedAt=new Date().toISOString(),files=[],releases=[];
 const stage=join(dist,'.sign-update');
 await fs.mkdir(stage,{mode:0o700});
 let retainStage=false;
 try{
  for(const [platform,arch,name,label] of platforms){
   const item=await describe(name);
   files.push(item);
   const manifest={
    artifactUrl:origin.origin+'/tai/releases/'+version+'/'+label+'.zip',arch,channel,keyId,minimumClientVersion,
    notes:process.env.CODEX_RELEASE_NOTES||productName+' '+version,platform,publishedAt,sha256:item.sha256,sizeBytes:item.bytes,version,
   };
   const entry={manifest,signature:sign('v2:release-manifest:',manifest)};
   if(Buffer.byteLength(JSON.stringify({updateAvailable:true,...entry}))>65536-256)throw Error('Release notes exceed client size limit.');
   releases.push(entry);
  }
  const installer=await describe('Codex-Dashboard-windows-x64.exe',true);
  if(installer)files.push(installer);
  const body={version,publishedAt,files};
  const metadata={...body,channel,keyId,signature:sign('v2:download-metadata:',body)};
  await writeMetadata(stage,metadata,{enabled:true,releases});
 }catch(error){
  retainStage=error.retainStage;
  throw error;
 }finally{
  if(!retainStage)await fs.rm(stage,{recursive:true,force:true,maxRetries:3});
 }
 console.log('Signed',version,'('+channel+') for',releases.length,'platforms and',files.length,'download artifacts.');
}
signUpdate().catch(error=>{console.error(error.message);process.exitCode=1;});

