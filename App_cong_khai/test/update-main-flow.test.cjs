'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),vm=require('node:vm'),{EventEmitter}=require('node:events');
const {pathToFileURL}=require('node:url');
test('main blocks business IPC after update notice, keeps proxy running uninterrupted, preserves resume preference and restarts on ready',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'update-main-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const dir=path.resolve(__dirname,'..'),handlers=new Map(),timers=[],sent=[],calls=[];let window,options;
 const app=new EventEmitter();Object.assign(app,{isPackaged:true,setName(){},setPath(){},setAboutPanelOptions(){},requestSingleInstanceLock:()=>true,whenReady:()=>Promise.resolve(),getPath:k=>k==='exe'?path.join(root,'App.app/Contents/MacOS/App'):root,getVersion:()=> '0.2.8',quit:()=>calls.push('quit')});
 class BrowserWindow extends EventEmitter{
  constructor(){super();window=this;this.webContents=new EventEmitter();Object.assign(this.webContents,{setWindowOpenHandler(){},send:(...v)=>sent.push(v)});}
  removeMenu(){} loadFile(){setImmediate(()=>this.webContents.emit('did-finish-load'));}show(){}focus(){}isDestroyed(){return false;}static getAllWindows(){return [window];}
 }
 const state={required:false,ready:false,status:'latest',requiredVersion:'0.2.9',check:async()=>{},install:async()=>calls.push('install')};
 const proxy={inspect:async()=>({autoConnect:true}),connect:async()=>calls.push('connect'),disconnect:async()=>calls.push('disconnect')};
 const fakeElectron={app,BrowserWindow,session:{defaultSession:{setPermissionRequestHandler(){}}},ipcMain:{handle:(k,h)=>handlers.set(k,h)},shell:{openExternal(){}},dialog:{showMessageBox:async()=>({response:0})},safeStorage:{},clipboard:{},Menu:{setApplicationMenu(){},buildFromTemplate:()=>[]},powerMonitor:new EventEmitter()};
 const mocks={electron:fakeElectron,'./wallet.cjs':{walletClient:()=>({inspect:async()=>({})})},'./proxy-connector.cjs':{proxyConnector:()=>proxy},'./updates.cjs':{compare:require('../updates.cjs').compare,updateClient:opts=>{options=opts;return state;}},'./update-installer.cjs':{appInstaller:()=>({cleanup:async()=>{},prepare:async()=>{},launch:async()=>{}})},'./uninstall.cjs':{appUninstaller:()=>({register:async()=>{}})},'./trash-monitor.cjs':{registerTrashMonitor:async()=>{}},'./update-events.cjs':{subscribeUpdates:()=>()=>{}},'./codex-profile.cjs':{readProfile:async()=>({status:'connected'})},'./request-detail-ipc.cjs':{registerRequestDetails(){}}};
 const customRequire=id=>Object.hasOwn(mocks,id)?mocks[id]:id.startsWith('.')?require(path.join(dir,id)):require(id);
 const context={require:customRequire,__dirname:dir,process:{platform:'darwin',arch:'arm64',resourcesPath:path.join(root,'App.app/Contents/Resources'),argv:[],env:{}},console,setTimeout:(fn,ms)=>{const timer={fn,ms,unref(){}};timers.push(timer);return timer;},clearTimeout(){},setImmediate,Buffer,URL};
 vm.runInNewContext(await fs.readFile(path.join(dir,'main.cjs'),'utf8'),context);for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));
 assert(calls.includes('connect'));state.required=true;await options.onAvailable({version:'0.2.9'});assert(!calls.includes('disconnect'));
 const saved=JSON.parse(await fs.readFile(path.join(root,'update-reconnect.json'),'utf8'));assert.deepEqual(saved,{version:'0.2.9',autoConnect:true});
 const frame={url:pathToFileURL(path.join(dir,'ui/index.html')).href};window.webContents.mainFrame=frame;const event={sender:window.webContents,senderFrame:frame};
 assert.throws(()=>handlers.get('localLogs')(event,{}),/cập nhật/);assert.throws(()=>handlers.get('checkout')(event),/cập nhật/);assert.equal((await handlers.get('inspect')(event)).update.required,true);
 state.ready=true;await options.onReady();assert(sent.some(([name,value])=>name==='update-state'&&value.required));
 timers.find(x=>x.ms===7000).fn();await new Promise(r=>setImmediate(r));assert(calls.includes('install'));assert(calls.includes('quit'));
});

