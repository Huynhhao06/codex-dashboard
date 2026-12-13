'use strict';
const {app,BrowserWindow,session,ipcMain,shell,dialog,safeStorage,clipboard,Menu,powerMonitor}=require('electron');
const {join}=require('node:path');
const {productName}=require('./package.json');
const {preserveAppIdentity,BUNDLE_ID}=require('./app-identity.cjs');
preserveAppIdentity(app);
if(process.platform==='win32')app.setAppUserModelId?.(BUNDLE_ID);
const {pathToFileURL}=require('node:url');
const fs=require('node:fs/promises');
const {readProfile}=require('./codex-profile.cjs');
const {registerRequestDetails}=require('./request-detail-ipc.cjs');
const page=join(__dirname,'ui','index.html'),pageURL=pathToFileURL(page).href;
const isSamePageUrl=u=>{const clean=String(u||'').split('#')[0];return process.platform==='win32'?clean.toLowerCase()===pageURL.toLowerCase():clean===pageURL;};
const {walletClient}=require('./wallet.cjs');
const {proxyConnector}=require('./proxy-connector.cjs');
const {updateClient,compare}=require('./updates.cjs');
const {subscribeUpdates}=require('./update-events.cjs');
const {appInstaller,resolveWindowsLayout,APP_VER_DIR}=require('./update-installer.cjs');
const {appUninstaller}=require('./uninstall.cjs');
const {registerTrashMonitor}=require('./trash-monitor.cjs');
const release=require('./release-config.json');
const releaseNotes=require('./release-notes.json');
let window,pending,snapshot,wallet,proxy,updates,journalMasks,quitAllowed=false,quitPreparing=false,uninstaller,uninstalling=false,updateApplying=false,updateTimer,updateRetry,updatePoll,stopUpdateEvents,activeUpdateChannel=releaseNotes?.channel==='beta'?'beta':'stable';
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
app.on('will-quit',()=>{stopUpdateEvents?.();clearTimeout(updateTimer);clearTimeout(updateRetry);if(typeof clearInterval==='function')clearInterval(updatePoll);});
app.on('before-quit',event=>{
 if(!quitAllowed&&!uninstalling&&updates?.ready&&!updates?.failed&&!updates?.dismissed){
  event.preventDefault();if(quitPreparing)return;quitPreparing=true;updateApplying=true;
  logWorker?.terminate();journalMasks?.close?.();
  updates.install({restart:false}).catch(()=>{}).finally(()=>{
   quitAllowed=true;
   setTimeout(()=>app.exit?.(0),2500).unref?.();
   app.quit();
  });return;
 }
 logWorker?.terminate();journalMasks?.close?.();
});
function confirmUninstallInApp(owner){
 const contents=owner.webContents;
 return new Promise(resolve=>{
  const cancel=()=>finish(false);
  function finish(confirmed){
   owner.removeListener('closed',cancel);
   contents.removeListener('render-process-gone',cancel);
   contents.removeListener('did-start-loading',cancel);
   resolve(confirmed===true);
  }
  owner.once('closed',cancel);
  contents.once('render-process-gone',cancel);
  const show=()=>{
   if(contents.isDestroyed())return cancel();
   const currentUrl=contents.getURL().split('#')[0];
   if(!currentUrl||currentUrl==='about:blank'){
    contents.once('did-finish-load',show);
    return;
   }
   contents.once('did-start-loading',cancel);
   if(!isSamePageUrl(currentUrl))return cancel();
   contents.executeJavaScript('window.confirmAppRemoval()').then(finish,cancel);
  };
  if(contents.isLoadingMainFrame()||!contents.getURL())contents.once('did-finish-load',show);
  else show();
 });
}
async function requestUninstall(opts={}){
 if(uninstalling||updateApplying)return {busy:true};
 uninstalling=true;
 if(!window||window.isDestroyed())openWindow();
 if(window.isMinimized?.())window.restore();
 window.show?.();window.focus?.();
 let confirmed=false;
 if(opts?.cli===true && typeof dialog?.showMessageBox==='function'){
  const answer=await dialog.showMessageBox(window,{
   type:'warning',
   title:productName,
   message:'Bạn chắc chắn muốn gỡ cài đặt '+productName+'?',
   detail:'Cấu hình Codex sẽ được khôi phục về mặc định. Tài khoản và lịch sử hội thoại Codex trên máy vẫn được giữ nguyên.',
   buttons:['Huỷ','Gỡ cài đặt'],
   defaultId:0,
   cancelId:0,
   noLink:true,
  });
  confirmed=answer?.response===1;
 }else{
  confirmed=await confirmUninstallInApp(window);
 }
 if(!confirmed){uninstalling=false;return {cancelled:true};}
 try{
  await uninstaller.preflight();await proxy.prepareUninstall();
  const plan=await uninstaller.prepare();await uninstaller.launch(plan);
  quitAllowed=true;logWorker?.terminate();journalMasks?.close?.();
  setTimeout(()=>app.exit?.(0),600).unref?.();
  app.quit();return {started:true};
 }catch(e){uninstalling=false;proxy.cancelUninstall();if(window&&!window.isDestroyed())window.webContents.send('uninstall-error',e.message||'Chưa gỡ được ứng dụng.');return {error:true};}
}
const history=[];
function bind(name,handler,argCount=0){
  ipcMain.handle(name,(event,...args)=>{
    if(args.length!==argCount || event.sender!==window?.webContents || event.senderFrame!==event.sender.mainFrame || !isSamePageUrl(event.senderFrame.url))throw Error('Nguồn yêu cầu không hợp lệ.');
    return handler(...args);
  });
}
function inspect(){
  if(!pending)pending=Promise.all([readProfile(),wallet.inspect()]).then(async([localProfile,account])=>{
    const proxyState=await proxy.inspect({profile:localProfile});
    const sp=proxyState?.codexProfile||null;
    const profile=(sp && (localProfile.status!=='connected' || !localProfile.email || localProfile.five==null || localProfile.week==null))
      ? {
          ...localProfile,
          status:(localProfile.status==='connected'||sp.email||sp.five!=null)?'connected':localProfile.status,
          email:localProfile.email||sp.email||null,
          plan:localProfile.plan||sp.plan||null,
          five:localProfile.five??sp.five??null,
          week:localProfile.week??sp.week??null,
          speed:localProfile.speed??sp.speed??null,
        }
      : localProfile;
    const at=new Date().toISOString();
    if(history[0]?.status!==profile.status){history.unshift({at,status:profile.status});history.splice(100);}
    snapshot={profile,history:history.slice(),checkedAt:at,version:app.getVersion(),releaseNotes,wallet:account,proxy:proxyState,updateStatus:updates.status,updateReady:updates.ready,update:updateState()};
    return snapshot;
  }).finally(()=>{pending=null;});
  return pending;
}
async function checkForUpdates(){
 if(uninstalling)return;await updates.check();notifyUpdate();clearTimeout(updateRetry);
}
function updateState(){return {silent:true,required:false,channel:updates?.channel||activeUpdateChannel,stagedChannel:updates?.stagedChannel||null,available:updates?.available||false,ready:updates?.ready||false,failed:updates?.failed||false,error:updates?.lastError||'',version:updates?.requiredVersion||updates?.version,status:updates?.status||''};}
function notifyUpdate(){if(window&&!window.isDestroyed())window.webContents.send('update-state',updateState());}
async function applyUpdate(){
 if(uninstalling||updateApplying)return;updateApplying=true;clearTimeout(updateTimer);
 try{
  await updates.install({restart:true});
  quitAllowed=true;logWorker?.terminate();journalMasks?.close?.();
  setTimeout(()=>app.exit?.(0),2500).unref?.();
  app.quit();
 }
 catch(e){updateApplying=false;notifyUpdate();throw e;}
}
function resolveWindowIcon(){
  if(process.platform!=='win32')return join(__dirname,'assets','app-icon.png');
  try{
    const fsSync=require('node:fs');
    if(app.isPackaged&&process.resourcesPath){
      const extIco=join(process.resourcesPath,'app-icon.ico');
      if(fsSync.existsSync(extIco))return extIco;
    }
  }catch{}
  return join(__dirname,'assets','app-icon.ico');
}
function openWindow(){
  const winIcon=resolveWindowIcon();
  window=new BrowserWindow({title:productName,icon:winIcon,width:1250,height:830,minWidth:610,minHeight:540,
    webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true,webviewTag:false,preload:join(__dirname,'preload.cjs')}});
  if(process.platform==='win32'&&app.isPackaged){
   try{
    const winLayout=resolveWindowsLayout(app.getPath('exe'),process.env);
    if(winLayout.sideBySide){
     window.setAppDetails?.({appId:BUNDLE_ID,appIconPath:winIcon,appIconIndex:0,relaunchCommand:'"'+winLayout.launcherExe+'"',relaunchDisplayName:productName});
    }
   }catch{}
  }
  window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  window.webContents.on('will-navigate',e=>e.preventDefault());
  window.removeMenu();window.loadFile(page);
}
function handoffToNewerSideBySideIfPresent(){
 if(process.platform!=='win32'||!app.isPackaged||process.argv?.includes('--no-sbs-handoff'))return false;
 try{
  const fsSync=require('node:fs'),pathMod=require('node:path'),{spawn}=require('node:child_process');
  const exePath=app.getPath('exe'),layout=resolveWindowsLayout(exePath,process.env);
  const curVer=app.getVersion();
  let bestVer=curVer,bestExe=null;
  const currentJsonPath=pathMod.join(layout.installRoot,'current.json');
  let hasPointerFile=false;
  try{
   const ptrStat=fsSync.lstatSync(currentJsonPath);
   if(ptrStat.isFile()&&!ptrStat.isSymbolicLink()&&ptrStat.size<=4096){
    hasPointerFile=true;
    const ptr=JSON.parse(fsSync.readFileSync(currentJsonPath,'utf8'));
    for(const candVer of [ptr?.version,ptr?.previousVersion]){
     if(typeof candVer!=='string'||!/^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/.test(candVer))continue;
     if(compare(candVer,curVer)<=0)continue;
     const candExe=pathMod.join(layout.installRoot,'app-'+candVer,layout.exeName);
     const candAsar=pathMod.join(layout.installRoot,'app-'+candVer,'resources','app.asar');
     if(fsSync.existsSync(candExe)&&fsSync.existsSync(candAsar)){bestVer=candVer;bestExe=candExe;break;}
    }
   }
  }catch{}
  if(!hasPointerFile){
   for(const entry of fsSync.readdirSync(layout.installRoot,{withFileTypes:true})){
    if(!entry.isDirectory()||entry.isSymbolicLink?.())continue;
    const m=APP_VER_DIR.exec(entry.name);
    if(!m||compare(m[1],bestVer)<=0)continue;
    const candExe=pathMod.join(layout.installRoot,entry.name,layout.exeName);
    const candAsar=pathMod.join(layout.installRoot,entry.name,'resources','app.asar');
    if(fsSync.existsSync(candExe)&&fsSync.existsSync(candAsar)){bestVer=m[1];bestExe=candExe;}
   }
  }
  if(!bestExe)return false;
  const hasRootStub=layout.sideBySide&&fsSync.existsSync(layout.launcherExe)&&pathMod.resolve(layout.launcherExe)!==pathMod.resolve(exePath);
  const target=hasRootStub?layout.launcherExe:bestExe;
  const childArgs=(process.argv||[]).slice(1);
  if(!hasRootStub)childArgs.push('--no-sbs-handoff');
  spawn(target,childArgs,{
   cwd:hasRootStub?layout.installRoot:pathMod.dirname(bestExe),
   detached:true,stdio:'ignore',windowsHide:false,
   env:{...process.env,CODEX_INSTALL_ROOT:layout.installRoot,CODEX_LAUNCHER_PATH:layout.launcherExe},
  }).unref?.();
  return true;
 }catch{return false;}
}
if(handoffToNewerSideBySideIfPresent()){app.quit();}else if(!app.requestSingleInstanceLock()){app.quit();}else app.whenReady().then(async()=>{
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
  const updatePrefsFile=join(app.getPath('userData'),'update-preferences.json');
  try{
    const savedPrefs=JSON.parse(await fs.readFile(updatePrefsFile,'utf8'));
    if(savedPrefs?.channel==='beta')activeUpdateChannel='beta';
  }catch{}
  updates=updateClient({origin,feed:release.updateFeed,directory:join(app.getPath('userData'),'updates'),
    resultPath:join(app.getPath('userData'),'update-result.json'),
    target:{version:app.getVersion(),platform:process.platform,arch:process.arch,getChannel:()=>activeUpdateChannel},prepareInstaller:installer.prepare,openInstaller:installer.launch,
    onStatus:()=>notifyUpdate(),
    onAvailable:async manifest=>{
      notifyUpdate();
      const file=join(app.getPath('userData'),'update-reconnect.json');let saved;
      try{saved=JSON.parse(await fs.readFile(file,'utf8'));}catch{}
      const autoConnect=saved?.autoConnect??(await proxy.inspect()).autoConnect;
      await fs.mkdir(app.getPath('userData'),{recursive:true});await fs.writeFile(file,JSON.stringify({version:manifest.version,autoConnect}),{mode:0o600});
      notifyUpdate();
    },
    onReady:async()=>{
      // Silent Side-by-Side model: never interrupt user work or drop active HuynhHao Server connections.
      notifyUpdate();
    }
  });
  uninstaller=appUninstaller({resourcesPath:process.resourcesPath,executablePath:app.getPath('exe'),userData:app.getPath('userData'),packaged:app.isPackaged});
  if(!process.argv.includes('--uninstall')){
   const bgStartup=Promise.all([
     uninstaller.register().catch(()=>{}),
     registerTrashMonitor({resourcesPath:process.resourcesPath,userData:app.getPath('userData'),packaged:app.isPackaged}).catch(error=>{console.error('Trash monitor:',error.message);}),
   ]);
   await Promise.race([bgStartup,new Promise(r=>setTimeout(r,1500).unref?.())]);
  }
  bind('uninstall',()=>requestUninstall());
  bind('setUpdateChannel',async channel=>{
    const next=channel==='beta'?'beta':'stable';
    activeUpdateChannel=next;
    await fs.mkdir(app.getPath('userData'),{recursive:true});
    await fs.writeFile(updatePrefsFile,JSON.stringify({channel:next,updatedAt:Date.now()}),{mode:0o600});
    await updates?.setChannel?.(next);
    notifyUpdate();
    return inspect();
  },1);
  bind('setMultiAgent',async config=>{
    if(!config||typeof config!=='object')throw Error('Cấu hình đa tác nhân không hợp lệ.');
    await proxy.setMultiAgentSettings?.(config);
    return inspect();
  },1);
  bind('support',target=>{const urls={group:'https://zalo.me/g/zshjzh025',developer:'https://zalo.me/0862356353'};if(!Object.hasOwn(urls,target))throw Error('Liên kết không hợp lệ.');return shell.openExternal(urls[target]);},1);
  bind('quitForUpdate',async()=>{
    clearTimeout(updateTimer);updateTimer=null;
    await updates?.dismiss?.();
    notifyUpdate();
    return {dismissed:true};
  });
  powerMonitor.on('resume',()=>{if(!uninstalling)void checkForUpdates();});
  bind('inspect',inspect);
  bind('connectProxy',async()=>{await proxy.connect({automatic:false});return inspect();});
  bind('disconnectProxy',async()=>{await proxy.disconnect();return inspect();});
  bind('activateProxyKey',async key=>{await proxy.activateKey(key);return inspect();},1);
  bind('openWebDashboard',()=>shell.openExternal(new URL('/Dashboard',origin).href));
  const {journalStore,portalReport,mergeUsageReport}=require('./journal-report.cjs');
  journalMasks=journalStore(join(app.getPath('userData'),'journal-view.sqlite'));
  let lastJournalPage,lastJournalQuery;
  async function report(input){
    if(!input || !Number.isFinite(input.from)||!Number.isFinite(input.to))throw Error('Khoảng thời gian không hợp lệ.');
    const query={
      from:input.from,to:input.to,pinned:input.pinned===true,mode:['day','hour'].includes(input.mode)?input.mode:'now',
      offset:Math.min(10000000,Math.max(0,Math.floor((Number(input.offset)||0)/100)*100)),
      search:String(input.search||'').trim().slice(0,128),filter:['success','error'].includes(input.filter)?input.filter:'all',
      slot:Number.isInteger(input.slot)&&input.slot>=0&&input.slot<60?input.slot:null,
      selectionFrom:input.selectionFrom,selectionTo:input.selectionTo,journal:true
    };
    const session=query.to>query.from?await proxy.journalSession().catch(()=>null):null;
    const remote=session?await portalReport(session,query,journalMasks).catch(()=>null):null;
    const proxyOffline=Boolean(snapshot?.proxy && (!snapshot.proxy.daemonHealthy || !snapshot.proxy.configSynced));
    const useRemoteJournal=Boolean(remote && !(remote.requestCount===0 && (remote.remoteSummary?.source==='cloud' || proxyOffline)));
    const localQuery={
      ...query,
      includeLedger:true,
      dismissed:useRemoteJournal?[]:journalMasks.list('local',query.from,query.to).map(row=>row.id),
    };
    const local=await localLogs(localQuery);
    return mergeUsageReport({
      local,
      remote:useRemoteJournal?remote:(remote?{remoteSummary:remote.remoteSummary}:null),
      query,
      journalMasks,
      proxyState:snapshot?.proxy||null,
    });
  }
  let reportRevision=0;
  bind('localLogs',async query=>{
    const revision=++reportRevision;
    const data=await report(query);
    if(revision===reportRevision){lastJournalPage=data;lastJournalQuery={...query};}
    return data;
  },1);
  async function walkJournal(query,first,visit){
    const base={...query,from:first.from,to:first.to,pinned:true};
    for(let offset=0;;offset+=100){
      const page=await report({...base,offset});
      if(page.scope!==first.scope)throw Error('Tài khoản đã thay đổi.');
      visit(page.rows);
      if(offset+page.rows.length>=page.matched||page.rows.length<100)break;
    }
  }
  bind('cleanJournal',async scope=>{
    const first=lastJournalPage,query=lastJournalQuery;
    if(!first||scope!==first.scope||!first.matched)return false;
    const answer=await dialog.showMessageBox(window,{type:'warning',message:'Dọn nhật ký trong khoảng đã chọn?',
      detail:'Các yêu cầu khớp bộ lọc trên tất cả các trang sẽ được xóa khỏi nhật ký của app trên máy này. Lịch sử Codex và số dư token vẫn được giữ.',
      buttons:['Huỷ','Dọn nhật ký'],defaultId:0,cancelId:0,noLink:true});
    if(answer.response!==1)return false;
    const rows=[];
    await walkJournal(query,first,batch=>{for(const {id,at,result} of batch)rows.push({id,at,result});});
    journalMasks.remove(scope,rows);
    return true;
  },1);
  bind('copyRequest',id=>{
    if(!lastJournalPage?.rows.some(row=>row.id===id))throw Error('Chọn lại yêu cầu.');
    clipboard.writeText(id);
  },1);
  bind('journalResponse',async input=>{
    const row=lastJournalPage?.scope===input?.scope && lastJournalPage.rows.find(item=>item.id===input.id);
    if(!row?.hasPreview || row.source!=='portal')return null;
    const session=await proxy.journalSession();
    if(!session||session.scope!==input.scope)throw Error('Tài khoản đã thay đổi.');
    const response=await session.response(row.id,row.portalSource);
    return response.status==='available'?require('./request-detail.cjs').redact(response.content):null;
  },1);
  bind('exportPageRow',async input=>{
    const row=lastJournalPage?.scope===input?.scope && lastJournalPage.rows.find(r=>r.id===input.id);
    if(!row)throw Error('Chọn lại yêu cầu.');
    const out=await dialog.showSaveDialog(window,{defaultPath:'Chi_tiet_yeu_cau.json',filters:[{name:'JSON',extensions:['json']}]});
    if(out.canceled)return false;
    await fs.writeFile(out.filePath,JSON.stringify(row,null,2),{mode:0o600});return true;
  },1);
  bind('dismissLogs',async input=>{
    if(!Array.isArray(input?.ids)||!input.ids.length||input.ids.length>100||input.scope!==lastJournalPage?.scope)throw Error('Chọn lại các dòng trên trang.');
    const ids=new Set(input.ids),rows=lastJournalPage.rows.filter(row=>ids.has(row.id));
    if(rows.length!==ids.size)throw Error('Trang nhật ký đã thay đổi. Vui lòng chọn lại.');
    const answer=await dialog.showMessageBox(window,{type:'warning',message:'Xóa '+rows.length+' yêu cầu khỏi nhật ký của app trên máy này?',detail:'Lịch sử hội thoại Codex và số dư token vẫn được giữ.',buttons:['Huỷ','Xóa'],defaultId:0,cancelId:0,noLink:true});
    if(answer.response!==1)return false;
    journalMasks.remove(input.scope,rows);
    return true;
  },1);
  registerRequestDetails({bind,localLogs,dialog,getWindow:()=>window});
  bind('login',()=>wallet.login());
  bind('loginCode',()=>wallet.loginCode);
  bind('copyDevice',()=>{const code=snapshot?.proxy?.deviceCode||(snapshot?.wallet?.loginReady?snapshot?.wallet?.deviceCode:null);if(code)clipboard.writeText(code);return Boolean(code);});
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
    const activeCode=snapshot?.proxy?.deviceCode||(snapshot?.wallet?.loginReady?snapshot?.wallet?.deviceCode:null);
    const url=new URL('/',origin);if(activeCode)url.searchParams.set('device',activeCode);url.hash='mua-ngay';
    return shell.openExternal(url.href);
  });
  bind('updates',async()=>{const status=await updates.check();notifyUpdate();return status;});
  bind('exportLog',async()=>{
    const out=await dialog.showSaveDialog(window,{defaultPath:'Nhat_ky_Codex_local.json',filters:[{name:'JSON',extensions:['json']}]});
    if(out.canceled)return false;
    if(!lastJournalQuery||!lastJournalPage)throw Error('Chưa có dữ liệu nhật ký.');
    const first=lastJournalPage,requests=[];
    await walkJournal(lastJournalQuery,first,batch=>requests.push(...batch));
    await fs.writeFile(out.filePath,JSON.stringify({from:first.from,to:first.to,requests},null,2),{mode:0o600});return true;
  });
  openWindow();
  window.webContents.once('did-finish-load',async()=>{
    if(process.platform==='win32'&&window&&!window.isDestroyed()){window.show?.();window.focus?.();}
    if(process.argv.includes('--uninstall'))return;
    const file=join(app.getPath('userData'),'update-reconnect.json');let resume;
    try{resume=JSON.parse(await fs.readFile(file,'utf8'));}catch{}
    if(resume?.autoConnect===true){
      await proxy.connect({automatic:false}).catch(()=>{});
      if(compare(app.getVersion(),resume.version)>=0)await fs.unlink(file).catch(()=>{});
    }else{
      await proxy.connect({automatic:true}).catch(()=>{});
    }
    await checkForUpdates();
    if(typeof setInterval==='function'){updatePoll=setInterval(()=>{if(!uninstalling)void checkForUpdates();},15*60*1000);updatePoll.unref?.();}
    stopUpdateEvents=subscribeUpdates({origin,onRevision:async()=>{if(!uninstalling)await checkForUpdates();}});
  });
  app.on('second-instance',(_event,args)=>{
    if(args.includes('--uninstall'))void requestUninstall({cli:true});
    else if(window && !window.isDestroyed()){if(window.isMinimized?.())window.restore();window.show();window.focus();}
  });
  if(process.argv.includes('--uninstall'))window.webContents.once('did-finish-load',async()=>{
   const res=await requestUninstall({cli:true});
   if(res?.cancelled){quitAllowed=true;app.quit();}
  });
  app.on('activate',()=>{if(!BrowserWindow.getAllWindows().length)openWindow();});
});
app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit();});
