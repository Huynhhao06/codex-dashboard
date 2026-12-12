import {BUNDLE_ID} from './app-identity.cjs';
import {packager} from '@electron/packager';
import {mkdtemp,rm,copyFile,mkdir,readFile,readdir,rename,writeFile,lstat} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildWindowsStubLauncher} from './scripts/build-win-launcher.mjs';
import {signWindowsExecutable} from './scripts/authenticode-sign.mjs';

const root=dirname(fileURLToPath(import.meta.url));
const files=['release-notes.json','update-events.cjs','trash-monitor.cjs','uninstall.cjs','uninstall-helpers/remove-mac.sh','uninstall-helpers/remove-windows.ps1','uninstall-helpers/stop-windows.ps1','app-identity.cjs','assets/app-icon.png','assets/app-icon.ico','main.cjs','local-logs.cjs','request-detail.cjs','request-detail-ipc.cjs','log-worker.cjs','journal-report.cjs','preload.cjs','wallet.cjs','device-signer.cjs','proxy-connector.cjs','updates.cjs','update-installer.cjs','zip-extract.cjs','update-helpers/apply-mac.sh','update-helpers/apply-windows.ps1','codex-profile.cjs','release-config.json','ui/index.html','ui/desktop.css','ui/desktop.js','ui/notifications.js','ui/admin.js','ui/request-details.js','ui/pickers.js','ui/rail.js',
 ...['DM-Sans.ttf','DM-Sans-OFL.txt','Manrope-Vietnamese.ttf','Manrope-OFL.txt','classic-portal.css','classic-theme.css','dashboard-style.css','style.css'].map(x=>'ui/assets/'+x)];
const configs={mac:{platform:'darwin',arch:'arm64'},windows:{platform:'win32',arch:'x64'}};
const selected=process.argv[2]||({darwin:'mac',win32:'windows'}[process.platform]);
if(!configs[selected])throw Error('Chọn mac hoặc windows.');

function buildCompatShimAsar(version,name){
 const payload=Buffer.from(JSON.stringify({name:name+'-root',version,private:true})+'\n','utf8');
 const indexJson=Buffer.from(JSON.stringify({files:{'package.json':{size:payload.length,offset:'0'}}}),'utf8');
 const alignedJsonLen=(indexJson.length+3)&~3;
 const headerPicklePayloadLen=4+alignedJsonLen;
 const totalHeaderPickleLen=4+headerPicklePayloadLen;
 const header=Buffer.alloc(8+totalHeaderPickleLen,0);
 header.writeUInt32LE(4,0);
 header.writeUInt32LE(totalHeaderPickleLen,4);
 header.writeUInt32LE(headerPicklePayloadLen,8);
 header.writeUInt32LE(indexJson.length,12);
 indexJson.copy(header,16);
 return Buffer.concat([header,payload]);
}

async function normalizeTreeNfc(dirPath){
 for(const entry of await readdir(dirPath,{withFileTypes:true})){
  let curName=entry.name;
  const nfcName=curName.normalize('NFC');
  let fullPath=join(dirPath,curName);
  if(curName!==nfcName){
   const tmpPath=join(dirPath,`.nfc-${process.pid}-${Math.random().toString(36).slice(2,8)}`);
   await rename(fullPath,tmpPath);
   fullPath=join(dirPath,nfcName);
   await rename(tmpPath,fullPath);
  }
  if(entry.isDirectory())await normalizeTreeNfc(fullPath);
 }
}

const dir=await mkdtemp(join(tmpdir(),'codex-public-app-'));
const packagerTemp=await mkdtemp(join(tmpdir(),'codex-packager-'));
try{
 for(const name of files){
   const src=join(root,name);if(!(await lstat(src)).isFile())throw Error('Expected a regular file: '+name);
   await mkdir(dirname(join(dir,name)),{recursive:true});await copyFile(src,join(dir,name));
 }
 if(process.argv.includes('--local')){
   const config=JSON.parse(await readFile(join(dir,'release-config.json'),'utf8'));
   config.siteOrigin='http://127.0.0.1:18787';config.identity=null;config.updateFeed=null;
   await writeFile(join(dir,'release-config.json'),JSON.stringify(config));
 }
 const {name,version,productName,main,description,devDependencies}=JSON.parse(await readFile(join(root,'package.json'),'utf8'));
 await writeFile(join(dir,'package.json'),JSON.stringify({name,version,productName,main,description}));
 const extraResource=[];
 if(selected==='mac'){const helper=join(dir,'trash-monitor');execFileSync('/usr/bin/clang',['-fobjc-arc','-fblocks','-framework','Foundation','-framework','AppKit','-mmacosx-version-min=12.0',join(root,'native/trash-monitor.m'),'-o',helper]);execFileSync('/usr/bin/codesign',['--force','--sign','-',helper]);extraResource.push(helper);}
 else if(selected==='windows'){extraResource.push(join(root,'assets','app-icon.ico'));}
 const packagerIcon=join(root,'assets',selected==='windows'?'app-icon.ico':'app-icon.icns');
 const locations=await packager({dir,tmpdir:packagerTemp,out:join(root,'dist'),name:productName,asar:true,overwrite:true,prune:false,extraResource,
   appBundleId:BUNDLE_ID,win32metadata:{ProductName:productName,FileDescription:productName},icon:packagerIcon,executableName:selected==='mac'?'Codex Dashboard':productName,electronVersion:devDependencies.electron,...configs[selected]});
 for(const location of locations){
   if(selected==='mac' && process.platform==='darwin'){
     const bundle=join(location,productName+'.app');
     execFileSync('/usr/libexec/PlistBuddy',['-c','Set :CFBundleDisplayName '+productName,join(bundle,'Contents','Info.plist')]);
     execFileSync('/usr/bin/codesign',['--force','--deep','--sign','-',bundle],{stdio:'inherit'});
     execFileSync('/usr/bin/codesign',['--verify','--deep','--strict',bundle],{stdio:'inherit'});
   }else if(selected==='windows'){

     const tempPayload=location+'.payload-'+process.pid;
     await rm(tempPayload,{recursive:true,force:true});
     await rename(location,tempPayload);
     await normalizeTreeNfc(tempPayload);
     const nfcLocation=join(dirname(location), (productName+'-win32-x64').normalize('NFC'));
     await mkdir(nfcLocation,{recursive:true});
     await rename(tempPayload,join(nfcLocation,'app-'+version));
     await buildWindowsStubLauncher({
       outFile:join(nfcLocation,productName.normalize('NFC')+'.exe'),
       version,
       productName:productName.normalize('NFC'),
       iconPath:join(root,'assets','app-icon.ico'),
       sourcePath:join(root,'native','win-launcher.c'),
     });
     await normalizeTreeNfc(nfcLocation);
     signWindowsExecutable(join(nfcLocation,'app-'+version,productName.normalize('NFC')+'.exe'));
     signWindowsExecutable(join(nfcLocation,productName.normalize('NFC')+'.exe'));
     await writeFile(join(nfcLocation,'current.json'),JSON.stringify({version},null,2)+'\n');
     await mkdir(join(nfcLocation,'resources'),{recursive:true});
     await writeFile(join(nfcLocation,'resources','app.asar'),buildCompatShimAsar(version,name));
   }
 }
 console.log(locations.join('\n'));
}finally{await rm(dir,{recursive:true,force:true,maxRetries:3});await rm(packagerTemp,{recursive:true,force:true,maxRetries:3});}
