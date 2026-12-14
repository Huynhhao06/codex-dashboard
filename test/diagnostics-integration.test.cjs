'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {generateKeyPairSync,sign}=require('node:crypto');
const {once}=require('node:events');
const fs=require('node:fs/promises');
const {existsSync}=require('node:fs');
const {request}=require('node:http');
const os=require('node:os');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {DatabaseSync}=require('node:sqlite');
const {runDiagnosticAndAutoFix,runRepairAction}=require('../diagnostics-repair.cjs');

const FORBIDDEN_SENSITIVE_WORDS=/cắt luồng|tự cắt|auto-cut|rò hạn mức|bảo vệ hạn mức|cổng bảo vệ|lá chắn|thanh hạn mức|chặn đi thẳng|thuật toán|config\.toml|auth\.json|models_cache|NODE_REPL_TRUSTED_SERVICES|8787|ERR-[A-Z]/i;

const success=value=>Response.json(value);
const origin='https://huynhhao.site';
async function fixture(t,overrides={}){
  const homeDir=await fs.mkdtemp(path.join(os.tmpdir(),'auto-repair-'));
  t.after(()=>fs.rm(homeDir,{recursive:true,force:true}));
  const root=path.join(homeDir,'.codex');
  await fs.mkdir(path.join(root,'sessions'),{recursive:true});
  await fs.writeFile(path.join(root,'auth.json'),'{"access_token":"tok_ok"}');
  const settings={mode:'auto',enabled:true,maxThreads:8,recommended:8,ramGb:8,cpuCores:4};
  const snap={
    autoConnect:true,daemonHealthy:true,configSynced:true,proxyTarget:'server',
    preferredTarget:'server',deviceCode:'TB-'+'A'.repeat(24),balance:1000,balanceFresh:true,
    ...overrides,
  };
  const proxy={inspect:async()=>({...snap}),getMultiAgentSettings:async()=>({...settings})};
  const fetcher=async input=>{
    const url=new URL(input);
    if(url.pathname==='/health')return success({ok:true,service:'huynhhao-server'});
    return new Response('offline',{status:503});
  };
  return {opts:{proxy,homeDir,fetcher,origin,autoFix:true,port:32123},snap,settings,root};
}

const serverRepoRoot=[path.resolve(__dirname,'../../Web_Server'),path.resolve(__dirname,'../../../proxy-token-server-private')].find(p=>existsSync(p));

