// Run on the macOS build host after both builds. All update destinations are disposable.
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,readFile,writeFile,rm,readdir,rename} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {extractFile,listPackage} from '@electron/asar';
import {existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {appInstaller} from '../update-installer.cjs';
const serverRoot=[new URL('../../Web_Server/',import.meta.url),new URL('../../../proxy-token-server-private/',import.meta.url)].map(u=>fileURLToPath(u)).find(p=>existsSync(p));
const {serveDesktopDownload}=await import(pathToFileURL(join(serverRoot,'Mã_Nguồn/may-chu/desktop-downloads.mjs')).href);

const root=dirname(dirname(fileURLToPath(import.meta.url))),dist=join(root,'dist');
const {productName,version}=JSON.parse(await readFile(join(root,'package.json')));
const temp=await mkdtemp(join(tmpdir(),'Kiểm tra ứng dụng '.normalize('NFD')));
const run=(tool,args)=>execFileSync(tool,args,{timeout:180000,encoding:'utf8',windowsHide:true});
const digest=async stream=>{
 const h=createHash('sha256');
 for await (const chunk of stream)h.update(chunk);
 return h.digest('hex');
};
const hash=file=>digest(createReadStream(file));
async function same(a,b){assert.equal(await hash(a),await hash(b),a);}
async function checkAsar(file){
 const files=listPackage(file).map(f=>f.replace(/^[/\\]/,'').replaceAll('\\','/'));
 const expected=(await readdir(join(root,'ui'),{recursive:true,withFileTypes:true}))
   .filter(f=>f.isFile()&&!f.name.startsWith('.')).map(f=>join(f.parentPath,f.name).slice(root.length+1));
 const modules=(await readdir(root)).filter(f=>f.endsWith('.cjs'));
 for(const src of [...expected,...modules,'release-config.json','release-notes.json','assets/app-icon.png','assets/app-icon.ico',
   'update-helpers/apply-mac.sh','uninstall-helpers/remove-mac.sh','uninstall-helpers/stop-windows.ps1','uninstall-helpers/remove-windows.ps1']){
   assert(files.includes(src),src);
   assert(extractFile(file,src).equals(await readFile(join(root,src))),src);
 }
 assert.equal(JSON.parse(extractFile(file,'package.json')).version,version);
 const html=extractFile(file,'ui/index.html').toString();
 const ids=Array.from(html.matchAll(/\sid="([^"]+)"/g),m=>m[1]);
 assert.equal(new Set(ids).size,ids.length);
 for(const directive of ["default-src 'none'","style-src 'self'","script-src 'self'","font-src 'self'","img-src 'self'","connect-src 'none'"])assert(html.includes(directive));
 assert(!files.some(f=>/^(?:test|node_modules|work)\/|\.(?:sqlite|key|pem|env|pfx)$/.test(f)));
 console.log('ASAR',expected.length,'UI files,',modules.length,'runtime modules,',ids.length,'unique IDs and CSP verified');
}
async function checkMac(){
 const file=join(dist,'Codex-Dashboard-mac-arm64.zip');
 const appName=productName+'.app';
 const oldApp=join(temp,appName);
 await mkdir(oldApp);
 const installer=appInstaller({platform:'darwin',resourcesPath:join(oldApp,'Contents/Resources'),userData:join(temp,'mac-data')});
 const plan=await installer.prepare(file,{version,sha256:await hash(file)});
 const resources=join(plan.staged,'Contents/Resources');
 const built=join(dist,productName+'-darwin-arm64',appName);
 run('/usr/bin/codesign',['--verify','--deep','--strict',built]);
 await same(join(built,'Contents/Resources/app.asar'),join(resources,'app.asar'));
 await same(join(root,'assets/app-icon.icns'),join(resources,'electron.icns'));
 await checkAsar(join(resources,'app.asar'));
 const helper=join(built,'Contents/Resources/trash-monitor'),state=join(temp,'monitor.json');
 run(helper,['register',state,plan.staged]);
 const trash=join(temp,'.Trash');
 await mkdir(trash);
 await rename(plan.staged,join(trash,appName));
 const inspect=()=>JSON.parse(run(helper,['inspect',state]));
 assert.equal(inspect().trashed,true);
 run(helper,['recover',state]);
 assert.equal(inspect().trashed,false);
 run('/usr/bin/codesign',['--verify','--deep','--strict',plan.staged]);
 console.log('macOS ARM64 archive staged and verified, bookmark recovery passed in temporary .Trash');
}
async function checkWin(){
 const file=join(dist,'Codex-Dashboard-windows-x64.zip');
 const setup=join(dist,'Codex-Dashboard-windows-x64.exe');
 const exe=productName+'.exe',folder='app-'+version;
 const win=join(temp,'Windows'),prior='0.0.1';
 const oldExe=join(win,'app-'+prior,exe);
 await mkdir(dirname(oldExe),{recursive:true});
 await writeFile(oldExe,'fixture');
 const installer=appInstaller({platform:'win32',executablePath:oldExe,userData:join(temp,'win-data')});
 await installer.prepare(file,{version,sha256:await hash(file)});
 const pointer=JSON.parse(await readFile(join(win,'current.json')));
 assert.deepEqual(pointer,{version,previousVersion:prior});
 assert.equal(await readFile(oldExe,'utf8'),'fixture');
 const unpacked=join(temp,'NSIS'),built=join(dist,productName+'-win32-x64');
 run(process.env.SEVEN_ZIP||'7zz',['x','-y','-o'+unpacked,setup]);
 await same(join(unpacked,'current.json.next'),join(built,'current.json'));
 for(const path of [exe,'resources/app.asar',folder+'/'+exe,folder+'/resources/app.asar',folder+'/resources/app-icon.ico']){
  await same(join(unpacked,path),join(built,path));
  await same(join(win,path),join(built,path));
 }
 await same(join(root,'assets/app-icon.ico'),join(win,folder,'resources/app-icon.ico'));
 await checkAsar(join(unpacked,folder,'resources/app.asar'));
 for(const path of [exe,folder+'/'+exe]){
  const pe=await readFile(join(unpacked,path));
  assert.equal(pe.readUInt16LE(pe.readUInt32LE(60)+4),0x8664);
 }
 await installer.discard({version,channel:'beta'});
 assert.equal(JSON.parse(await readFile(join(win,'current.json'))).version,prior);
 console.log('Windows x64 ZIP and NSIS match, side-by-side pointer and rollback passed on the build host');
}
async function checkDownloads(){
 const server=createServer(async(req,res)=>{if(!await serveDesktopDownload(req,res,req.url,{DESKTOP_RELEASE_DIR:dist}))res.writeHead(404).end();});
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 try{
  for(const [route,asset] of [['mac','mac-arm64.zip'],['windows','windows-x64.exe']]){
   const response=await fetch('http://127.0.0.1:'+server.address().port+'/tai/'+route);
   assert.equal(response.status,200);
   assert.equal(await digest(response.body),await hash(join(dist,'Codex-Dashboard-'+asset)));
   console.log('GET /tai/'+route,'matches',asset);
  }
 }finally{await new Promise(done=>server.close(done));}
}
try{
 const results=await Promise.allSettled([checkMac(),checkWin(),checkDownloads()]);
 for(const r of results)if(r.status==='rejected'){console.error(r.reason);process.exitCode=1;}
}finally{await rm(temp,{recursive:true,force:true,maxRetries:3});}

