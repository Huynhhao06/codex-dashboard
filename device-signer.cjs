'use strict';
const {generateKeyPairSync,randomBytes,createPrivateKey,createPublicKey,createHash,sign}=require('node:crypto');
const {readFile,writeFile,mkdir,lstat,rename,unlink}=require('node:fs/promises');
const {join}=require('node:path');
// A local proof-of-possession key, encrypted by Keychain/DPAPI. Not hardware attestation.
function deviceSigner({stateDir,storage}){
 const file=join(stateDir,'wallet-v2.enc');let cached,pending;
 function validate(value){
  if(!value||!/^TB-[A-F0-9]{24}$/.test(value.deviceCode)||typeof value.privateKey!=='string'||value.privateKey.length>16384)throw Error('Khóa thiết bị không hợp lệ; cần khôi phục khóa đã liên kết.');
  const key=createPrivateKey(value.privateKey);if(key.asymmetricKeyType!=='ed25519')throw Error('Định dạng khóa thiết bị chưa được hỗ trợ.');
  return value;
 }
 async function read(){
  const stat=await lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>32768)throw Error('Tệp khóa thiết bị không hợp lệ.');
  return validate(JSON.parse(await storage.decryptString(await readFile(file))));
 }
 async function load(create=false){
  if(cached)return cached;if(pending)return pending;
  pending=(async()=>{
   if(!await storage.isEncryptionAvailable())throw Error('Kho bảo mật hệ điều hành chưa sẵn sàng.');
   try{return cached=await read();}catch(e){if(e.code!=='ENOENT')throw e;}
   if(!create)return null;
   const {privateKey}=generateKeyPairSync('ed25519');
   const value={deviceCode:'TB-'+randomBytes(12).toString('hex').toUpperCase(),privateKey:privateKey.export({format:'pem',type:'pkcs8'}),registered:false};
   await mkdir(stateDir,{recursive:true,mode:0o700});
   try{await writeFile(file,await storage.encryptString(JSON.stringify(value)),{flag:'wx',mode:0o600});return cached=value;}
   catch(e){if(e.code==='EEXIST')return cached=await read();throw e;}
  })().finally(()=>{pending=null;});return pending;
 }
 function describe(cred){
  const key=createPublicKey(cred.privateKey),der=key.export({format:'der',type:'spki'});
  return {deviceCode:cred.deviceCode,signing:{algorithm:'Ed25519',fingerprint:createHash('sha256').update(der).digest('hex'),protection:'os-encrypted',ready:true}};
 }
 function proof(cred,action,challenge,account){
  if(!['register','session'].includes(action)||!challenge||typeof challenge.nonce!=='string'||!challenge.nonce.length||challenge.nonce.length>256||typeof challenge.challengeId!=='string'||!challenge.challengeId.length||challenge.challengeId.length>256)throw Error('Thử thách xác thực không hợp lệ.');
  if(action==='register'&&(!account||typeof account.id!=='string'||!/^[A-Za-z0-9_-]{1,160}$/.test(account.id)))throw Error('Tài khoản xác thực không hợp lệ.');
  const message='v2:device:'+action+':'+challenge.nonce+':'+(action==='register'?account.id+':':'')+cred.deviceCode+':';
  return {deviceCode:cred.deviceCode,challengeId:challenge.challengeId,signature:sign(null,Buffer.from(message),cred.privateKey).toString('base64url')};
 }
 async function registered(cred){
  const disk=await read();if(disk.privateKey!==cred.privateKey||disk.deviceCode!==cred.deviceCode)throw Error('Khóa thiết bị đã thay đổi.');
  const value={...disk,registered:true},tmp=file+'.'+randomBytes(8).toString('hex')+'.tmp';
  try{await writeFile(tmp,await storage.encryptString(JSON.stringify(value)),{flag:'wx',mode:0o600});await rename(tmp,file);cached=value;}
  finally{await unlink(tmp).catch(e=>{if(e.code!=='ENOENT')throw e;});}
 }
 return {load,describe,proof,registered,publicKey:cred=>createPublicKey(cred.privateKey).export({format:'pem',type:'spki'})};
}
module.exports={deviceSigner};
