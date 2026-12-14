'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {createHash}=require('node:crypto');
const {proxyConnector,isConfigRoutedToLocalProxy,isValidChatgptBase}=require('../proxy-connector.cjs');

const origin='https://huynhhao.site';
const route='model_provider = "huynhhao-server"\nopenai_base_url = "http://127.0.0.1:8787/backend-api/codex"\n';
const direct='model = "gpt-6.3-astra"\n';
const connector='// mocked connector';
const storage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};

async function fixture(t,options={}){
  const homeDir=await fs.mkdtemp(path.join(os.tmpdir(),'Hồ sơ thử nghiệm '.normalize('NFD')));
  const stateDir=path.join(homeDir,'Dữ liệu');
  const cfg=path.join(homeDir,'.codex','config.toml');
  t.after(()=>fs.rm(homeDir,{recursive:true,force:true}));
  await fs.mkdir(path.dirname(cfg));
  await fs.writeFile(cfg,direct);
  const state={running:false,calls:[],online:true,cfg,homeDir,stateDir};
  const create=()=>proxyConnector({
    platform:'win32',arch:'x64',nodeBinOverride:process.execPath,homeDir,stateDir,origin,storage,
    readMachineUuid:async()=>null,
    fetcher:async url=>{
      const endpoint=new URL(url).pathname;
      if(endpoint==='/health')return Response.json({ok:state.running,service:'huynhhao-server',mode:'proxy'});
      if(endpoint==='/local/identity')return Response.json({ok:true,hardware:'a',pub:'b',nonce:'c',signature:'d'});
      if(endpoint==='/api/device/status' && state.online)return Response.json({ok:true,available:123});
      if(endpoint==='/api/download/bootstrap')return Response.json({ok:true,connectorSha256:createHash('sha256').update(connector).digest('hex')});
      if(endpoint==='/downloads/connector.mjs')return new Response(connector);
      return Response.json({},{status:503});
    },
    exec:async(bin,args,opts)=>{
      assert.equal(opts.windowsHide,true);
      if(args.includes('--version'))return {stdout:'v22.13.1\n'};
      state.calls.push({args,env:opts.env});
      if(args.includes('--sync')){
        if(state.beforeSync)await state.beforeSync();
        await fs.writeFile(cfg+'.huynhhao-server.bak',direct);
        await fs.writeFile(cfg,route+direct);
        if(state.failSync)throw Error('setup failed');
        state.running=true;
      }else if(args.includes('--unsync')){
        assert.equal(await fs.readFile(cfg,'utf8'),direct);
        state.running=false;
      }
    },
    ...options,
  });
  return Object.assign(state,{create,client:create()});
}

test('validate HTTPS workspace URL even when local routing itself looks correct',async t=>{
  assert.equal(isValidChatgptBase(route),true);
  assert.equal(isConfigRoutedToLocalProxy('\uFEFF'+route.replace('127.0.0.1','[::1]'),8787),true);
  assert.equal(isConfigRoutedToLocalProxy('[profiles.other]\n'+route,8787),false);
  assert.equal(isConfigRoutedToLocalProxy(route+'chatgpt_base_url = "https://chatgpt.com/backend-api/" # ok\n',8787),true);
  for(const value of ['http://127.0.0.1:8787','https://huynhhao.site/backend-api/','https://codex.huynhhao.site/backend-api/','https://user:password@example.org','https:///no','https://@example.org','https://','not a URL']){
    assert.equal(isConfigRoutedToLocalProxy(route+'chatgpt_base_url = "'+value+'"\n',8787),false,value);
  }
  const {client,calls}=await fixture(t,{origin:'https://user:pw@example.org'});
  await assert.rejects(client.connect(),/không hợp lệ/);
  assert.equal(calls.length,0);
});

test('quit waits for sync, restores before --unsync and preserves auto-connect across relaunch',async t=>{
  const f=await fixture(t);
  const inSync=Promise.withResolvers(),release=Promise.withResolvers();
  f.beforeSync=()=>{inSync.resolve();return release.promise;};
  const connecting=f.client.connect();
  await inSync.promise;
  const stop=f.client.shutdown();
  await assert.rejects(f.client.resume(),/thoát/);
  release.resolve();
  await Promise.all([connecting,stop,f.client.shutdown()]);
  assert.equal(f.running,false);
  assert.equal(f.calls.length,2);
  assert.equal((await f.create().resume()).state,'active');
});

