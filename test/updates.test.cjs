const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const zlib=require('node:zlib');
const {generateKeyPairSync,sign,createHash}=require('node:crypto');
const {updateClient,verifyManifest,FIELDS}=require('../updates.cjs');
const {validateArchiveEntries,appInstaller,resolveWindowsLayout}=require('../update-installer.cjs');
const {extractZipArchive,readZipEntries}=require('../zip-extract.cjs');

function fixture(overrides={}){
 const pair=generateKeyPairSync('ed25519'),bytes=Buffer.from('verified test artifact');
 const feed={artifactOrigin:'https://updates.example',keys:{test:pair.publicKey}};
 const target={version:'0.2.6',platform:'darwin',arch:'arm64'};
 const manifest={artifactUrl:'https://updates.example/tai/releases/0.2.7/mac.zip',arch:'arm64',channel:'stable',keyId:'test',minimumClientVersion:'0.2.6',notes:'test',platform:'darwin',publishedAt:new Date().toISOString(),sha256:createHash('sha256').update(bytes).digest('hex'),sizeBytes:bytes.length,version:'0.2.7',...overrides};
 const signature=sign(null,Buffer.from('v2:release-manifest:'+JSON.stringify(Object.fromEntries(FIELDS.map(k=>[k,manifest[k]])))),pair.privateKey).toString('base64url');
 return {feed,target,bytes,result:{updateAvailable:true,manifest,signature}};
}
async function temp(t){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'update-test-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));return dir;}

// Minimal pure-Node ZIP builder (DEFLATE + UTF-8 EFS bit 11) for deterministic side-by-side tests
function makeTestZipBuffer(entries){
 const localParts=[],centralParts=[];
 let offset=0;
 for(const item of entries){
  const nameBuf=Buffer.from(item.name.normalize('NFC'),'utf8');
  const isDir=item.name.endsWith('/');
  const raw=isDir?Buffer.alloc(0):Buffer.from(item.content??'');
  const method=isDir||raw.length===0?0:8;
  const comp=method===8?zlib.deflateRawSync(raw):raw;
  const crc=isDir||raw.length===0?0:(zlib.crc32(raw)>>>0);

  const loc=Buffer.alloc(30+nameBuf.length);
  loc.writeUInt32LE(0x04034b50,0);
  loc.writeUInt16LE(20,4);
  loc.writeUInt16LE(0x0800,6);
  loc.writeUInt16LE(method,8);
  loc.writeUInt32LE(crc,14);
  loc.writeUInt32LE(comp.length,18);
  loc.writeUInt32LE(raw.length,22);
  loc.writeUInt16LE(nameBuf.length,26);
  nameBuf.copy(loc,30);
  localParts.push(loc,comp);

  const cen=Buffer.alloc(46+nameBuf.length);
  cen.writeUInt32LE(0x02014b50,0);
  cen.writeUInt16LE(0x0314,4);
  cen.writeUInt16LE(20,6);
  cen.writeUInt16LE(0x0800,8);
  cen.writeUInt16LE(method,10);
  cen.writeUInt32LE(crc,16);
  cen.writeUInt32LE(comp.length,20);
  cen.writeUInt32LE(raw.length,24);
  cen.writeUInt16LE(nameBuf.length,28);
  cen.writeUInt32LE((item.extAttr??((isDir?0o040755:0o100755)<<16))>>>0,38);
  cen.writeUInt32LE(offset,42);
  nameBuf.copy(cen,46);
  centralParts.push(cen);
  offset+=loc.length+comp.length;
 }
 const cdBuf=Buffer.concat(centralParts);
 const eocd=Buffer.alloc(22);
 eocd.writeUInt32LE(0x06054b50,0);
 eocd.writeUInt16LE(entries.length,8);
 eocd.writeUInt16LE(entries.length,10);
 eocd.writeUInt32LE(cdBuf.length,12);
 eocd.writeUInt32LE(offset,16);
 return Buffer.concat([...localParts,cdBuf,eocd]);
}

test('signed ZIP must match platform, host, newer version and minimum bootstrap version',()=>{
 const f=fixture();assert.equal(verifyManifest(f.result,f.feed,f.target),'.zip');
 for(const changes of [{artifactUrl:'https://untrusted.example/mac.zip'},{minimumClientVersion:'0.2.8'},{version:'0.2.5'},{arch:'x64'},{channel:'beta'},{publishedAt:'invalid'}]){const x=fixture(changes);assert.throws(()=>verifyManifest(x.result,x.feed,x.target));}
 assert.throws(()=>verifyManifest({...f.result,manifest:{...f.result.manifest,sha256:'0'.repeat(64)}},f.feed,f.target));
 assert.throws(()=>verifyManifest(f.result,{...f.feed,keys:{}},f.target));
});

test('download verifies content silently without required lock, restores ready state after restart, and rechecks before install',async t=>{
 const f=fixture(),directory=await temp(t);let requests=0,installed=0;
 const options={...f,origin:'https://updates.example',directory,fetcher:async url=>{requests++;return url.includes('/api/')?Response.json(f.result):new Response(f.bytes);},openInstaller:async(file,m)=>{installed++;assert.equal(await fs.readFile(file,'utf8'),f.bytes.toString());assert.equal(m.version,'0.2.7');}};
 const first=updateClient(options);await Promise.all([first.check(),first.check()]);assert.equal(requests,2);assert.equal(first.ready,true);
 assert.equal(first.silent,true);assert.equal(first.required,false);assert.equal(first.available,true);
 const restored=updateClient({...options,fetcher:()=>{throw Error('network must not be used');}});await restored.check();assert.equal(restored.ready,true);assert.equal(restored.required,false);
 await restored.install();assert.equal(installed,1);assert.equal(await restored.install(),false);
 const saved=JSON.parse(await fs.readFile(path.join(directory,'pending.json'),'utf8'));await fs.writeFile(path.join(directory,saved.name),'corrupted');
 await assert.rejects(first.install());assert.equal(installed,1);
});

test('tampered, oversized, failed network and disabled feeds do not execute installers',async t=>{
 for(const type of ['wrong','oversized','offline','paused']){
  const f=fixture(),directory=await temp(t);let installed=false;
  const u=updateClient({...f,origin:'https://updates.example',directory,fetcher:async url=>{if(type==='offline')throw Error();if(url.includes('/api/'))return Response.json(type==='paused'?{updateAvailable:false,paused:true}:f.result);return new Response(type==='oversized'?Buffer.alloc(1000):Buffer.from('bad'));},openInstaller:()=>{installed=true;}});
  await u.check();assert.equal(u.ready,false);assert.equal(u.required,false);await assert.rejects(u.install());assert.equal(installed,false);
 }
});

test('archive path traversal, absolute paths and multiple roots are rejected',()=>{
 assert.equal(validateArchiveEntries(['App.app/Contents/Info.plist','App.app/Contents/MacOS/App']),'App.app');
 for(const names of [['../outside'],['/tmp/a'],['C:\\bad'],['App.app/../../bad'],['One/a','Two/b'],[]])assert.throws(()=>validateArchiveEntries(names));
});

test('silent update cleans up legacy required.json/update-result.json and invokes onAvailable -> prepareInstaller -> onReady without modal lock',async t=>{
 const f=fixture(),base=await temp(t),directory=path.join(base,'updates'),resultPath=path.join(base,'update-result.json'),events=[];
 await fs.mkdir(directory,{recursive:true});
 await fs.writeFile(path.join(directory,'required.json'),'{"legacy":true}');
 await fs.writeFile(resultPath,'{"status":"failed","version":"0.2.7"}');
 const u=updateClient({...f,origin:'https://updates.example',directory,resultPath,onAvailable:async()=>events.push('available'),prepareInstaller:async()=>events.push('prepared'),onReady:async()=>events.push('ready'),fetcher:async url=>url.includes('/api/')?Response.json(f.result):new Response(f.bytes),openInstaller:async()=>{}});
 await u.check();
 assert.equal(u.required,false);
 assert.equal(u.available,true);
 assert.equal(u.ready,true);
 assert.deepEqual(events,['available','prepared','ready']);
 await assert.rejects(()=>fs.access(path.join(directory,'required.json')));
 await assert.rejects(()=>fs.access(resultPath));
});

test('failed prepareInstaller does not poison pending.json, never blocks user, and self-heals when next release is published',async t=>{
 const pair=generateKeyPairSync('ed25519');
 const feed={artifactOrigin:'https://updates.example',keys:{test:pair.publicKey}};
 const target={version:'0.2.13',platform:'win32',arch:'x64'};
 const makeRel=(ver,payload)=>{
  const bytes=Buffer.from(payload);
  const manifest={artifactUrl:`https://updates.example/tai/releases/${ver}/windows.zip`,arch:'x64',channel:'stable',keyId:'test',minimumClientVersion:'0.2.6',notes:'fix',platform:'win32',publishedAt:new Date().toISOString(),sha256:createHash('sha256').update(bytes).digest('hex'),sizeBytes:bytes.length,version:ver};
  const signature=sign(null,Buffer.from('v2:release-manifest:'+JSON.stringify(Object.fromEntries(FIELDS.map(k=>[k,manifest[k]])))),pair.privateKey).toString('base64url');
  return {bytes,result:{updateAvailable:true,manifest,signature}};
 };
 const bad14=makeRel('0.2.14','broken-encoding-zip');
 const good15=makeRel('0.2.15','utf8-efs-zip');
 let current=bad14;
 const directory=await temp(t);
 const u=updateClient({
  origin:'https://updates.example',feed,target,directory,
  fetcher:async url=>url.includes('/api/')?Response.json(current.result):new Response(current.bytes),
  prepareInstaller:async(_file,m)=>{if(m.version==='0.2.14')throw Error('Không tìm thấy tệp thực thi trong gói cập nhật Windows.');},
  openInstaller:async()=>{},
 });
 await u.check();
 assert.equal(u.ready,false);
 assert.equal(u.required,false);
 await assert.rejects(()=>fs.access(path.join(directory,'pending.json')));
 current=good15;
 await u.check();
 assert.equal(u.ready,true);
 assert.equal(u.version,'0.2.15');
});

test('pure-Node zip-extract extracts Vietnamese NFC UTF-8 archives, verifies CRC-32, and rejects symlinks',async t=>{
 const root=await temp(t);
 const zipPath=path.join(root,'valid.zip');
 const zipBuf=makeTestZipBuffer([
  {name:'Quản lí token Codex-win32-x64/'},
  {name:'Quản lí token Codex-win32-x64/Quản lí token Codex.exe',content:'stub-launcher-binary'},
  {name:'Quản lí token Codex-win32-x64/app-0.2.23/'},
  {name:'Quản lí token Codex-win32-x64/app-0.2.23/Quản lí token Codex.exe',content:'electron-runtime-0.2.23'},
  {name:'Quản lí token Codex-win32-x64/app-0.2.23/resources/app.asar',content:'asar-payload-0.2.23'},
 ]);
 await fs.writeFile(zipPath,zipBuf);
 const entries=await readZipEntries(zipPath);
 assert.equal(entries.length,5);

 const outDir=path.join(root,'out');
 const res=await extractZipArchive(zipPath,outDir,{validateNames:validateArchiveEntries});
 assert.equal(res.rootName,'Quản lí token Codex-win32-x64');
 assert.equal(await fs.readFile(path.join(outDir,'Quản lí token Codex-win32-x64','app-0.2.23','resources','app.asar'),'utf8'),'asar-payload-0.2.23');

 // Reject symlink entries inside ZIP
 const symZip=path.join(root,'symlink.zip');
 await fs.writeFile(symZip,makeTestZipBuffer([
  {name:'App/evil',content:'/etc/passwd',extAttr:(0o120777<<16)},
 ]));
 await assert.rejects(()=>readZipEntries(symZip),/symlink/);
});

test('Windows ZIP rejects reserved names, alternate streams, case-folded duplicates and invalid UTF-8',async t=>{
 const root=await temp(t),file=path.join(root,'bad.zip');
 for(const names of [['App/COM1.txt'],['App/nul'],['App/a:b'],['App/foo.'],['App/../file'],['App/Ảnh','App/ảnh']]){
  await fs.writeFile(file,makeTestZipBuffer(names.map(name=>({name,content:'test'}))));
  await assert.rejects(readZipEntries(file),/không hợp lệ|trùng/);
 }
 const bytes=makeTestZipBuffer([{name:'App/bad',content:'test'}]);
 bytes[bytes.lastIndexOf('bad')]=0xff;
 await fs.writeFile(file,bytes);
 await assert.rejects(readZipEntries(file),{code:'ERR_ENCODING_INVALID_ENCODED_DATA'});
});

test('Windows Side-by-Side appInstaller installs app-<newVer> live with ZERO PowerShell calls, leaves running app-<oldVer> untouched, and cleans up old version on next boot',async t=>{
 const {EventEmitter}=require('node:events');
 const root=await temp(t);
 const installRoot=path.join(root,'Quản lí token Codex-win32-x64');
 const runningDir=path.join(installRoot,'app-0.2.22');
 const userData=path.join(root,'AppData','Roaming','Codex Dashboard');
 await fs.mkdir(path.join(runningDir,'resources'),{recursive:true});
 await fs.writeFile(path.join(installRoot,'Quản lí token Codex.exe'),'stub-0.2.22');
 await fs.writeFile(path.join(installRoot,'current.json'),JSON.stringify({version:'0.2.22'}));
 await fs.writeFile(path.join(runningDir,'Quản lí token Codex.exe'),'locked-electron-0.2.22');
 await fs.writeFile(path.join(runningDir,'resources','app.asar'),'locked-asar-0.2.22');

 const layout=resolveWindowsLayout(path.join(runningDir,'Quản lí token Codex.exe'),{});
 assert.equal(layout.sideBySide,true);
 assert.equal(layout.installRoot,installRoot);

 // Build genuine deflated ZIP for 0.2.23 in Side-by-Side format
 const zipFile=path.join(root,'Codex-Dashboard-windows-x64.zip');
 await fs.writeFile(zipFile,makeTestZipBuffer([
  {name:'Quản lí token Codex-win32-x64/'},
  {name:'Quản lí token Codex-win32-x64/Quản lí token Codex.exe',content:'stub-0.2.23'},
  {name:'Quản lí token Codex-win32-x64/current.json',content:'{"version":"0.2.23"}\n'},
  {name:'Quản lí token Codex-win32-x64/resources/app.asar',content:'compat-shim-0.2.23'},
  {name:'Quản lí token Codex-win32-x64/app-0.2.23/Quản lí token Codex.exe',content:'electron-0.2.23'},
  {name:'Quản lí token Codex-win32-x64/app-0.2.23/resources/app.asar',content:'asar-0.2.23'},
 ]));

 let execCount=0,spawnCalls=[];
 const installerRunning=appInstaller({
  platform:'win32',
  resourcesPath:path.join(runningDir,'resources'),
  executablePath:path.join(runningDir,'Quản lí token Codex.exe'),
  userData,
  packaged:true,
  execImpl:async()=>{execCount++;throw Error('PowerShell/external exec must NEVER be called on Windows');},
  spawnImpl:(bin,args,opts)=>{
   spawnCalls.push({bin,args,opts});
   const child=new EventEmitter();child.unref=()=>{};setImmediate(()=>child.emit('spawn'));return child;
  },
 });

 const p=await installerRunning.prepare(zipFile,{version:'0.2.23',sha256:'a'.repeat(64)});
 assert.equal(execCount,0,'Windows Side-by-Side prepare must invoke zero external commands');
 assert.equal(p.installedLive,true);

 // Running app-0.2.22 was NEVER modified or locked, while app-0.2.23 + current.json + root stub are live!
 assert.equal(await fs.readFile(path.join(runningDir,'Quản lí token Codex.exe'),'utf8'),'locked-electron-0.2.22');
 assert.equal(await fs.readFile(path.join(installRoot,'app-0.2.23','Quản lí token Codex.exe'),'utf8'),'electron-0.2.23');
 assert.equal(await fs.readFile(path.join(installRoot,'app-0.2.23','resources','app.asar'),'utf8'),'asar-0.2.23');
 assert.equal(await fs.readFile(path.join(installRoot,'Quản lí token Codex.exe'),'utf8'),'stub-0.2.23');
 assert.equal(JSON.parse(await fs.readFile(path.join(installRoot,'current.json'),'utf8')).version,'0.2.23');

 // Natural quit (`restart: false`) spawns ZERO background scripts
 await installerRunning.launch(zipFile,{version:'0.2.23'},{restart:false});
 assert.equal(spawnCalls.length,0,'natural quit on Windows Side-by-Side must spawn zero helper processes');

 // Voluntary restart (`restart: true`) spawns the native root Stub Launcher directly (no PowerShell!)
 await installerRunning.launch(zipFile,{version:'0.2.23'},{restart:true});
 assert.equal(spawnCalls.length,1);
 assert.equal(spawnCalls[0].bin,path.join(installRoot,'Quản lí token Codex.exe'));

 // Next launch inside app-0.2.23 cleans up old app-0.2.22 automatically
 const newRunningDir=path.join(installRoot,'app-0.2.23');
 const installerNextBoot=appInstaller({
  platform:'win32',
  resourcesPath:path.join(newRunningDir,'resources'),
  executablePath:path.join(newRunningDir,'Quản lí token Codex.exe'),
  userData,
  packaged:true,
 });
 await installerNextBoot.cleanup('0.2.23');
 await assert.rejects(()=>fs.access(runningDir),'obsolete app-0.2.22 directory must be removed after 0.2.23 boots');
 await fs.access(path.join(newRunningDir,'Quản lí token Codex.exe'));
});

test('Native Win32 x64 Stub Launcher builds cleanly into a valid GUI PE32+ binary with KERNEL32/USER32 Unicode imports',{skip:process.platform!=='darwin'},async t=>{
 const root=await temp(t);
 const outExe=path.join(root,'Quản lí token Codex.exe');
 const {buildWindowsStubLauncher}=await import('../scripts/build-win-launcher.mjs');
 const built=await buildWindowsStubLauncher({outFile:outExe,version:'0.2.22'});
 assert.ok(built.bytes>32768 && built.bytes<262144);
 const buf=await fs.readFile(outExe);
 assert.equal(buf.subarray(0,2).toString('ascii'),'MZ');
 const peOff=buf.readUInt32LE(0x3c);
 assert.equal(buf.subarray(peOff,peOff+4).toString('ascii'),'PE\0\0');
 assert.equal(buf.readUInt16LE(peOff+4),0x8664,'Machine must be x86_64');
 assert.notEqual(buf.readUInt32LE(peOff+8),0,'TimeDateStamp must be non-zero to avoid AV packer=0 heuristics');
 assert.equal(buf.readUInt16LE(peOff+22)&0x0001,0,'IMAGE_FILE_RELOCS_STRIPPED must NOT be set');
 assert.equal(buf.readUInt16LE(peOff+24),0x020b,'Magic must be PE32+');
 assert.equal(buf.readUInt16LE(peOff+24+68),2,'Subsystem must be WINDOWS_GUI (no console flash)');
 assert.equal(buf.readUInt16LE(peOff+24+70),0x8160,'DllCharacteristics must enable HIGH_ENTROPY_VA + DYNAMIC_BASE + NX_COMPAT');
 const numSec=buf.readUInt16LE(peOff+6);
 const optSize=buf.readUInt16LE(peOff+20);
 const optOff=peOff+24;
 const entryRva=buf.readUInt32LE(optOff+16);
 const sizeOfHeaders=buf.readUInt32LE(optOff+60);
 const secTableOff=optOff+optSize;
 assert.ok(numSec>=5,'PE32+ stub must include .text, .rdata, .idata, .reloc, and .rsrc');
 assert.ok(secTableOff+numSec*40<=sizeOfHeaders,'Section headers must never overflow SizeOfHeaders into .text');
 let textSec=null;
 for(let i=0;i<numSec;i++){
  const off=secTableOff+i*40;
  const name=buf.subarray(off,off+8).toString('ascii').replace(/\0+$/,'');
  const vsize=buf.readUInt32LE(off+8);
  const rva=buf.readUInt32LE(off+12);
  const rsize=buf.readUInt32LE(off+16);
  const fptr=buf.readUInt32LE(off+20);
  if(rsize>0)assert.ok(fptr>=sizeOfHeaders,`Section ${name} raw data must not overlap PE headers`);
  if(name==='.text')textSec={vsize,rva,rsize,fptr};
 }
 assert.ok(textSec,'Missing .text section');
 const entryOff=textSec.fptr+(entryRva-textSec.rva);
 assert.notEqual(buf.readUInt16LE(entryOff),0,'LauncherEntry prologue must not be overwritten with zeroes');
 const disasm=execFileSync('/Library/Developer/CommandLineTools/usr/bin/llvm-objdump',['-d',outExe],{encoding:'utf8'});
 const firstInstrLine=disasm.split('\n').find(l=>/^\s*140001000:\s+/.test(l));
 assert.ok(firstInstrLine && !/addb\s+%al,\s*\(%rax\)/.test(firstInstrLine),`Corrupted entrypoint instruction: ${firstInstrLine}`);
 const dump=execFileSync('/Library/Developer/CommandLineTools/usr/bin/llvm-objdump',['-p',outExe],{encoding:'utf8'});
 assert.match(dump,/HIGH_ENTROPY_VA/);
 assert.match(dump,/DYNAMIC_BASE/);
 assert.match(dump,/Base Relocation Directory \[\.reloc\]/);
 assert.match(dump,/DLL Name: KERNEL32\.dll/);
 assert.match(dump,/CreateProcessW/);
 assert.match(dump,/FindFirstFileW/);
 assert.match(dump,/SetEnvironmentVariableW/);
 assert.match(dump,/DLL Name: USER32\.dll/);
 assert.match(dump,/MessageBoxW/);
});

test('Windows app-icon.ico contains all 9 multi-DPI DIB/PNG frames (16..256) so 16x16 titlebars never point-sample 1024x1024 PNG',async()=>{
 const icoBuf=await fs.readFile(path.join(__dirname,'../assets/app-icon.ico'));
 assert.equal(icoBuf.readUInt16LE(0),0);
 assert.equal(icoBuf.readUInt16LE(2),1);
 const count=icoBuf.readUInt16LE(4);
 assert.equal(count,9);
 const sizes=[];
 for(let i=0;i<count;i++){
  const w=icoBuf.readUInt8(6+i*16)||256;
  const h=icoBuf.readUInt8(7+i*16)||256;
  assert.equal(w,h);
  sizes.push(w);
  const off=icoBuf.readUInt32LE(6+i*16+12);
  if(w<256){
   assert.equal(icoBuf.readUInt32LE(off),40,'<256px ICO frames must be native Win32 32-bpp BITMAPINFOHEADER DIBs');
  }else{
   assert.equal(icoBuf.subarray(off,off+4).toString('hex'),'89504e47','256px ICO frame must be PNG');
  }
 }
 assert.deepEqual(sizes,[16,20,24,32,40,48,64,128,256]);
});

test('Single-File Windows EXE (CODEX_SFX_V1) unpacks 100% bit-exact via native C sfx_inflate_stream engine and imports SHELL32/OLE32 for Desktop icon',{skip:process.platform!=='darwin'},async t=>{
 const root=await temp(t);
 const stubExe=path.join(root,'stub.exe');
 const {buildWindowsStubLauncher}=await import('../scripts/build-win-launcher.mjs');
 await buildWindowsStubLauncher({outFile:stubExe,version:'0.2.24'});
 const dump=execFileSync('/Library/Developer/CommandLineTools/usr/bin/llvm-objdump',['-p',stubExe],{encoding:'utf8'});
 assert.match(dump,/DLL Name: SHELL32\.dll/);
 assert.match(dump,/SHGetFolderPathW/);
 assert.match(dump,/DLL Name: OLE32\.dll/);
 assert.match(dump,/CoCreateInstance/);

 // Build a real CODEX_SFX_V1 Single-EXE and unpack it with the compiled C inflate_sfx.h engine!
 const stubBytes=await fs.readFile(stubExe);
 const files=[
  ['current.json',Buffer.from('{"version":"0.2.24"}\n')],
  ['app-0.2.24/Quản lí token Codex.exe',Buffer.from('electron-binary-payload-'.repeat(4096))],
  ['app-0.2.24/resources/app.asar',Buffer.from('asar-archive-content-'.repeat(2048))],
  ['app-0.2.24/empty.dat',Buffer.alloc(0)],
 ];
 const payloadChunks=[];
 for(const [rel,raw] of files){
  const relBuf=Buffer.from(rel.normalize('NFC'),'utf8');
  const method=raw.length===0?0:8;
  const comp=method===8?zlib.deflateRawSync(raw,{level:6}):raw;
  const crc=raw.length===0?0:(zlib.crc32(raw)>>>0);
  const hdr=Buffer.alloc(4+relBuf.length+24);
  hdr.writeUInt32LE(relBuf.length,0);
  relBuf.copy(hdr,4);
  const off=4+relBuf.length;
  hdr.writeUInt32LE(method,off);
  hdr.writeUInt32LE(crc,off+4);
  hdr.writeBigUInt64LE(BigInt(comp.length),off+8);
  hdr.writeBigUInt64LE(BigInt(raw.length),off+16);
  payloadChunks.push(hdr,comp);
 }
 const payloadBuf=Buffer.concat(payloadChunks);
 const trailer=Buffer.alloc(64,0);
 trailer.write('CODEX_SFX_V1',0,'ascii');
 trailer.write('0.2.24',16,'ascii');
 trailer.writeBigUInt64LE(BigInt(stubBytes.length),32);
 trailer.writeBigUInt64LE(BigInt(stubBytes.length),40);
 trailer.writeBigUInt64LE(BigInt(payloadBuf.length),48);
 trailer.writeUInt32LE(files.length,56);
 trailer.writeUInt32LE(zlib.crc32(trailer.subarray(0,60))>>>0,60);

 const singleExe=path.join(root,'Quản lí token Codex.exe');
 await fs.writeFile(singleExe,Buffer.concat([stubBytes,payloadBuf,trailer]));

 // Compile portable C verifier using native/inflate_sfx.h
 const cSrc=`
  #include <stdio.h>
  #include <stdlib.h>
  #include <string.h>
  #include "${path.join(__dirname,'../native/inflate_sfx.h').replace(/\\\\/g,'/')}"
  typedef struct { FILE *f; } rctx_t;
  static int rcb(void *vp, u8 *dst, u32 want) {
    rctx_t *r = (rctx_t *)vp;
    return (int)fread(dst, 1, want, r->f);
  }
  typedef struct { u32 *tbl; u32 crc; u64 total; } wctx_t;
  static int wcb(void *vp, const u8 *data, u32 len) {
    wctx_t *w = (wctx_t *)vp;
    w->crc = sfx_crc32_update(w->tbl, w->crc, data, len);
    w->total += len;
    return 0;
  }
  int main(int argc, char **argv) {
    if (argc != 2) return 2;
    u32 tbl[256]; sfx_crc32_init(tbl);
    FILE *f = fopen(argv[1], "rb");
    fseek(f, -64, SEEK_END);
    codex_sfx_trailer tr;
    if (fread(&tr, 1, 64, f) != 64) return 3;
    if (memcmp(tr.magic, "CODEX_SFX_V1", 12) != 0) return 4;
    if (sfx_crc32_update(tbl, 0, (const u8 *)&tr, 60) != tr.trailer_crc32) return 5;
    fseek(f, (long)tr.payload_offset, SEEK_SET);
    u8 *inbuf = malloc(SFX_INBUF_SIZE), *dict = malloc(SFX_DICT_SIZE);
    for (u32 i = 0; i < tr.file_count; i++) {
      u32 plen = 0; if (fread(&plen, 4, 1, f) != 1) return 6;
      char pbuf[1024]; if (fread(pbuf, 1, plen, f) != plen) return 7; pbuf[plen] = 0;
      u32 method = 0, crc = 0; u64 csz = 0, usz = 0;
      if (fread(&method, 4, 1, f) != 1 || fread(&crc, 4, 1, f) != 1 || fread(&csz, 8, 1, f) != 1 || fread(&usz, 8, 1, f) != 1) return 8;
      wctx_t wc = { tbl, 0, 0 };
      if (method == 0) {
        if (csz != 0 || usz != 0 || crc != 0) return 9;
      } else {
        rctx_t rc = { f };
        if (sfx_inflate_stream(rcb, &rc, csz, usz, inbuf, dict, wcb, &wc) != 0) return 10;
        if (wc.crc != crc || wc.total != usz) return 11;
      }
      printf("OK:%s:%llu\\n", pbuf, (unsigned long long)usz);
    }
    return 0;
  }
 `;
 const cPath=path.join(root,'verify_sfx.c'),binPath=path.join(root,'verify_sfx');
 await fs.writeFile(cPath,cSrc);
 execFileSync('/usr/bin/clang',['-O2','-Wall','-Wextra','-Werror',cPath,'-o',binPath]);
 const verifyOut=execFileSync(binPath,[singleExe],{encoding:'utf8'}).trim().split('\n');
 assert.equal(verifyOut.length,4);
 assert.equal(verifyOut[1],'OK:app-0.2.24/Quản lí token Codex.exe:'+('electron-binary-payload-'.length*4096));
});

test('Windows Side-by-Side installer records previousVersion in current.json for automatic rollback safety',async t=>{
 const pathMod=require('node:path');
 const {appInstaller}=require('../update-installer.cjs');
 const dir=await fs.mkdtemp(pathMod.join(os.tmpdir(),'codex-sbs-rollback-'));
 t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const curAppDir=pathMod.join(dir,'app-0.2.25');
 await fs.mkdir(pathMod.join(curAppDir,'resources'),{recursive:true});
 await fs.writeFile(pathMod.join(curAppDir,'Quản lí token Codex.exe'),'MZ-0225');
 await fs.writeFile(pathMod.join(curAppDir,'resources','app.asar'),'asar-0225');
 await fs.writeFile(pathMod.join(dir,'current.json'),JSON.stringify({version:'0.2.25'},null,2)+'\n');

 // Pre-install app-0.3.1 slot and verify prepare records previousVersion='0.2.25'
 const nextAppDir=pathMod.join(dir,'app-0.3.1');
 await fs.mkdir(pathMod.join(nextAppDir,'resources'),{recursive:true});
 await fs.writeFile(pathMod.join(nextAppDir,'Quản lí token Codex.exe'),'MZ-031');
 await fs.writeFile(pathMod.join(nextAppDir,'resources','app.asar'),'asar-031');

 const installer=appInstaller({
  platform:'win32',
  resourcesPath:pathMod.join(curAppDir,'resources'),
  executablePath:pathMod.join(curAppDir,'Quản lí token Codex.exe'),
  userData:pathMod.join(dir,'userdata'),
  packaged:true,
 });
 await installer.prepare('unused.zip',{version:'0.3.1'});
 const pointer=JSON.parse(await fs.readFile(pathMod.join(dir,'current.json'),'utf8'));
 assert.equal(pointer.version,'0.3.1');
 assert.equal(pointer.previousVersion,'0.2.25');
});

test('NSIS Windows installer compiles cleanly and Authenticode pipeline embeds & verifies PKCS#7 PE signatures via osslsigncode',{skip:process.platform!=='darwin'},async t=>{
 const root=await temp(t);
 const payloadDir=path.join(root,'payload');
 await fs.mkdir(path.join(payloadDir,'app-0.3.8','resources'),{recursive:true});
 const {buildWindowsStubLauncher}=await import('../scripts/build-win-launcher.mjs');
 const {signWindowsExecutable,hasEmbeddedAuthenticode}=await import('../scripts/authenticode-sign.mjs');
 const stubExe=path.join(payloadDir,'Quản lí token Codex.exe'.normalize('NFC'));
 await buildWindowsStubLauncher({outFile:stubExe,version:'0.3.8'});
 // Simulate @electron/packager writing NFD filename on macOS APFS, then two-step rename to NFC
 const nfdExe=path.join(payloadDir,'app-0.3.8','Quản lí token Codex.exe'.normalize('NFD'));
 await fs.copyFile(stubExe,nfdExe);
 const tmpNfc=path.join(payloadDir,'app-0.3.8','.nfc-tmp');
 await fs.rename(nfdExe,tmpNfc);
 await fs.rename(tmpNfc,path.join(payloadDir,'app-0.3.8','Quản lí token Codex.exe'.normalize('NFC')));
 await fs.writeFile(path.join(payloadDir,'app-0.3.8','resources','app.asar'),'asar-fixture');
 await fs.writeFile(path.join(payloadDir,'current.json'),'{"version":"0.3.8"}\n');

 const nsiSrc=await fs.readFile(path.join(__dirname,'../scripts/windows-installer.nsi'),'utf8');
 assert.doesNotMatch(nsiSrc,/taskkill|powershell|Stop-Process|Get-CimInstance/i,'installer must not kill processes or run shell cleanup');
 assert.match(nsiSrc,/Section "Uninstall"[\s\S]*?Exec '"\$INSTDIR\\\$\{PRODUCT_NAME\}\.exe" --uninstall'/,'NSIS uninstall must defer to the confirmed application flow');
 assert.match(nsiSrc,/MoveFileExW\(w "\$INSTDIR\\current\.json\.next", w "\$INSTDIR\\current\.json", i 9\)/,'commit current.json atomically');
 assert.match(nsiSrc,/MUI_PAGE_FINISH/,'NSIS installer must show Finish page instead of abruptly closing');
 const outSetup=path.join(root,'Codex-Dashboard-windows-x64.exe');
 execFileSync('/opt/homebrew/bin/makensis',[
  '-WX',
  '-V2',
  '-DAPP_VERSION=0.3.8',
  `-DPAYLOAD_DIR=${payloadDir}`,
  `-DOUT_FILE=${outSetup}`,
  `-DICON_FILE=${path.join(__dirname,'../assets/app-icon.ico')}`,
  path.join(__dirname,'../scripts/windows-installer.nsi'),
 ],{stdio:'pipe'});
 const listing=execFileSync('/opt/homebrew/bin/7zz',['l',outSetup],{encoding:'utf8'});
 for(const ln of listing.split('\n')){
  assert.equal(ln,ln.normalize('NFC'),`NFD entry leaked into NSIS installer (breaks Windows NTFS): ${JSON.stringify(ln)}`);
 }
 assert.ok(listing.includes('app-0.3.8/'+'Quản lí token Codex.exe'.normalize('NFC')));
 const setupStat=await fs.stat(outSetup);
 assert.ok(setupStat.size>65536,'NSIS setup binary must be generated');
 assert.equal(hasEmbeddedAuthenticode(outSetup),false);

 const certPem=path.join(root,'test-csc.crt.pem');
 const keyPem=path.join(root,'test-csc.key.pem');
 execFileSync('/usr/bin/openssl',[
  'req','-x509','-newkey','rsa:2048','-nodes',
  '-keyout',keyPem,'-out',certPem,'-days','1',
  '-subj','/CN=Huynh Hao Test Code Signing',
  '-addext','keyUsage=digitalSignature',
  '-addext','extendedKeyUsage=codeSigning',
 ],{stdio:'pipe'});
 const signedRes=signWindowsExecutable(outSetup,{
  AUTHENTICODE_CERT_PEM:certPem,
  AUTHENTICODE_KEY_PEM:keyPem,
  AUTHENTICODE_TIMESTAMP_URL:'none',
 });
 assert.equal(signedRes.signed,true);
 assert.equal(hasEmbeddedAuthenticode(outSetup),true,'Signed PE must carry IMAGE_DIRECTORY_ENTRY_SECURITY');
});

test('stable vs beta update channels keep stable users off beta unless opted in, and purge staged beta when switching back to stable',async t=>{
 const betaRel=fixture({channel:'beta',version:'0.5.0',artifactUrl:'https://updates.example/tai/releases/0.5.0/mac.zip'});
 // Default stable client MUST reject beta manifests
 assert.throws(()=>verifyManifest(betaRel.result,betaRel.feed,betaRel.target));
 // Opted-in beta client accepts beta manifests
 assert.equal(verifyManifest(betaRel.result,betaRel.feed,{...betaRel.target,channel:'beta'}),'.zip');

 const directory=await temp(t);
 let activeChannel='stable';
 const seenChannels=[];
 const client=updateClient({
  origin:'https://updates.example',
  feed:betaRel.feed,
  directory,
  target:{...betaRel.target,getChannel:()=>activeChannel},
  prepareInstaller:async()=>{},
  openInstaller:async()=>{},
  fetcher:async url=>{
   if(url.includes('/api/v2/updates/latest')){
    const u=new URL(url);
    const ch=u.searchParams.get('channel');
    seenChannels.push(ch);
    if(ch==='stable')return Response.json({updateAvailable:false});
    return Response.json(betaRel.result);
   }
   return new Response(betaRel.bytes);
  },
 });
 await client.check();
 assert.equal(client.ready,false,'stable client must not stage beta update');

 activeChannel='beta';
 await client.setChannel('beta');
 assert.equal(client.ready,true,'beta client must stage 0.5.0 beta update');
 assert.equal(client.version,'0.5.0');
 assert.equal(client.stagedChannel,'beta');

 activeChannel='stable';
 await client.setChannel('stable');
 assert.equal(client.ready,false,'switching back to stable must purge staged beta package');
 assert.equal(client.version,null);
 assert.deepEqual(seenChannels,['stable','beta','stable']);
});
