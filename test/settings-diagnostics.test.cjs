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

const FORBIDDEN_SENSITIVE_WORDS=/cắt luồng|tự cắt|auto-cut|khóa luồng|khoá luồng|rò hạn mức|tụt hạn mức|bảo vệ hạn mức|cổng bảo vệ|lá chắn|thanh hạn mức|chặn đi thẳng|chặn kết nối đi thẳng|thuật toán/i;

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

test('ERROR_CATALOG library stays intact with 19 codes and 100% harmless non-sensitive wording while UI displays only 1 scan-and-fix button',()=>{
  assert.equal(ERROR_CATALOG.length,19);
  const groups=new Set(ERROR_CATALOG.map(e=>e.group));
  assert.deepEqual([...groups].sort(),['billing','config','connection','model','system']);
  const codes=new Set();
  for(const item of ERROR_CATALOG){
    assert.match(item.code,/^ERR-[A-Z0-9-]+$/);
    assert.equal(codes.has(item.code),false,`Duplicate error code: ${item.code}`);
    codes.add(item.code);
    const combined=[item.title,item.symptom,item.cause,item.fixSummary].join(' ');
    assert.doesNotMatch(combined,FORBIDDEN_SENSITIVE_WORDS,`Catalog item ${item.code} used sensitive wording: ${combined}`);
  }

  const appRoot=path.resolve(__dirname,'..');
  const html=fsSync.readFileSync(path.join(appRoot,'ui','index.html'),'utf8');
  for(const cutUi of ['data-settings-tab="errors"','error-catalog-section','run-check-only','send-diag-report','diag-check-list','repair-list','Tra cứu mã lỗi']){
    assert.equal(html.includes(cutUi),false,`Visible UI must cut ${cutUi}`);
  }
  assert.match(html,/id="run-auto-diagnose"[^>]*>Quét và gỡ lỗi<\/button>/);
  assert.doesNotMatch(html,FORBIDDEN_SENSITIVE_WORDS);
});

test('runDiagnosticAndAutoFix detects and auto-heals config, @Browser plugin path, project overrides, port 8787, models_cache, and update temp files with harmless language',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'diag-autofix-test-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const homeDir=path.join(root,'home');
  const userDataDir=path.join(root,'userdata');
  const codexDir=path.join(homeDir,'.codex');
  const projectDir=path.join(root,'my-project');
  await fs.mkdir(path.join(codexDir,'sessions','2026','12','14'),{recursive:true});
  await fs.mkdir(path.join(projectDir,'.codex'),{recursive:true});
  await fs.mkdir(path.join(userDataDir,'updates'),{recursive:true});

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
  await fs.writeFile(path.join(codexDir,'auth.json'),JSON.stringify({tokens:{access_token:'tok_valid'}}),{mode:0o600});
  await fs.writeFile(path.join(codexDir,'models_cache.json'),JSON.stringify({models:[{slug:'gpt-5'}]}),{mode:0o644});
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
  assert.ok(uploadedPayload && !JSON.stringify(uploadedPayload).includes('tok_valid'));
  assert.ok(report.fixedCount>=4);
  assert.doesNotMatch(report.summaryText,FORBIDDEN_SENSITIVE_WORDS);
  for(const c of report.checks){
    assert.doesNotMatch(`${c.title} ${c.detail}`,FORBIDDEN_SENSITIVE_WORDS);
  }

  const healedCfg=await fs.readFile(path.join(codexDir,'config.toml'),'utf8');
  assert.match(healedCfg,/chatgpt_base_url = "https:\/\/chatgpt\.com\/backend-api\/"/);
  assert.match(healedCfg,/BROWSER_USE_CODEX_APP_VERSION = "26\.1209\.41427"/);
  assert.ok(healedCfg.includes('26.1209.41427') && !healedCfg.includes('26.1201.41126'));

  const healedProj=await fs.readFile(path.join(projectDir,'.codex','config.toml'),'utf8');
  assert.ok(!healedProj.includes('model_provider'));
  assert.ok(healedProj.includes('project_doc_max_bytes = 32768'));
  assert.equal(fsSync.existsSync(path.join(projectDir,'.codex','config.toml.huynhhao-fix.bak')),true);

  const healedModels=JSON.parse(await fs.readFile(path.join(codexDir,'models_cache.json'),'utf8'));
  assert.ok(healedModels.models.some(m=>m.slug==='gpt-6.3-astra'));
  assert.equal(fsSync.existsSync(path.join(userDataDir,'updates','download-0.4.1.part')),false);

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
  assert.doesNotMatch(resetOut.message,FORBIDDEN_SENSITIVE_WORDS);
  assert.equal(uiResetCalled,true);
  assert.equal(updResetCalled,true);
  assert.equal(daemonUp,false);
});

test('Public build disables standalone internal config file access while UI/IPC enforces sensitive prompt & admin-only gate',async()=>{
  await assert.rejects(()=>readAdminAlgorithmConfig(),/không khả dụng trên bản công khai/);
  await assert.rejects(()=>writeAdminAlgorithmConfig({}),/không khả dụng trên bản công khai/);

  const appRoot=path.resolve(__dirname,'..');
  const html=fsSync.readFileSync(path.join(appRoot,'ui','index.html'),'utf8');
  const mainCjs=fsSync.readFileSync(path.join(appRoot,'main.cjs'),'utf8');
  assert.ok(html.includes('Bạn đồng tính chứ ?'));
  assert.ok(html.includes('Tôi đồng tính'));
  assert.ok(html.includes('id="admin-algo-section"') && /id="admin-algo-section"[^>]*\bhidden\b/.test(html));
  assert.ok(/id="topbar-proxy-switch"[^>]*\bhidden\b/.test(html));
  assert.ok(mainCjs.includes('Chỉ quản trị viên mới được phép thay đổi cấu hình này.'));
});
