'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {execFile}=require('node:child_process'),{promisify}=require('node:util');
const {restoreText,restoreConfig,appUninstaller}=require('../uninstall.cjs');
const original='model = "gpt-5"\nmodel_provider = "openai"\n\n[projects."/work"]\ntrust_level = "trusted"\n';
const active='model = "gpt-5"\nmodel_provider = "bug-codex"\nopenai_base_url = "http://127.0.0.1:8787/backend-api/codex"\n\n[model_providers.bug-codex]\nbase_url = "http://127.0.0.1:8787/backend-api/codex"\n\n[projects."/work"]\ntrust_level = "trusted"\n';
async function fixture(t){const home=await fs.mkdtemp(path.join(os.tmpdir(),'uninstall-fixture-'));t.after(()=>fs.rm(home,{recursive:true,force:true}));await fs.mkdir(path.join(home,'.codex'));return home;}
test('restores original routing while preserving later model/project changes; unrelated providers remain byte-identical',()=>{
 assert.equal(restoreText(active,original),original);
 const changed=restoreText(active.replace('gpt-5','gpt-new')+'\n[projects."/new"]\ntrust_level="trusted"\n',original);
 assert.match(changed,/gpt-new/);assert.match(changed,/projects\."\/new"/);assert.doesNotMatch(changed,/bug-codex|127\.0\.0\.1/);
 assert.equal(restoreText(original,active),original);
 assert.throws(()=>restoreText(active,active),/vẫn trỏ/);
});
test('offline config restore preserves Codex auth/history and rejects symlink targets before mutation',async t=>{
 const home=await fixture(t),dir=path.join(home,'.codex');await fs.writeFile(path.join(dir,'config.toml'),active);await fs.writeFile(path.join(dir,'config.toml.bug-codex.bak'),original);await fs.writeFile(path.join(dir,'auth.json'),'account-preserved');
 await restoreConfig(home);assert.equal(await fs.readFile(path.join(dir,'config.toml'),'utf8'),original);assert.equal(await fs.readFile(path.join(dir,'auth.json'),'utf8'),'account-preserved');
 await fs.unlink(path.join(dir,'config.toml'));await fs.symlink(path.join(dir,'auth.json'),path.join(dir,'config.toml'));await assert.rejects(restoreConfig(home),/không an toàn/);assert.equal(await fs.readFile(path.join(dir,'auth.json'),'utf8'),'account-preserved');
});
test('failed daemon shutdown keeps local keys and app intact after restoring direct routing',async t=>{
 const home=await fixture(t),userData=path.join(home,'Library','Application Support','Codex Dashboard'),app=path.join(home,'App.app');await fs.mkdir(app);await fs.mkdir(userData,{recursive:true});await fs.writeFile(path.join(userData,'wallet-v2.enc'),'keep-key');await fs.writeFile(path.join(home,'.codex','config.toml'),active);
 const u=appUninstaller({platform:'darwin',home,userData,resourcesPath:path.join(app,'Contents','Resources'),executablePath:path.join(app,'Contents','MacOS','App'),pollMs:2,exec:async(bin,args)=>({stdout:bin.includes('PlistBuddy')?'site.huynhhao.codex.dashboard\n':'still-running'})});
 await assert.rejects(u.prepare(),/Chưa dừng/);assert.equal(await fs.readFile(path.join(userData,'wallet-v2.enc'),'utf8'),'keep-key');await fs.access(app);assert.doesNotMatch(await fs.readFile(path.join(home,'.codex','config.toml'),'utf8'),/bug-codex/);
});
test('macOS launchd SIGTERMed async teardown succeeds after brief polling and unlinks LaunchAgent plist',async t=>{
 const home=await fixture(t),userData=path.join(home,'Library','Application Support','Codex Dashboard'),app=path.join(home,'App.app');
 const agents=path.join(home,'Library','LaunchAgents'),plist=path.join(agents,'com.bug-codex.connector.plist');
 await fs.mkdir(app);await fs.mkdir(userData,{recursive:true});await fs.mkdir(agents,{recursive:true});
 await fs.writeFile(plist,'<plist/>');await fs.writeFile(path.join(home,'.codex','config.toml'),active);
 let connectorPrints=0;
 const u=appUninstaller({platform:'darwin',home,userData,resourcesPath:path.join(app,'Contents','Resources'),executablePath:path.join(app,'Contents','MacOS','App'),pollMs:5,exec:async(bin,args)=>{
  if(bin.includes('PlistBuddy'))return {stdout:'site.huynhhao.codex.dashboard\n'};
  if(bin==='/bin/launchctl'&&args[0]==='print'){
   if(String(args[1]).endsWith('/com.bug-codex.connector')&&++connectorPrints<=3)return {stdout:'state = SIGTERMed\n'};
   throw Object.assign(Error('Could not find service'),{code:113});
  }
  return {stdout:''};
 }});
 const plan=await u.prepare();
 try{
  assert.equal(connectorPrints,4);
  await assert.rejects(fs.access(plist));
 }finally{await fs.rm(plan.dir,{recursive:true,force:true});}
});
test('macOS final helper removes only app-owned directories after exit; Keychain command is stubbed',{skip:process.platform!=='darwin'},async t=>{
 const home=await fixture(t),app=path.join(home,'App.app'),data=path.join(home,'Library','Application Support','Codex Dashboard'),helperDir=path.join(home,'helper');
 await fs.mkdir(path.join(app,'Contents'),{recursive:true});await fs.writeFile(path.join(app,'Contents','Info.plist'),'<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>site.huynhhao.codex.dashboard</string></dict></plist>');
 for(const p of [data,path.join(home,'.bug-codex'),path.join(home,'.codex-official-connector'),helperDir])await fs.mkdir(p,{recursive:true});
 await fs.writeFile(path.join(data,'proxy-vault.enc'),'local-secret');await fs.writeFile(path.join(home,'.codex','auth.json'),'preserve');await fs.writeFile(path.join(home,'.codex','config.toml'),original);
 const stub=path.join(home,'security-stub');await fs.writeFile(stub,'#!/bin/sh\nexit 44\n',{mode:0o700});
 const script=(await fs.readFile(path.join(__dirname,'../uninstall-helpers/remove-mac.sh'),'utf8')).replace('/usr/bin/security',stub);const helper=path.join(helperDir,'remove.sh');await fs.writeFile(helper,script);
 await promisify(execFile)('/bin/bash',[helper,'2147483647',home,app,data]);
 for(const p of [app,data,path.join(home,'.bug-codex'),path.join(home,'.codex-official-connector'),helperDir])await assert.rejects(fs.access(p));
 assert.equal(await fs.readFile(path.join(home,'.codex','auth.json'),'utf8'),'preserve');assert.equal(await fs.readFile(path.join(home,'.codex','config.toml'),'utf8'),original);
});
