const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('desktop',Object.freeze({
  cleanJournal:scope=>ipcRenderer.invoke('cleanJournal',scope),
  copyRequest:id=>ipcRenderer.invoke('copyRequest',id),
  journalResponse:input=>ipcRenderer.invoke('journalResponse',input),
  exportPageRow:input=>ipcRenderer.invoke('exportPageRow',input),
  dismissLogs:input=>ipcRenderer.invoke('dismissLogs',input),
  localLogs:query=>ipcRenderer.invoke('localLogs',query),
  requestDetail:query=>ipcRenderer.invoke('requestDetail',query),
  exportRequest:id=>ipcRenderer.invoke('exportRequest',id),
  inspect:()=>ipcRenderer.invoke('inspect'), checkout:()=>ipcRenderer.invoke('checkout'),
  connectProxy:()=>ipcRenderer.invoke('connectProxy'),
  disconnectProxy:()=>ipcRenderer.invoke('disconnectProxy'),
  activateProxyKey:key=>ipcRenderer.invoke('activateProxyKey',key),
  openWebDashboard:()=>ipcRenderer.invoke('openWebDashboard'),
  admin:(action,payload)=>ipcRenderer.invoke('admin',action,payload),
  login:()=>ipcRenderer.invoke('login'), loginCode:()=>ipcRenderer.invoke('loginCode'), copyDevice:()=>ipcRenderer.invoke('copyDevice'),
  support:target=>ipcRenderer.invoke('support',target),
  quitForUpdate:()=>ipcRenderer.invoke('quitForUpdate'),
  onUpdateState:callback=>{ipcRenderer.on('update-state',(_event,state)=>callback(state));},
  onUninstallError:callback=>ipcRenderer.on('uninstall-error',(_event,message)=>callback(message)),
  uninstall:()=>ipcRenderer.invoke('uninstall'),
  installUpdate:()=>ipcRenderer.invoke('installUpdate'), updates:()=>ipcRenderer.invoke('updates'), exportLog:()=>ipcRenderer.invoke('exportLog')
}));