test('main skips auto-restart loop when previous Windows update failed and lets quitForUpdate dismiss modal without quitting',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'update-main-fail-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const dir=path.resolve(__dirname,'..'),handlers=new Map(),timers=[],sent=[],calls=[];let window,options;
 const app=new EventEmitter();Object.assign(app,{isPackaged:true,setName(){},setPath(){},setAboutPanelOptions(){},requestSingleInstanceLock:()=>true,whenReady:()=>Promise.resolve(),getPath:k=>k==='exe'?path.join(root,'Quản lí token Codex.exe'):root,getVersion:()=> '0.2.19',quit:()=>calls.push('quit')});
 class BrowserWindow extends EventEmitter{
  constructor(){super();window=this;this.webContents=new EventEmitter();Object.assign(this.webContents,{setWindowOpenHandler(){},send:(...v)=>sent.push(v)});}
  removeMenu(){} loadFile(){setImmediate(()=>this.webContents.emit('did-finish-load'));}show(){calls.push('show');}focus(){calls.push('focus');}isDestroyed(){return false;}static getAllWindows(){return [window];}
 }
 const state={required:true,ready:true,failed:true,dismissed:false,lastError:'Access denied',status:'Cập nhật tự động chưa hoàn tất.',requiredVersion:'0.2.20',check:async()=>{},install:async()=>calls.push('install'),dismiss:async()=>{state.required=false;state.dismissed=true;return true;}};
 const proxy={inspect:async()=>({autoConnect:true}),connect:async()=>calls.push('connect'),disconnect:async()=>calls.push('disconnect')};
 const fakeElectron={app,BrowserWindow,session:{defaultSession:{setPermissionRequestHandler(){}}},ipcMain:{handle:(k,h)=>handlers.set(k,h)},shell:{openExternal(){calls.push('openExternal');}},dialog:{showMessageBox:async()=>({response:0})},safeStorage:{},clipboard:{},Menu:{setApplicationMenu(){},buildFromTemplate:()=>[]},powerMonitor:new EventEmitter()};
 const mocks={electron:fakeElectron,'./wallet.cjs':{walletClient:()=>({inspect:async()=>({})})},'./proxy-connector.cjs':{proxyConnector:()=>proxy},'./updates.cjs':{compare:require('../updates.cjs').compare,updateClient:opts=>{options=opts;return state;}},'./update-installer.cjs':{appInstaller:()=>({cleanup:async()=>{},prepare:async()=>{},launch:async()=>{}})},'./uninstall.cjs':{appUninstaller:()=>({register:async()=>{}})},'./trash-monitor.cjs':{registerTrashMonitor:async()=>{}},'./update-events.cjs':{subscribeUpdates:()=>()=>{}},'./codex-profile.cjs':{readProfile:async()=>({status:'connected'})},'./request-detail-ipc.cjs':{registerRequestDetails(){}}};
 const customRequire=id=>Object.hasOwn(mocks,id)?mocks[id]:id.startsWith('.')?require(path.join(dir,id)):require(id);
 const context={require:customRequire,__dirname:dir,process:{platform:'win32',arch:'x64',resourcesPath:path.join(root,'resources'),argv:[],env:{}},console,setTimeout:(fn,ms)=>{const timer={fn,ms,unref(){}};timers.push(timer);return timer;},clearTimeout(){},setImmediate,Buffer,URL};
 vm.runInNewContext(await fs.readFile(path.join(dir,'main.cjs'),'utf8'),context);for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));

 assert(calls.includes('show')&&calls.includes('focus'),'win32 window must force show+focus on did-finish-load');
 await options.onReady();
 assert.equal(timers.find(x=>x.ms===7000),undefined,'must not arm 7s auto-quit loop when previous update failed');

 const frame={url:pathToFileURL(path.join(dir,'ui/index.html')).href};window.webContents.mainFrame=frame;const event={sender:window.webContents,senderFrame:frame};
 const res=await handlers.get('quitForUpdate')(event);
 assert.equal(res?.dismissed,true);
 assert(!calls.includes('quit'),'clicking Huỷ/Tạm đóng after failed update must dismiss modal instead of quitting app');
 await handlers.get('checkout')(event);
 assert(calls.includes('openExternal'),'business IPC must unblock after failed update is dismissed');
});
