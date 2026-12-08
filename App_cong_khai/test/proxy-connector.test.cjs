'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHash,generateKeyPairSync}=require('node:crypto');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {proxyConnector,deriveDeviceCodeFromUuid}=require('../proxy-connector.cjs');

const sha256=v=>createHash('sha256').update(v).digest('hex');

function mockStorage(){
  return {
    isEncryptionAvailable:async()=>true,
    encryptString:async s=>Buffer.from('enc:'+s,'utf8'),
    decryptString:async b=>{
      const s=Buffer.from(b).toString('utf8');
      if(!s.startsWith('enc:'))throw Error('bad cipher');
      return s.slice(4);
    },
  };
}

function jsonRes(status,obj,headers={}){
  const raw=JSON.stringify(obj);
  return {
    ok:status>=200 && status<300,
    status,
    headers:{
      get:k=>headers[k.toLowerCase()]||null,
      ...(headers['set-cookie']?{getSetCookie:()=>[headers['set-cookie']]}:{}),
    },
    json:async()=>JSON.parse(raw),
    arrayBuffer:async()=>Buffer.from(raw,'utf8'),
  };
}

test('auto-connect verifies SHA-256, rejects tampered connector, preserves signing-key-v2 across wipe, and activates X100 key safely',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'proxy-conn-test-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const homeDir=path.join(root,'home');
  const stateDir=path.join(root,'userdata');
  await fs.mkdir(path.join(homeDir,'.codex'),{recursive:true});

  const fakeConnectorCode='// verified connector runtime\nconsole.log("ok");\n';
  const goodSha=sha256(fakeConnectorCode);
  const keyPair=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const p256Der=keyPair.privateKey.export({format:'der',type:'pkcs8'});

  let serveTampered=true;
  let daemonRunning=false;
  let daemonMode='passthrough';
  let daemonLinked=false;
  const deviceCode='TB-ABCDEF0123456789ABCDEF01';
  const execCalls=[];

  const fetcher=async(urlInput,opts={})=>{
    const u=String(urlInput);
    if(u.endsWith('/api/download/bootstrap')){
      return jsonRes(200,{ok:true,port:18787,connectorPath:'/downloads/connector.mjs',connectorSha256:goodSha});
    }
    if(u.endsWith('/downloads/connector.mjs')){
      const body=serveTampered?'// TAMPERED PAYLOAD':fakeConnectorCode;
      return {ok:true,status:200,arrayBuffer:async()=>Buffer.from(body,'utf8')};
    }
    if(u==='http://127.0.0.1:18787/health'){
      if(!daemonRunning)throw Error('ECONNREFUSED');
      return jsonRes(200,{ok:true,service:'bug-codex',mode:daemonMode,linked:daemonLinked,deviceCode});
    }
    if(u==='http://127.0.0.1:18787/local/identity'){
      return jsonRes(200,{ok:true,hardware:'a'.repeat(64),pub:'04'+'b'.repeat(128),nonce:'c'.repeat(64),signature:'d'.repeat(128),deviceCode});
    }
    if(u.endsWith('/api/session') && opts.method==='POST'){
      const body=JSON.parse(opts.body);
      assert.equal(body.mode,'member');
      assert.ok(body.device?.signature);
      return jsonRes(200,{ok:true,device:{sameDevice:true,deviceToken:'dg_'+'e'.repeat(64),deviceCode}},{'set-cookie':'__Host-portal=secret_cookie_val; HttpOnly; Secure; Path=/'});
    }
    if(u==='http://127.0.0.1:18787/local/sync-session' && opts.method==='POST'){
      const body=JSON.parse(opts.body);
      if(body.active){daemonMode='proxy';daemonLinked=true;}
      return jsonRes(200,{ok:true,mode:daemonMode});
    }
    if(u.endsWith('/api/me')){
      assert.equal(opts.headers?.Cookie,'__Host-portal=secret_cookie_val');
      return jsonRes(200,{role:'member',deviceVerified:true,account:{id:'credit-order-1',role:'licensed',state:'active',available:1000000000,deviceCode}});
    }
    throw Error('Unexpected URL: '+u);
  };

  const exec=async(bin,args)=>{
    execCalls.push({bin,args});
    if(args.includes('--sync')){
      const skFile=path.join(homeDir,'.bug-codex','signing-key-v2');
      try{await fs.stat(skFile);}catch{await fs.writeFile(skFile,p256Der,{mode:0o600});}
      await fs.writeFile(
        path.join(homeDir,'.codex','config.toml'),
        'model_provider = "bug-codex"\nopenai_base_url = "http://127.0.0.1:18787/backend-api/codex"\nmodel = "gpt-5"\n',
        {mode:0o600},
      );
      daemonRunning=true;
      return {stdout:'synced',stderr:''};
    }
    if(args.includes('--unsync')){
      await fs.writeFile(path.join(homeDir,'.codex','config.toml'),'model = "gpt-5"\n',{mode:0o600});
      daemonRunning=false;
      return {stdout:'unsynced',stderr:''};
    }
    return {stdout:'',stderr:''};
  };

  const client=proxyConnector({
    origin:'https://codex.huynhhao.site',
    stateDir,
    storage:mockStorage(),
    homeDir,
    fetcher,
    exec,
    platform:'darwin',
    arch:'arm64',
    port:18787,
    nodeBinOverride:process.execPath,
  });

  // 1. Tampered connector payload MUST be rejected and never executed!
  await assert.rejects(()=>client.connect({automatic:false}),/SHA-256/);
  assert.equal(execCalls.length,0);

  // 2. Valid SHA-256 connector installs, syncs config.toml, starts daemon in standby passthrough mode, and backs up signing-key-v2!
  serveTampered=false;
  const st1=await client.connect({automatic:true});
  assert.equal(st1.state,'standby');
  assert.equal(st1.daemonHealthy,true);
  assert.equal(st1.configSynced,true);
  assert.equal(st1.deviceCode,deviceCode);

  // 3. Activate service key: rejects dg_ or malformed keys, accepts valid pk_ key -> switches to active X100 + reads 1B server balance!
  await assert.rejects(()=>client.activateKey('dg_'+'a'.repeat(64)),/không hợp lệ/);
  await assert.rejects(()=>client.activateKey('short'),/không hợp lệ/);

  const validKey='pk_'+'f'.repeat(64);
  const st2=await client.activateKey(validKey);
  assert.equal(st2.state,'active');
  assert.equal(st2.linked,true);
  assert.equal(st2.balance,1000000000);
  // Snapshot must NEVER leak raw key or portal session cookie
  assert.ok(!JSON.stringify(st2).includes(validKey));
  assert.ok(!JSON.stringify(st2).includes('secret_cookie_val'));

  // 4. Disconnect turns off autoConnect and restores config.toml; automatic connect stays off until manually re-enabled!
  const stOff=await client.disconnect();
  assert.equal(stOff.state,'disconnected');
  assert.equal(stOff.autoConnect,false);
  const stStillOff=await client.connect({automatic:true});
  assert.equal(stStillOff.state,'disconnected');

  // 5. Simulate complete wipe of ~/.bug-codex (reinstall), then manual connect -> restores exact signing-key-v2 from encrypted vault!
  await fs.rm(path.join(homeDir,'.bug-codex'),{recursive:true,force:true});
  const stReinstalled=await client.connect({automatic:false});
  assert.equal(stReinstalled.daemonHealthy,true);
  const restoredKey=await fs.readFile(path.join(homeDir,'.bug-codex','signing-key-v2'));
  assert.equal(Buffer.compare(restoredKey,p256Der),0);

  // 6. Symlink attack on ~/.bug-codex is rejected
  await fs.rm(path.join(homeDir,'.bug-codex'),{recursive:true,force:true});
  await fs.symlink(os.tmpdir(),path.join(homeDir,'.bug-codex'));
  await assert.rejects(()=>client.connect({automatic:false}),/liên kết tượng trưng/);
});