test('unsafe profile prevents shutdown without stopping the listener',async t=>{
  const f=await fixture(t);
  await f.client.connect();
  await fs.rename(f.cfg,f.cfg+'.keep');
  await fs.symlink(f.cfg+'.keep',f.cfg);
  await assert.rejects(f.client.shutdown());
  assert.equal(f.running,true);
  assert.equal(f.calls.length,1);
  await fs.unlink(f.cfg);
  await fs.rename(f.cfg+'.keep',f.cfg);
  f.client.cancelShutdown();
  await f.client.shutdown();
  assert.equal(f.running,false);
});

test('a forced refresh distinguishes an offline cached wallet balance from a fresh one',async t=>{
  const f=await fixture(t);
  await f.client.connect();
  const fresh=await f.client.inspect({force:true});
  assert.equal(fresh.balanceFresh,true);
  f.online=false;
  const stale=await f.client.inspect({force:true});
  assert.equal(stale.balanceFresh,false);
  assert.equal(stale.balance,123);
});

test('user stop remains off with unavailable encryption, including after resume',async t=>{
  const f=await fixture(t,{storage:{isEncryptionAvailable:()=>false}});
  await f.client.connect();
  await f.client.disconnect();
  assert.equal((await f.create().resume()).autoConnect,false);
  assert.equal(f.running,false);
});

test('Windows busy-file retry, originating endpoint and agent limits reach the connector',async t=>{
  const f=await fixture(t);
  const rename=fs.rename;
  let busy=0;
  t.mock.method(fs,'rename',async(src,dst)=>{
    if(dst.endsWith('agent-settings.json') && busy++===0)throw Object.assign(Error('busy'),{code:'EBUSY'});
    return rename(src,dst);
  });
  await f.client.setMultiAgentSettings({mode:'custom',maxThreads:13});
  assert.equal(busy,2);
  await f.client.connect();
  assert.equal(f.calls[0].env.BCX_MULTI_AGENT_MAX_THREADS,'13');
  assert.equal(f.calls[0].env.BUG_CODEX_ORIGIN,origin);
  assert.equal(f.calls[0].env.BCX_DISABLE_MULTI_AGENT,undefined);
  await f.client.setMultiAgentSettings({mode:'off'});
  assert.equal(f.calls[1].env.BCX_DISABLE_MULTI_AGENT,'1');
  assert.equal(f.calls[1].env.BCX_MULTI_AGENT_MAX_THREADS,undefined);
});
test('Linux selects Node 22 without a download and rolls back routing after a failed sync',async t=>{
  const f=await fixture(t,{platform:'linux',nodeBinOverride:null});
  f.failSync=true;
  await assert.rejects(f.client.connect(),/setup failed/);
  assert.equal(await fs.readFile(f.cfg,'utf8'),direct);
  f.failSync=false;
  await f.client.connect();
  await f.client.shutdown();
  assert.equal(f.running,false);
});

test('a pinned hardware code without a fresh portal signature grants no admin access',async t=>{
  const developerDeviceCode='TB-62EB2C1FF746BFDCB71B4F80';
  let challenges=0;
  const f=await fixture(t,{fetcher:async url=>{
    const endpoint=new URL(url).pathname;
    if(endpoint==='/health')return Response.json({ok:true,service:'huynhhao-server',mode:'proxy',deviceCode:developerDeviceCode});
    if(endpoint==='/local/identity')challenges++;
    return new Response('unavailable',{status:503});
  }});
  const snapshot=await f.client.inspect({force:true});
  assert.ok(challenges>=1,'the pinned code requests a fresh proof');
  assert.equal(snapshot.developerVerified,false);
  assert.equal(snapshot.unlimited,false);
});

test('only a matching fresh portal response authorizes a verified developer',async()=>{
  const {readDeveloperDisplay}=require('../proxy-connector.cjs');
  const hardware='b'.repeat(64);
  const deviceCode='TB-'+createHash('sha256').update('portal-device-display/v1:'+hardware).digest('hex').slice(0,24).toUpperCase();
  const proof={ok:true,hardware,deviceCode,pub:'04'+'1'.repeat(128),nonce:'a'.repeat(64),signature:'c'.repeat(128)};
  const status={deviceCode,developer:true,unlimited:true};
  const check=()=>readDeveloperDisplay(origin,18888,deviceCode,async(url,options)=>{
    const u=new URL(url);
    if(u.pathname==='/local/identity')return Response.json(proof);
    assert.equal(u.origin,origin);
    assert.equal(options.method,'POST');
    assert.equal(options.redirect,'error');
    return Response.json(status);
  });
  assert.equal(await check(),true);
  status.developer=false;
  assert.equal(await check(),false);
  status.developer=true;
  status.deviceCode='TB-'+'0'.repeat(24);
  assert.equal(await check(),false);
});
