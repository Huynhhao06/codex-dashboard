'use strict';
const {spawn}=require('node:child_process');
const {existsSync,lstatSync,readdirSync}=require('node:fs');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');

function existsOrAlias(filePath){
  if(!filePath)return false;
  try{if(existsSync(filePath))return true;}catch{}
  try{return Boolean(lstatSync(filePath));}catch{return false;}
}

function scanMatchingSubdirs(parentDir,prefixRe,relativeTarget){
  const out=[];
  try{
    const entries=readdirSync(parentDir,{withFileTypes:true});
    for(const entry of entries.sort((a,b)=>b.name.localeCompare(a.name))){
      if(!entry.isDirectory() || !prefixRe.test(entry.name))continue;
      out.push(path.join(parentDir,entry.name,...relativeTarget));
    }
  }catch{}
  return out;
}

function locateCodex(){
  const home=os.homedir();
  const envBin=typeof process.env.CODEX_CLI_PATH==='string'&&process.env.CODEX_CLI_PATH.trim()?process.env.CODEX_CLI_PATH.trim():null;
  if(envBin && existsOrAlias(envBin))return envBin;
  const serverRoot=path.join(home,'.huynhhao-server');
  const legacyBugRoot=path.join(home,'.bug-codex');
  if(process.platform==='win32'){
    const localApp=process.env.LOCALAPPDATA||path.join(home,'AppData','Local');
    const progFiles=process.env.ProgramFiles||'C:\\Program Files';
    const appData=process.env.APPDATA||path.join(home,'AppData','Roaming');
    const triple=process.arch==='arm64'?'aarch64-pc-windows-msvc':'x86_64-pc-windows-msvc';
    const candidates=[
      path.join(localApp,'Programs','OpenAI Codex','resources','codex.exe'),
      path.join(localApp,'Programs','Codex','resources','codex.exe'),
      path.join(localApp,'Programs','codex','codex.exe'),
      path.join(localApp,'Codex','resources','codex.exe'),
      path.join(localApp,'Codex','codex.exe'),
      ...scanMatchingSubdirs(path.join(localApp,'Codex'),/^app-/i,['resources','codex.exe']),
      path.join(progFiles,'Codex','resources','codex.exe'),
      path.join(progFiles,'OpenAI Codex','resources','codex.exe'),
      ...scanMatchingSubdirs(path.join(progFiles,'WindowsApps'),/^OpenAI\.Codex_/i,['app','resources','codex.exe']),
      ...scanMatchingSubdirs(path.join(progFiles,'WindowsApps'),/^OpenAI\.Codex_/i,['resources','codex.exe']),
      ...scanMatchingSubdirs(serverRoot,/^codex-/i,['vendor',triple,'bin','codex.exe']),
      ...scanMatchingSubdirs(legacyBugRoot,/^codex-/i,['vendor',triple,'bin','codex.exe']),
      path.join(appData,'npm','codex.exe'),
      path.join(home,'.cargo','bin','codex.exe'),
      path.join(localApp,'Microsoft','WindowsApps','codex.exe'),
    ];
    return candidates.find(existsOrAlias);
  }
  const triple=process.arch==='arm64'?'aarch64-apple-darwin':'x86_64-apple-darwin';
  const fastMac=[
    '/Applications/Codex.app/Contents/Resources/codex',
    '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex',
  ].find(existsOrAlias);
  if(fastMac)return fastMac;
  return [
    ...scanMatchingSubdirs(serverRoot,/^codex-/i,['vendor',triple,'bin','codex']),
    ...scanMatchingSubdirs(legacyBugRoot,/^codex-/i,['vendor',triple,'bin','codex']),
    '/opt/homebrew/bin/codex',
    '/usr/local/bin/codex',
    path.join(home,'.local','bin','codex'),
    path.join(home,'.cargo','bin','codex'),
  ].find(existsOrAlias);
}

function speedFromConfig(config){
  const tier=config?.service_tier??config?.serviceTier;
  if(tier==='fast'||tier==='priority')return 1.5;
  if(tier==null||tier==='default'||tier==='standard')return 1;
  return null;
}

function parseServiceTierFromToml(rawToml){
  if(typeof rawToml!=='string' || !rawToml)return null;
  const m=/^[ \t]*service_tier[ \t]*=[ \t]*["']([^"'\r\n]+)["']/m.exec(rawToml);
  return speedFromConfig({service_tier:m?m[1].trim():null});
}

function decodeJwtClaims(token){
  if(typeof token!=='string')return null;
  const parts=token.split('.');
  if(parts.length!==3)return null;
  try{
    return JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8'));
  }catch{
    return null;
  }
}

