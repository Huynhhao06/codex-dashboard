'use strict';
const fs=require('node:fs/promises');
const {constants}=require('node:fs');
let rawFs=fs;
try{const orig=require('original-fs');if(orig?.promises?.rm)rawFs=orig.promises;}catch{}
const os=require('node:os');
const path=require('node:path');
const {execFile,spawn}=require('node:child_process');
const {promisify}=require('node:util');
const {BUNDLE_ID}=require('./app-identity.cjs');
const {compare}=require('./updates.cjs');
const exec=promisify(execFile);
const within=(base,p)=>{const rel=path.relative(base,p);return !!rel&&!rel.startsWith('..')&&!path.isAbsolute(rel);};
function validateArchiveEntries(names){
 if(!names.length||names.length>50000)throw Error('Danh sách tệp cập nhật không hợp lệ.');
 for(const name of names)if(!name||name.startsWith('/')||name.includes('\\')||name.includes('\0')||name.split('/').includes('..')||/^[A-Za-z]:/.test(name))throw Error('Đường dẫn gói cập nhật không hợp lệ.');
 const roots=new Set(names.filter(n=>!n.startsWith('__MACOSX/')).map(n=>n.split('/')[0]));
 if(roots.size!==1)throw Error('Gói cập nhật phải chứa đúng một ứng dụng.');
 return [...roots][0];
}
async function safeDirectory(dir){
 const st=await rawFs.lstat(dir);if(!st.isDirectory()||st.isSymbolicLink())throw Error('Thư mục ứng dụng không hợp lệ.');
 if(typeof process.getuid==='function'&&st.uid!==process.getuid())throw Error('Cần đặt app trong thư mục thuộc quyền người dùng để tự cập nhật.');
}
function appInstaller({platform=process.platform,resourcesPath,executablePath,userData,packaged=true}){
 let prepared;
 const destination=platform==='darwin'?path.resolve(resourcesPath,'../..'):path.dirname(executablePath);
 async function prepare(file,manifest){
  if(!packaged||!['darwin','win32'].includes(platform))throw Error('Tự cài cập nhật chỉ dùng trong ứng dụng đã đóng gói.');
  if(destination.includes('/AppTranslocation/'))throw Error('Hãy chuyển app vào thư mục Applications rồi mở lại để bật tự cập nhật.');
  await safeDirectory(destination);const parent=path.dirname(destination);
  await fs.access(parent,constants.W_OK);
  const parentStat=await fs.lstat(parent);if(!parentStat.isDirectory()||parentStat.isSymbolicLink())throw Error('Thư mục cài đặt không hợp lệ.');
  if(platform==='darwin'&&!destination.endsWith('.app'))throw Error('Không xác định được ứng dụng cần cập nhật.');
  const job=await fs.mkdtemp(path.join(parent,'.codex-update-'));await fs.chmod(job,0o700);
  try{
   const extracted=path.join(job,'new');await fs.mkdir(extracted,{mode:0o700});
   let root;
   if(platform==='darwin'){
    const listing=await exec('/usr/bin/unzip',['-Z1',file],{maxBuffer:8*1024*1024,timeout:30000});
    root=validateArchiveEntries(listing.stdout.trim().split('\n'));
    if(!root.endsWith('.app'))throw Error('Gói macOS không chứa ứng dụng.');
    await exec('/usr/bin/ditto',['-x','-k',file,extracted],{timeout:120000});
   }else{
    const ps=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
    // Paths are passed through environment values, never interpolated into PowerShell source.
    const script="[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.IO.Compression.FileSystem; $z=[IO.Compression.ZipFile]::OpenRead($env:CODEX_UPDATE_ARCHIVE); try { $z.Entries | ForEach-Object { $_.FullName } } finally { $z.Dispose() }";
    const listing=await exec(ps,['-NoProfile','-NonInteractive','-Command',script],{env:{...process.env,CODEX_UPDATE_ARCHIVE:file},timeout:30000,maxBuffer:8*1024*1024,windowsHide:true});
    root=validateArchiveEntries(listing.stdout.replace(/^\uFEFF/,'').trim().split(/\r?\n/));
    const extractScript="[Console]::OutputEncoding=[Text.Encoding]::UTF8; $ProgressPreference='SilentlyContinue'; Add-Type -AssemblyName System.IO.Compression.FileSystem; try { [IO.Compression.ZipFile]::ExtractToDirectory($env:CODEX_UPDATE_ARCHIVE,$env:CODEX_UPDATE_STAGE) } catch { Remove-Item -LiteralPath $env:CODEX_UPDATE_STAGE -Recurse -Force -ErrorAction SilentlyContinue; New-Item -ItemType Directory -Path $env:CODEX_UPDATE_STAGE -Force | Out-Null; Expand-Archive -LiteralPath $env:CODEX_UPDATE_ARCHIVE -DestinationPath $env:CODEX_UPDATE_STAGE -Force }";
    await exec(ps,['-NoProfile','-NonInteractive','-Command',extractScript],{env:{...process.env,CODEX_UPDATE_ARCHIVE:file,CODEX_UPDATE_STAGE:extracted},timeout:180000,windowsHide:true});
   }
   // ditto preserves Unicode filenames; unzip's text listing may use a different encoding.
   const roots=(await fs.readdir(extracted)).filter(n=>n!=='__MACOSX');
   if(roots.length!==1||(platform==='darwin'&&!roots[0].endsWith('.app')))throw Error('Gói cập nhật phải chứa đúng một ứng dụng.');
   const staged=path.join(extracted,roots[0]);await safeDirectory(staged);
   if(!within(await fs.realpath(job),await fs.realpath(staged)))throw Error('Gói cập nhật ra ngoài thư mục cho phép.');
   if(platform==='darwin'){
    await exec('/usr/bin/codesign',['--verify','--deep','--strict',staged],{timeout:60000});
    const plist=path.join(staged,'Contents/Info.plist');
    const id=(await exec('/usr/libexec/PlistBuddy',['-c','Print :CFBundleIdentifier',plist])).stdout.trim();
    const version=(await exec('/usr/libexec/PlistBuddy',['-c','Print :CFBundleShortVersionString',plist])).stdout.trim();
    if(id!==BUNDLE_ID||version!==manifest.version)throw Error('Danh tính hoặc phiên bản ứng dụng không khớp.');
   }else{
    const wantExe=path.basename(executablePath);
    const exactExe=path.join(staged,wantExe);
    const hasExact=await fs.access(exactExe).then(()=>true,()=>false);
    if(!hasExact){
     const entries=await fs.readdir(staged);
     const helpers=new Set(['chrome_crashpad_handler.exe','elevate.exe','squirrel.exe']);
     const candidates=entries.filter(e=>e.toLowerCase().endsWith('.exe')&&!helpers.has(e.toLowerCase()));
     const matched=candidates.find(e=>e.normalize('NFC')===wantExe.normalize('NFC'))||(candidates.length===1?candidates[0]:null);
     if(!matched)throw Error('Không tìm thấy tệp thực thi trong gói cập nhật Windows.');
     await fs.rename(path.join(staged,matched),exactExe);
    }
   }
   await fs.mkdir(userData,{recursive:true,mode:0o700});
   const helper=path.join(job,platform==='darwin'?'apply.sh':'apply.ps1');
   if(platform==='darwin'){
    await fs.copyFile(path.join(__dirname,'update-helpers','apply-mac.sh'),helper);
   }else{
    const psSrc=await fs.readFile(path.join(__dirname,'update-helpers','apply-windows.ps1'),'utf8');
    await fs.writeFile(helper,psSrc.startsWith('\uFEFF')?psSrc:'\uFEFF'+psSrc,'utf8');
   }
   await fs.chmod(helper,0o700);
   await fs.writeFile(path.join(job,'receipt.json'),JSON.stringify({destination,version:manifest.version}),{mode:0o600,flag:'wx'});
   prepared={job,staged,destination,helper,version:manifest.version,backup:path.join(job,platform==='darwin'?'previous.app':'previous'),result:path.join(userData,'update-result.json')};
   return prepared;
  }catch(error){await rawFs.rm(job,{recursive:true,force:true}).catch(()=>{});throw error;}
 }
 async function launch(file,manifest,{restart=false}={}){
  const p=prepared?.version===manifest.version?prepared:await prepare(file,manifest);
  let bin,args,env={...process.env};
  if(platform==='darwin'){
   bin='/bin/bash';args=[p.helper,String(process.pid),p.staged,p.destination,p.backup,p.result,p.version,restart?'1':'0',BUNDLE_ID];
  }else{
   bin=path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
   const names=['ParentPid','Staged','Destination','Backup','Result','Version','Restart','ExeName'];
   const values=[String(process.pid),p.staged,p.destination,p.backup,p.result,p.version,restart?'1':'0',path.basename(executablePath)];
   names.forEach((name,i)=>{env['CODEX_UPDATE_'+name]=values[i];});
   args=['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',p.helper];
  }
  // The helper only installs this verified archive after the parent exits; no server commands.
  const child=spawn(bin,args,{cwd:os.tmpdir(),detached:true,stdio:'ignore',windowsHide:true,env});
  await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});child.unref();return p;
 }
 async function cleanup(version){
  // Only remove this app's successful/obsolete staging jobs, never arbitrary directories.
  const parent=path.dirname(destination);
  for(const name of await fs.readdir(parent).catch(()=>[])){
   if(!/^\.codex-update-[A-Za-z0-9]+$/.test(name))continue;
   const dir=path.join(parent,name);
   try{
    await safeDirectory(dir);
    const receipt=path.join(dir,'receipt.json'),st=await rawFs.lstat(receipt);
    if(!st.isFile()||st.isSymbolicLink()||st.size>4096)continue;
    const data=JSON.parse(await fs.readFile(receipt,'utf8'));
    if(data.destination===destination&&compare(data.version,version)<=0)await rawFs.rm(dir,{recursive:true,force:true}).catch(()=>{});
   }catch{}
  }
 }
 return {prepare,launch,cleanup};
}
module.exports={appInstaller,validateArchiveEntries,within};
