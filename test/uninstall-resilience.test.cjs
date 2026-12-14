'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {createHash}=require('node:crypto');
const execFile=require('node:util').promisify(require('node:child_process').execFile);
const {restoreConfig,discoverOrcaHomes,appUninstaller}=require('../uninstall.cjs');
const {registerTrashMonitor}=require('../trash-monitor.cjs');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const active='model_provider = "huynhhao-server"\nopenai_base_url = "http://127.0.0.1:8787/backend-api/codex"\nchatgpt_base_url = "https://huynhhao.site/backend-api/"\nmodel = "gpt-6"\n[model_providers.huynhhao-server]\nbase_url = "http://127.0.0.1:8787/backend-api/codex"\n';
const original='\uFEFF# Dự án ở Huế\r\nmodel_provider = "openai"\r\nmodel = "gpt-6"\r\n\r\n';
async function fixture(t){
 const home=await fs.mkdtemp(path.join(os.tmpdir(),'xóa [thử] %xx% '));
 const orca=path.join(home,'orca'),primary=path.join(home,'.codex');
 const previous=process.env.BCX_ORCA_APP_DIR;
 process.env.BCX_ORCA_APP_DIR=orca;
 t.after(async()=>{
  if(previous===undefined)delete process.env.BCX_ORCA_APP_DIR;
  else process.env.BCX_ORCA_APP_DIR=previous;
  await fs.rm(home,{recursive:true,force:true});
 });
 return {home,orca,primary};
}
async function link(dir,before){
 await fs.mkdir(dir,{recursive:true});
 const file=path.join(dir,'config.toml'),bak=file+'.huynhhao-server.bak',mark=bak+'.json';
 await fs.writeFile(file,active);
 if(before!==null)await fs.writeFile(bak,before);
 await fs.writeFile(mark,JSON.stringify({sha256:sha(active),originalSha256:sha(before??''),existed:before!==null}));
 return {file,bak,mark};
}
async function windows(home,exec){
 const appData=path.join(home,'Roaming'),userData=path.join(appData,'Codex Dashboard');
 const app=path.join(home,'Apps','CodexDashboard','app-1.2.3'),resourcesPath=path.join(app,'resources');
 await fs.mkdir(resourcesPath,{recursive:true});
 await fs.writeFile(path.join(resourcesPath,'app.asar'),'archive');
 await fs.mkdir(userData,{recursive:true});
 await fs.writeFile(path.join(userData,'proxy-vault.enc'),'preserved');
 return appUninstaller({platform:'win32',home,appData,userData,resourcesPath,executablePath:path.join(app,'Quản lí token Codex.exe'),exec});
}
test('restore exact BOM, whitespace and CRLF across all accounts and distinguish absent from empty',async t=>{
 const {home,orca,primary}=await fixture(t);
 const dirs=[primary,path.join(orca,'codex-accounts','A','home'),path.join(orca,'profiles','B','codex-home'),path.join(orca,'C','home'),path.join(orca,'D')];
 const values=[original,null,'',original+'# à\r\n',original];
 const plans=await Promise.all(dirs.map((d,i)=>link(d,values[i])));
 const independent=plans[0].file+'.bug-codex.bak';
 await fs.writeFile(independent,'# separate backup');
 assert.deepEqual(new Set(await discoverOrcaHomes(home)),new Set(dirs.slice(1)));
 await restoreConfig(home);
 await restoreConfig(home);
 for(const [i,{file,bak,mark}] of plans.entries()){
  if(values[i]===null)await assert.rejects(fs.access(file),{code:'ENOENT'});
  else assert.deepEqual(await fs.readFile(file),Buffer.from(values[i]));
  for(const item of [bak,mark])await assert.rejects(fs.access(item),{code:'ENOENT'});
 }
 assert.equal(await fs.readFile(independent,'utf8'),'# separate backup');
});
test('edits made after connection survive restoration, including third party routing',async t=>{
 const {home,primary}=await fixture(t);
 const {file}=await link(primary,original);
 await fs.writeFile(file,active.replace('gpt-6','custom').replace('model_provider = "huynhhao-server"','model_provider = "other"')+'[projects."D:/Mới"]\ntrust_level = "trusted"\n');
 await restoreConfig(home);
 const result=await fs.readFile(file,'utf8');
 assert.match(result,/model_provider = "other"/);
 assert.match(result,/custom/);assert.match(result,/Mới/);
 assert.doesNotMatch(result,/127\.0\.0\.1|huynhhao/);
});
test('any invalid account backup stops all restores before proxy shutdown',async t=>{
 const {home,primary,orca}=await fixture(t);
 const main=await link(primary,original);
 const extra=await link(path.join(orca,'profiles','A','home'),original);
 await fs.writeFile(extra.bak,'tampered');
 let called=false;
 const uninstall=await windows(home,async()=>{called=true;});
 await assert.rejects(uninstall.prepare(),/khớp/);
 assert.equal(called,false);
 for(const item of [main,extra])assert.equal(await fs.readFile(item.file,'utf8'),active);
 await fs.writeFile(extra.mark,JSON.stringify({existed:false,sha256:sha(active),originalSha256:sha('')}));
 await assert.rejects(uninstall.prepare(),/khớp/);
 assert.equal(called,false);
});
test('reject linked profile roots without writing outside the account',{skip:process.platform==='win32'},async t=>{
 const {home,orca}=await fixture(t);
 const external=await link(path.join(home,'other'),original);
 await fs.mkdir(orca);
 await fs.symlink(path.dirname(external.file),path.join(orca,'profiles'));
 await assert.rejects(restoreConfig(home),/không an toàn/);
 assert.equal(await fs.readFile(external.file,'utf8'),active);
});
test('Windows daemon stop uses verified paths after full restore, preserves credentials on error',async t=>{
 const {home,primary,orca}=await fixture(t);
 const main=await link(primary,original),extra=await link(path.join(orca,'A'),original);
 let stop;
 const uninstall=await windows(home,async(bin,args,opts)=>{
  stop=args.at(-1);
  assert.ok(opts.windowsHide&&opts.timeout>0);
  assert.equal(opts.env.CODEX_UNINSTALL_APPDATA,path.join(home,'Roaming'));
  assert.equal(await fs.readFile(main.file,'utf8'),original);
  assert.equal(await fs.readFile(extra.file,'utf8'),original);
  const source=await fs.readFile(stop,'utf8');
  assert.match(source,/^\uFEFF/);assert.match(source,/StartsWith/);assert.match(source,/\[regex\]::Escape/i);
  assert.doesNotMatch(source,/-like\s/);
  throw Error('stop failed');
 });
 await assert.rejects(uninstall.prepare(),/stop failed/);
 assert.equal(await fs.readFile(path.join(home,'Roaming','Codex Dashboard','proxy-vault.enc'),'utf8'),'preserved');
 await assert.rejects(fs.access(stop),{code:'ENOENT'});
 const remove=await fs.readFile(path.join(__dirname,'../uninstall-helpers/remove-windows.ps1'),'utf8');
 assert.doesNotMatch(remove,/config\.toml|cmd\.exe|rmdir/i);
});
test('Trash monitor registration skips external Trash, prevents symlink and stale staging writes',{skip:process.platform!=='darwin'},async t=>{
 const {home}=await fixture(t);
 const userData=path.join(home,'Data'),resourcesPath=path.join(home,'Tôi & bạn.app','Contents','Resources');
 const calls=[];
 const setup={resourcesPath,home,userData,platform:'darwin',packaged:true,exec:async(bin,args,opts)=>{assert.ok(opts.timeout>0);calls.push([bin,args]);}};
 await registerTrashMonitor({...setup,resourcesPath:path.join(home,'.Trashes','501','App.app','Contents','Resources')});
 assert.equal(calls.length,0);
 await fs.mkdir(resourcesPath,{recursive:true});
 await fs.writeFile(path.join(resourcesPath,'trash-monitor'),'stub');
 const dir=path.join(userData,'maintenance');
 await fs.mkdir(dir,{recursive:true});
 const victim=path.join(home,'test-file');
 await fs.writeFile(victim,'keep');
 await fs.symlink(victim,path.join(dir,'trash-monitor.next'));
 await registerTrashMonitor(setup);
 assert.equal(await fs.readFile(victim,'utf8'),'keep');
 assert.equal(calls.length,3);
 const plist=calls.at(-1)[1].at(-1);
 await fs.unlink(plist);await fs.symlink(victim,plist);
 await assert.rejects(registerTrashMonitor(setup),/LaunchAgent/);
 assert.equal(await fs.readFile(victim,'utf8'),'keep');
});
test('native watcher rejects malformed and truncated bookmark records without a crash',{skip:process.platform!=='darwin'},async t=>{
 const {home}=await fixture(t);
 const binary=path.join(home,'watch'),state=path.join(home,'bookmark.json');
 await execFile('/usr/bin/clang',['-fobjc-arc','-fblocks','-framework','Foundation','-framework','AppKit',path.join(__dirname,'../native/trash-monitor.m'),'-o',binary]);
 for(const raw of ['','[]','{',JSON.stringify({bookmark:'***',original:'/X.app'})]){
  await fs.writeFile(state,raw);
  await assert.rejects(execFile(binary,['inspect',state]),{code:6});
 }
});
test('legacy marker and quoted IPv6 routing are recovered, even below a TOML array',async t=>{
 const {home,primary}=await fixture(t);
 const {file,bak,mark}=await link(primary,original);
 const legacy=active.replaceAll('huynhhao-server','bug-codex');
 const old=file+'.bug-codex.bak';
 await fs.rename(bak,old);
 await fs.unlink(mark);
 await fs.writeFile(old+'.json',JSON.stringify({sha256:sha(legacy),originalSha256:sha(original),existed:true}));
 await fs.writeFile(file,legacy);
 await restoreConfig(home);
 assert.equal(await fs.readFile(file,'utf8'),original);
 await assert.rejects(fs.access(old+'.json'),{code:'ENOENT'});
 const user='aliases = [\n  ["one", "two"],\n]\n';
 await fs.writeFile(file,user+'"openai_base_url" = "http://[::1]:8787/backend-api/codex"\n');
 await restoreConfig(home);
 assert.equal(await fs.readFile(file,'utf8'),user);
});

