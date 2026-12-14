'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),vm=require('node:vm'),{EventEmitter}=require('node:events');
const {pathToFileURL}=require('node:url');

test('silent update model never blocks business IPC, never force-quits after 7s, keeps proxy uninterrupted, and applies silently on natural before-quit',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'update-main-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const dir=path.resolve(__dirname,'..'),handlers=new Map(),timers=[],sent=[],calls=[];let window,options;
 const app=new EventEmitter();Object.assign(app,{isPackaged:true,setName(){},setPath(){},setAppUserModelId(){},setAboutPanelOptions(){},requestSingleInstanceLock:()=>true,whenReady:()=>Promise.resolve(),getPath:k=>k==='exe'?path.join(root,'App.app/Contents/MacOS/App'):root,getVersion:()=>'0.2.21',quit:()=>calls.push('quit'),exit:()=>calls.push('exit')});
 class BrowserWindow extends EventEmitter{
  constructor(){super();window=this;this.webContents=new EventEmitter();Object.assign(this.webContents,{setWindowOpenHandler(){},send:(...v)=>sent.push(v)});}
  setAppDetails(){} removeMenu(){} loadFile(){setImmediate(()=>this.webContents.emit('did-finish-load'));} show(){} focus(){} isDestroyed(){return false;} static getAllWindows(){return [window];}
 }
 const state={silent:true,required:false,available:false,ready:false,failed:false,status:'latest',requiredVersion:'0.2.22',check:async()=>{},install:async(opts)=>{calls.push(['install',opts]);return true;},dismiss:async()=>true};
 const urls=[];
 const auth={admin:false,accountState:'active',developerVerified:false,autoConnect:true};
 const proxy={inspect:async()=>({...auth}),shutdown:async()=>{calls.push('shutdown');if(auth.failRestore)throw Error('restore failed');},
 cancelShutdown:()=>calls.push('cancel'),resume:async()=>calls.push('resume'),
 setProxyTarget:async target=>calls.push(target),connect:async opts=>{assert.equal(opts.automatic,true);calls.push('connect');},disconnect:async()=>calls.push('disconnect'),journalSession:async()=>null};
 const fakeElectron={app,BrowserWindow,session:{defaultSession:{setPermissionRequestHandler(){}}},ipcMain:{handle:(k,h)=>handlers.set(k,h)},shell:{openExternal(url){urls.push(url);calls.push('openExternal');}},dialog:{showErrorBox:()=>calls.push('error'),showMessageBox:async()=>({response:0})},safeStorage:{},clipboard:{},Menu:{setApplicationMenu(){},buildFromTemplate:()=>[]},powerMonitor:new EventEmitter()};
 const mocks={electron:fakeElectron,'./wallet.cjs':{walletClient:()=>({inspect:async()=>({state:auth.state,admin:auth.admin,loginReady:true,deviceCode:'TB-'+'F'.repeat(24)}),adminRequest:async()=>42})},'./proxy-connector.cjs':{proxyConnector:()=>proxy},'./updates.cjs':{...require('../updates.cjs'),updateClient:opts=>{options=opts;return state;}},'./update-installer.cjs':{...require('../update-installer.cjs'),appInstaller:()=>({cleanup:async()=>{},prepare:async()=>{},launch:async()=>{}})},'./uninstall.cjs':{appUninstaller:()=>({register:async()=>{}})},'./trash-monitor.cjs':{registerTrashMonitor:async()=>{}},'./update-events.cjs':{subscribeUpdates:()=>()=>{}},'./codex-profile.cjs':{readProfile:async()=>({status:'connected'})},'./request-detail-ipc.cjs':{registerRequestDetails(){}}};
 const customRequire=id=>Object.hasOwn(mocks,id)?mocks[id]:id.startsWith('.')?require(path.join(dir,id)):require(id);
 await fs.writeFile(path.join(root,'update-reconnect.json'),JSON.stringify({version:'0.2.21',autoConnect:true}));
 const context={require:customRequire,__dirname:dir,process:{platform:'darwin',arch:'arm64',resourcesPath:path.join(root,'App.app/Contents/Resources'),argv:[],env:{}},console,setTimeout:(fn,ms)=>{const timer={fn,ms,unref(){}};timers.push(timer);return timer;},clearTimeout(){},setImmediate,Buffer,URL};
 vm.runInNewContext(await fs.readFile(path.join(dir,'main.cjs'),'utf8'),context);
 for(let i=0;i<100&&!calls.includes('connect');i++)await new Promise(r=>setTimeout(r,2));

 assert(calls.includes('connect'));
 await assert.rejects(fs.access(path.join(root,'update-reconnect.json')),err=>err.code==='ENOENT');
 state.available=true;
 await options.onAvailable({version:'0.2.22'});
 assert(!calls.includes('disconnect'),'proxy must never disconnect during background update');
 const saved=JSON.parse(await fs.readFile(path.join(root,'update-reconnect.json'),'utf8'));
 assert.deepEqual(saved,{version:'0.2.22',autoConnect:true});

 const frame={url:pathToFileURL(path.join(dir,'ui/index.html')).href};window.webContents.mainFrame=frame;
 const event={sender:window.webContents,senderFrame:frame};
 // Business IPC remains 100% unblocked while update is available and ready
 const snap=await handlers.get('inspect')(event);
 assert.equal(snap.update.required,false);
 assert.equal(snap.update.silent,true);
 await handlers.get('checkout')(event);
 assert(calls.includes('openExternal'),'business IPC must remain open without blocking modal');

 assert.equal(new URL(urls.at(-1)).searchParams.has('device'),false,'do not pay a V2 installation ID through the V1 portal');
 auth.deviceCode='TB-'+'A'.repeat(24);
 await handlers.get('inspect')(event);
 await handlers.get('checkout')(event);
 assert.equal(new URL(urls.at(-1)).searchParams.get('device'),auth.deviceCode);
 assert.equal(new URL(urls.at(-1)).hash,'#mua-ngay');
 state.ready=true;
 await options.onReady();
 assert(sent.every(([name,value])=>name!=='update-state'||value.required===false),'must never emit required:true modal lock');
 assert.equal(timers.find(x=>x.ms===7000),undefined,'must never arm 7-second forced quit timer');
 assert(!calls.includes('quit'));

 const invoke=(name,...args)=>handlers.get(name)(event,...args);
 const wc=window.webContents;
 const prompts=[];
 Object.assign(wc,{getURL:()=>frame.url,isDestroyed:()=>false,isLoadingMainFrame:()=>false,
   executeJavaScript:async script=>{prompts.push(script);return false;}});
 assert((await invoke('disconnectProxy')).cancelled);
 assert((await invoke('repairAction','factory_reset')).cancelled);
 assert.equal(prompts.length,2);
 assert(prompts.every(s=>s.startsWith('window.confirmSensitiveAction(')));
 assert(!calls.includes('disconnect'));
 auth.admin=true;
 assert.equal(await invoke('admin','accounts',{}),42);
 auth.admin=false;
 await assert.rejects(invoke('admin','accounts',{}),/nhà phát triển/);
 for(const name of ['getAlgorithmConfig','resetAlgorithmConfig','setAlgorithmConfig','setProxyTarget']){
   const args=name.startsWith('set')?['off']:[];
   await assert.rejects(invoke(name,...args),/quản trị viên/);
 }
 auth.developerVerified=true;
 auth.accountState='revoked';
 await assert.rejects(invoke('setProxyTarget','local'),/quản trị viên/);
 auth.accountState='active';
 auth.state='blocked';
 await assert.rejects(invoke('setProxyTarget','server'),/quản trị viên/);
 auth.state='connected';
 await assert.rejects(invoke('setProxyTarget',' OFF '),/không hợp lệ/);
 assert((await invoke('setProxyTarget','off')).cancelled);
 wc.executeJavaScript=async()=>{auth.developerVerified=false;return true;};
 await assert.rejects(invoke('setProxyTarget','off'),/quản trị viên/);
 assert(!calls.includes('off'));
 await invoke('disconnectProxy');
 assert.equal(calls.filter(x=>x==='disconnect').length,1);
 fakeElectron.powerMonitor.emit('resume');
 assert(calls.includes('resume'));
 auth.failRestore=true;
 app.emit('before-quit',{preventDefault(){}});
 await new Promise(r=>setImmediate(r));
 assert(calls.includes('cancel')&&calls.includes('error'));
 assert(!calls.includes('quit')&&!calls.some(Array.isArray));
 auth.failRestore=false;
 // Natural app quit triggers silent install({restart:false})
 let prevented=false;
 app.emit('before-quit',{preventDefault(){prevented=true;}});
 for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r));
 assert.equal(prevented,true);
 assert.deepEqual(calls.slice(-3).map(x=>Array.isArray(x)?x[0]:x),['shutdown','install','quit']);
 assert(calls.some(c=>Array.isArray(c)&&c[0]==='install'&&c[1]?.restart===false));
});

