import {BUNDLE_ID} from './app-identity.cjs';
import {packager} from '@electron/packager';
import {mkdtemp,rm,copyFile,mkdir,readFile,writeFile,lstat} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=dirname(fileURLToPath(import.meta.url));
const files=['release-notes.json','update-events.cjs','trash-monitor.cjs','uninstall.cjs','uninstall-helpers/remove-mac.sh','uninstall-helpers/remove-windows.ps1','uninstall-helpers/stop-windows.ps1','app-identity.cjs','assets/app-icon.png','main.cjs','local-logs.cjs','request-detail.cjs','request-detail-ipc.cjs','log-worker.cjs','journal-report.cjs','preload.cjs','wallet.cjs','device-signer.cjs','proxy-connector.cjs','updates.cjs','update-installer.cjs','update-helpers/apply-mac.sh','update-helpers/apply-windows.ps1','codex-profile.cjs','release-config.json','ui/index.html','ui/desktop.css','ui/desktop.js','ui/notifications.js','ui/admin.js','ui/request-details.js','ui/pickers.js','ui/rail.js',
 ...['DM-Sans.ttf','DM-Sans-OFL.txt','Manrope-Vietnamese.ttf','Manrope-OFL.txt','classic-portal.css','classic-theme.css','dashboard-style.css','style.css'].map(x=>'ui/assets/'+x)];
const configs={mac:{platform:'darwin',arch:'arm64'},windows:{platform:'win32',arch:'x64'}};
const selected=process.argv[2]||({darwin:'mac',win32:'windows'}[process.platform]);
if(!configs[selected])throw Error('Chọn mac hoặc windows.');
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
 const locations=await packager({dir,tmpdir:packagerTemp,out:join(root,'dist'),name:productName,asar:true,overwrite:true,prune:false,extraResource,
   appBundleId:BUNDLE_ID,win32metadata:{ProductName:productName,FileDescription:productName},icon:join(root,'assets','app-icon'),executableName:selected==='mac'?'Codex Dashboard':productName,electronVersion:devDependencies.electron,...configs[selected]});
 for(const location of locations){
   if(selected==='mac' && process.platform==='darwin'){
     const bundle=join(location,productName+'.app');
     execFileSync('/usr/libexec/PlistBuddy',['-c','Set :CFBundleDisplayName '+productName,join(bundle,'Contents','Info.plist')]);
     execFileSync('/usr/bin/codesign',['--force','--deep','--sign','-',bundle],{stdio:'inherit'});
     execFileSync('/usr/bin/codesign',['--verify','--deep','--strict',bundle],{stdio:'inherit'});
   }
 }
 console.log(locations.join('\n'));
}finally{await rm(dir,{recursive:true,force:true,maxRetries:3});await rm(packagerTemp,{recursive:true,force:true,maxRetries:3});}
