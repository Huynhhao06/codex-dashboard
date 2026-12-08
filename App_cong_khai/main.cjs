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
const {updateClient}=require('./updates.cjs');
const {appInstaller}=require('./update-installer.cjs');
const {appUninstaller}=require('./uninstall.cjs');
const release=require('./release-config.json');
let window,pending,snapshot,wallet,proxy,updates,quitAllowed=false,quitPreparing=false,uninstaller,uninstalling=false,updateApplying=false;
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
 const choice=await dialog.showMessageBox(window,{type:'warning',title:'Gỡ Quản lí token Codex',message:'Gỡ ứng dụng và khóa bảo mật trên máy?',detail:'Cấu hình Codex sẽ được khôi phục và proxy được dừng. Ứng dụng, khóa ký, phiên đăng nhập và dữ liệu riêng của app sẽ bị xóa. Nhật ký và tài khoản Codex, số dư trên server được giữ nguyên. Bạn có thể cần xác thực lại thiết bị sau khi cài lại.',buttons:['Hủy','Gỡ ứng dụng'],defaultId:0,cancelId:0,noLink:true});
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
    return handler(...args);
  });
}
function inspect(){
  if(!pending)pending=Promise.all([readProfile(),wallet.inspect(),proxy.inspect()]).then(([profile,account,proxyState])=>{
    const at=new Date().toISOString();
    if(history[0]?.status!==profile.status){history.unshift({at,status:profile.status});history.splice(100);}
    snapshot={profile,history:history.slice(),checkedAt:at,version:app.getVersion(),wallet:account,proxy:proxyState,updateStatus:updates.status,updateReady:updates.ready};
    return snapshot;
  }).finally(()=>{pending=null;});
  return pending;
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
    target:{version:app.getVersion(),platform:process.platform,arch:process.arch},prepareInstaller:installer.prepare,openInstaller:installer.launch});
  uninstaller=appUninstaller({resourcesPath:process.resourcesPath,executablePath:app.getPath('exe'),userData:app.getPath('userData'),packaged:app.isPackaged});
  await uninstaller.register().catch(()=>{});
  bind('uninstall',requestUninstall);
  setTimeout(()=>{if(!uninstalling)updates.check();},3000).unref();
  setInterval(()=>{if(!uninstalling)updates.check();},15*60000+Math.floor(Math.random()*60000)).unref();
  powerMonitor.on('resume',()=>{if(!uninstalling)updates.check();});
  if(!process.argv.includes('--uninstall'))void proxy.connect({automatic:true}).catch(()=>{});
  bind('inspect',inspect);
  bind('connectProxy',async()=>{await proxy.connect({automatic:false});return inspect();});
  bind('disconnectProxy',async()=>{await proxy.disconnect();return inspect();});
  bind('activateProxyKey',async key=>{await proxy.activateKey(key);return inspect();},1);
  bind('openWebDashboard',()=>shell.openExternal(new URL('/Dashboard',origin).href));
  bind('localLogs',query=>{
    if(!query||typeof query!=='object'||Array.isArray(query))throw Error('Khoảng thời gian không hợp lệ.');
    return localLogs({from:Number(query.from),to:Number(query.to),search:String(query.search||'').slice(0,160),offset:Number(query.offset)||0,filter:['complete','partial'].includes(query.filter)?query.filter:'all'});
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
  bind('installUpdate',async()=>{if(uninstalling||updateApplying)return;updateApplying=true;try{await updates.install({restart:true});quitAllowed=true;app.quit();}catch(e){updateApplying=false;throw e;}});
  bind('checkout',()=>{
    const activeCode=snapshot?.proxy?.deviceCode||snapshot?.wallet?.deviceCode;
    const url=new URL('/mua-token',origin);if(activeCode)url.searchParams.set('device',activeCode);
    return shell.openExternal(url.href);
  });
  bind('updates',()=>updates.check());
  bind('exportLog',async()=>{
    const out=await dialog.showSaveDialog(window,{defaultPath:'Nhat_ky_Codex_local.json',filters:[{name:'JSON',extensions:['json']}]});
    if(out.canceled)return false;
    await fs.writeFile(out.filePath,JSON.stringify({source:'Codex local logs',requests:await localLogs({},true),connectionHistory:history},null,2));return true;
  });
  openWindow();
  app.on('second-instance',(_event,args)=>{if(args.includes('--uninstall'))void requestUninstall();else{window?.show();window?.focus();}});
  if(process.argv.includes('--uninstall'))window.webContents.once('did-finish-load',()=>requestUninstall());
  app.on('activate',()=>{if(!BrowserWindow.getAllWindows().length)openWindow();});
});
app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit();});

app.on('second-instance',()=>{if(window && !window.isDestroyed()){if(window.isMinimized())window.restore();window.focus();}});
