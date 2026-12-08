const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {execFile}=require('node:child_process'),{promisify}=require('node:util');const exec=promisify(execFile);
const {appInstaller}=require('../update-installer.cjs');const {BUNDLE_ID}=require('../app-identity.cjs');
async function bundle(root,name,version){
 const app=path.join(root,name+'.app');await fs.mkdir(path.join(app,'Contents','MacOS'),{recursive:true});await fs.copyFile('/usr/bin/true',path.join(app,'Contents','MacOS','Fixture'));await fs.chmod(path.join(app,'Contents','MacOS','Fixture'),0o755);
 await fs.writeFile(path.join(app,'Contents','Info.plist'),`<?xml version="1.0"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${BUNDLE_ID}</string><key>CFBundleExecutable</key><string>Fixture</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleShortVersionString</key><string>${version}</string></dict></plist>`);
 await exec('/usr/bin/codesign',['--force','--sign','-',app]);return app;
}
test('macOS native helper swaps a verified app after exit, retains rollback copy and leaves user data intact',{skip:process.platform!=='darwin'},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'native-update-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const old=await bundle(root,'App đang dùng','1.0.0');await fs.mkdir(path.join(root,'incoming'));const fresh=await bundle(path.join(root,'incoming'),'Bản cập nhật','1.1.0');
 const zip=path.join(root,'update.zip');await exec('/usr/bin/ditto',['-c','-k','--keepParent',fresh,zip]);
 const userData=path.join(root,'user-data');await fs.mkdir(userData);await fs.writeFile(path.join(userData,'device-key'),'unchanged-device-key');
 const installer=appInstaller({platform:'darwin',resourcesPath:path.join(old,'Contents','Resources'),executablePath:path.join(old,'Contents','MacOS','Fixture'),userData});
 const p=await installer.prepare(zip,{version:'1.1.0'});
 await exec('/bin/bash',[p.helper,'2147483647',p.staged,p.destination,p.backup,p.result,p.version,'0',BUNDLE_ID]);
 assert.match(await fs.readFile(path.join(old,'Contents','Info.plist'),'utf8'),/1.1.0/);assert.match(await fs.readFile(path.join(p.backup,'Contents','Info.plist'),'utf8'),/1.0.0/);
 assert.equal(await fs.readFile(path.join(userData,'device-key'),'utf8'),'unchanged-device-key');assert.equal(JSON.parse(await fs.readFile(p.result,'utf8')).status,'installed');
 await exec('/usr/bin/codesign',['--verify','--deep','--strict',old]);
 await installer.cleanup('1.1.0');await assert.rejects(fs.access(p.job));
 assert.equal(await fs.readFile(path.join(userData,'device-key'),'utf8'),'unchanged-device-key');
});
test('native installer rejects wrong bundle version before altering the installed application',{skip:process.platform!=='darwin'},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'native-update-reject-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));const old=await bundle(root,'Current','1.0.0');await fs.mkdir(path.join(root,'incoming'));const fresh=await bundle(path.join(root,'incoming'),'New','1.1.0');const zip=path.join(root,'update.zip');await exec('/usr/bin/ditto',['-c','-k','--keepParent',fresh,zip]);
 const installer=appInstaller({platform:'darwin',resourcesPath:path.join(old,'Contents','Resources'),executablePath:path.join(old,'Contents','MacOS','Fixture'),userData:path.join(root,'user-data')});
 await assert.rejects(installer.prepare(zip,{version:'1.2.0'}),/không khớp/);assert.match(await fs.readFile(path.join(old,'Contents','Info.plist'),'utf8'),/1.0.0/);
 assert.equal((await fs.readdir(root)).filter(n=>n.startsWith('.codex-update-')).length,0);
});
