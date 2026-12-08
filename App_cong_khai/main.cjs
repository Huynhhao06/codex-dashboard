'use strict';
const {app,BrowserWindow,session,ipcMain,shell,dialog,clipboard}=require('electron');
const {join}=require('node:path');
const {productName}=require('./package.json');
app.setName(productName);
const {pathToFileURL}=require('node:url');
const fs=require('node:fs/promises');
const {readProfile}=require('./codex-profile.cjs');
const {registerRequestDetails}=require('./request-detail-ipc.cjs');
const page=join(__dirname,'ui','index.html'),pageURL=pathToFileURL(page).href;
const releaseNotes=require('./release-notes.json');
let window;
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
app.on('will-quit',()=>logWorker?.terminate());
function bind(name,handler,argCount=0){
  ipcMain.handle(name,(event,...args)=>{
    if(args.length!==argCount || event.sender!==window?.webContents || event.senderFrame!==event.sender.mainFrame || event.senderFrame.url.split('#')[0]!==pageURL)throw Error('Nguồn yêu cầu không hợp lệ.');
    return handler(...args);
  });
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
  session.defaultSession.setPermissionRequestHandler((_wc,_perm,done)=>done(false));
  bind('support',target=>{const urls={group:'https://zalo.me/g/zshjzh025',developer:'https://zalo.me/0862356353'};if(!Object.hasOwn(urls,target))throw Error('Liên kết không hợp lệ.');return shell.openExternal(urls[target]);},1);
  bind('inspect',async()=>({profile:await readProfile(),version:app.getVersion(),releaseNotes}));
  const {journalStore}=require('./journal-report.cjs');
  const journalMasks=journalStore(join(app.getPath('userData'),'journal-view.sqlite'));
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
    const dismissed=journalMasks.list('local',query.from,query.to).map(row=>row.id);
    const local=await localLogs({...query,dismissed});
    return {...local,scope:'local',from:query.from,to:query.to};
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
  bind('exportLog',async()=>{
    const out=await dialog.showSaveDialog(window,{defaultPath:'Nhat_ky_Codex_local.json',filters:[{name:'JSON',extensions:['json']}]});
    if(out.canceled)return false;
    if(!lastJournalQuery||!lastJournalPage)throw Error('Chưa có dữ liệu nhật ký.');
    const first=lastJournalPage,requests=[];
    await walkJournal(lastJournalQuery,first,batch=>requests.push(...batch));
    await fs.writeFile(out.filePath,JSON.stringify({from:first.from,to:first.to,requests},null,2),{mode:0o600});return true;
  });
  openWindow();
  app.on('activate',()=>{if(!BrowserWindow.getAllWindows().length)openWindow();});
});
app.on('window-all-closed',()=>{if(process.platform!=='darwin')app.quit();});

app.on('second-instance',()=>{if(window && !window.isDestroyed()){if(window.isMinimized())window.restore();window.focus();}});
