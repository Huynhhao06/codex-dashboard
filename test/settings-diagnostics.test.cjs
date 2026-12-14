'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const fsSync=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {
  ERROR_CATALOG,
  runDiagnosticAndAutoFix,
  runRepairAction,
  readAdminAlgorithmConfig,
  writeAdminAlgorithmConfig,
}=require('../diagnostics-repair.cjs');

function jsonRes(status,obj){
  const raw=JSON.stringify(obj);
  return {
    ok:status>=200 && status<300,
    status,
    headers:{get:()=>null},
    json:async()=>JSON.parse(raw),
    arrayBuffer:async()=>Buffer.from(raw,'utf8'),
  };
}

test('ERROR_CATALOG covers all 5 groups with non-dev Vietnamese guidance and zero secret leakage',()=>{
  assert.ok(ERROR_CATALOG.length>=18);
  const groups=new Set(ERROR_CATALOG.map(e=>e.group));
  assert.deepEqual([...groups].sort(),['billing','config','connection','model','system']);
  const codes=new Set();
  for(const item of ERROR_CATALOG){
    assert.match(item.code,/^ERR-[A-Z0-9-]+$/);
    assert.equal(codes.has(item.code),false,`Duplicate error code: ${item.code}`);
    codes.add(item.code);
    assert.ok(item.title.length>5);
    assert.ok(item.symptom.length>5);
    assert.ok(item.cause.length>5);
    assert.ok(item.fixSummary.length>5);
    // Must never leak internal server padding/RST mechanics in customer-facing catalog
    const combined=[item.title,item.symptom,item.cause,item.fixSummary].join(' ');
    assert.ok(!/INTERNAL_PROPRIETARY_SECRET/i.test(combined),`Catalog item ${item.code} leaked internal mechanics`);
  }
});

