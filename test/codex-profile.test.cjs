const {test}=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {readProfile,speedFromConfig}=require('../codex-profile.cjs');
test('speed reflects resolved Codex service tier, with unknown values left unavailable',()=>{
 assert.equal(speedFromConfig({service_tier:'fast'}),1.5);assert.equal(speedFromConfig({service_tier:'priority'}),1.5);assert.equal(speedFromConfig({service_tier:null}),1);assert.equal(speedFromConfig({service_tier:'custom'}),null);
});
test('profile reads resolved config without exporting credentials, preserving account and limits',async()=>{
 const methods=[];
 function spawnImpl(){const child=new EventEmitter();child.stdout=new EventEmitter();child.stdout.setEncoding=()=>{};child.stdin=new EventEmitter();child.stdin.end=()=>{};child.kill=()=>{};
  child.stdin.write=line=>{const q=JSON.parse(line);methods.push(q.method);if(!q.id)return;const result=q.id===2?{account:{email:'fixture@example.test',planType:'plus'}}:q.id===3?{rateLimits:{primary:{windowDurationMins:300,usedPercent:25}}}:q.id===4?{config:{service_tier:'fast',api_key:'must-not-leak'}}:{};queueMicrotask(()=>child.stdout.emit('data',JSON.stringify({id:q.id,result})+'\n'));};return child;}
 const p=await readProfile({bin:'fixture',spawnImpl});assert.equal(p.speed,1.5);assert.equal(p.five,75);assert.equal(p.status,'connected');assert(methods.includes('config/read'));assert(!JSON.stringify(p).includes('must-not-leak'));
});

test('fallback reads auth.json JWT + wham/usage 5h/7d limits when codex binary is missing without leaking tokens',async()=>{
 const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
 const homeDir=await fs.mkdtemp(path.join(os.tmpdir(),'codex-prof-fb-'));
 try{
  const codexDir=path.join(homeDir,'.codex');
  await fs.mkdir(codexDir,{recursive:true});
  const payload=Buffer.from(JSON.stringify({
   'https://api.openai.com/profile':{email:'win.store.user@gmail.com'},
   'https://api.openai.com/auth':{chatgpt_plan_type:'pro',chatgpt_account_id:'acct-123'},
  }),'utf8').toString('base64url');
  const fakeJwt=`eyJhbGciOiJub25lIn0.${payload}.sig`;
  await fs.writeFile(path.join(codexDir,'auth.json'),JSON.stringify({tokens:{id_token:fakeJwt,access_token:'secret-access-tok',account_id:'acct-123'}}));
  await fs.writeFile(path.join(codexDir,'config.toml'),'service_tier = "fast"\n');
  const calls=[];
  const fetcher=async(url,opts)=>{
   calls.push({url:String(url),auth:opts?.headers?.Authorization,acct:opts?.headers?.['ChatGPT-Account-Id']});
   return {
    ok:true,
    json:async()=>({
     rate_limit:{
      allowed:true,
      primary_window:{limit_window_seconds:18000,used_percent:18.2},
      secondary_window:{limit_window_seconds:604800,used_percent:41.7},
     },
    }),
   };
  };
  const p=await readProfile({bin:null,allowFallback:true,homeDir,proxyPort:18787,fetcher});
  assert.equal(p.status,'connected');
  assert.equal(p.email,'win.store.user@gmail.com');
  assert.equal(p.plan,'pro');
  assert.equal(p.five,82);
  assert.equal(p.week,58);
  assert.equal(p.speed,1.5);
  assert.equal(calls.length,1);
  assert.equal(calls[0].url,'http://127.0.0.1:18787/backend-api/wham/usage');
  assert.equal(calls[0].acct,'acct-123');
  assert(!JSON.stringify(p).includes('secret-access-tok'));
 }finally{
  await fs.rm(homeDir,{recursive:true,force:true});
 }
});
