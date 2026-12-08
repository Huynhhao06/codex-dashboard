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

test('Windows appInstaller stages, reuses prepared dir across restarts, falls back to userData when parent is unwritable, and uses EncodedCommand + in-place swap',async t=>{
 const {EventEmitter}=require('node:events');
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
 assert.match(helperSource,/Start-Process -FilePath \$launchExe -WorkingDirectory \$Destination -WindowStyle Normal/);
 assert.match(helperSource,/\.Name -notlike '\.codex-update-\*'/,'in-place swap must skip staging dirs');
 assert.match(helperSource,/Copy-Item -LiteralPath \$From -Destination \$To -Recurse -Force/,'must support cross-volume copy fallback');

 let extractCalls=0;
 const execMock=async(_bin,args,opts)=>{
  const cmd=args[args.length-1];
  if(cmd.includes('OpenRead')){
   return {stdout:'\uFEFFQuản lí token Codex-win32-x64/Quản lí token Codex.exe\r\nQuản lí token Codex-win32-x64/resources/app.asar\r\n'};
  }
  extractCalls++;
  const stageOut=path.join(opts.env.CODEX_UPDATE_STAGE,'Quản lí token Codex-win32-x64');
  await fs.mkdir(path.join(stageOut,'resources'),{recursive:true});
  await fs.writeFile(path.join(stageOut,'Quản lí token Codex.exe'),'new-exe');
  await fs.writeFile(path.join(stageOut,'resources','app.asar'),'new-asar');
  return {stdout:''};
 };
 let spawned=null;
 const spawnMock=(bin,args,opts)=>{
  spawned={bin,args,opts};
  const child=new EventEmitter();
  child.unref=()=>{};
  setImmediate(()=>child.emit('spawn'));
  return child;
 };

 const manifest={version:'0.2.20',sha256:'a'.repeat(64)};
 const installer1=appInstaller({
  platform:'win32',
  resourcesPath:path.join(appDir,'resources'),
  executablePath:path.join(appDir,'Quản lí token Codex.exe'),
  userData,
  packaged:true,
  execImpl:execMock,
  spawnImpl:spawnMock,
 });
 const p1=await installer1.prepare(zipFile,manifest);
 assert.equal(extractCalls,1);
 assert.ok((await fs.readFile(p1.helper,'utf8')).startsWith('\uFEFF'));

 // Second instance after restart reuses the existing verified staging directory without re-extracting 250MB
 const installer2=appInstaller({
  platform:'win32',
  resourcesPath:path.join(appDir,'resources'),
  executablePath:path.join(appDir,'Quản lí token Codex.exe'),
  userData,
  packaged:true,
  execImpl:execMock,
  spawnImpl:spawnMock,
 });
 const p2=await installer2.launch(zipFile,manifest,{restart:true});
 assert.equal(extractCalls,1,'must reuse verified prepared directory across app restarts');
 assert.equal(p2.job,p1.job);
 assert.ok(spawned.args.includes('-EncodedCommand'));
 const b64=spawned.args[spawned.args.indexOf('-EncodedCommand')+1];
 assert.ok(b64.length<4096);
 assert.match(Buffer.from(b64,'base64').toString('utf16le'),/CODEX_UPDATE_Helper/);
 assert.equal(spawned.opts.env.CODEX_UPDATE_Helper,p2.helper);
 assert.equal(spawned.opts.env.CODEX_UPDATE_Restart,'1');
 await installer2.cleanup('0.2.20');
 await assert.rejects(()=>fs.access(p1.job));

 // Unwritable parent directory falls back to userData/update-stage
 if(process.platform!=='win32'){
  await fs.chmod(parentDir,0o500);
  try{
   const installerFallback=appInstaller({
    platform:'win32',
    resourcesPath:path.join(appDir,'resources'),
    executablePath:path.join(appDir,'Quản lí token Codex.exe'),
    userData,
    packaged:true,
    execImpl:execMock,
    spawnImpl:spawnMock,
   });
   const pFallback=await installerFallback.prepare(zipFile,{version:'0.2.21',sha256:'b'.repeat(64)});
   assert.ok(pFallback.job.startsWith(path.join(userData,'update-stage')));
   await installerFallback.cleanup('0.2.21');
   await assert.rejects(()=>fs.access(pFallback.job));
  }finally{
   await fs.chmod(parentDir,0o700).catch(()=>{});
  }
 }
});

test('updateClient reads failed update-result.json, replaces misleading default status, and lets user dismiss loop safely',async t=>{
 const f=fixture({platform:'win32',arch:'x64',artifactUrl:'https://updates.example/tai/releases/0.2.7/windows.zip'});
 f.target={version:'0.2.6',platform:'win32',arch:'x64'};
 const base=await temp(t);
 const directory=path.join(base,'updates');
 const resultPath=path.join(base,'update-result.json');
 const seenStatuses=[];

 // First run downloads and stages 0.2.7; status while required must never stay 'Tự cập nhật đang bật.'
 const run1=updateClient({
  ...f,origin:'https://updates.example',directory,resultPath,
  onAvailable:async()=>{seenStatuses.push(run1.status);},
  fetcher:async url=>url.includes('/api/')?Response.json(f.result):new Response(f.bytes),
  openInstaller:async()=>{},
 });
 await run1.check();
 assert.notEqual(seenStatuses[0],'Tự cập nhật đang bật.');
 assert.equal(run1.failed,false);

 // Simulate Windows helper failing while app is still 0.2.6
 await fs.writeFile(resultPath,JSON.stringify({status:'failed',version:'0.2.7',error:'Access to the path is denied.'}));
 const run2=updateClient({
  ...f,origin:'https://updates.example',directory,resultPath,
  fetcher:async()=>{throw Error('offline');},
  openInstaller:async()=>{},
 });
 await run2.check();
 assert.equal(run2.required,true);
 assert.equal(run2.ready,true);
 assert.equal(run2.failed,true);
 assert.match(run2.status,/chưa hoàn tất/);
 assert.equal(await run2.dismiss(),true);
 assert.equal(run2.required,false);
 assert.equal(run2.dismissed,true);

 // Once binary updates to 0.2.7, update-result.json and required.json are cleaned up
 const run3=updateClient({
  ...f,target:{version:'0.2.7',platform:'win32',arch:'x64'},origin:'https://updates.example',directory,resultPath,
  fetcher:async()=>Response.json({updateAvailable:false}),
  openInstaller:async()=>{},
 });
 await run3.check();
 assert.equal(run3.required,false);
 assert.equal(run3.failed,false);
 await assert.rejects(()=>fs.access(resultPath));
 await assert.rejects(()=>fs.access(path.join(directory,'required.json')));
});