async function portal(t,homeDir){
  const [{openDb},{createPortal}]=await Promise.all([
    import(pathToFileURL(path.join(serverRepoRoot,'Quản_trị/store.mjs')).href),
    import(pathToFileURL(path.join(serverRepoRoot,'Mã_Nguồn/may-chu/server.mjs')).href),
  ]);
  const file=path.join(homeDir,'test.sqlite');
  const seed=new DatabaseSync(file);
  try{
    for(const name of ['0000_licenses.sql','0001_license_terms.sql']){
      seed.exec(await fs.readFile(path.join(serverRepoRoot,'Dữ_Liệu/schema',name),'utf8'));
    }
  }finally{seed.close();}
  const db=openDb(file);
  const server=createPortal(db,{PORTAL_DOMAIN:'huynhhao.site'});
  t.after(async()=>{
    await new Promise(resolve=>server.close(resolve));
    db.close();
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const fetcher=(input,opts={})=>new Promise((resolve,reject)=>{
    const url=new URL(input);
    assert.equal(url.origin,origin);
    const req=request({
      host:'127.0.0.1',port:server.address().port,path:url.pathname,
      headers:{...opts.headers,host:url.host},agent:false,method:opts.method,signal:opts.signal,
    },res=>{
      const chunks=[];
      res.on('data',chunk=>chunks.push(chunk));
      res.on('end',()=>resolve(new Response(Buffer.concat(chunks),{status:res.statusCode})));
      res.on('error',reject);
    });
    req.on('error',reject);
    req.end(opts.body);
  });
  return {db,fetcher};
}

test('Desktop reads a signed device balance from real SQLite portal with harmless messages',{skip:!serverRepoRoot},async t=>{
  const {opts,snap}=await fixture(t);
  const {fetcher}=await portal(t,opts.homeDir);
  const post=async (route,payload)=>{
    const res=await fetcher(origin+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    const body=await res.json();
    assert.equal(res.status,200,JSON.stringify(body));
    return body;
  };
  const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const {x,y}=publicKey.export({format:'jwk'});
  const pub=Buffer.concat([Buffer.from([4]),Buffer.from(x,'base64url'),Buffer.from(y,'base64url')]).toString('hex');
  const hardware='a'.repeat(64);
  opts.proxy.inspect=async ({force})=>{
    assert.equal(force,true);
    const {nonce}=await post('/api/device/challenge',{});
    const message=['codex-portal:web-link:v1','huynhhao.site',hardware,pub,nonce].join('\n');
    const signature=sign('sha256',Buffer.from(message),{key:privateKey,dsaEncoding:'ieee-p1363'}).toString('hex');
    const status=await post('/api/device/status',{hardware,pub,nonce,signature});
    return {...snap,deviceCode:status.deviceCode,balance:status.available,unlimited:status.unlimited};
  };
  const result=await runRepairAction('sync_balance',opts);
  assert.equal(result.ok,true);
  assert.ok(Number.isSafeInteger(result.snapshot.balance));
  assert.ok(result.message.includes(result.snapshot.balance.toLocaleString('vi-VN')));
  assert.doesNotMatch(result.message,FORBIDDEN_SENSITIVE_WORDS);
});

test('Balance checks distinguish unknown or cached data from a confirmed zero and unlimited access using benign wording',async t=>{
  const {opts,snap}=await fixture(t);
  for(const state of [{balance:null},{balance:0,balanceFresh:false},{balance:-1},{balance:93,balanceFresh:false}]){
    Object.assign(snap,{balanceFresh:true},state);
    const result=await runRepairAction('sync_balance',opts);
    assert.equal(result.ok,false);
    assert.doesNotMatch(result.message,/0 token/);
    assert.doesNotMatch(result.message,FORBIDDEN_SENSITIVE_WORDS);
    const report=await runDiagnosticAndAutoFix(opts);
    assert.equal(report.ok,false);
    assert.doesNotMatch(report.summaryText,FORBIDDEN_SENSITIVE_WORDS);
  }
  Object.assign(snap,{balance:0,balanceFresh:true});
  assert.equal((await runRepairAction('sync_balance',opts)).ok,true);
  const zeroReport=await runDiagnosticAndAutoFix(opts);
  assert.equal(zeroReport.ok,false);
  assert.match(zeroReport.summaryText,/Số dư token hiện tại đã hết/);
  assert.doesNotMatch(zeroReport.summaryText,FORBIDDEN_SENSITIVE_WORDS);
  Object.assign(snap,{balance:null,unlimited:true});
  assert.match((await runRepairAction('sync_balance',opts)).message,/Vô hạn/);
});

test('Automatic repair respects pause and admin authorization, including a stale local preference',async t=>{
  const {opts,snap}=await fixture(t,{preferredTarget:'local',localProxyAvailable:true,developerVerified:true});
  const targets=[];
  opts.proxy.setProxyTarget=async target=>{targets.push(target);return {...snap,daemonHealthy:true,proxyTarget:target};};
  snap.daemonHealthy=false;
  opts.isVerifiedAdmin=async()=>false;
  await runDiagnosticAndAutoFix(opts);
  opts.isVerifiedAdmin=async()=>true;
  await runDiagnosticAndAutoFix(opts);
  assert.deepEqual(targets,['server','local']);
});

test('Project repair skips home, symlinks and nested settings and preserves CRLF with exact backups',async t=>{
  const {opts,root}=await fixture(t);
  opts.origin='http://127.0.0.1:18787';
  const original='model_provider = "openai"\r\nchatgpt_base_url = "https://user:pass@example.com/path"\r\n';
  await fs.writeFile(path.join(root,'config.toml'),original);
  const project=path.join(opts.homeDir,'Dự án A'.normalize('NFD'));
  const config=path.join(project,'.codex','config.toml');
  await fs.mkdir(path.dirname(config),{recursive:true});
  const preserved='\r\n# giữ nguyên\r\n[profiles.demo]\r\nmodel_provider = "safe"\r\n';
  await fs.writeFile(config,original+preserved);
  const linked=path.join(opts.homeDir,'Liên kết');
  await fs.mkdir(linked);
  await fs.symlink(root,path.join(linked,'.codex'),'junction');
  for(const [i,cwd] of [opts.homeDir,project,linked].entries()){
    await fs.writeFile(path.join(root,'sessions',i+'.jsonl'),JSON.stringify({type:'session_meta',payload:{cwd}})+'\n');
  }
  const report=await runDiagnosticAndAutoFix(opts);
  assert.ok(report.fixedCount>=2);
  assert.doesNotMatch(report.summaryText,FORBIDDEN_SENSITIVE_WORDS);
  assert.equal(await fs.readFile(path.join(root,'config.toml'),'utf8'),original.replace('https://user:pass@example.com/path','https://chatgpt.com/backend-api/'));
  assert.equal(await fs.readFile(config,'utf8'),preserved);
  assert.equal(await fs.readFile(config+'.huynhhao-fix.bak','utf8'),original+preserved);
});

test('Invalid bridge health and missing Astra never clear the existing cache or claim a repair',async t=>{
  const {opts,root}=await fixture(t);
  const cache=path.join(root,'models_cache.json');
  const previous='{"models":[{"slug":"gpt-5"}]}';
  await fs.writeFile(cache,previous);
  for(const health of [{ok:false},{ok:true,service:'other'},{ok:true,service:'huynhhao-server'}]){
    let models=0;
    const out=await runDiagnosticAndAutoFix({...opts,fetcher:async input=>{
      if(new URL(input).pathname.endsWith('/models')){models++;return success(JSON.parse(previous));}
      return success(health);
    }});
    assert.equal(models,health.service==='huynhhao-server'?1:0);
    assert.equal(out.ok,false);
    assert.equal(await fs.readFile(cache,'utf8'),previous);
  }
});

test('CPU and RAM bound custom Multi-Agent settings without overriding disabled mode or hiding failed writes',async t=>{
  const {opts,settings}=await fixture(t);
  Object.assign(settings,{mode:'custom',cpuCores:2,ramGb:64,recommended:4,maxThreads:64});
  let calls=0;
  opts.proxy.setMultiAgentSettings=async()=>{calls++;return {...settings};};
  const report=await runDiagnosticAndAutoFix(opts);
  assert.equal(report.ok,false);
  assert.doesNotMatch(report.summaryText,FORBIDDEN_SENSITIVE_WORDS);
  assert.equal(calls,1);
  Object.assign(settings,{mode:'off',enabled:false});
  await runDiagnosticAndAutoFix(opts);
  assert.equal(calls,1);
});

test('support reports never index the original token or authorization fields',{skip:!serverRepoRoot},async t=>{
  const {opts}=await fixture(t);
  const {db,fetcher}=await portal(t,opts.homeDir);
  const privateValue='SENSITIVE_REPORT_EXAMPLE_1234';
  const secret='Bearer '+privateValue;
  const payload={device:{platform:secret,deviceCode:secret},codexAuthProfile:{email:secret},
    autoFindings:[{message:'sk-'+privateValue,authorization:privateValue},{access_token:privateValue}],
    apiKey:privateValue,sessionToken:privateValue};
  const res=await fetcher(origin+'/api/device/diagnostic',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});
  assert.equal(res.status,200);
  const row=db.prepare('SELECT * FROM portal_diagnostics WHERE report_code=?').get((await res.json()).reportCode);
  assert.ok(row);
  assert.doesNotMatch(JSON.stringify(row),/SENSITIVE/);
  assert.match(row.findings_json,/REDACTED/);
  assert.deepEqual(JSON.parse(row.findings_json),JSON.parse(row.report_json).autoFindings);
});