test('server ledger distinguishes unlimited, finite balance, zero and unavailable data without local estimates',async t=>{
 for(const account of [{quota:null,used:123456,pending:12,available:null},{quota:1000,used:250,pending:50,available:700},{quota:0,used:0,pending:0,available:0},{}]){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'server-ledger-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));const stateDir=path.join(root,'data');await fs.mkdir(stateDir);
  await fs.writeFile(path.join(stateDir,'proxy-vault.enc'),Buffer.from('enc:'+JSON.stringify({portalCookie:'__Host-portal=fixture'})));
  const client=proxyConnector({origin:'https://codex.huynhhao.site',homeDir:root,stateDir,storage:mockStorage(),fetcher:async u=>String(u).endsWith('/api/me')?jsonRes(200,{account,deviceVerified:true}):jsonRes(503,{})});
  const s=await client.inspect();assert.equal(s.unlimited,Object.hasOwn(account,'quota')&&account.quota===null);assert.equal(s.balance,account.available??null);assert.equal(s.used,account.used??null);assert.equal(s.reserved,account.pending??null);
 }
});

test('device status sync defaults to free (0 token) and auto-activates Proxy X100 when granted developer or token pack',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'device-status-sync-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:50}));
 const homeDir=path.join(root,'home');
 const stateDir=path.join(root,'userdata');
 await fs.mkdir(path.join(homeDir,'.codex'),{recursive:true});
 await fs.mkdir(path.join(homeDir,'.bug-codex'),{recursive:true});
 await fs.writeFile(
  path.join(homeDir,'.codex','config.toml'),
  'model_provider = "bug-codex"\nopenai_base_url = "http://127.0.0.1:18788/backend-api/codex"\n',
 );
 await fs.writeFile(path.join(homeDir,'.bug-codex','connector.mjs'),'// stub\n');

 const deviceCode='TB-62EB2C1FF746BFDCB71B4F80';
 let daemonMode='passthrough';
 let daemonLinked=false;
 let remoteStatus={
  ok:true,registered:false,deviceCode,role:'free',state:'active',
  unlimited:false,available:0,quota:0,used:0,deviceToken:null,
 };

 const fetcher=async(urlInput,opts={})=>{
  const u=String(urlInput);
  if(u==='http://127.0.0.1:18788/health'){
   return jsonRes(200,{ok:true,service:'bug-codex',mode:daemonMode,linked:daemonLinked,deviceCode});
  }
  if(u==='http://127.0.0.1:18788/local/identity'){
   return jsonRes(200,{ok:true,hardware:'6'.repeat(64),pub:'04'+'a'.repeat(128),nonce:'b'.repeat(64),signature:'c'.repeat(128),deviceCode});
  }
  if(u.endsWith('/api/device/status') && opts.method==='POST'){
   const headers=remoteStatus.registered?{'set-cookie':'__Host-portal=auto_dev_cookie; HttpOnly; Secure; Path=/'}:{};
   return jsonRes(200,remoteStatus,headers);
  }
  if(u==='http://127.0.0.1:18788/local/sync-session' && opts.method==='POST'){
   const body=JSON.parse(opts.body);
   daemonMode=body.active?'proxy':'passthrough';
   daemonLinked=Boolean(body.active);
   return jsonRes(200,{ok:true,mode:daemonMode});
  }
  if(u.endsWith('/api/me')){
   return jsonRes(200,{role:'member',deviceVerified:true,account:{id:'dev-1',role:remoteStatus.role,state:'active',quota:null,available:null,deviceCode}});
  }
  if(u.endsWith('/api/device/developer-status')){
   return jsonRes(200,{developer:remoteStatus.role==='developer',deviceCode,unlimited:remoteStatus.role==='developer'});
  }
  throw Error('Unexpected URL: '+u);
 };

 const makeClient=()=>proxyConnector({
  origin:'https://codex.huynhhao.site',
  stateDir,
  storage:mockStorage(),
  homeDir,
  fetcher,
  platform:'darwin',
  arch:'arm64',
  port:18788,
  nodeBinOverride:process.execPath,
 });

 // 1. Unlinked device defaults to free role and 0 balance
 const stFree=await makeClient().inspect();
 assert.equal(stFree.state,'standby');
 assert.equal(stFree.accountRole,'free');
 assert.equal(stFree.balance,0);
 assert.equal(stFree.unlimited,false);

 // 2. Admin grants developer role -> next inspect auto-syncs dg_... and upgrades to active developer + unlimited!
 remoteStatus={
  ok:true,registered:true,licenseId:'dev-1',deviceCode,role:'developer',state:'active',
  unlimited:true,available:null,quota:null,used:0,deviceToken:'dg_'+'d'.repeat(64),
 };
 const stDev=await makeClient().inspect();
 assert.equal(stDev.state,'active');
 assert.equal(stDev.mode,'proxy');
 assert.equal(stDev.linked,true);
 // A role in ordinary sync data alone cannot authorize this unpinned fixture.
 assert.equal(stDev.accountRole,'licensed');
 assert.equal(stDev.developerVerified,false);
 assert.equal(stDev.unlimited,false);
 assert.equal(stDev.balance,null);
});

