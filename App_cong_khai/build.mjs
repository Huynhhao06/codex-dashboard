import {packager} from '@electron/packager';
import {mkdtemp,rm,copyFile,mkdir,readFile,writeFile,lstat} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=dirname(fileURLToPath(import.meta.url));
const files=["codex-profile.cjs", "journal-report.cjs", "local-logs.cjs", "log-worker.cjs", "main.cjs", "preload.cjs", "release-notes.json", "request-detail-ipc.cjs", "request-detail.cjs", "assets/app-icon.png", "ui/index.html", "ui/desktop.css", "ui/desktop.js", "ui/notifications.js", "ui/request-details.js", "ui/pickers.js", "ui/rail.js",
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
 const {name,version,productName,main,description,devDependencies}=JSON.parse(await readFile(join(root,'package.json'),'utf8'));
 await writeFile(join(dir,'package.json'),JSON.stringify({name,version,productName,main,description}));
 const locations=await packager({dir,tmpdir:packagerTemp,out:join(root,'dist'),name:productName,asar:true,overwrite:true,prune:false,
   appBundleId:'site.huynhhao.codex.dashboard.standalone',win32metadata:{ProductName:productName,FileDescription:productName},icon:join(root,'assets','app-icon'),executableName:productName,electronVersion:devDependencies.electron,...configs[selected]});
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
