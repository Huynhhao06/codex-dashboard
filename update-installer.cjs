'use strict';
const fs=require('node:fs/promises');
const {constants}=require('node:fs');
const {randomUUID}=require('node:crypto');
let rawFs=fs;
try{const orig=require('original-fs');if(orig?.promises?.rm)rawFs=orig.promises;}catch{}
const os=require('node:os');
const path=require('node:path');
const {execFile,spawn}=require('node:child_process');
const {promisify}=require('node:util');
const {BUNDLE_ID}=require('./app-identity.cjs');
const {compare,renameWithRetry,atomicWriteJson}=require('./updates.cjs');
const {extractZipArchive}=require('./zip-extract.cjs');
const exec=promisify(execFile);
const APP_VER_DIR=/^app-((?:0|[1-9]\d{0,7})\.(?:0|[1-9]\d{0,7})\.(?:0|[1-9]\d{0,7}))$/;
const within=(base,p)=>{const rel=path.relative(base,p);return !!rel&&!rel.startsWith('..')&&!path.isAbsolute(rel);};

function validateArchiveEntries(names){
 if(!names.length||names.length>50000)throw Error('Danh sách tệp cập nhật không hợp lệ.');
 for(const name of names)if(!name||name.startsWith('/')||name.includes('\\')||name.includes('\0')||name.split('/').includes('..')||/^[A-Za-z]:/.test(name))throw Error('Đường dẫn gói cập nhật không hợp lệ.');
 const roots=new Set(names.filter(n=>!n.startsWith('__MACOSX/')).map(n=>n.split('/')[0]));
 if(roots.size!==1)throw Error('Gói cập nhật phải chứa đúng một ứng dụng.');
 return [...roots][0];
}

function resolveWindowsLayout(executablePath,env=process.env){
 const exeDir=path.dirname(executablePath);
 const exeName=path.basename(executablePath);
 const match=APP_VER_DIR.exec(path.basename(exeDir));
 if(match){
  const installRoot=path.dirname(exeDir);
  return {
   sideBySide:true,
   currentVersionFromDir:match[1],
   currentAppDir:exeDir,
   installRoot,
   exeName,
   launcherExe:env?.CODEX_LAUNCHER_PATH||path.join(installRoot,exeName),
  };
 }
 return {
  sideBySide:false,
  currentVersionFromDir:null,
  currentAppDir:exeDir,
  installRoot:exeDir,
  exeName,
  launcherExe:executablePath,
 };
}

async function safeDirectory(dir){
 const st=await rawFs.lstat(dir);if(!st.isDirectory()||st.isSymbolicLink())throw Error('Thư mục ứng dụng không hợp lệ.');
 if(typeof process.getuid==='function'&&st.uid!==process.getuid())throw Error('Cần đặt app trong thư mục thuộc quyền người dùng để tự cập nhật.');
}