test('Windows startup handoff redirects old pinned app-<old> shortcut to root Stub Launcher when newer app-<new> exists side-by-side',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sbs-handoff-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const dir=path.resolve(__dirname,'..');
 const installRoot=path.join(root,'Quản lí token Codex-win32-x64');
 const oldDir=path.join(installRoot,'app-0.2.22');
 const newDir=path.join(installRoot,'app-0.2.23');
 await fs.mkdir(path.join(oldDir,'resources'),{recursive:true});
 await fs.mkdir(path.join(newDir,'resources'),{recursive:true});
 const rootStub=path.join(installRoot,'Quản lí token Codex.exe');
 const oldExe=path.join(oldDir,'Quản lí token Codex.exe');
 const newExe=path.join(newDir,'Quản lí token Codex.exe');
 await fs.writeFile(rootStub,'stub');
 await fs.writeFile(oldExe,'old');
 await fs.writeFile(path.join(oldDir,'resources','app.asar'),'old-asar');
 await fs.writeFile(newExe,'new');
 await fs.writeFile(path.join(newDir,'resources','app.asar'),'new-asar');

 const spawned=[];
 let quitCalled=false,windowOpened=false;
 const app=new EventEmitter();
 Object.assign(app,{
  isPackaged:true,
  setName(){},setPath(){},setAppUserModelId(){},setAboutPanelOptions(){},
  requestSingleInstanceLock:()=>true,
  whenReady:()=>new Promise(()=>{}),
  getPath:k=>k==='exe'?oldExe:root,
  getVersion:()=>'0.2.22',
  quit:()=>{quitCalled=true;},
 });
 class BrowserWindow extends EventEmitter{constructor(){super();windowOpened=true;}}
 const fakeElectron={app,BrowserWindow,session:{defaultSession:{setPermissionRequestHandler(){}}},ipcMain:{handle(){}},shell:{},dialog:{},safeStorage:{},clipboard:{},Menu:{},powerMonitor:new EventEmitter()};
 const childProcMock={
  ...require('node:child_process'),
  spawn:(bin,args,opts)=>{spawned.push({bin,args,opts});return {unref(){}};},
 };
 const customRequire=id=>{
  if(id==='electron')return fakeElectron;
  if(id==='node:child_process')return childProcMock;
  if(id.startsWith('.'))return require(path.join(dir,id));
  return require(id);
 };
 const context={require:customRequire,__dirname:dir,process:{platform:'win32',arch:'x64',resourcesPath:path.join(oldDir,'resources'),argv:[oldExe,'--custom-flag'],env:{}},console,setTimeout,clearTimeout,setImmediate,Buffer,URL};
 vm.runInNewContext(await fs.readFile(path.join(dir,'main.cjs'),'utf8'),context);

 assert.equal(quitCalled,true,'older side-by-side binary must exit immediately after handing off');
 assert.equal(windowOpened,false,'older binary must not open window');
 assert.equal(spawned.length,1);
 assert.equal(spawned[0].bin,rootStub,'must hand off to root Stub Launcher');
 assert.deepEqual(spawned[0].args,['--custom-flag']);
 assert.equal(spawned[0].opts.windowsHide,true);
 await fs.writeFile(path.join(installRoot,'current.json'),JSON.stringify({version:'0.2.22',previousVersion:'0.2.23'}));
 vm.runInNewContext(await fs.readFile(path.join(dir,'main.cjs'),'utf8'),{...context});
 assert.equal(spawned.length,1,'a newer folder does not supersede the pinned stable release');
 app.getPath=k=>k==='exe'?newExe:root;
 app.getVersion=()=>'0.2.23';
 vm.runInNewContext(await fs.readFile(path.join(dir,'main.cjs'),'utf8'),{...context});
 assert.equal(spawned.length,2,'an old beta shortcut returns to the pinned stable release');
});