test('route ownership leaves an independent loopback config unchanged without a marker',async t=>{
 const {home,primary}=await fixture(t);
 const file=path.join(primary,'config.toml');
 await fs.mkdir(primary);
 const before='\uFEFFmodel_provider = "other"\r\nopenai_base_url = "http://localhost:4545/backend-api/codex"\r\n';
 await fs.writeFile(file,before);
 await restoreConfig(home);
 assert.equal(await fs.readFile(file,'utf8'),before);
});
test('edited route restores the prior workspace URL after a local connection, even with an old marker',async t=>{
 const {home,primary}=await fixture(t);
 const before='model_provider = "openai"\nchatgpt_base_url = "https://workspace.example/backend-api/"\n';
 const {file}=await link(primary,before);
 await fs.writeFile(file,active.replace('huynhhao.site','chatgpt.com').replace('gpt-6','user-model'));
 await restoreConfig(home);
 const result=await fs.readFile(file,'utf8');
 assert.match(result,/https:\/\/workspace\.example\/backend-api\//);
 assert.match(result,/user-model/);
 assert.doesNotMatch(result,/127\.0\.0\.1|chatgpt\.com/);
});
test('independent ports remain intact in backups and user edits during a connection',async t=>{
 const {home,primary}=await fixture(t);
 const before='openai_base_url = "http://localhost:4545/backend-api/codex"\nchatgpt_base_url = "https://workspace.example/backend-api/"\n';
 const {file,mark}=await link(primary,before);
 await fs.writeFile(mark,JSON.stringify({sha256:sha(active),originalSha256:sha(before),existed:true,managedPort:8787,managedChatgpt:'https://huynhhao.site/backend-api/'}));
 const edited=active.replace('127.0.0.1:8787','[::1]:6543').replace('huynhhao.site','chatgpt.com');
 await fs.writeFile(file,edited);
 await restoreConfig(home);
 assert.equal(await fs.readFile(file,'utf8'),'openai_base_url = "http://[::1]:6543/backend-api/codex"\nchatgpt_base_url = "https://chatgpt.com/backend-api/"\nmodel = "gpt-6"\n');
});
test('legacy custom ports remain recoverable without a base_url entry in the managed table',async t=>{
 const {home,primary}=await fixture(t);
 const file=path.join(primary,'config.toml');
 await fs.mkdir(primary);
 await fs.writeFile(file,"model_provider='bug-codex'\r\nopenai_base_url='http://[::1]:18787/backend-api/codex'\r\nmodel='kept'\r\n[model_providers.'bug-codex']\r\nname='old'\r\n");
 await restoreConfig(home);
 assert.equal(await fs.readFile(file,'utf8'),"model='kept'\r\n");
});
test('residual proxy route on a custom port still restores after removal of provider entries',async t=>{
 const {home,primary}=await fixture(t);
 const {file,mark}=await link(primary,original);
 await fs.writeFile(mark,JSON.stringify({sha256:sha(active),originalSha256:sha(original),existed:true,managedPort:18787,managedChatgpt:'https://huynhhao.site/backend-api/'}));
 await fs.writeFile(file,'openai_base_url = "http://[::1]:18787/backend-api/codex"\nmodel = "my-model"\n');
 await restoreConfig(home);
 const result=await fs.readFile(file,'utf8');
 assert.match(result,/my-model/);
 assert.doesNotMatch(result,/18787/);
});
