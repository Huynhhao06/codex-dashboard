'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {join}=require('node:path');
const {tmpdir}=require('node:os');
const fs=require('node:fs/promises');
const crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const {verifyManifest}=require('../updates.cjs');
const artifacts=['Codex-Dashboard-mac-arm64.zip','Codex-Dashboard-windows-x64.zip','Codex-Dashboard-windows-x64.exe'];

async function fixture(t){
 const root=await fs.mkdtemp(join(tmpdir(),'Ký bản thử '));
 t.after(()=>fs.rm(root,{recursive:true,force:true,maxRetries:3}));
 const app=join(root,'App'),dist=join(app,'dist'),scripts=join(app,'scripts'),script=join(scripts,'sign-update.cjs');
 const key=join(root,'fixture.pem'),hook=join(root,'fixture.cjs');
 const {publicKey,privateKey}=crypto.generateKeyPairSync('ed25519');
 const feed={artifactOrigin:'https://huynhhao.site',keys:{test:publicKey.export({format:'pem',type:'spki'})}};
 await fs.mkdir(dist,{recursive:true});
 await fs.mkdir(scripts);
 await fs.copyFile(join(__dirname,'../scripts/sign-update.cjs'),script);
 await fs.copyFile(join(__dirname,'../updates.cjs'),join(app,'updates.cjs'));
 await fs.writeFile(key,privateKey.export({format:'pem',type:'pkcs8'}),{mode:0o600});
 await fs.writeFile(join(app,'package.json'),JSON.stringify({version:'0.4.1',productName:'Thử'}));
 await fs.writeFile(join(app,'release-config.json'),JSON.stringify({updateFeed:feed}));
 for(const name of artifacts)await fs.writeFile(join(dist,name),name);
 for(const name of ['release.json','updates.json'])await fs.writeFile(join(dist,name),'old '+name);
 const unchanged=async()=>{
  for(const name of ['release.json','updates.json'])assert.equal(await fs.readFile(join(dist,name),'utf8'),'old '+name);
  assert(!(await fs.readdir(dist)).includes('.sign-update'));
 };
 const run=(channel,options={})=>{
  const env={...process.env,CODEX_RELEASE_PRIVATE_KEY:key,CODEX_RELEASE_NOTES:options.notes??'Phiên bản thử'};
  delete env.CODEX_RELEASE_CHANNEL;
  if(channel!==undefined)env.CODEX_RELEASE_CHANNEL=channel;
  const result=spawnSync(process.execPath,options.inject?['--require',hook,script]:[script],{cwd:root,windowsHide:true,env,encoding:'utf8',timeout:15000});
  assert.ifError(result.error);
  assert.equal(result.status,options.fail?1:0,result.stderr);
  return result;
 };
 return {root,dist,feed,hook,run,unchanged};
}

test('offline CLI signs each ZIP once and the publisher verifies stable with installer and beta without',async t=>{
 const {existsSync}=require('node:fs');
 const {pathToFileURL}=require('node:url');
 const serverRoot=[join(__dirname,'../../Web_Server'),join(__dirname,'../../../proxy-token-server-private')].find(p=>existsSync(p));
 const publishRelease=serverRoot?(await import(pathToFileURL(join(serverRoot,'Quản_trị/publish-desktop-release.mjs')).href)).publishRelease:null;
 const {root,dist,feed,hook,run}=await fixture(t);
 await fs.writeFile(hook,"const fs=require('node:fs/promises'),open=fs.open;fs.open=async function(file,...args){console.log('open '+require('node:path').basename(file));return open(file,...args)}");
 for(const channel of [undefined,'beta']){
  if(channel)await fs.unlink(join(dist,artifacts[2]));
  const result=run(channel,{inject:true});
  const expected=channel||'stable',names=artifacts.slice(0,channel?2:3);
  assert.deepEqual(result.stdout.split(/\r?\n/).filter(s=>s.startsWith('open ')),names.map(n=>'open '+n));
  const entry=JSON.parse(await fs.readFile(join(dist,'updates.json'))).releases;
  const meta=JSON.parse(await fs.readFile(join(dist,'release.json')));
  assert.equal(meta.channel,expected);
  assert.deepEqual(meta.files.map(f=>f.name),names);
  for(const e of entry){
   const {platform,arch}=e.manifest;
   assert.equal(e.manifest.channel,expected);
   assert.equal(verifyManifest(e,feed,{platform,arch,version:'0.4.0',channel:expected}),'.zip');
  }
  if(publishRelease){
   const published=await publishRelease({source:dist,root:join(root,expected),keys:feed.keys});
   assert.equal(published.channel,expected);
  }
 }
});

test('unknown channel, empty channel and unavailable artifacts cannot replace existing metadata',async t=>{
 const {dist,run,unchanged}=await fixture(t);
 for(const bad of ['btea','']){
  assert.match(run(bad,{fail:true}).stderr,/CODEX_RELEASE_CHANNEL/);
  await unchanged();
 }
 await fs.writeFile(join(dist,artifacts[2]),'');
 assert.match(run('stable',{fail:true}).stderr,/Invalid artifact/);
 await unchanged();
 await fs.unlink(join(dist,artifacts[1]));
 assert.match(run('stable',{fail:true}).stderr,/ENOENT/);
 await unchanged();
});

test('failed final signature leaves both previous documents untouched',async t=>{
 const {run,hook,unchanged}=await fixture(t);
 await fs.writeFile(hook,"const crypto=require('node:crypto'),sign=crypto.sign;let count=0;crypto.sign=(...args)=>{if(++count===3)throw Error('signing failed');return sign(...args)}");
 assert.match(run('beta',{fail:true,inject:true}).stderr,/signing failed/);
 await unchanged();
});

test('second rename failure rolls release metadata back, including an initial empty destination',async t=>{
 const {run,dist,hook,unchanged}=await fixture(t);
 await fs.writeFile(hook,"const fs=require('node:fs/promises'),rename=fs.rename;fs.rename=async(a,b)=>{if(b.endsWith('updates.json'))throw Error('commit failed');return rename(a,b)}");
 assert.match(run('beta',{fail:true,inject:true}).stderr,/commit failed/);
 await unchanged();
 for(const name of ['release.json','updates.json'])await fs.unlink(join(dist,name));
 assert.match(run('beta',{fail:true,inject:true}).stderr,/commit failed/);
 assert.deepEqual((await fs.readdir(dist)).sort(),[...artifacts].sort());
});


test('an oversized manifest leaves room for the pending file or is rejected before publication',async t=>{
 const {run,unchanged}=await fixture(t);
 const out=run('stable',{fail:true,notes:'界'.repeat(21666)});
 assert.match(out.stderr,/client size limit/);
 await unchanged();
});