function appInstaller({platform=process.platform,resourcesPath,executablePath,userData,packaged=true,execImpl=exec,spawnImpl=spawn,extractImpl=extractZipArchive}){
 let prepared;
 const winLayout=platform==='win32'?resolveWindowsLayout(executablePath):null;
 const destination=platform==='darwin'?path.resolve(resourcesPath,'../..'):winLayout?.installRoot;
 const move=(from,to,options)=>renameWithRetry(from,to,{...options,io:rawFs});

 async function assertWindowsRootWritable(dir){
  const probe=path.join(dir,'.codex-write-'+process.pid+'-'+randomUUID().slice(0,8));
  try{
   await rawFs.writeFile(probe,'',{flag:'wx',mode:0o600});
  }catch(e){
   if(['EACCES','EPERM','EROFS'].includes(e?.code)){
    throw Error('Thư mục ứng dụng không có quyền ghi. Hãy đặt ứng dụng trong thư mục cá nhân để cập nhật ngầm.');
   }
   throw e;
  }finally{
   await rawFs.unlink(probe).catch(()=>{});
  }
 }

 async function validateWindowsPayloadDir(payloadDir){
  const wantExe=winLayout.exeName;
  const exactExe=path.join(payloadDir,wantExe);
  const hasExact=await rawFs.access(exactExe).then(()=>true,()=>false);
  if(!hasExact){
   const entries=await rawFs.readdir(payloadDir);
   const helpers=new Set(['chrome_crashpad_handler.exe','elevate.exe','squirrel.exe']);
   const candidates=entries.filter(e=>e.toLowerCase().endsWith('.exe')&&!helpers.has(e.toLowerCase()));
   const matched=candidates.find(e=>e.normalize('NFC')===wantExe.normalize('NFC'))||(candidates.length===1?candidates[0]:null);
   if(!matched)throw Error('Không tìm thấy tệp thực thi trong gói cập nhật Windows.');
   await move(path.join(payloadDir,matched),exactExe);
  }
  const exeStat=await rawFs.lstat(exactExe);
  if(!exeStat.isFile()||exeStat.isSymbolicLink()||!exeStat.size)throw Error('Tệp thực thi Windows không hợp lệ.');
  await safeDirectory(path.join(payloadDir,'resources'));
  const asarStat=await rawFs.lstat(path.join(payloadDir,'resources','app.asar')).catch(()=>null);
  if(!asarStat||!asarStat.isFile()||asarStat.isSymbolicLink()||!asarStat.size)throw Error('Thiếu resources/app.asar trong gói cập nhật Windows.');
 }

 async function isWindowsVersionInstalled(version){
  const versionDir=path.join(destination,'app-'+version);
  try{
   await safeDirectory(versionDir);
   await validateWindowsPayloadDir(versionDir);
   return versionDir;
  }catch{
   return null;
  }
 }

 async function readCurrentPointer(){
  try{
   const curPath=path.join(destination,'current.json');
   const st=await rawFs.lstat(curPath);
   if(!st.isFile()||st.isSymbolicLink()||st.size>4096)return null;
   const parsed=JSON.parse(await rawFs.readFile(curPath,'utf8'));
   return typeof parsed?.version==='string'&&APP_VER_DIR.test('app-'+parsed.version)?parsed:null;
  }catch(error){
   if(error.code==='ENOENT'||error instanceof SyntaxError)return null;
   throw error;
  }
 }

 async function writeCommittedCurrentJson(nextVersion){
  const pointer=await readCurrentPointer();
  if(pointer?.version===nextVersion)return;
  const prevVer=pointer?.version||winLayout.currentVersionFromDir;
  const payload=prevVer&&prevVer!==nextVersion
   ?{version:nextVersion,previousVersion:prevVer}
   :{version:nextVersion};
  await atomicWriteJson(path.join(destination,'current.json'),payload,rawFs);
 }

 async function prepareWindowsSideBySide(file,manifest,signal){
  await assertWindowsRootWritable(destination);
  if(winLayout.currentVersionFromDir===manifest.version)throw Error('Phiên bản đích trùng với thư mục đang chạy.');
  // A slot from an earlier process or a different channel is not proof of a verified download.
  const reuse=!manifest.sha256||(prepared?.version===manifest.version&&prepared.sha256===manifest.sha256);
  const existingDir=reuse&&await isWindowsVersionInstalled(manifest.version);
  if(existingDir){
   signal?.throwIfAborted();
   await writeCommittedCurrentJson(manifest.version);
   prepared={
    mode:'side-by-side',
    installedLive:true,
    installRoot:destination,
    appDir:existingDir,
    targetExe:path.join(existingDir,winLayout.exeName),
    launcherExe:path.join(destination,winLayout.exeName),
    version:manifest.version,
    sha256:manifest.sha256||prepared?.sha256,
   };
   return prepared;
  }

  const stageJob=await rawFs.mkdtemp(path.join(destination,'.codex-stage-'));
  try{
   const extracted=path.join(stageJob,'new');
   await rawFs.mkdir(extracted,{recursive:true,mode:0o700});
   await extractImpl(file,extracted,{validateNames:validateArchiveEntries,signal});
   signal?.throwIfAborted();
   const roots=(await rawFs.readdir(extracted)).filter(n=>n!=='__MACOSX');
   if(roots.length!==1)throw Error('Gói cập nhật phải chứa đúng một ứng dụng.');
   const archiveRoot=path.join(extracted,roots[0]);
   await safeDirectory(archiveRoot);
   if(!within(await rawFs.realpath(stageJob),await rawFs.realpath(archiveRoot)))throw Error('Gói cập nhật ra ngoài thư mục cho phép.');

   const nestedAppDir=path.join(archiveRoot,'app-'+manifest.version);
   const hasNested=await rawFs.lstat(nestedAppDir).then(st=>st.isDirectory()&&!st.isSymbolicLink(),()=>false);
   const stagedPayload=hasNested?nestedAppDir:archiveRoot;
   await validateWindowsPayloadDir(stagedPayload);

   const targetAppDir=path.join(destination,'app-'+manifest.version);
   if(path.resolve(targetAppDir)===path.resolve(winLayout.currentAppDir)){
    throw Error('Phiên bản đích trùng với thư mục đang chạy.');
   }
   // Keep any prior slot intact if the replacement fails while a scanner holds a lock.
   const backup=path.join(stageJob,'backup');
   let moved=false;
   try{await move(targetAppDir,backup);moved=true;}catch(e){if(e.code!=='ENOENT')throw e;}
   try{await move(stagedPayload,targetAppDir);}
   catch(error){
    if(moved)await move(backup,targetAppDir);
    throw error;
   }

   // Best-effort refresh of unlocked root Stub Launcher & 300B compat shim when archive is side-by-side
   if(hasNested&&winLayout.sideBySide){
    const incomingStub=path.join(archiveRoot,winLayout.exeName);
    const hasStub=await rawFs.lstat(incomingStub).then(st=>st.isFile()&&!st.isSymbolicLink(),()=>false);
    if(hasStub){
     const rootStub=path.join(destination,winLayout.exeName);
     const tmpStub=rootStub+'.next-'+randomUUID().slice(0,8);
     try{
      await move(incomingStub,tmpStub);
      await move(tmpStub,rootStub,{retries:10,delayMs:200});
     }catch{
      await rawFs.unlink(tmpStub).catch(()=>{});
     }
    }
    const incomingRootAsar=path.join(archiveRoot,'resources','app.asar');
    const hasRootAsar=await rawFs.lstat(incomingRootAsar).then(st=>st.isFile()&&!st.isSymbolicLink(),()=>false);
    if(hasRootAsar){
     const rootResDir=path.join(destination,'resources');
     await rawFs.mkdir(rootResDir,{recursive:true}).catch(()=>{});
     const dstAsar=path.join(rootResDir,'app.asar');
     try{
      await safeDirectory(rootResDir);
      await move(incomingRootAsar,dstAsar,{retries:10,delayMs:200});
     }catch{}
    }
   }

   signal?.throwIfAborted();
   await writeCommittedCurrentJson(manifest.version);
   prepared={
    mode:'side-by-side',
    installedLive:true,
    installRoot:destination,
    appDir:targetAppDir,
    sha256:manifest.sha256,
    targetExe:path.join(targetAppDir,winLayout.exeName),
    launcherExe:winLayout.sideBySide?path.join(destination,winLayout.exeName):path.join(targetAppDir,winLayout.exeName),
    version:manifest.version,
   };
   return prepared;
  }finally{
   await rawFs.rm(stageJob,{recursive:true,force:true,maxRetries:15,retryDelay:200}).catch(()=>{});
  }
 }

 async function prepareMac(file,manifest){
  if(destination.includes('/AppTranslocation/'))throw Error('Hãy chuyển app vào thư mục Applications rồi mở lại để bật tự cập nhật.');
  if(!destination.endsWith('.app'))throw Error('Không xác định được ứng dụng cần cập nhật.');
  const parent=path.dirname(destination);
  await fs.access(parent,constants.W_OK);
  const parentStat=await fs.lstat(parent);
  if(!parentStat.isDirectory()||parentStat.isSymbolicLink())throw Error('Thư mục cài đặt không hợp lệ.');

  if(prepared?.version===manifest.version&&prepared.sha256===manifest.sha256){
   try{
    await safeDirectory(prepared.staged);
    return prepared;
   }catch{prepared=null;}
  }

  for(const oldName of await fs.readdir(parent).catch(()=>[])){
   if(!/^\.codex-update-[A-Za-z0-9_-]+$/.test(oldName))continue;
   const oldDir=path.join(parent,oldName);
   try{
    const stReceipt=await rawFs.lstat(path.join(oldDir,'receipt.json')).catch(()=>null);
    if(stReceipt?.isFile()&&!stReceipt.isSymbolicLink()&&stReceipt.size<=4096){
     const rec=JSON.parse(await fs.readFile(path.join(oldDir,'receipt.json'),'utf8'));
     if(rec.destination===destination&&rec.version!==manifest.version){
      await rawFs.rm(oldDir,{recursive:true,force:true}).catch(()=>{});
     }
    }
   }catch{}
  }

  const job=await fs.mkdtemp(path.join(parent,'.codex-update-'));
  await fs.chmod(job,0o700);
  try{
   const extracted=path.join(job,'new');await fs.mkdir(extracted,{mode:0o700});
   const listing=await execImpl('/usr/bin/unzip',['-Z1',file],{maxBuffer:8*1024*1024,timeout:30000,env:{...process.env,LANG:'en_US.UTF-8',LC_ALL:'en_US.UTF-8'}});
   const root=validateArchiveEntries(listing.stdout.trim().split('\n'));
   if(!root.endsWith('.app'))throw Error('Gói macOS không chứa ứng dụng.');
   await execImpl('/usr/bin/ditto',['-x','-k',file,extracted],{timeout:120000});
   const roots=(await fs.readdir(extracted)).filter(n=>n!=='__MACOSX');
   if(roots.length!==1||!roots[0].endsWith('.app'))throw Error('Gói cập nhật phải chứa đúng một ứng dụng.');
   const staged=path.join(extracted,roots[0]);await safeDirectory(staged);
   if(!within(await fs.realpath(job),await fs.realpath(staged)))throw Error('Gói cập nhật ra ngoài thư mục cho phép.');
   await execImpl('/usr/bin/codesign',['--verify','--deep','--strict',staged],{timeout:60000});
   const plist=path.join(staged,'Contents/Info.plist');
   const id=(await execImpl('/usr/libexec/PlistBuddy',['-c','Print :CFBundleIdentifier',plist],{timeout:10000})).stdout.trim();
   const version=(await execImpl('/usr/libexec/PlistBuddy',['-c','Print :CFBundleShortVersionString',plist],{timeout:10000})).stdout.trim();
   if(id!==BUNDLE_ID||version!==manifest.version)throw Error('Danh tính hoặc phiên bản ứng dụng không khớp.');
   const helper=path.join(job,'apply.sh');
   await fs.copyFile(path.join(__dirname,'update-helpers','apply-mac.sh'),helper);
   await fs.chmod(helper,0o700);
   await fs.writeFile(path.join(job,'receipt.json'),JSON.stringify({destination,version:manifest.version,sha256:manifest.sha256||null}),{mode:0o600,flag:'wx'});
   prepared={mode:'mac-bundle',installedLive:false,job,staged,destination,helper,version:manifest.version,sha256:manifest.sha256,backup:path.join(job,'previous.app'),result:path.join(userData,'update-result.json')};
   return prepared;
  }catch(error){
   await rawFs.rm(job,{recursive:true,force:true}).catch(()=>{});
   throw error;
  }
 }

 async function prepare(file,manifest,{signal}={}){
  if(!packaged||!['darwin','win32'].includes(platform))throw Error('Tự cài cập nhật chỉ dùng trong ứng dụng đã đóng gói.');
  if(typeof manifest?.version!=='string'||!APP_VER_DIR.test('app-'+manifest.version))throw Error('Phiên bản không hợp lệ.');
  signal?.throwIfAborted();
  await safeDirectory(destination);
  await fs.mkdir(userData,{recursive:true,mode:0o700});
  if(platform==='win32')return prepareWindowsSideBySide(file,manifest,signal);
  return prepareMac(file,manifest);
 }

 async function discard(manifest){
  if(manifest?.channel!=='beta'||!APP_VER_DIR.test('app-'+manifest.version))return;
  if(platform==='win32'&&winLayout.sideBySide&&winLayout.currentVersionFromDir!==manifest.version){
   const pointer=await readCurrentPointer();
   if(pointer?.version===manifest.version){
    // Do not keep the disabled beta as the launcher's fallback.
    await atomicWriteJson(path.join(destination,'current.json'),{version:winLayout.currentVersionFromDir},rawFs);
   }
  }
  if(prepared?.version!==manifest.version)return;
  if(prepared.mode==='mac-bundle')await rawFs.rm(prepared.job,{recursive:true,force:true});
  prepared=null;
 }

 async function launch(file,manifest,{restart=false}={}){
  const p=await prepare(file,manifest);
  if(platform==='win32'){
   // Side-by-side `app-<version>` + `current.json` are already atomically installed on disk!
   // On natural quit (`restart: false`), zero external processes or scripts are needed.
   if(!restart)return p;
   const hasLauncher=await rawFs.lstat(p.launcherExe).then(st=>st.isFile()&&!st.isSymbolicLink(),()=>false);
   const targetBin=hasLauncher?p.launcherExe:p.targetExe;
   const targetCwd=hasLauncher?path.dirname(p.launcherExe):p.appDir;
   const child=spawnImpl(targetBin,['--no-sbs-handoff'],{
    cwd:targetCwd,
    detached:true,
    stdio:'ignore',
    windowsHide:true,
    env:{...process.env,CODEX_INSTALL_ROOT:p.installRoot,CODEX_LAUNCHER_PATH:p.launcherExe},
   });
   await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});
   child.unref?.();
   return p;
  }
  const args=[p.helper,String(process.pid),p.staged,p.destination,p.backup,p.result,p.version,restart?'1':'0',BUNDLE_ID];
  const child=spawnImpl('/bin/bash',args,{cwd:os.tmpdir(),detached:true,stdio:'ignore',env:{...process.env}});
  await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});
  child.unref?.();
  return p;
 }

 async function cleanup(version){
  if(!packaged||!destination)return;
  if(platform==='win32'){
   // Remove old unlocked `app-<older>` version folders and temporary staging dirs
   for(const name of await rawFs.readdir(destination).catch(()=>[])){
    if(name.startsWith('.codex-stage-')||name.startsWith('.codex-update-')){
     await rawFs.rm(path.join(destination,name),{recursive:true,force:true}).catch(()=>{});
     continue;
    }
    const m=APP_VER_DIR.exec(name);
    if(!m)continue;
    const dirVer=m[1];
    const fullDir=path.join(destination,name);
    if(path.resolve(fullDir)===path.resolve(winLayout.currentAppDir))continue;
    if(compare(dirVer,version)<0){
     await rawFs.rm(fullDir,{recursive:true,force:true,maxRetries:3,retryDelay:150}).catch(()=>{});
    }
   }
   if(userData){
    await rawFs.rm(path.join(userData,'update-stage'),{recursive:true,force:true}).catch(()=>{});
   }
   return;
  }
  const parent=path.dirname(destination);
  for(const name of await fs.readdir(parent).catch(()=>[])){
   if(!/^\.codex-update-[A-Za-z0-9_-]+$/.test(name))continue;
   const dir=path.join(parent,name);
   try{
    await safeDirectory(dir);
    const receipt=path.join(dir,'receipt.json'),st=await rawFs.lstat(receipt).catch(()=>null);
    if(!st){
     const dirSt=await rawFs.lstat(dir).catch(()=>null);
     if(dirSt&&Date.now()-dirSt.mtimeMs>2*3600*1000){
      await rawFs.rm(dir,{recursive:true,force:true}).catch(()=>{});
     }
     continue;
    }
    if(!st.isFile()||st.isSymbolicLink()||st.size>4096)continue;
    const data=JSON.parse(await fs.readFile(receipt,'utf8'));
    if(data.destination===destination&&compare(data.version,version)<=0){
     await rawFs.rm(dir,{recursive:true,force:true}).catch(()=>{});
    }
   }catch{}
  }
 }

 return {prepare,launch,cleanup,discard};
}

module.exports={appInstaller,validateArchiveEntries,within,resolveWindowsLayout,APP_VER_DIR};