test('Windows deviceCode stays 100% invariant across daemon offline startup and full app uninstall/reinstall cycles',async t=>{
 const winGuid='{D1A2B3C4-E5F6-4789-ABCD-0123456789AB}';
 const expectedHardware=sha256('codex-official:win32:d1a2b3c4-e5f6-4789-abcd-0123456789ab');
 const expectedCode='TB-'+sha256('portal-device-display/v1:'+expectedHardware).slice(0,24).toUpperCase();
 assert.equal(deriveDeviceCodeFromUuid('win32',winGuid),expectedCode);

 const seenCodes=[];
 for(let cycle=0;cycle<3;cycle++){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),`win-reinstall-${cycle}-`));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const client=proxyConnector({
   origin:'https://codex.huynhhao.site',
   stateDir:path.join(root,'appdata'),
   storage:mockStorage(),
   homeDir:path.join(root,'userprofile'),
   fetcher:async()=>{throw Error('ECONNREFUSED');},
   platform:'win32',
   arch:'x64',
   port:18789,
   readMachineUuid:async()=>winGuid,
  });
  const snap=await client.inspect();
  assert.equal(snap.daemonHealthy,false);
  assert.equal(snap.deviceCode,expectedCode);
  seenCodes.push(snap.deviceCode);
 }
 assert.deepEqual(seenCodes,[expectedCode,expectedCode,expectedCode]);
});

