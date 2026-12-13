'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
let rawFs=fs;
try{const orig=require('original-fs');if(orig?.promises?.lstat)rawFs=orig.promises;}catch{}
const {execFile,spawn}=require('node:child_process'),{promisify}=require('node:util');
const {randomUUID}=require('node:crypto');
const {BUNDLE_ID,STORAGE_NAME}=require('./app-identity.cjs');
const execDefault=promisify(execFile),REGISTRY='HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\CodexDashboard';
const rootPart=s=>s.slice(0,s.search(/^[ \t]*\[/m)<0?s.length:s.search(/^[ \t]*\[/m));
const providerBlock=/^[ \t]*\[model_providers\.["']?(?:huynhhao-server|local-proxy|bug-codex)["']?\][^\n]*(?:\r?\n(?![ \t]*\[)[^\n]*)*(?:\r?\n)?/gm;
const hasManagedProvider=s=>/^[ \t]*model_provider[ \t]*=[ \t]*["'](?:huynhhao-server|local-proxy|bug-codex)["']/m.test(rootPart(s))||/^[ \t]*openai_base_url[ \t]*=[ \t]*["']http:\/\/127\.0\.0\.1:\d+\/backend-api\/codex\/?["']/m.test(rootPart(s))||/^[ \t]*\[model_providers\.["']?(?:huynhhao-server|local-proxy|bug-codex)["']?\]/m.test(s);
function restoreText(current,backup=''){
 if(!hasManagedProvider(current))return current;
 const cleanBackup=backup&&!hasManagedProvider(backup)?backup:'';
 const root=rootPart(current);
 const fields=/^[ \t]*(model_provider|openai_base_url|chatgpt_base_url)[ \t]*=[^\r\n]*(?:\r?\n|$)/gm,prior=rootPart(cleanBackup);
 const prefix=root.replace(fields,(line,name)=>{
  if(name!=='model_provider'&&!/127\.0\.0\.1:\d+\/backend-api\/codex|https?:\/\/[^"']+\/backend-api\/?["']/.test(line))return line;
  return [...prior.matchAll(fields)].find(m=>m[1]===name)?.[0]||'';
 });
 let once=false;const originalBlock=cleanBackup.match(providerBlock)?.[0]||'';
 const restored=(prefix+current.slice(root.length)).replace(providerBlock,()=>{if(once)return '';once=true;return originalBlock;}).trim();
 if(cleanBackup&&restored===cleanBackup.trim())return cleanBackup;
 return restored?restored+(current.includes('\r\n')?'\r\n':'\n'):'';
}
async function safe(file,{directory=false,optional=true,max=2*1024*1024}={}){
 try{const st=await rawFs.lstat(file);if(st.isSymbolicLink()||(directory?!st.isDirectory():!st.isFile())||(!directory&&st.size>max))throw Error('Đường dẫn gỡ cài đặt không an toàn: '+path.basename(file));return st;}catch(e){if(optional&&e.code==='ENOENT')return null;throw e;}
}
async function restoreSingleDir(dir){
 if(!await safe(dir,{directory:true}))return;
 const file=path.join(dir,'config.toml');if(!await safe(file))return;
 const backupNames=['config.toml.huynhhao-server.bak','config.toml.bug-codex.bak','config.toml.local-proxy.bak','config.toml.chrelay.bak'];
 let backup='';const backups=[];
 for(const name of backupNames){
  const p=path.join(dir,name);
  if(await safe(p)){
   backups.push(p);
   if(!backup){
    const cand=await fs.readFile(p,'utf8');
    if(!hasManagedProvider(cand))backup=cand;
   }
  }
 }
 const current=await fs.readFile(file,'utf8'),restored=restoreText(current,backup);
 if(restored!==current){
  const temp=file+'.restore-'+randomUUID();await fs.writeFile(temp,restored,{mode:0o600,flag:'wx'});
  try{await fs.rename(temp,file);}finally{await fs.unlink(temp).catch(()=>{});}
 }
 for(const p of backups)await fs.unlink(p).catch(()=>{});
}
async function discoverOrcaDirs(home){
 let orcaRoot=null;
 if(process.env.BCX_ORCA_APP_DIR){
  orcaRoot=path.resolve(process.env.BCX_ORCA_APP_DIR);
 }else{
  if(path.resolve(home).toLowerCase()!==path.resolve(os.homedir()).toLowerCase())return [];
  if(!process.env.APPDATA)return [];
  orcaRoot=path.join(process.env.APPDATA,'orca');
 }
 if(!await safe(orcaRoot,{directory:true}))return [];
 const dirs=[],seen=new Set([path.resolve(path.join(home,'.codex')).toLowerCase()]);
 const addDir=async d=>{
  const norm=path.resolve(d).toLowerCase();
  if(seen.has(norm))return;
  if(!await safe(path.join(d,'config.toml')))return;
  seen.add(norm);dirs.push(path.resolve(d));
 };
 for(const sub of ['codex-accounts','profiles']){
  const base=path.join(orcaRoot,sub);
  if(!await safe(base,{directory:true}))continue;
  for(const e of (await fs.readdir(base).catch(()=>[])).sort()){
   await addDir(path.join(base,e,'home'));
   if(sub==='profiles')await addDir(path.join(base,e,'codex-home'));
  }
 }
 return dirs;
}
async function restoreConfig(home){
 await restoreSingleDir(path.join(home,'.codex'));
 for(const orcaDir of await discoverOrcaDirs(home)){
  await restoreSingleDir(orcaDir).catch(()=>{});
 }
}
function appUninstaller({platform=process.platform,home=os.homedir(),userData,resourcesPath,executablePath,packaged=true,appData=platform==='darwin'?path.join(home,'Library','Application Support'):(process.env.APPDATA||path.join(home,'AppData','Roaming')),exec=execDefault,spawnProcess=spawn,pollMs=150}){
 const exeDir=executablePath?path.dirname(executablePath):'';
 const isSideBySideWin=platform==='win32'&&/^app-(?:0|[1-9]\d{0,7})\.(?:0|[1-9]\d{0,7})\.(?:0|[1-9]\d{0,7})$/.test(path.basename(exeDir));
 const destination=platform==='darwin'?path.resolve(resourcesPath,'../..'):(isSideBySideWin?path.dirname(exeDir):exeDir);
 const registeredExe=platform==='win32'&&isSideBySideWin?path.join(destination,path.basename(executablePath)):executablePath;
 const proxyDirs=['.huynhhao-server','.bug-codex','.codex-official-connector'].map(n=>path.join(home,n));
 const ps=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
 const reg=path.join(process.env.SystemRoot||'C:\\Windows','System32','reg.exe');
 let resolvedMacTarget=destination;
 async function samePath(a,b){
  const ra=path.resolve(a),rb=path.resolve(b);
  if(platform==='win32'?ra.toLowerCase()===rb.toLowerCase():ra===rb)return true;
  try{
   const [pa,pb]=await Promise.all([rawFs.realpath(ra),rawFs.realpath(rb)]);
   return platform==='win32'?pa.toLowerCase()===pb.toLowerCase():pa===pb;
  }catch{return false;}
 }
 async function resolveMacTarget(){
  if(!destination.includes('/AppTranslocation/'))return destination;
  const candidates=[];
  try{
   const bm=JSON.parse(await fs.readFile(path.join(userData,'maintenance','app-bookmark.json'),'utf8'));
   if(typeof bm?.original==='string'&&bm.original.endsWith('.app')&&!bm.original.includes('/AppTranslocation/'))candidates.push(bm.original);
  }catch{}
  candidates.push('/Applications/Quản lí token Codex.app',path.join(home,'Applications','Quản lí token Codex.app'),path.join(home,'Downloads','Quản lí token Codex.app'));
  for(const cand of candidates){
   try{
    if(!await safe(cand,{directory:true}))continue;
    const id=(await exec('/usr/libexec/PlistBuddy',['-c','Print :CFBundleIdentifier',path.join(cand,'Contents','Info.plist')])).stdout.trim();
    if(id===BUNDLE_ID)return cand;
   }catch{}
  }
  return '__SKIP_APP__';
 }
 async function preflight(){
  if(!packaged||!['darwin','win32'].includes(platform))throw Error('Chỉ gỡ ứng dụng từ bản đã cài đặt.');
  if(path.basename(path.resolve(userData))!==STORAGE_NAME||!(await samePath(userData,path.join(appData,STORAGE_NAME))))throw Error('Không xác định được kho dữ liệu riêng của ứng dụng.');
  if(platform==='darwin'&&!destination.endsWith('.app'))throw Error('Không xác định được gói ứng dụng cần gỡ.');
  if(platform==='darwin'){
   const id=(await exec('/usr/libexec/PlistBuddy',['-c','Print :CFBundleIdentifier',path.join(destination,'Contents','Info.plist')])).stdout.trim();
   if(id!==BUNDLE_ID)throw Error('Ứng dụng cần gỡ không khớp.');
   resolvedMacTarget=await resolveMacTarget();
  }
  const activeDest=platform==='darwin'?resolvedMacTarget:destination;
  if(activeDest!=='__SKIP_APP__'&&[home,path.dirname(userData),path.parse(activeDest).root,...['Desktop','Downloads','Applications'].map(x=>path.join(home,x))].includes(activeDest))throw Error('Không thể xóa thư mục dùng chung.');
  for(const p of [...(activeDest==='__SKIP_APP__'?[]:[activeDest]),userData,...proxyDirs])await safe(p,{directory:true});
  if(activeDest!=='__SKIP_APP__'){
   const destSt=await safe(activeDest,{directory:true,optional:false});
   if(!destSt)throw Error('Không tìm thấy thư mục cài đặt ứng dụng.');
   if(platform==='darwin'){
    await fs.access(activeDest,2);
    const parentDir=path.dirname(activeDest);
    if(parentDir!==path.parse(activeDest).root)await fs.access(parentDir,2);
   }
  }
  if(platform!=='darwin'){
   const rootAsar=await safe(path.join(destination,'resources','app.asar'),{optional:true,max:Infinity});
   const activeAsar=isSideBySideWin?await safe(path.join(exeDir,'resources','app.asar'),{optional:true,max:Infinity}):null;
   if(!rootAsar&&!activeAsar)throw Error('Không tìm thấy tệp định danh ứng dụng cần gỡ.');
  }
  return {destination:activeDest,userData,proxyDirs};
 }
 async function stopBackground(){
  if(platform==='darwin'){
   const uid=String(process.getuid());
   for(const label of ['site.huynhhao.codex.trash-monitor','site.huynhhao.server.connector','com.bug-codex.connector','com.codex.share-connector']){
    const service='gui/'+uid+'/'+label,plist=path.join(home,'Library','LaunchAgents',label+'.plist');
    await exec('/bin/launchctl',['bootout',service],{timeout:5000}).catch(()=>{});
    let active=true;
    for(let n=0;n<40;n++){
     try{await exec('/bin/launchctl',['print',service],{timeout:5000});}
     catch(e){if(!Number.isInteger(e.code))throw e;active=false;break;}
     if(n===3&&await safe(plist))await exec('/bin/launchctl',['bootout','gui/'+uid,plist],{timeout:5000}).catch(()=>{});
     await new Promise(r=>setTimeout(r,n<4?Math.min(50,pollMs):pollMs));
    }
    if(active)throw Error('Chưa dừng được tiến trình proxy.');
    if(await safe(plist))await fs.unlink(plist);
   }
   for(const dir of proxyDirs){
    const pidFile=path.join(dir,'daemon.pid');if(!await safe(pidFile,{max:64}))continue;
    const pid=Number((await fs.readFile(pidFile,'utf8')).trim());if(!Number.isSafeInteger(pid)||pid<=1||pid===process.pid)continue;
    const owned=async()=>{try{return (await exec('/bin/ps',['-p',String(pid),'-o','command='],{timeout:3000})).stdout.includes(path.join(dir,'connector.mjs'));}catch(e){if(e.code===1)return false;throw e;}};
    if(await owned()){
     await exec('/bin/kill',['-TERM',String(pid)]);
     for(let n=0;n<20&&await owned();n++)await new Promise(r=>setTimeout(r,200));
     if(await owned())throw Error('Proxy chưa dừng; giữ nguyên khóa để có thể thử gỡ lại.');
    }
   }
  }else{
   const startupDir=path.join(appData,'Microsoft','Windows','Start Menu','Programs','Startup');
   for(const name of ['huynhhao-server-daemon.cmd','bug-codex-daemon.cmd','BugCodexConnector.vbs','CodexShareConnector.vbs']){
    await fs.unlink(path.join(startupDir,name)).catch(()=>{});
   }
   for(const dir of proxyDirs){
    try{
     const pidFile=path.join(dir,'daemon.pid');
     if(await safe(pidFile,{max:64})){
      const pid=Number((await fs.readFile(pidFile,'utf8')).trim());
      if(Number.isSafeInteger(pid)&&pid>1&&pid!==process.pid){try{process.kill(pid);}catch{}}
     }
    }catch{}
   }
   if(await safe(path.join(destination,'Uninstall.exe'),{optional:true,max:Infinity}))return;
   const tmpDir=await fs.mkdtemp(path.join(os.tmpdir(),'codex-stop-'));
   try{
    const stopFile=path.join(tmpDir,'stop.ps1');
    const source=await fs.readFile(path.join(__dirname,'uninstall-helpers','stop-windows.ps1'),'utf8');
    await fs.writeFile(stopFile,source.startsWith('\uFEFF')?source:'\uFEFF'+source,{mode:0o600});
    await exec(ps,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',stopFile],{env:{...process.env,CODEX_UNINSTALL_HOME:home},timeout:12000,windowsHide:true}).catch(()=>{});
   }finally{await rawFs.rm(tmpDir,{recursive:true,force:true}).catch(()=>{});}
  }
 }
 async function prepare(){
  const plan=await preflight();
  await restoreConfig(home);await stopBackground();
  const nativeWinUninst=platform==='win32'?await safe(path.join(plan.destination||destination,'Uninstall.exe'),{optional:true,max:Infinity}):null;
  if(nativeWinUninst)return {...plan,nativeUninstaller:path.join(plan.destination||destination,'Uninstall.exe'),helper:null,dir:null};
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'codex-uninstall-'));await fs.chmod(dir,0o700);
  const helper=path.join(dir,platform==='darwin'?'remove.sh':'remove.ps1');
  if(platform==='darwin'){
   await fs.copyFile(path.join(__dirname,'uninstall-helpers','remove-mac.sh'),helper);
  }else{
   const psSrc=await fs.readFile(path.join(__dirname,'uninstall-helpers','remove-windows.ps1'),'utf8');
   await fs.writeFile(helper,psSrc.startsWith('\uFEFF')?psSrc:'\uFEFF'+psSrc,'utf8');
  }
  await fs.chmod(helper,0o700);
  return {...plan,helper,dir};
 }
 async function launch(plan){
  const targetDest=plan.destination||destination;
  const env={...process.env,CODEX_UNINSTALL_PID:String(process.pid),CODEX_UNINSTALL_HOME:home,CODEX_UNINSTALL_APP:targetDest,CODEX_UNINSTALL_DATA:userData,CODEX_UNINSTALL_EXE:path.basename(executablePath),...(plan.dir?{CODEX_UNINSTALL_HELPER_DIR:plan.dir}:{}),CODEX_UNINSTALL_APPDATA:appData};
  let command,args;
  if(platform==='darwin'){command='/bin/bash';args=[plan.helper,String(process.pid),home,targetDest,userData];}
  else if(plan.nativeUninstaller){command=plan.nativeUninstaller;args=['/S'];}
  else{command=ps;args=['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',plan.helper];}
  const child=spawnProcess(command,args,{cwd:os.tmpdir(),env,detached:true,stdio:'ignore',windowsHide:true});
  await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});child.unref();
 }
 async function register(){
  if(platform!=='win32'||!packaged)return;
  const targetExe=await safe(registeredExe,{optional:true,max:Infinity})?registeredExe:executablePath;
  const values={DisplayName:'Quản lí token Codex',Publisher:'Huynh Hào',UninstallString:'"'+targetExe+'" --uninstall',DisplayIcon:targetExe,InstallLocation:destination};
  for(const [name,value] of Object.entries(values))await exec(reg,['add',REGISTRY,'/v',name,'/t','REG_SZ','/d',value,'/f'],{windowsHide:true});
  for(const name of ['NoModify','NoRepair'])await exec(reg,['add',REGISTRY,'/v',name,'/t','REG_DWORD','/d','1','/f'],{windowsHide:true});
 }
 return {prepare,launch,register,preflight};
}
module.exports={restoreText,restoreConfig,appUninstaller};
