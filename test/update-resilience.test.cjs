'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {generateKeyPairSync,sign,createHash}=require('node:crypto');
const {updateClient,FIELDS,atomicWriteJson,renameWithRetry}=require('../updates.cjs');
const {appInstaller}=require('../update-installer.cjs');
const {subscribeUpdates}=require('../update-events.cjs');

const exe='Quản lí token Codex.exe',origin='https://updates.example';
async function temp(t){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'Cập nhật thử-'));
 t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 return dir;
}
async function makeSlot(dir,version,name=exe){
 const slot=path.join(dir,'app-'+version);
 await fs.mkdir(path.join(slot,'resources'),{recursive:true});
 await fs.writeFile(path.join(slot,name),'test-exe-'+version);
 await fs.writeFile(path.join(slot,'resources','app.asar'),'test-asar-'+version);
 return slot;
}
async function windows(t){
 const root=await temp(t);
 const current=await makeSlot(root,'1.0.0');
 const pointer=path.join(root,'current.json');
 await fs.writeFile(pointer,JSON.stringify({version:'1.0.0'}));
 const installer=appInstaller({
  platform:'win32',resourcesPath:path.join(current,'resources'),
  executablePath:path.join(current,exe),userData:path.join(root,'user'),
  extractImpl:async(_file,dest)=>makeSlot(path.join(dest,'App'),'1.1.0',exe.normalize('NFD'))
 });
 return {root,pointer,installer,read:async()=>JSON.parse(await fs.readFile(pointer,'utf8'))};
}
function signedBeta(){
 const pair=generateKeyPairSync('ed25519'),bytes=Buffer.from('verified payload');
 const feed={artifactOrigin:origin,keys:{test:pair.publicKey}};
 const target={channel:'beta',version:'1.0.0',platform:'win32',arch:'x64'};
 const manifest={artifactUrl:origin+'/app.zip',arch:'x64',channel:'beta',keyId:'test',minimumClientVersion:'1.0.0',notes:'',platform:'win32',publishedAt:new Date().toISOString(),sha256:createHash('sha256').update(bytes).digest('hex'),sizeBytes:bytes.length,version:'1.1.0'};
 const data=JSON.stringify(Object.fromEntries(FIELDS.map(key=>[key,manifest[key]])));
 const signature=sign(null,Buffer.from('v2:release-manifest:'+data),pair.privateKey).toString('base64url');
 const fetcher=async url=>url===manifest.artifactUrl?new Response(bytes):Response.json(
  new URL(url).searchParams.get('channel')==='beta'?{updateAvailable:true,manifest,signature}:{updateAvailable:false}
 );
 return {origin,feed,target,fetcher};
}

test('locked JSON pointer remains readable during EPERM and EBUSY retries, lock deadline is finite',async t=>{
 const dir=await temp(t),file=path.join(dir,'current.json');
 await fs.writeFile(file,'old');
 let attempts=0;
 const io={...fs,async rename(from,to){
  assert.equal(await fs.readFile(to,'utf8'),'old');
  if(++attempts<3)throw Object.assign(Error('locked'),{code:attempts===1?'EPERM':'EBUSY'});
  return fs.rename(from,to);
 }};
 await atomicWriteJson(file,{version:'1.1.0'},io);
 assert.equal(attempts,3);
 assert.deepEqual(await fs.readdir(dir),['current.json']);
 assert.equal(JSON.parse(await fs.readFile(file,'utf8')).version,'1.1.0');
 attempts=0;
 io.rename=async()=>{attempts++;throw Object.assign(Error('locked'),{code:'EPERM'});};
 await assert.rejects(renameWithRetry('temp',file,{retries:2,delayMs:1,io}),{code:'EPERM'});
 assert.equal(attempts,3);
 assert.equal(JSON.parse(await fs.readFile(file,'utf8')).version,'1.1.0');
});

test('repeat prepare and natural quit preserve rollback version and reject invalid version paths',async t=>{
 const {root,installer,read}=await windows(t),m={version:'1.1.0',sha256:'a'.repeat(64)};
 await installer.prepare('fixture',m);
 await installer.launch('fixture',m);
 assert.deepEqual(await read(),{version:'1.1.0',previousVersion:'1.0.0'});
 await fs.access(path.join(root,'app-1.1.0',exe));
 await assert.rejects(installer.prepare('fixture',{version:'0/../../outside'}),/Phiên bản/);
 await assert.rejects(installer.prepare('fixture',{version:'1.0.0'}),/đang chạy/);
 assert.deepEqual(await read(),{version:'1.1.0',previousVersion:'1.0.0'});
});

