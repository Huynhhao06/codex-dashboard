'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {execFile}=require('node:child_process'),{promisify}=require('node:util');
const {randomUUID}=require('node:crypto'),{constants}=require('node:fs');
async function ownedDirectory(dir){
 await fs.mkdir(dir,{recursive:true,mode:0o700});
 const st=await fs.lstat(dir);
 if(!st.isDirectory()||st.isSymbolicLink())throw Error('Thư mục theo dõi gỡ app không hợp lệ.');
}
async function replace(file,create){
 const temp=file+'.'+randomUUID();
 try{
  await create(temp);
  await fs.rename(temp,file);
 }finally{await fs.unlink(temp).catch(()=>{});}
}
const LABEL='site.huynhhao.codex.trash-monitor';
const xml=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
async function registerTrashMonitor({resourcesPath,userData,packaged,platform=process.platform,home=os.homedir(),exec=promisify(execFile)}){
 if(!packaged||platform!=='darwin')return;
 const app=path.resolve(resourcesPath,'../..');if(app.includes('/AppTranslocation/')||app.includes('/.Trash/')||app.includes('/.Trashes/'))return;
 const dir=path.join(userData,'maintenance');await ownedDirectory(userData);await ownedDirectory(dir);
 const helper=path.join(dir,'trash-monitor'),state=path.join(dir,'app-bookmark.json');
 await replace(helper,async temp=>{
  await fs.copyFile(path.join(resourcesPath,'trash-monitor'),temp,constants.COPYFILE_EXCL);
  await fs.chmod(temp,0o700);
 });
 await exec(helper,['register',state,app],{timeout:5000});
 const agents=path.join(home,'Library','LaunchAgents');await ownedDirectory(agents);const plist=path.join(agents,LABEL+'.plist');
 const content='<?xml version="1.0"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>Label</key><string>'+LABEL+'</string><key>ProgramArguments</key><array>'+[helper,'check',state].map(s=>'<string>'+xml(s)+'</string>').join('')+'</array><key>RunAtLoad</key><true/><key>StartInterval</key><integer>10</integer><key>WatchPaths</key><array><string>'+xml(path.join(home,'.Trash'))+'</string></array><key>ProcessType</key><string>Background</string></dict></plist>';
 try{if((await fs.lstat(plist)).isSymbolicLink())throw Error('LaunchAgent không hợp lệ.');}catch(e){if(e.code!=='ENOENT')throw e;}
 await replace(plist,temp=>fs.writeFile(temp,content,{mode:0o600,flag:'wx'}));
 await exec('/bin/launchctl',['bootout','gui/'+process.getuid()+'/'+LABEL],{timeout:5000}).catch(()=>{});
 await exec('/bin/launchctl',['bootstrap','gui/'+process.getuid(),plist],{timeout:5000});
}
module.exports={registerTrashMonitor,LABEL};
