const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('desktop',Object.freeze({
  cleanJournal:scope=>ipcRenderer.invoke('cleanJournal',scope),
  copyRequest:id=>ipcRenderer.invoke('copyRequest',id),
  dismissLogs:input=>ipcRenderer.invoke('dismissLogs',input),
  localLogs:query=>ipcRenderer.invoke('localLogs',query),
  requestDetail:query=>ipcRenderer.invoke('requestDetail',query),
  exportRequest:id=>ipcRenderer.invoke('exportRequest',id),
  inspect:()=>ipcRenderer.invoke('inspect'),
  support:target=>ipcRenderer.invoke('support',target),
  exportLog:()=>ipcRenderer.invoke('exportLog')
}));