test('unsupported hosts do not try to clean another app or set up a Windows layout',async()=>{
 const installer=appInstaller({platform:'linux'});
 await installer.cleanup('1.0.0');
 await assert.rejects(installer.prepare('unused',{version:'2.0.0'}),/đóng gói/);
});

test('Windows Beta opt-out restores current.json and forgets the staged installer',async t=>{
 const {root,installer,read}=await windows(t),directory=path.join(root,'updates');
 const client=updateClient({...signedBeta(),directory,prepareInstaller:installer.prepare,discardInstaller:installer.discard});
 await client.check();
 assert.equal(client.ready,true);
 assert.equal((await read()).version,'1.1.0');
 await client.setChannel('stable');
 assert.equal(client.ready,false);
 assert.deepEqual(await read(),{version:'1.0.0'});
 assert.deepEqual(await fs.readdir(directory),[]);
});

test('channel switches abort an in-flight Beta download and check stable even with a dynamic getChannel',async t=>{
 const directory=await temp(t),fixture=signedBeta();
 let selected='beta',prepareCount=0;
 const channels=[],started=Promise.withResolvers();
 const client=updateClient({...fixture,directory,target:{...fixture.target,getChannel:()=>selected},
  prepareInstaller:async()=>{prepareCount++;},
  fetcher:async(url,{signal})=>{
   if(url.includes('/api/')){
    channels.push(new URL(url).searchParams.get('channel'));
    return fixture.fetcher(url);
   }
   started.resolve();
   return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  }});
 const pending=client.check();
 await started.promise;
 selected='stable';
 await Promise.all([pending,client.setChannel('stable')]);
 assert.deepEqual(channels,['beta','stable']);
 assert.equal(prepareCount,0);
 assert.equal(client.ready,false);
 assert.deepEqual(await fs.readdir(directory),[]);
});

test('leaving Beta after its payload is committed but before prepare resolves rolls back the pointer',async t=>{
 const {root,installer,read}=await windows(t),directory=path.join(root,'updates');
 const started=Promise.withResolvers(),release=Promise.withResolvers();
 const client=updateClient({...signedBeta(),directory,discardInstaller:installer.discard,
  prepareInstaller:async(...args)=>{await installer.prepare(...args);started.resolve();await release.promise;}});
 const pending=client.check();
 await started.promise;
 assert.equal((await read()).version,'1.1.0');
 const switched=client.setChannel('stable');
 release.resolve();
 await Promise.all([pending,switched]);
 assert.equal(client.ready,false);
 assert.deepEqual(await read(),{version:'1.0.0'});
 assert.deepEqual(await fs.readdir(directory),[]);
});

test('corrupt pending bytes are rejected before notifying or preparing after restart',async t=>{
 const directory=await temp(t),options={...signedBeta(),directory};
 await updateClient(options).check();
 const pending=JSON.parse(await fs.readFile(path.join(directory,'pending.json'),'utf8'));
 await fs.writeFile(path.join(directory,pending.name),'tampered payload');
 let count=0;
 const client=updateClient({...options,fetcher:async()=>Response.json({updateAvailable:false}),
  onAvailable:async()=>count++,prepareInstaller:async()=>count++});
 await client.check();
 assert.equal(count,0);
 assert.equal(client.available,false);
 assert.deepEqual(await fs.readdir(directory),[]);
});

test('SSE accepts split CRLF boundaries and stops before a second revision',async t=>{
 let events=0;
 const done=Promise.withResolvers(),enc=new TextEncoder();
 const stop=subscribeUpdates({origin,fetcher:async()=>new Response(new ReadableStream({start(c){
  c.enqueue(enc.encode('event: revision\r'));
  c.enqueue(enc.encode('\ndata: {}\r\n\r'));
  c.enqueue(enc.encode('\nevent: revision\n\n'));c.close();
 }}),{headers:{'content-type':'text/event-stream; charset=utf-8'}}),
 onRevision:()=>{events++;stop();done.resolve();}});
 t.after(stop);
 await done.promise;
 await new Promise(r=>setImmediate(r));
 assert.equal(events,1);
});

test('SSE aborts silent connections and retries on a bounded timer',{timeout:1500},async t=>{
 let calls=0;
 const done=Promise.withResolvers();
 const hold=setTimeout(()=>done.reject(Error('no reconnect')),1000);
 t.after(()=>clearTimeout(hold));
 const stop=subscribeUpdates({origin,idleMs:20,retryMs:5,onRevision:()=>{},
  fetcher:async(_url,{signal})=>{
   if(++calls===2){done.resolve();return new Response(null,{status:503});}
   return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  }});
 t.after(stop);
 await done.promise;
 stop();
 assert.equal(calls,2);
});