async function discoverCodexHomes(homeDir){
  const out=[],seen=new Set();
  const pushDir=d=>{
    if(!d)return;
    const norm=path.resolve(d);
    const key=process.platform==='win32'?norm.toLowerCase():norm;
    if(seen.has(key))return;
    seen.add(key);
    out.push(norm);
  };
  if(typeof process.env.CODEX_HOME==='string' && process.env.CODEX_HOME.trim()){
    pushDir(process.env.CODEX_HOME.trim());
  }
  pushDir(path.join(homeDir,'.codex'));
  const orcaRoot=process.env.BCX_ORCA_APP_DIR
    ? path.resolve(process.env.BCX_ORCA_APP_DIR)
    : (process.env.APPDATA?path.join(process.env.APPDATA,'orca'):null);
  if(orcaRoot){
    for(const sub of ['codex-accounts','profiles']){
      try{
        const entries=await fs.readdir(path.join(orcaRoot,sub));
        for(const entry of entries.sort()){
          pushDir(path.join(orcaRoot,sub,entry,'home'));
          pushDir(path.join(orcaRoot,sub,entry,'codex-home'));
        }
      }catch{}
    }
  }
  return out;
}

async function readFallbackProfile({homeDir=os.homedir(),proxyPort=8787,fetcher=fetch}={}){
  const homes=await discoverCodexHomes(homeDir);
  let email=null,plan=null,accessToken=null,accountId=null,speed=null,sawAuthFile=false;
  for(const dir of homes){
    try{
      const raw=await fs.readFile(path.join(dir,'auth.json'),'utf8');
      sawAuthFile=true;
      const parsed=JSON.parse(raw);
      const tokens=parsed?.tokens||parsed||{};
      if(!accountId && typeof tokens.account_id==='string' && tokens.account_id.trim()){
        accountId=tokens.account_id.trim();
      }
      if(!accessToken && typeof tokens.access_token==='string' && tokens.access_token.trim()){
        accessToken=tokens.access_token.trim();
      }
      for(const jwt of [tokens.id_token,tokens.access_token]){
        const claims=decodeJwtClaims(jwt);
        if(!claims)continue;
        const em=claims?.['https://api.openai.com/profile']?.email??claims?.email;
        const authObj=claims?.['https://api.openai.com/auth']||{};
        const pl=authObj.chatgpt_plan_type??claims?.chatgpt_plan_type??claims?.plan_type;
        if(!email && typeof em==='string' && em.includes('@'))email=em.trim();
        if(!plan && typeof pl==='string' && pl.trim())plan=pl.trim();
        if(!accountId && typeof authObj.chatgpt_account_id==='string' && authObj.chatgpt_account_id.trim()){
          accountId=authObj.chatgpt_account_id.trim();
        }
      }
    }catch{}
    if(speed==null){
      try{
        const toml=await fs.readFile(path.join(dir,'config.toml'),'utf8');
        speed=parseServiceTierFromToml(toml);
      }catch{}
    }
    if(email && accessToken)break;
  }

  let five=null,week=null;
  if(accessToken && typeof fetcher==='function'){
    const headers={
      Authorization:'Bearer '+accessToken,
      Accept:'application/json',
      originator:'Codex Desktop',
      'x-openai-codex-pricing-chooser':'1',
    };
    if(accountId)headers['ChatGPT-Account-Id']=accountId;
    const endpoints=[
      {url:`http://127.0.0.1:${proxyPort}/backend-api/wham/usage`,timeoutMs:3000},
      {url:'https://chatgpt.com/backend-api/wham/usage',timeoutMs:4500},
    ];
    for(const ep of endpoints){
      try{
        const res=await fetcher(ep.url,{
          method:'GET',
          headers,
          redirect:'error',
          cache:'no-store',
          signal:AbortSignal.timeout(ep.timeoutMs),
        });
        if(!res?.ok)continue;
        const data=await res.json().catch(()=>null);
        if(!data || typeof data!=='object')continue;
        if(!email && typeof data.email==='string' && data.email.includes('@'))email=data.email.trim();
        if(!plan && typeof data.plan_type==='string' && data.plan_type.trim())plan=data.plan_type.trim();
        const rl=data.rate_limit;
        if(rl && typeof rl==='object'){
          const allowed=rl.allowed!==false;
          const wins=[rl.primary_window,rl.secondary_window].filter(Boolean);
          const w5=wins.find(w=>Math.abs((w.limit_window_seconds||0)-18000)<=60)??rl.primary_window??null;
          const w7=wins.find(w=>Math.abs((w.limit_window_seconds||0)-604800)<=60)??rl.secondary_window??null;
          if(w5 && Number.isFinite(w5.used_percent)){
            five=allowed?Math.min(100,Math.max(0,Math.round(100-w5.used_percent))):0;
          }
          if(w7 && Number.isFinite(w7.used_percent)){
            week=allowed?Math.min(100,Math.max(0,Math.round(100-w7.used_percent))):0;
          }
        }
        if(five!=null || week!=null)break;
      }catch{}
    }
  }

  if(!email && five==null && week==null){
    return sawAuthFile?{status:'signed-out'}:null;
  }
  return {
    status:'connected',
    email:email||null,
    plan:plan||null,
    five,
    week,
    speed,
  };
}

