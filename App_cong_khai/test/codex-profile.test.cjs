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
