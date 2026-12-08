'use strict';
const {app,BrowserWindow,session,ipcMain,shell,dialog,safeStorage,clipboard,Menu,powerMonitor}=require('electron');
const {join}=require('node:path');
const {productName}=require('./package.json');
const {preserveAppIdentity}=require('./app-identity.cjs');
preserveAppIdentity(app);
const {pathToFileURL}=require('node:url');
const fs=require('node:fs/promises');
const {readProfile}=require('./codex-profile.cjs');
const {registerRequestDetails}=require('./request-detail-ipc.cjs');
const page=join(__dirname,'ui','index.html'),pageURL=pathToFileURL(page).href;
const {walletClient}=require('./wallet.cjs');
const {proxyConnector}=require('./proxy-connector.cjs');
const {updateClient,compare}=require('./updates.cjs');
const {subscribeUpdates}=require('./update-events.cjs');
const {appInstaller}=require('./update-installer.cjs');
const {appUninstaller}=require('./uninstall.cjs');
const {registerTrashMonitor}=require('./trash-monitor.cjs');
const release=require('./release-config.json');
const releaseNotes=require('./release-notes.json');
let window,pending,snapshot,wallet,proxy,updates,quitAllowed=false,quitPreparing=false,uninstaller,uninstalling=false,updateApplying=false,updateTimer,updateRetry,stopUpdateEvents;
const {Worker}=require('node:worker_threads');
let logWorker,sequence=0;
const logCalls=new Map();
function localLogs(query={},exportAll=false,detail=false){
 if(!logWorker){
  logWorker=new Worker(join(__dirname,'log-worker.cjs'));
  logWorker.on('message',({id,result,error})=>{const call=logCalls.get(id);if(!call)return;logCalls.delete(id);error?call.reject(Error(error)):call.resolve(result);});
  const fail=()=>{logWorker=null;for(const c of logCalls.values())c.reject(Error('Không đọc được nhật ký.'));logCalls.clear();};
  logWorker.on('error',fail);logWorker.on('exit',fail);
 }
 return new Promise((resolve,reject)=>{const id=++sequence;logCalls.set(id,{resolve,reject});logWorker.postMessage({id,query,exportAll,detail});});
}
app.on('will-quit',()=>{stopUpdateEvents?.();clearTimeout(updateTimer);clearTimeout(updateRetry);});
app.on('before-quit',event=>{
 if(!quitAllowed&&!uninstalling&&updates?.ready){
  event.preventDefault();if(quitPreparing)return;quitPreparing=true;updateApplying=true;
  updates.install({restart:false}).catch(()=>{}).finally(()=>{quitAllowed=true;app.quit();});return;
 }
 logWorker?.terminate();
});
async function requestUninstall(){
 if(uninstalling||updateApplying)return {busy:true};
 uninstalling=true;
 const choice=await dialog.showMessageBox(window,{type:'warning',title:'Gỡ Quản lí token Codex',message:'Bạn chắc chắn muốn xoá phần mềm quản lí token codex?',buttons:['Huỷ','Tôi đồng tính'],defaultId:0,cancelId:0,noLink:true});
 if(choice.response!==1){uninstalling=false;return {cancelled:true};}
 try{
  await uninstaller.preflight();await proxy.prepareUninstall();
  const plan=await uninstaller.prepare();await uninstaller.launch(plan);
  quitAllowed=true;app.quit();return {started:true};
 }catch(e){uninstalling=false;proxy.cancelUninstall();await dialog.showMessageBox(window,{type:'error',message:'Chưa gỡ được ứng dụng',detail:e.message,buttons:['Đã hiểu']});return {error:true};}
}
const history=[];
function bind(name,handler,argCount=0){
  ipcMain.handle(name,(event,...args)=>{
    if(args.length!==argCount || event.sender!==window?.webContents || event.senderFrame!==event.sender.mainFrame || event.senderFrame.url.split('#')[0]!==pageURL)throw Error('Nguồn yêu cầu không hợp lệ.');
    if(updates?.required&&!['inspect','updates','installUpdate','quitForUpdate','uninstall','support'].includes(name))throw Error('Vui lòng cập nhật ứng dụng để tiếp tục.');
    return handler(...args);
  });
}
function inspect(){
  if(!pending)pending=Promise.all([readProfile(),wallet.inspect(),proxy.inspect()]).then(([profile,account,proxyState])=>{
    const at=new Date().toISOString();
    if(history[0]?.status!==profile.status){history.unshift({at,status:profile.status});history.splice(100);}
    snapshot={profile,history:history.slice(),checkedAt:at,version:app.getVersion(),releaseNotes,wallet:account,proxy:proxyState,updateStatus:updates.status,updateReady:updates.ready,update:updateState()};
    return snapshot;
  }).finally(()=>{pending=null;});
  return pending;
}
async function checkForUpdates(){
 if(uninstalling)return;await updates.check();notifyUpdate();clearTimeout(updateRetry);if(updates.required&&!updates.ready){updateRetry=setTimeout(checkForUpdates,15000);updateRetry.unref?.();}
}
function updateState(){return {required:updates?.required||false,ready:updates?.ready||false,version:updates?.requiredVersion||updates?.version,status:updates?.status||''};}
function notifyUpdate(){if(window&&!window.isDestroyed())window.webContents.send('update-state',updateState());}
async function applyUpdate(){
 if(uninstalling||updateApplying)return;updateApplying=true;clearTimeout(updateTimer);
 try{await updates.install({restart:true});quitAllowed=true;app.quit();}
 catch(e){updateApplying=false;notifyUpdate();}
}
function openWindow(){
  window=new BrowserWindow({title:productName,icon:join(__dirname,'assets','app-icon.png'),width:1250,height:830,minWidth:610,minHeight:540,
    webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true,webviewTag:false,preload:join(__dirname,'preload.cjs')}});
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  window.webContents.on('will-navigate',e=>e.preventDefault());
  window.removeMenu();window.loadFile(page);
}
if(!app.requestSingleInstanceLock()){app.quit();}else app.whenReady().then(async()=>{
  app.setAboutPanelOptions({applicationName:productName,applicationVersion:app.getVersion()});
  if(process.platform==='darwin')Menu.setApplicationMenu(Menu.buildFromTemplate([
    {label:productName,submenu:[{role:'about',label:'Giới thiệu '+productName},{type:'separator'},{role:'services'},{type:'separator'},{role:'hide',label:'Ẩn '+productName},{role:'hideOthers'},{role:'unhide'},{type:'separator'},{label:'Gỡ ứng dụng…',click:()=>requestUninstall()},{type:'separator'},{role:'quit',label:'Thoát '+productName}]},
    {role:'editMenu'},{role:'viewMenu'},{role:'windowMenu'},
  ]));
  session.defaultSession.setPermissionRequestHandler((_wc,_perm,done)=>done(false));
  const local=process.env.CODEX_WALLET_DEV_ORIGIN;
  const origin=!app.isPackaged && local && /^http:\/\/127\.0\.0\.1:\d+$/.test(local)?local:release.siteOrigin;
  const storage={
    isEncryptionAvailable:()=>safeStorage.isAsyncEncryptionAvailable(),
    encryptString:value=>safeStorage.encryptStringAsync(value),
    decryptString:async value=>(await safeStorage.decryptStringAsync(value)).result,
  };
  wallet=walletClient({origin,stateDir:app.getPath('userData'),storage,identity:release.identity,openBrowser:url=>shell.openExternal(url)});
  proxy=proxyConnector({origin,stateDir:app.getPath('userData'),storage});
  const installer=appInstaller({resourcesPath:process.resourcesPath,executablePath:app.getPath('exe'),userData:app.getPath('userData'),packaged:app.isPackaged});
  void installer.cleanup(app.getVersion()).catch(()=>{});
  updates=updateClient({origin,feed:release.updateFeed,directory:join(app.getPath('userData'),'updates'),
    target:{version:app.getVersion(),platform:process.platform,arch:process.arch},prepareInstaller:installer.prepare,openInstaller:installer.launch,
    onAvailable:async manifest=>{
      notifyUpdate();window?.show();window?.focus();
      const file=join(app.getPath('userData'),'update-reconnect.json');let saved;
      try{saved=JSON.parse(await fs.readFile(file,'utf8'));}catch{}
      const autoConnect=saved?.autoConnect??(await proxy.inspect()).autoConnect;
      await fs.mkdir(app.getPath('userData'),{recursive:true});await fs.writeFile(file,JSON.stringify({version:manifest.version,autoConnect}),{mode:0o600});
      await proxy.disconnect();notifyUpdate();
    },
    onReady:async()=>{notifyUpdate();if(!updateTimer)updateTimer=setTimeout(()=>{updateTimer=null;void applyUpdate();},7000);}
  });
  uninstaller=appUninstaller({resourcesPath:process.resourcesPath,executablePath:app.getPath('exe'),userData:app.getPath('userData'),packaged:app.isPackaged});
  await uninstaller.register().catch(()=>{});
  await registerTrashMonitor({resourcesPath:process.resourcesPath,userData:app.getPath('userData'),packaged:app.isPackaged}).catch(error=>{console.error('Trash monitor:',error.message);});
  bind('uninstall',requestUninstall);
  bind('support',target=>{const urls={group:'https://zalo.me/g/zshjzh025',developer:'https://zalo.me/0862356353'};if(!Object.hasOwn(urls,target))throw Error('Liên kết không hợp lệ.');return shell.openExternal(urls[target]);},1);
  bind('quitForUpdate',()=>{quitAllowed=true;app.quit();});
  powerMonitor.on('resume',()=>{if(!uninstalling)void checkForUpdates();});
  bind('inspect',inspect);
  bind('connectProxy',async()=>{await proxy.connect({automatic:false});return inspect();});
  bind('disconnectProxy',async()=>{await proxy.disconnect();return inspect();});
  bind('activateProxyKey',async key=>{await proxy.activateKey(key);return inspect();},1);
  bind('openWebDashboard',()=>shell.openExternal(new URL('/Dashboard',origin).href));
  bind('localLogs',query=>{
    if(!query||typeof query!=='object'||Array.isArray(query))throw Error('Khoảng thời gian không hợp lệ.');
    return localLogs({from:Number(query.from),to:Number(query.to),search:String(query.search||'').slice(0,160),offset:Number(query.offset)||0,filter:['complete','partial'].includes(query.filter)?query.filter:'all',selectionFrom:Number.isFinite(query.selectionFrom)?query.selectionFrom:undefined,selectionTo:Number.isFinite(query.selectionTo)?query.selectionTo:undefined});
  },1);
  registerRequestDetails({bind,localLogs,dialog,getWindow:()=>window});
  bind('login',()=>wallet.login());
  bind('loginCode',()=>wallet.loginCode);
  bind('copyDevice',()=>{const code=snapshot?.proxy?.deviceCode||snapshot?.wallet?.deviceCode;if(code)clipboard.writeText(code);return Boolean(code);});
  bind('admin',async(action,payload)=>{
    if(!snapshot?.wallet?.admin || !payload || typeof payload!=='object')throw Error('Cần quyền nhà phát triển.');
    if(action==='ban' || action==='credit'){
      const text=action==='ban'?'Khóa tài khoản '+payload.accountId+'?':'Cộng '+Number(payload.tokens).toLocaleString('vi-VN')+' token cho '+payload.accountId+'?';
      const choice=await dialog.showMessageBox(window,{message:text,buttons:['Hủy','Xác nhận'],cancelId:0,defaultId:0,type:'question'});
      if(choice.response!==1)return {cancelled:true};
    }
    return wallet.adminRequest(action,payload);
  },2);
  bind('installUpdate',applyUpdate);
  bind('checkout',()=>{
    const activeCode=snapshot?.proxy?.deviceCode||snapshot?.wallet?.deviceCode;
    const url=new URL('/mua-token',origin);if(activeCode)url.searchParams.set('device',activeCode);
    return shell.openExternal(url.href);
  });
  bind('updates',async()=>{const status=await updates.check();notifyUpdate();return status;});
  bind('exportLog',async()=>{
    const out=await dialog.showSaveDialog(window,{defaultPath:'Nhat_ky_Codex_local.json',filters:[{name:'JSON',extensions:['json']}]});
    if(out.canceled)return false;
    await fs.writeFile(out.filePath,JSON.stringify({source:'Codex local logs',requests:await localLogs({},true),connectionHistory:history},null,2));return true;
  });
  openWindow();
  window.webContents.once('did-finish-load',async()=>{
    if(process.argv.includes('--uninstall'))return;
    await checkForUpdates();
    if(!updates.required){
      const file=join(app.getPath('userData'),'update-reconnect.json');let resume;
      try{resume=JSON.parse(await fs.readFile(file,'utf8'));}catch{}
      if(resume?.autoConnect===true&&compare(app.getVersion(),resume.version)>=0){await proxy.connect({automatic:false});await fs.unlink(file).catch(()=>{});}
      else await proxy.connect({automatic:true});
    }
    stopUpdateEvents=subscribeUpdates({origin,onRevision:async()=>{if(!uninstalling)await checkForUpdates();}});
  });
  app.on('second-instance',(_event,args)=>{if(args.includes('--uninstall'))void requestUninstall();else{window?.show();window?.focus();}});
  if(process.argv.includes('--uninstall'))window.webContents.once('did-finish-load',()=>requestUninstall());
  app.on('activate',()=>{if(!BrowserWindow.getAllWindows().length)openWindow();});
});
app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit();});

app.on('second-instance',()=>{if(window && !window.isDestroyed()){if(window.isMinimized())window.restore();window.focus();}});