test('runDiagnosticAndAutoFix detects and auto-heals http:// chatgpt_base_url, project .codex overrides, port 8787 outage, stale models_cache, and update temp files',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'diag-autofix-test-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const homeDir=path.join(root,'home');
  const userDataDir=path.join(root,'userdata');
  const codexDir=path.join(homeDir,'.codex');
  const projectDir=path.join(root,'my-project');
  await fs.mkdir(path.join(codexDir,'sessions','2026','12','14'),{recursive:true});
  await fs.mkdir(path.join(projectDir,'.codex'),{recursive:true});
  await fs.mkdir(path.join(userDataDir,'updates'),{recursive:true});

  // 1. Broken huynhhao.site chatgpt_base_url + stale NODE_REPL_TRUSTED_SERVICES browser plugin path in ~/.codex/config.toml
  const freshBrowserService=path.join(codexDir,'plugins','cache','openai-bundled','browser','26.1209.41427','scripts','browser-service.mjs');
  await fs.mkdir(path.dirname(freshBrowserService),{recursive:true});
  await fs.writeFile(freshBrowserService,'// browser-service',{mode:0o644});
  const staleBrowserService=path.join(codexDir,'plugins','cache','openai-bundled','browser','26.1201.41126','scripts','browser-service.mjs');
  const staleTrustedJson=JSON.stringify({browser:staleBrowserService,sky:'@oai/sky/service'});
  await fs.writeFile(
    path.join(codexDir,'config.toml'),
    `model_provider = "huynhhao-server"\nopenai_base_url = "http://127.0.0.1:18901/backend-api/codex"\nchatgpt_base_url = "https://huynhhao.site/backend-api/"\nmodel = "gpt-6.2-astra"\n\n[mcp_servers.node_repl.env]\nBROWSER_USE_CODEX_APP_VERSION = "26.1201.41126"\nNODE_REPL_TRUSTED_SERVICES = ${staleTrustedJson.includes("'")?JSON.stringify(staleTrustedJson):`'${staleTrustedJson}'`}\n`,
    {mode:0o600},
  );
  // 2. Project-level conflicting .codex/config.toml override referenced by recent rollout session
  await fs.writeFile(
    path.join(projectDir,'.codex','config.toml'),
    'model_provider = "openai"\nopenai_base_url = "https://api.openai.com/v1"\nproject_doc_max_bytes = 32768\n',
    {mode:0o600},
  );
  await fs.writeFile(
    path.join(codexDir,'sessions','2026','12','14','rollout-1.jsonl'),
    JSON.stringify({type:'session_meta',payload:{cwd:projectDir}})+'\n'+
    JSON.stringify({type:'error',message:'unexpected status 502 Bad Gateway: Upstream request failed'})+'\n',
    {mode:0o600},
  );
  // 3. Valid auth.json + stale models_cache.json missing gpt-6.3-astra
  await fs.writeFile(path.join(codexDir,'auth.json'),JSON.stringify({tokens:{access_token:'tok_valid'}}),{mode:0o600});
  await fs.writeFile(path.join(codexDir,'models_cache.json'),JSON.stringify({models:[{slug:'gpt-5'}]}),{mode:0o644});
  // 4. Stuck partial update file
  await fs.writeFile(path.join(userDataDir,'updates','download-0.4.1.part'),'partial',{mode:0o600});

  let daemonUp=false;
  let maState={mode:'custom',enabled:true,maxThreads:64,cpuCores:8,ramGb:8,recommended:8};
  const fakeProxy={
    async inspect(){
      return {
        state:daemonUp?'active':'degraded',
        autoConnect:true,
        proxyTarget:daemonUp?'server':'off',
        preferredTarget:'server',
        localProxyAvailable:false,
        standaloneLocalProxy:false,
        daemonHealthy:daemonUp,
        configSynced:daemonUp,
        deviceCode:'TB-'+'A'.repeat(24),
        balance:1000000000,
        unlimited:false,
        multiAgent:maState,
      };
    },
    async setProxyTarget(target){
      assert.equal(target,'server');
      daemonUp=true;
      return this.inspect();
    },
    async disconnect(){
      daemonUp=false;
      return this.inspect();
    },
    async getMultiAgentSettings(){return maState;},
    async setMultiAgentSettings(cfg){
      if(cfg.mode==='auto')maState={...maState,mode:'auto',maxThreads:8};
      return maState;
    },
    async resetLocalSettings(){
      daemonUp=false;
      maState={...maState,mode:'auto',maxThreads:8};
      return this.inspect();
    },
  };

  let uploadedPayload=null;
  const fetcher=async(urlInput,opts={})=>{
    const u=String(urlInput);
    if(u==='http://127.0.0.1:18901/health' || u==='http://[::1]:18901/health'){
      return daemonUp?jsonRes(200,{ok:true,service:'huynhhao-server'}):jsonRes(502,{});
    }
    if(u.startsWith('http://127.0.0.1:18901/backend-api/codex/models')){
      return jsonRes(200,{models:[{slug:'gpt-6.2-astra'},{slug:'gpt-6.3-astra'}]});
    }
    if(u==='https://huynhhao.site/health'){
      return jsonRes(200,{ok:true});
    }
    if(u==='https://huynhhao.site/api/device/diagnostic' && opts.method==='POST'){
      uploadedPayload=JSON.parse(opts.body);
      return jsonRes(200,{ok:true,reportCode:'CD-99AA11'});
    }
    return jsonRes(404,{});
  };

  const report=await runDiagnosticAndAutoFix({
    proxy:fakeProxy,
    origin:'https://huynhhao.site',
    port:18901,
    homeDir,
    userDataDir,
    fetcher,
    autoFix:true,
    uploadReport:true,
  });

  assert.equal(report.uploaded,true);
  assert.equal(report.reportCode,'CD-99AA11');
  assert.ok(uploadedPayload && !JSON.stringify(uploadedPayload).includes('tok_valid'),'Diagnostic upload must never leak auth tokens');
  assert.ok(report.fixedCount>=4,`Expected >=4 auto-fixes, got ${report.fixedCount}`);

  // Verify chatgpt_base_url was healed to https://chatgpt.com/backend-api/ and stale @Browser plugin path was healed to 26.1209.41427
  const healedCfg=await fs.readFile(path.join(codexDir,'config.toml'),'utf8');
  assert.match(healedCfg,/chatgpt_base_url = "https:\/\/chatgpt\.com\/backend-api\/"/);
  assert.match(healedCfg,/BROWSER_USE_CODEX_APP_VERSION = "26\.1209\.41427"/);
  assert.ok(healedCfg.includes('26.1209.41427') && !healedCfg.includes('26.1201.41126'));

  // Verify project override was cleaned while preserving non-conflicting project settings + backup
  const healedProj=await fs.readFile(path.join(projectDir,'.codex','config.toml'),'utf8');
  assert.ok(!healedProj.includes('model_provider'));
  assert.ok(healedProj.includes('project_doc_max_bytes = 32768'));
  assert.equal(fsSync.existsSync(path.join(projectDir,'.codex','config.toml.huynhhao-fix.bak')),true);

  // Verify models_cache.json now includes gpt-6.3-astra
  const healedModels=JSON.parse(await fs.readFile(path.join(codexDir,'models_cache.json'),'utf8'));
  assert.ok(healedModels.models.some(m=>m.slug==='gpt-6.3-astra'));

  // Verify stuck .part update file was removed
  assert.equal(fsSync.existsSync(path.join(userDataDir,'updates','download-0.4.1.part')),false);

  // Verify factory_reset resets UI & update hooks and disconnects cleanly
  let uiResetCalled=false,updResetCalled=false;
  const resetOut=await runRepairAction('factory_reset',{
    proxy:fakeProxy,
    origin:'https://huynhhao.site',
    port:18901,
    homeDir,
    userDataDir,
    fetcher,
    resetUiPreferences:async()=>{uiResetCalled=true;},
    resetUpdateChannel:async()=>{updResetCalled=true;},
  });
  assert.equal(resetOut.ok,true);
  assert.equal(uiResetCalled,true);
  assert.equal(updResetCalled,true);
  assert.equal(daemonUp,false);
});

test('Public build disables standalone algorithm file access while UI/IPC enforces sensitive prompt & admin-only gate',async()=>{
  await assert.rejects(()=>readAdminAlgorithmConfig(),/không khả dụng trên bản công khai/);
  await assert.rejects(()=>writeAdminAlgorithmConfig({}),/không khả dụng trên bản công khai/);

  // Verify HTML + Main IPC invariants:
  const appRoot=path.resolve(__dirname,'..');
  const html=fsSync.readFileSync(path.join(appRoot,'ui','index.html'),'utf8');
  const mainCjs=fsSync.readFileSync(path.join(appRoot,'main.cjs'),'utf8');
  assert.ok(html.includes('Bạn đồng tính chứ ?'),'Sensitive confirmation must display "Bạn đồng tính chứ ?"');
  assert.ok(html.includes('Tôi đồng tính'),'Sensitive confirmation button must display "Tôi đồng tính"');
  assert.ok(html.includes('id="admin-algo-section"') && /id="admin-algo-section"[^>]*\bhidden\b/.test(html),'Admin algorithm section must default to hidden in DOM');
  assert.ok(/id="topbar-proxy-switch"[^>]*\bhidden\b/.test(html),'Topbar proxy switch must default to hidden until verified Admin');
  assert.ok(mainCjs.includes('Chỉ quản trị viên mới được phép chỉnh thuật toán.'),'Main process IPC must reject non-admin algorithm calls');
});
