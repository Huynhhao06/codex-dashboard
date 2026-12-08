'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {execFile}=require('node:child_process'),{promisify}=require('node:util');
const LABEL='site.huynhhao.codex.trash-monitor';
const xml=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
async function registerTrashMonitor({resourcesPath,userData,packaged,platform=process.platform,home=os.homedir(),exec=promisify(execFile)}){
 if(!packaged||platform!=='darwin')return;
 const app=path.resolve(resourcesPath,'../..');if(app.includes('/AppTranslocation/')||app.includes('/.Trash/'))return;
 const dir=path.join(userData,'maintenance');await fs.mkdir(dir,{recursive:true,mode:0o700});
 if((await fs.lstat(dir)).isSymbolicLink())throw Error('Thư mục theo dõi gỡ app không hợp lệ.');
 const helper=path.join(dir,'trash-monitor'),state=path.join(dir,'app-bookmark.json');
 const temp=helper+'.next';await fs.copyFile(path.join(resourcesPath,'trash-monitor'),temp);await fs.chmod(temp,0o700);await fs.rename(temp,helper);
 await exec(helper,['register',state,app]);
 const agents=path.join(home,'Library','LaunchAgents');await fs.mkdir(agents,{recursive:true});const plist=path.join(agents,LABEL+'.plist');
 const content='<?xml version="1.0"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>Label</key><string>'+LABEL+'</string><key>ProgramArguments</key><array>'+[helper,'check',state].map(s=>'<string>'+xml(s)+'</string>').join('')+'</array><key>RunAtLoad</key><true/><key>StartInterval</key><integer>10</integer><key>WatchPaths</key><array><string>'+xml(path.join(home,'.Trash'))+'</string></array><key>ProcessType</key><string>Background</string></dict></plist>';
 try{if((await fs.lstat(plist)).isSymbolicLink())throw Error('LaunchAgent không hợp lệ.');}catch(e){if(e.code!=='ENOENT')throw e;}
 await exec('/bin/launchctl',['bootout','gui/'+process.getuid()+'/'+LABEL],{timeout:5000}).catch(()=>{});
 await fs.writeFile(plist,content,{mode:0o600});await exec('/bin/launchctl',['bootstrap','gui/'+process.getuid(),plist],{timeout:5000});
}
module.exports={registerTrashMonitor,LABEL};