function readCliAppServerProfile({bin,spawnImpl=spawn}){
  if(!bin)return Promise.resolve({status:'missing'});
  return new Promise(resolve=>{
    const child=spawnImpl(bin,['app-server','--listen','stdio://'],{shell:false,stdio:['pipe','pipe','ignore'],windowsHide:true,cwd:os.homedir()});
    let buffer='',settled=false,account=null;
    const timer=setTimeout(()=>finish(account?{...account,status:'connected'}:{status:'timeout'}),4500);
    timer.unref?.();
    function finish(value){
      if(settled)return;
      settled=true;clearTimeout(timer);
      try{child.stdin.end();}catch{}
      try{child.kill();}catch{}
      const hardKill=setTimeout(()=>{try{child.kill('SIGKILL');}catch{}},500);
      hardKill.unref?.();
      resolve(value);
    }
    function send(message){child.stdin.write(JSON.stringify(message)+'\n');}
    child.on('error',()=>finish({status:'unavailable'}));child.stdin.on('error',()=>finish({status:'unavailable'}));
    child.on('close',()=>finish({status:'unavailable'}));
    child.stdout.setEncoding('utf8');
    child.stdout.on('data',chunk=>{
      buffer+=chunk;if(buffer.length>524288)return finish({status:'unavailable'});
      let end;
      while(!settled && (end=buffer.indexOf('\n'))>=0){
        const line=buffer.slice(0,end);buffer=buffer.slice(end+1);
        let m;try{m=JSON.parse(line);}catch{continue;}
        if(m.id===1){
          if(m.error)return finish({status:'unavailable'});
          send({method:'initialized'});send({id:2,method:'account/read',params:{refreshToken:false}});
        }else if(m.id===2){
          const a=m.result?.account;
          if(m.error)return finish({status:'unavailable'});
          if(!a)return finish({status:'signed-out'});
          account={email:typeof a.email==='string'?a.email:null,plan:typeof a.planType==='string'?a.planType:null};
          send({id:3,method:'account/rateLimits/read',params:{}});
        }else if(m.id===3){
          const limits=m.result?.rateLimitsByLimitId?.codex??m.result?.rateLimits;
          const remaining=minutes=>{
            const win=[limits?.primary,limits?.secondary].find(w=>w?.windowDurationMins===minutes);
            return Number.isFinite(win?.usedPercent)?Math.min(100,Math.max(0,100-win.usedPercent)):null;
          };
          account={...account,status:'connected',five:remaining(300),week:remaining(10080)};
          send({id:4,method:'config/read',params:{includeLayers:false}});
        }else if(m.id===4){
          finish({...account,speed:!m.error&&m.result?.config?speedFromConfig(m.result.config):null});
        }
      }
    });
    send({id:1,method:'initialize',params:{clientInfo:{name:'codex-device-dashboard',version:'0.1.0'},capabilities:{}}});
  });
}

async function readProfile(options={}){
  const hasCustomSpawn=Object.hasOwn(options,'spawnImpl');
  const bin=Object.hasOwn(options,'bin')?options.bin:locateCodex();
  const primary=await readCliAppServerProfile({bin,spawnImpl:options.spawnImpl||spawn});
  const allowFallback=options.allowFallback??!hasCustomSpawn;
  if(!allowFallback)return primary;
  if(primary.status==='connected' && primary.email && primary.five!=null && primary.week!=null){
    return primary;
  }
  const fb=await readFallbackProfile({
    homeDir:options.homeDir||os.homedir(),
    proxyPort:options.proxyPort||8787,
    fetcher:options.fetcher||fetch,
  }).catch(()=>null);
  if(!fb)return primary;
  if(primary.status==='connected'){
    return {
      ...primary,
      email:primary.email||fb.email||null,
      plan:primary.plan||fb.plan||null,
      five:primary.five??fb.five??null,
      week:primary.week??fb.week??null,
      speed:primary.speed??fb.speed??null,
    };
  }
  if(fb.status==='connected')return fb;
  return primary.status==='missing'&&fb.status==='signed-out'?fb:primary;
}

module.exports={readProfile,readFallbackProfile,speedFromConfig};
