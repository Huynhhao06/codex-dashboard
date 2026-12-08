'use strict';
const {spawn}=require('node:child_process');
const {existsSync}=require('node:fs');
const path=require('node:path');
const os=require('node:os');

function locateCodex(){
  const candidates=process.platform==='win32' ? [
    path.join(process.env.LOCALAPPDATA||os.homedir(),'Microsoft','WindowsApps','codex.exe'),
    path.join(process.env.ProgramFiles||'C:\\Program Files','Codex','resources','codex.exe')
  ] : ['/Applications/Codex.app/Contents/Resources/codex','/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex','/opt/homebrew/bin/codex','/usr/local/bin/codex',path.join(os.homedir(),'.local','bin','codex')];
  return candidates.find(existsSync);
}
function speedFromConfig(config){
 const tier=config?.service_tier??config?.serviceTier;
 if(tier==='fast'||tier==='priority')return 1.5;
 if(tier==null||tier==='default'||tier==='standard')return 1;
 return null;
}
function readProfile({bin=locateCodex(),spawnImpl=spawn}={}){
  if(!bin)return Promise.resolve({status:'missing'});
  return new Promise(resolve=>{
    const child=spawnImpl(bin,['app-server','--listen','stdio://'],{shell:false,stdio:['pipe','pipe','ignore'],windowsHide:true,cwd:os.homedir()});
    let buffer='',settled=false,account=null;
    const timer=setTimeout(()=>finish(account?{...account,status:'connected'}:{status:'timeout'}),12000);
    function finish(value){
      if(settled)return;
      settled=true;clearTimeout(timer);child.stdin.end();child.kill();resolve(value);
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
module.exports={readProfile,speedFromConfig};
