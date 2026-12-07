const {test}=require('node:test');const assert=require('node:assert/strict');
const {mkdtemp,rm,readFile,writeFile}=require('node:fs/promises');const {tmpdir}=require('node:os');const {join}=require('node:path');
const {generateKeyPairSync,verify,randomBytes,createCipheriv,createDecipheriv}=require('node:crypto');const {deviceSigner}=require('../device-signer.cjs');
function secureTestStorage(){const key=randomBytes(32);return {isEncryptionAvailable:()=>true,encryptString(s){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);const body=Buffer.concat([c.update(s,'utf8'),c.final()]);return Buffer.concat([iv,c.getAuthTag(),body]);},decryptString(b){const c=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));c.setAuthTag(b.subarray(12,28));return Buffer.concat([c.update(b.subarray(28)),c.final()]).toString('utf8');}};}
async function fixture(t){const stateDir=await mkdtemp(join(tmpdir(),'signer-test-')),storage=secureTestStorage();t.after(()=>rm(stateDir,{recursive:true,force:true}));return {stateDir,storage};}
test('one persistent encrypted key survives concurrent calls and app updates; no private key in description',async t=>{
 const opts=await fixture(t),s=deviceSigner(opts);const [a,b]=await Promise.all([s.load(true),s.load(true)]);assert.equal(a.privateKey,b.privateKey);
 const disk=await readFile(join(opts.stateDir,'wallet-v2.enc'));assert(!disk.includes(Buffer.from('PRIVATE KEY')));assert(!JSON.stringify(s.describe(a)).includes(a.privateKey));
 await s.registered(a);const again=await deviceSigner(opts).load(true);assert.equal(again.privateKey,a.privateKey);assert.equal(again.deviceCode,a.deviceCode);assert.equal(again.registered,true);
});
test('existing enrolled legacy key is reused without rewriting or rotating it',async t=>{
 const opts=await fixture(t),pair=generateKeyPairSync('ed25519'),old={deviceCode:'TB-'+'A'.repeat(24),privateKey:pair.privateKey.export({format:'pem',type:'pkcs8'})},encrypted=opts.storage.encryptString(JSON.stringify(old)),file=join(opts.stateDir,'wallet-v2.enc');await writeFile(file,encrypted);
 const value=await deviceSigner(opts).load(true);assert.deepEqual(value,old);assert.deepEqual(await readFile(file),encrypted);
});
test('corrupt or unavailable encrypted storage cannot silently replace an enrolled key',async t=>{
 const opts=await fixture(t),file=join(opts.stateDir,'wallet-v2.enc');await writeFile(file,'corrupt');await assert.rejects(deviceSigner(opts).load(true));assert.equal(await readFile(file,'utf8'),'corrupt');
 await assert.rejects(deviceSigner({...opts,storage:{...opts.storage,isEncryptionAvailable:()=>false}}).load(true));
});
test('signature binds nonce, device, purpose and registration account; fake key cannot sign',async t=>{
 const s=deviceSigner(await fixture(t)),cred=await s.load(true),challenge={nonce:'nonce-one',challengeId:'chg_one'},proof=s.proof(cred,'register',challenge,{id:'acc_one'}),pub=s.publicKey(cred),sig=Buffer.from(proof.signature,'base64url');
 const prefix='v2:device:register:nonce-one:acc_one:'+cred.deviceCode+':';assert(verify(null,Buffer.from(prefix),pub,sig));
 for(const msg of [prefix.replace('nonce-one','nonce-two'),prefix.replace('acc_one','acc_two'),prefix.replace('register','session'),prefix.replace(cred.deviceCode,'TB-'+'0'.repeat(24))])assert(!verify(null,Buffer.from(msg),pub,sig));
 assert(!verify(null,Buffer.from(prefix),generateKeyPairSync('ed25519').publicKey,sig));assert.throws(()=>s.proof(cred,'delete',challenge));
});
module.exports={secureTestStorage};

test('asynchronous OS storage preserves the existing key and yields while waiting for access',async t=>{
 const opts=await fixture(t),sync=opts.storage,first=await deviceSigner(opts).load(true);
 let release;const gate=new Promise(r=>{release=r;});
 const storage={isEncryptionAvailable:async()=>true,encryptString:async s=>sync.encryptString(s),decryptString:async b=>{await gate;return sync.decryptString(b);}};
 let done=false;const loading=deviceSigner({...opts,storage}).load(true).then(v=>{done=true;return v;});
 await new Promise(r=>setTimeout(r,15));assert.equal(done,false);release();
 const next=await loading;assert.equal(next.privateKey,first.privateKey);assert.equal(next.deviceCode,first.deviceCode);
 const fresh=await fixture(t);const s=deviceSigner({...fresh,storage:{isEncryptionAvailable:async()=>true,encryptString:async x=>fresh.storage.encryptString(x),decryptString:async b=>fresh.storage.decryptString(b)}});
 const key=await s.load(true);await s.registered(key);assert.equal((await s.load(true)).registered,true);
});
