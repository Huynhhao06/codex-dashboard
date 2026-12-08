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
 const proxy={inspect:async()=>({autoConnect:true}),connect:async()=>calls.push('connect'),disconnect:async()=>calls.push('disconnect'),journalSession:async()=>null};
 const fakeElectron={app,BrowserWindow,session:{defaultSession:{setPermissionRequestHandler(){}}},ipcMain:{handle:(k,h)=>handlers.set(k,h)},shell:{openExternal(){calls.push('openExternal');}},dialog:{showMessageBox:async()=>({response:0})},safeStorage:{},clipboard:{},Menu:{setApplicationMenu(){},buildFromTemplate:()=>[]},powerMonitor:new EventEmitter()};
 const mocks={electron:fakeElectron,'./wallet.cjs':{walletClient:()=>({inspect:async()=>({})})},'./proxy-connector.cjs':{proxyConnector:()=>proxy},'./updates.cjs':{compare:require('../updates.cjs').compare,updateClient:opts=>{options=opts;return state;}},'./update-installer.cjs':{...require('../update-installer.cjs'),appInstaller:()=>({cleanup:async()=>{},prepare:async()=>{},launch:async()=>{}})},'./uninstall.cjs':{appUninstaller:()=>({register:async()=>{}})},'./trash-monitor.cjs':{registerTrashMonitor:async()=>{}},'./update-events.cjs':{subscribeUpdates:()=>()=>{}},'./codex-profile.cjs':{readProfile:async()=>({status:'connected'})},'./request-detail-ipc.cjs':{registerRequestDetails(){}}};
 const customRequire=id=>Object.hasOwn(mocks,id)?mocks[id]:id.startsWith('.')?require(path.join(dir,id)):require(id);
 const context={require:customRequire,__dirname:dir,process:{platform:'darwin',arch:'arm64',resourcesPath:path.join(root,'App.app/Contents/Resources'),argv:[],env:{}},console,setTimeout:(fn,ms)=>{const timer={fn,ms,unref(){}};timers.push(timer);return timer;},clearTimeout(){},setImmediate,Buffer,URL};
 vm.runInNewContext(await fs.readFile(path.join(dir,'main.cjs'),'utf8'),context);
 for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));

 assert(calls.includes('connect'));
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

 state.ready=true;
 await options.onReady();
 assert(sent.every(([name,value])=>name!=='update-state'||value.required===false),'must never emit required:true modal lock');
 assert.equal(timers.find(x=>x.ms===7000),undefined,'must never arm 7-second forced quit timer');
 assert(!calls.includes('quit'));

 // Natural app quit triggers silent install({restart:false})
 let prevented=false;
 app.emit('before-quit',{preventDefault(){prevented=true;}});
 for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r));
 assert.equal(prevented,true);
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
});
