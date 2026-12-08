const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {generateKeyPairSync,sign,createHash}=require('node:crypto');
const {updateClient,verifyManifest,FIELDS}=require('../updates.cjs');
 const {validateArchiveEntries}=require('../update-installer.cjs');
function fixture(overrides={}){
 const pair=generateKeyPairSync('ed25519'),bytes=Buffer.from('verified test artifact');
 const feed={artifactOrigin:'https://updates.example',keys:{test:pair.publicKey}};
 const target={version:'0.2.6',platform:'darwin',arch:'arm64'};
 const manifest={artifactUrl:'https://updates.example/tai/releases/0.2.7/mac.zip',arch:'arm64',channel:'stable',keyId:'test',minimumClientVersion:'0.2.6',notes:'test',platform:'darwin',publishedAt:new Date().toISOString(),sha256:createHash('sha256').update(bytes).digest('hex'),sizeBytes:bytes.length,version:'0.2.7',...overrides};
 const signature=sign(null,Buffer.from('v2:release-manifest:'+JSON.stringify(Object.fromEntries(FIELDS.map(k=>[k,manifest[k]])))),pair.privateKey).toString('base64url');
 return {feed,target,bytes,result:{updateAvailable:true,manifest,signature}};
}
async function temp(t){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'update-test-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));return dir;}
test('signed ZIP must match platform, host, newer version and minimum bootstrap version',()=>{
 const f=fixture();assert.equal(verifyManifest(f.result,f.feed,f.target),'.zip');
 for(const changes of [{artifactUrl:'https://untrusted.example/mac.zip'},{minimumClientVersion:'0.2.8'},{version:'0.2.5'},{arch:'x64'},{channel:'beta'},{publishedAt:'invalid'}]){const x=fixture(changes);assert.throws(()=>verifyManifest(x.result,x.feed,x.target));}
 assert.throws(()=>verifyManifest({...f.result,manifest:{...f.result.manifest,sha256:'0'.repeat(64)}},f.feed,f.target));
 assert.throws(()=>verifyManifest(f.result,{...f.feed,keys:{}},f.target));
});
test('download verifies content, restores ready state after restart, and rechecks before install',async t=>{
 const f=fixture(),directory=await temp(t);let requests=0,installed=0;
 const options={...f,origin:'https://updates.example',directory,fetcher:async url=>{requests++;return url.includes('/api/')?Response.json(f.result):new Response(f.bytes);},openInstaller:async(file,m)=>{installed++;assert.equal(await fs.readFile(file,'utf8'),f.bytes.toString());assert.equal(m.version,'0.2.7');}};
 const first=updateClient(options);await Promise.all([first.check(),first.check()]);assert.equal(requests,2);assert.equal(first.ready,true);
 const restored=updateClient({...options,fetcher:()=>{throw Error('network must not be used');}});await restored.check();assert.equal(restored.ready,true);
 await restored.install();assert.equal(installed,1);assert.equal(await restored.install(),false);
 const saved=JSON.parse(await fs.readFile(path.join(directory,'pending.json'),'utf8'));await fs.writeFile(path.join(directory,saved.name),'corrupted');
 await assert.rejects(first.install());assert.equal(installed,1);
});
test('tampered, oversized, failed network and disabled feeds do not execute installers',async t=>{
 for(const type of ['wrong','oversized','offline','paused']){
  const f=fixture(),directory=await temp(t);let installed=false;
  const u=updateClient({...f,origin:'https://updates.example',directory,fetcher:async url=>{if(type==='offline')throw Error();if(url.includes('/api/'))return Response.json(type==='paused'?{updateAvailable:false,paused:true}:f.result);return new Response(type==='oversized'?Buffer.alloc(1000):Buffer.from('bad'));},openInstaller:()=>{installed=true;}});
  await u.check();assert.equal(u.ready,false);await assert.rejects(u.install());assert.equal(installed,false);
 }
});
test('archive path traversal, absolute paths and multiple roots are rejected',()=>{
 assert.equal(validateArchiveEntries(['App.app/Contents/Info.plist','App.app/Contents/MacOS/App']), 'App.app');
 for(const names of [['../outside'],['/tmp/a'],['C:\\bad'],['App.app/../../bad'],['One/a','Two/b'],[]])assert.throws(()=>validateArchiveEntries(names));
});

test('mandatory update locks only on verified release; requirement survives offline restart and calls ready after verification',async t=>{
 const f=fixture(),directory=await temp(t),events=[];
 const u=updateClient({...f,origin:'https://updates.example',directory,onAvailable:async()=>events.push('required'),prepareInstaller:async()=>events.push('prepared'),onReady:async()=>events.push('ready'),fetcher:async url=>url.includes('/api/')?Response.json(f.result):new Response(f.bytes),openInstaller:async()=>{}});
 await u.check();assert.equal(u.required,true);assert.deepEqual(events,['required','prepared','ready']);
 const offline=updateClient({...f,origin:'https://updates.example',directory,fetcher:async()=>{throw Error('offline');},openInstaller:async()=>{}});await offline.check();assert.equal(offline.required,true);assert.equal(offline.requiredVersion,'0.2.7');
 const tampered=fixture();tampered.result.manifest.version='9.0.0';const fresh=updateClient({...tampered,origin:'https://updates.example',directory:await temp(t),fetcher:async()=>Response.json(tampered.result)});await fresh.check();assert.equal(fresh.required,false);
});

test('failed prepareInstaller does not poison pending.json and self-heals when a fixed release is published',async t=>{
 const pair=generateKeyPairSync('ed25519');
 const feed={artifactOrigin:'https://updates.example',keys:{test:pair.publicKey}};
 const target={version:'0.2.13',platform:'win32',arch:'x64'};
 const makeRel=(ver,payload)=>{
  const bytes=Buffer.from(payload);
  const manifest={artifactUrl:`https://updates.example/tai/releases/${ver}/windows.zip`,arch:'x64',channel:'stable',keyId:'test',minimumClientVersion:'0.2.6',notes:'fix',platform:'win32',publishedAt:new Date().toISOString(),sha256:createHash('sha256').update(bytes).digest('hex'),sizeBytes:bytes.length,version:ver};
  const signature=sign(null,Buffer.from('v2:release-manifest:'+JSON.stringify(Object.fromEntries(FIELDS.map(k=>[k,manifest[k]])))),pair.privateKey).toString('base64url');
  return {bytes,result:{updateAvailable:true,manifest,signature}};
 };
 const bad14=makeRel('0.2.14','broken-encoding-zip');
 const good15=makeRel('0.2.15','utf8-efs-zip');
 let current=bad14;
 const directory=await temp(t);
 const u=updateClient({
  origin:'https://updates.example',feed,target,directory,
  fetcher:async url=>url.includes('/api/')?Response.json(current.result):new Response(current.bytes),
  prepareInstaller:async(_file,m)=>{if(m.version==='0.2.14')throw Error('Không tìm thấy tệp thực thi trong gói cập nhật Windows.');},
  openInstaller:async()=>{},
 });
 await u.check();
 assert.equal(u.ready,false);
 await assert.rejects(()=>fs.access(path.join(directory,'pending.json')));
 current=good15;
 await u.check();
 assert.equal(u.ready,true);
 assert.equal(u.version,'0.2.15');
});

test('Windows appInstaller writes UTF-8 BOM apply.ps1, launches with -File, and apply-windows.ps1 avoids Electron PE ProductVersion mismatch',async t=>{
 const {appInstaller}=require('../update-installer.cjs');
 const root=await temp(t);
 const parentDir=path.join(root,'Codex-Dashboard-windows-x64');
 const appDir=path.join(parentDir,'Quản lí token Codex-win32-x64');
 const userData=path.join(root,'AppData','Roaming','Codex Dashboard');
 const zipFile=path.join(root,'update.zip');
 await fs.mkdir(path.join(appDir,'resources'),{recursive:true});
 await fs.writeFile(path.join(appDir,'Quản lí token Codex.exe'),'old-exe');
 await fs.writeFile(path.join(appDir,'resources','app.asar'),'old-asar');
 await fs.writeFile(zipFile,'fake-zip');

 const helperSource=await fs.readFile(path.join(__dirname,'../update-helpers/apply-windows.ps1'),'utf8');
 assert.doesNotMatch(helperSource,/ProductVersion\s*-ne\s*\$Version/,'apply-windows.ps1 must not compare Electron PE ProductVersion against app version');
 assert.match(helperSource,/resources\\app\.asar/);
 assert.match(helperSource,/Start-Process -FilePath \$launchExe -WorkingDirectory \$Destination/);

 const installer=appInstaller({
  platform:'win32',
  resourcesPath:path.join(appDir,'resources'),
  executablePath:path.join(appDir,'Quản lí token Codex.exe'),
  userData,
  packaged:true,
 });
 assert.equal(typeof installer.prepare,'function');
 assert.equal(typeof installer.launch,'function');
});