test('journalSession gracefully clears stale 401/403 portalCookie and returns null instead of crashing localLogs',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'stale-cookie-test-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const stateDir=path.join(root,'userdata');
 await fs.mkdir(stateDir,{recursive:true});
 await fs.writeFile(path.join(stateDir,'proxy-vault.enc'),Buffer.from('enc:'+JSON.stringify({portalCookie:'__Host-portal=stale_suspended_cookie'})));
 const client=proxyConnector({
  origin:'https://codex.huynhhao.site',
  stateDir,
  homeDir:path.join(root,'home'),
  storage:mockStorage(),
  fetcher:async u=>String(u).endsWith('/api/me')?jsonRes(403,{error:'Tài khoản này đang tạm khóa.'}):jsonRes(503,{}),
 });
 const session=await client.journalSession();
 assert.equal(session,null);
 const savedRaw=(await fs.readFile(path.join(stateDir,'proxy-vault.enc'),'utf8')).slice(4);
 assert.equal(JSON.parse(savedRaw).portalCookie,null);
});

test('inspect and journalSession use unified deviceWallet multi-pack balance and auto-recover portalCookie on reinstall/rollover',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'unified-wallet-test-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:50}));
 const stateDir=path.join(root,'userdata');
 await fs.mkdir(stateDir,{recursive:true});
 const deviceCode='TB-A616D34C21A7DFB1E651C077';
 let previewUrl='';
 const client=proxyConnector({
  origin:'https://codex.huynhhao.site',
  stateDir,
  homeDir:path.join(root,'home'),
  storage:mockStorage(),
  port:18799,
  fetcher:async(u,opts={})=>{
   const url=String(u);
   if(url.endsWith('/health'))return jsonRes(200,{ok:true,service:'bug-codex',mode:'proxy',linked:true,deviceCode});
   if(url.endsWith('/local/identity'))return jsonRes(200,{ok:true,deviceCode,hardware:'a'.repeat(64),pub:'04'+'b'.repeat(128),nonce:'c'.repeat(64),signature:'d'.repeat(128)});
   if(url.endsWith('/local/sync-session'))return jsonRes(200,{ok:true});
   if(url.endsWith('/api/device/status')){
    return new Response(JSON.stringify({
     ok:true,registered:true,licenseId:'credit-order-861369480',deviceCode,role:'licensed',state:'active',
     unlimited:false,available:5633910727,quota:6000000000,used:366089273,deviceUsed:368795793,deviceSince:1796559798,
     deviceToken:'dg_'+'e'.repeat(64),
    }),{status:200,headers:{'content-type':'application/json','set-cookie':'__Host-portal=fresh_device_cookie; Path=/; Secure; HttpOnly'}});
   }
   if(url.endsWith('/api/me')){
    assert.equal(opts.headers?.Cookie,'__Host-portal=fresh_device_cookie');
    return jsonRes(200,{
     role:'member',deviceVerified:true,
     account:{id:'credit-order-861369480',role:'licensed',state:'active',deviceCode,available:971340846,quota:1000000000,used:28659154},
     deviceWallet:{deviceCode,role:'licensed',state:'active',unlimited:false,available:5633910727,quota:6000000000,used:366089273,deviceUsed:368795793,deviceSince:1796559798},
     sources:[{id:'share-activepack1'}],
    });
   }
   if(url.includes('/api/journal/response?')){
    previewUrl=url;
    return jsonRes(200,{status:'available',content:'ok'});
   }
   return jsonRes(404,{});
  },
 });

 // Even with an initially empty vault (right after reinstall), journalSession auto-syncs device status & fetches unified scope!
 const session=await client.journalSession();
 assert.ok(session);
 assert.equal(session.scope,JSON.stringify([deviceCode,'share']));
 await session.response('0966f998342e357f5d61567f','share-olderpack2');
 assert.match(previewUrl,/source=share-olderpack2/);

 const snap=await client.inspect();
 assert.equal(snap.accountRole,'licensed');
 assert.equal(snap.balance,5633910727);
 assert.equal(snap.deviceUsed,368795793);
});