test('Windows destroyed window never leaves an unopenable headless zombie: second-instance reopens window and headless before-quit exits cleanly even if restore fails',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'win-zombie-guard-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const dir=path.resolve(__dirname,'..'),calls=[];let activeWin=null,createdCount=0;
 const app=new EventEmitter();
 Object.assign(app,{
  isPackaged:true,setName(){},setPath(){},setAppUserModelId(){},setAboutPanelOptions(){},
  requestSingleInstanceLock:()=>true,whenReady:()=>Promise.resolve(),
  getPath:k=>k==='exe'?path.join(root,'CodexDashboard','Quản lí token Codex.exe'):root,
  getVersion:()=>'0.4.5',quit:()=>calls.push('quit'),exit:()=>calls.push('exit'),
 });
 class BrowserWindow extends EventEmitter{
  constructor(){
   super();createdCount++;activeWin=this;this._destroyed=false;
   this.webContents=new EventEmitter();
   Object.assign(this.webContents,{setWindowOpenHandler(){},setZoomFactor(){},send(){}});
  }
  setAppDetails(){} removeMenu(){}
  loadFile(){setImmediate(()=>this.webContents.emit('did-finish-load'));}
  show(){calls.push('show');} focus(){calls.push('focus');}
  isMinimized(){return false;} restore(){}
  isDestroyed(){return this._destroyed;}
  static getAllWindows(){return activeWin&&!activeWin._destroyed?[activeWin]:[];}
 }
 let failShutdown=true;
 const proxy={
  inspect:async()=>({state:'connected',accountState:'active',autoConnect:true}),
  shutdown:async()=>{calls.push('shutdown');if(failShutdown)throw Error('Bản sao config.toml không còn khớp.');},
  cancelShutdown:()=>calls.push('cancel'),
  resume:async()=>{},connect:async()=>{},disconnect:async()=>{},journalSession:async()=>null,
 };
 const fakeElectron={
  app,BrowserWindow,
  session:{defaultSession:{setPermissionRequestHandler(){}}},
  ipcMain:{handle(){}},shell:{openExternal(){}},
  dialog:{showErrorBox:()=>calls.push('errorBox'),showMessageBox:async()=>({response:0})},
  safeStorage:{},clipboard:{},Menu:{setApplicationMenu(){},buildFromTemplate:()=>[]},
  powerMonitor:new EventEmitter(),
 };
 const mocks={
  electron:fakeElectron,
  './wallet.cjs':{walletClient:()=>({inspect:async()=>({state:'active',admin:false,loginReady:true}),adminRequest:async()=>42})},
  './proxy-connector.cjs':{proxyConnector:()=>proxy},
  './updates.cjs':{...require('../updates.cjs'),updateClient:()=>({silent:true,available:false,ready:false,failed:false,status:'latest',check:async()=>{}})},
  './update-installer.cjs':{...require('../update-installer.cjs'),appInstaller:()=>({cleanup:async()=>{},prepare:async()=>{},launch:async()=>{}})},
  './uninstall.cjs':{appUninstaller:()=>({register:async()=>{}})},
  './trash-monitor.cjs':{registerTrashMonitor:async()=>{}},
  './update-events.cjs':{subscribeUpdates:()=>()=>{}},
  './codex-profile.cjs':{readProfile:async()=>({status:'connected'})},
  './request-detail-ipc.cjs':{registerRequestDetails(){}},
 };
 const customRequire=id=>Object.hasOwn(mocks,id)?mocks[id]:id.startsWith('.')?require(path.join(dir,id)):require(id);
 const context={
  require:customRequire,__dirname:dir,
  process:{platform:'win32',arch:'x64',resourcesPath:path.join(root,'CodexDashboard','resources'),argv:[],env:{}},
  console,setTimeout:(fn)=>{return {fn,unref(){}};},clearTimeout(){},setImmediate,Buffer,URL,
 };
 vm.runInNewContext(await fs.readFile(path.join(dir,'main.cjs'),'utf8'),context);
 for(let i=0;i<15;i++)await new Promise(r=>setImmediate(r));
 assert.equal(createdCount,1);

 // Simulate user closing window on Windows -> window becomes destroyed
 activeWin._destroyed=true;

 // 1) If second-instance arrives while window is destroyed, app MUST reopen a fresh window!
 app.emit('second-instance',{},['Quản lí token Codex.exe']);
 for(let i=0;i<10;i++)await new Promise(r=>setImmediate(r));
 assert.equal(createdCount,2,'second-instance must call openWindow() when previous window was destroyed');
 assert(calls.includes('show') && calls.includes('focus'),'reopened Windows window must show and focus');

 // 2) Destroy window again and emit before-quit while proxy.shutdown() fails -> headless quit MUST still call finishQuit() without errorBox zombie!
 activeWin._destroyed=true;
 calls.length=0;
 app.emit('before-quit',{preventDefault(){}});
 for(let i=0;i<10;i++)await new Promise(r=>setImmediate(r));
 assert(calls.includes('shutdown'));
 assert(!calls.includes('errorBox'),'headless quit must not trap user behind orphan errorBox');
 assert(calls.includes('quit'),'headless quit must call finishQuit() instead of leaving zombie process');
});
