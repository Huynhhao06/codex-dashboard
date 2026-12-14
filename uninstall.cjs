'use strict';
// Public, offline uninstall: restore only settings owned by this app. Never delete Codex history/account.
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
let rawFs=fs;
try{const orig=require('original-fs');if(orig?.promises?.lstat)rawFs=orig.promises;}catch{}
const {execFile,spawn}=require('node:child_process'),{promisify}=require('node:util');
const {randomUUID,createHash}=require('node:crypto');
const {BUNDLE_ID,STORAGE_NAME}=require('./app-identity.cjs');
const execDefault=promisify(execFile),REGISTRY='HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\CodexDashboard';
// Keep multiline TOML arrays in the root when restoring a provider.
function splitTomlRoot(raw){
 const clean=String(raw||'').replace(/^\uFEFF/,'');
 let depth=0,inStr='',offset=0;
 for(const lineText of clean.split(/^/m)){
  const trimmed=lineText.trim();
  if(depth===0 && !inStr && /^\[(?![ \t]*\[)[^\[\]\r\n]+\][ \t]*(?:#.*)?$/.test(trimmed)){
   return {rootText:clean.slice(0,offset),tablesText:clean.slice(offset)};
  }
  for(let i=0;i<lineText.length;i++){
   const ch=lineText[i];
   if(inStr){
    if(ch==='\\' && inStr==='"'){i++;continue;}
    if(ch===inStr)inStr='';
    continue;
   }
   if(ch==='#')break;
   if(ch==='"' || ch==="'"){inStr=ch;continue;}
   if(ch==='[' || ch==='{')depth++;
   else if((ch===']' || ch==='}') && depth>0)depth--;
  }
  offset+=lineText.length;
 }
 return {rootText:clean,tablesText:''};
}
const rootPart=s=>splitTomlRoot(s).rootText;
const providerBlock=/^[ \t]*\[model_providers\.["']?(?:huynhhao-server|bug-codex)["']?\][^\n]*(?:\r?\n(?![ \t]*\[)[^\n]*)*(?:\r?\n)?/gm;
const managedProvider=/^(?:huynhhao-server|bug-codex)$/;
const localPort=value=>Number(/^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):(\d+)\/backend-api(?:\/codex)?\/?$/i.exec(value)?.[1]);
const chatUrl=/^https:\/\/chatgpt\.com\/backend-api\/$|^https?:\/\/(?:[\w.-]+\.)?huynhhao\.site(?::\d+)?\/backend-api\/(?:lp-[0-9a-f]+\/)?$/i;
const routeFields=/^[ \t]*["']?(model_provider|openai_base_url|chatgpt_base_url)["']?[ \t]*=[ \t]*["']([^"'\r\n]+)["'][^\r\n]*(?:\r?\n|$)/gm;
const stripBom=s=>s.replace(/^\uFEFF/,'');
function hasManagedProvider(text,customPort,probe=false){
 const {rootText,tablesText}=splitTomlRoot(text);
 return [...rootText.matchAll(routeFields)].some(([,name,value])=>{
  if(name==='model_provider')return managedProvider.test(value);
  const port=localPort(value);
  return port>0&&(probe||port===8787||port===customPort);
 })||Boolean(tablesText.match(providerBlock));
}
// A different product may use exactly the same API path on its own loopback
// port. Use the recorded route, or the managed tables of pre-marker installs.
function ownsLoopback(text,record){
 const {rootText,tablesText}=splitTomlRoot(text);
 const ports=new Set();
 if(record?.managedPort)ports.add(record.managedPort);
 for(const block of tablesText.match(providerBlock)||[]){
  const url=/^[ \t]*["']?base_url["']?[ \t]*=[ \t]*["']([^"'\r\n]+)["']/m.exec(block)?.[1];
  const port=localPort(url);
  if(port)ports.add(port);
 }
 const legacy=!ports.size &&
  [...rootText.matchAll(routeFields)].some(([,key,value])=>key==='model_provider'&&managedProvider.test(value));
 return value=>{const port=localPort(value);return port>0&&(port===8787||legacy||ports.has(port));};
}
function restoreText(current,backup='',record){
 if(!hasManagedProvider(current,record?.managedPort))return current;
 const ownsPort=ownsLoopback(current,record);
 const original=backup&&!hasManagedProvider(backup,record?.managedPort)?backup:'';
 const text=stripBom(current),root=rootPart(text);
 const prior=new Map([...rootPart(stripBom(original)).matchAll(routeFields)].map(([line,key])=>[key,line]));
 const newline=text.includes('\r\n')?'\r\n':'\n';
 // Preserve user edits to unrelated settings, including a newly selected third-party provider.
 const prefix=root.replace(routeFields,(line,key,value)=>{
  const owned=key==='model_provider'?managedProvider.test(value):
   ownsPort(value)||(key==='chatgpt_base_url'&&(
    record?.managedChatgpt?value===record.managedChatgpt:chatUrl.test(value)
   ));
  if(!owned)return line;
  const before=prior.get(key);
  return before?before.trimEnd()+newline:'';
 });
 const restored=(prefix+text.slice(root.length).replace(providerBlock,'')).trim();
 if(!restored||restored===stripBom(original).trim())return original;
 return ((original||current).startsWith('\uFEFF')?'\uFEFF':'')+restored+newline;
}
async function safe(file,{directory=false,optional=true,max=2*1024*1024}={}){
 try{const st=await rawFs.lstat(file);if(st.isSymbolicLink()||(directory?!st.isDirectory():!st.isFile())||(!directory&&st.size>max))throw Error('Đường dẫn gỡ cài đặt không an toàn: '+path.basename(file));return st;}catch(e){if(optional&&e.code==='ENOENT')return null;throw e;}
}
const digest=data=>createHash('sha256').update(data).digest('hex');
const directory=dir=>safe(dir,{directory:true});
async function retryBusy(operation){
 for(let n=0;;n++){
  try{return await operation();}
  catch(err){
   if(n===6||!['EBUSY','EPERM','EACCES'].includes(err.code))throw err;
   await new Promise(resolve=>setTimeout(resolve,30*(n+1)));
  }
 }
}
async function readOptional(file){
 return await safe(file)?fs.readFile(file):null;
}
async function restorationPlan(dir){
 if(!await directory(dir))return null;
 const file=path.join(dir,'config.toml');
 const current=await readOptional(file);
 if(!current||!hasManagedProvider(current.toString('utf8'),undefined,true))return null;
 const legacy=/^[ \t]*["']?model_provider["']?[ \t]*=[ \t]*["']bug-codex["']/m.test(rootPart(stripBom(current.toString('utf8'))));
 const order=legacy?['bug-codex','huynhhao-server']:['huynhhao-server','bug-codex'];
 const backupNames=[...order,'chrelay'].map(name=>file+'.'+name+'.bak');
 const primary=backupNames[0],marker=primary+'.json';
 const recorded=await readOptional(marker);
 const manifest=recorded?JSON.parse(recorded.toString('utf8')):null;
 if(!hasManagedProvider(current.toString('utf8'),manifest?.managedPort))return null;
 const backups=new Map();
 for(const name of backupNames){
  const bytes=await readOptional(name);
  if(bytes)backups.set(name,bytes);
 }
 const originals=[...backups.values()].filter(bytes=>!hasManagedProvider(bytes.toString('utf8')));
 let source=originals[0],replacement;
 if(recorded){
  if(typeof manifest?.existed!=='boolean'||!/^[a-f0-9]{64}$/.test(manifest.sha256)){
   throw Error('Không đọc được thông tin khôi phục config.toml. Giữ kết nối để thử lại.');
  }
  source=manifest.existed?backups.get(primary):undefined;
  if(manifest.existed!==backups.has(primary)||digest(source??'')!==manifest.originalSha256||(source&&hasManagedProvider(source.toString('utf8'),manifest.managedPort))){
   throw Error('Bản sao config.toml không còn khớp. Giữ nguyên bản sao và kết nối.');
  }
  if(digest(current)===manifest.sha256)replacement=source??null;
 }
 if(replacement===undefined){
  const result=restoreText(current.toString('utf8'),source?.toString('utf8'),manifest);
  if(hasManagedProvider(result,manifest?.managedPort))throw Error('Chưa khôi phục được cấu hình Codex.');
  replacement=Buffer.from(result,'utf8');
 }
 // Consume only the backup used for this restore. Legacy copies may be independent.
 const cleanup=new Map();
 if(recorded)cleanup.set(marker,recorded);
 if(source)cleanup.set(backupNames.find(name=>backups.get(name)===source),source);
 return {file,current,replacement,cleanup,managedPort:manifest?.managedPort};
}
async function installRestored({file,current,replacement}){
 const temporary=file+'.restore-'+randomUUID();
 try{
  if(replacement!==null)await fs.writeFile(temporary,replacement,{mode:0o600,flag:'wx'});
  await retryBusy(async()=>{
   const live=await readOptional(file);
   if(!live?.equals(current))throw Error('config.toml vừa được chỉnh sửa. Hãy thử lại.');
   if(replacement===null)await fs.unlink(file);
   else await fs.rename(temporary,file);
  });
 }finally{await fs.unlink(temporary).catch(()=>{});}
}
async function discoverOrcaHomes(home,primary=path.join(home,'.codex')){
 let root=process.env.BCX_ORCA_APP_DIR;
 if(!root){
  // A synthetic home (e.g. test fixture) must never discover profiles outside that home.
  if(path.resolve(home)!==path.resolve(os.homedir()))return [];
  const base=process.platform==='darwin'?path.join(home,'Library','Application Support'):
   process.platform==='win32'?process.env.APPDATA||path.join(home,'AppData','Roaming'):process.env.XDG_CONFIG_HOME||path.join(home,'.config');
  if(!base)return [];
  root=path.join(base,'orca');
 }
 root=path.resolve(root);
 if(!await directory(root))return [];
 const key=p=>process.platform==='win32'?path.resolve(p).toLowerCase():path.resolve(p);
 const dirs=[],seen=new Set([key(primary)]);
 async function add(d){
  if(seen.has(key(d))||!await directory(d)||!await safe(path.join(d,'config.toml')))return;
  seen.add(key(d));dirs.push(d);
 }
 async function children(base){
  const folders=[];
  for(const entry of await fs.readdir(base,{withFileTypes:true})){
   if(entry.isSymbolicLink()){
    // Never follow symlinks to an Orca account or profile.
    if(['profiles','codex-accounts'].includes(entry.name)||base!==root)throw Error('Đường dẫn hồ sơ Orca không an toàn.');
    continue;
   }
   if(entry.isDirectory())folders.push(path.join(base,entry.name));
  }
  return folders.sort();
 }
 for(const sub of await children(root)){
  const name=path.basename(sub);
  if(name==='codex-accounts'||name==='profiles'){
   for(const profile of await children(sub)){
    await add(path.join(profile,'home'));
    if(name==='profiles')await add(path.join(profile,'codex-home'));
   }
  }
  await add(path.join(sub,'home'));
  await add(sub);
 }
 return dirs;
}
async function restoreConfig(home){
 const dirs=[path.join(home,'.codex'),...await retryBusy(()=>discoverOrcaHomes(home))];
 const plans=[];
 // Validate ALL account trees before writing; a failure must keep the listener alive.
 for(const dir of dirs){
  const plan=await retryBusy(()=>restorationPlan(dir));
  if(plan)plans.push(plan);
 }
 for(const plan of plans)await installRestored(plan);
 for(const dir of dirs){
  if(!await directory(dir))continue;
  const name=path.join(dir,'config.toml');
  const file=await retryBusy(()=>readOptional(name));
  if(file&&hasManagedProvider(file.toString('utf8'),plans.find(plan=>plan.file===name)?.managedPort))throw Error('Cấu hình vừa chuyển lại sang Proxy. Chưa dừng kết nối.');
 }
 for(const {cleanup} of plans){
  for(const [name,before] of cleanup){
   await retryBusy(async()=>{
    if(!(await readOptional(name))?.equals(before))throw Error('Bản sao config.toml vừa được thay đổi.');
    await fs.unlink(name);
   });
  }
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
    const id=(await exec('/usr/libexec/PlistBuddy',['-c','Print :CFBundleIdentifier',path.join(cand,'Contents','Info.plist')],{timeout:5000})).stdout.trim();
    if(id===BUNDLE_ID)return cand;
   }catch{}
  }
  return '__SKIP_APP__';
 }
 async function preflight(){
  if(!packaged||!['darwin','win32'].includes(platform))throw Error('Chỉ gỡ ứng dụng từ bản đã cài đặt.');
  if(path.basename(path.resolve(userData))!==STORAGE_NAME||!(await samePath(userData,path.join(appData,STORAGE_NAME))))throw Error('Không xác định được kho dữ liệu riêng của ứng dụng.');
  if(platform==='darwin'&&!await samePath(userData,path.join(home,'Library','Application Support',STORAGE_NAME)))throw Error('Thư mục dữ liệu ứng dụng không hợp lệ.');
  if(platform==='darwin'&&!destination.endsWith('.app'))throw Error('Không xác định được gói ứng dụng cần gỡ.');
  if(platform==='darwin'){
   const id=(await exec('/usr/libexec/PlistBuddy',['-c','Print :CFBundleIdentifier',path.join(destination,'Contents','Info.plist')],{timeout:5000})).stdout.trim();
   if(id!==BUNDLE_ID)throw Error('Ứng dụng cần gỡ không khớp.');
   resolvedMacTarget=await resolveMacTarget();
  }
  const activeDest=platform==='darwin'?resolvedMacTarget:destination;
  if(activeDest!=='__SKIP_APP__'){
   const shared=[home,path.dirname(userData),path.parse(activeDest).root,...['Desktop','Downloads','Documents','Applications'].map(x=>path.join(home,x))];
   for(const root of shared)if(await samePath(root,activeDest))throw Error('Không thể xóa thư mục dùng chung.');
  }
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
     catch(e){if(![113,3].includes(e.code))throw e;active=false;break;}
     if(n===3&&await safe(plist))await exec('/bin/launchctl',['bootout','gui/'+uid,plist],{timeout:5000}).catch(()=>{});
     await new Promise(r=>setTimeout(r,n<4?Math.min(50,pollMs):pollMs));
    }
    if(active)throw Error('Chưa dừng được tiến trình proxy.');
    if(await safe(plist))await fs.unlink(plist);
   }
   for(const dir of proxyDirs){
    const pidFile=path.join(dir,'daemon.pid');if(!await safe(pidFile,{max:64}))continue;
    const pid=Number((await fs.readFile(pidFile,'utf8')).trim());if(!Number.isSafeInteger(pid)||pid<=1||pid===process.pid)continue;
    const owned=async()=>{
     try{
      const {stdout}=await exec('/bin/ps',['-ww','-p',String(pid),'-o','command='],{timeout:3000});
      const script=path.join(dir,'connector.mjs').normalize();
      const command=' '+stdout.trim().normalize()+' ';
      return command.includes(' '+script+' ')&&command.includes(' --daemon ');
     }catch(e){if(e.code===1)return false;throw e;}
    };
    if(await owned()){
     await exec('/bin/kill',['-TERM',String(pid)],{timeout:3000});
     for(let n=0;n<20&&await owned();n++)await new Promise(r=>setTimeout(r,200));
     if(await owned())throw Error('Proxy chưa dừng; giữ nguyên khóa để có thể thử gỡ lại.');
    }
   }
  }else{
   // PowerShell checks process ownership. A stale PID file can reference an unrelated app.
   const tmpDir=await fs.mkdtemp(path.join(os.tmpdir(),'codex-stop-'));
   try{
    const stopFile=path.join(tmpDir,'stop.ps1');
    const source=await fs.readFile(path.join(__dirname,'uninstall-helpers','stop-windows.ps1'),'utf8');
    await fs.writeFile(stopFile,source.startsWith('\uFEFF')?source:'\uFEFF'+source,{mode:0o600});
    await exec(ps,['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',stopFile],{env:{...process.env,CODEX_UNINSTALL_HOME:home,CODEX_UNINSTALL_APPDATA:appData},timeout:18000,windowsHide:true});
   }finally{await rawFs.rm(tmpDir,{recursive:true,force:true}).catch(()=>{});}
  }
 }
 async function prepare(){
  const plan=await preflight();
  // Restore routing before stopping the listener, so Codex never points at a dead proxy.
  await restoreConfig(home);await stopBackground();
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
  if(platform==='darwin'){command='/bin/bash';args=[plan.helper,String(process.pid),home,targetDest,path.join(home,'Library','Application Support',STORAGE_NAME)];}
  else{command=ps;args=['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',plan.helper];}
  const child=spawnProcess(command,args,{cwd:os.tmpdir(),env,detached:true,stdio:'ignore',windowsHide:true});
  await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});child.unref();
 }
 async function register(){
  if(platform!=='win32'||!packaged)return;
  const targetExe=await safe(registeredExe,{optional:true,max:Infinity})?registeredExe:executablePath;
  const values={DisplayName:'Quản lí token Codex',Publisher:'Huynh Hảo',UninstallString:'"'+targetExe+'" --uninstall',DisplayIcon:targetExe,InstallLocation:destination};
  for(const [name,value] of Object.entries(values))await exec(reg,['add',REGISTRY,'/v',name,'/t','REG_SZ','/d',value,'/f'],{windowsHide:true,timeout:5000});
  for(const name of ['NoModify','NoRepair'])await exec(reg,['add',REGISTRY,'/v',name,'/t','REG_DWORD','/d','1','/f'],{windowsHide:true,timeout:5000});
 }
 return {prepare,launch,register,preflight};
}
module.exports={restoreText,restoreConfig,discoverOrcaHomes,appUninstaller};
