'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {execFile}=require('node:child_process'),{promisify}=require('node:util');const exec=promisify(execFile);
test('native bookmark follows relocation, restores trashed app before confirmation, never overwrites replacement',{skip:process.platform!=='darwin'},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'trash-watch-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));const helper=path.join(root,'watcher');
 await exec('/usr/bin/clang',['-fobjc-arc','-fblocks','-framework','Foundation','-framework','AppKit',path.join(__dirname,'../native/trash-monitor.m'),'-o',helper]);
 async function make(app){await fs.mkdir(path.join(app,'Contents'),{recursive:true});await fs.writeFile(path.join(app,'Contents','Info.plist'),'<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>site.huynhhao.codex.dashboard</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>');}
 const app=path.join(root,'Quản lí token.app'),state=path.join(root,'bookmark.json');await make(app);await exec(helper,['register',state,app]);
 const moved=path.join(root,'Relocated.app');await fs.rename(app,moved);await exec(helper,['check',state]);assert.equal(JSON.parse(await fs.readFile(state,'utf8')).original,await fs.realpath(moved));
 await fs.mkdir(path.join(root,'.Trash'));const trashed=path.join(root,'.Trash','Relocated.app');await fs.rename(moved,trashed);
 assert.equal(JSON.parse((await exec(helper,['inspect',state])).stdout).trashed,true);await exec(helper,['recover',state]);await fs.access(moved);await assert.rejects(fs.access(trashed));
 await fs.rename(moved,trashed);await make(moved);await fs.writeFile(path.join(moved,'replacement'),'keep');await exec(helper,['recover',state]);assert.equal(await fs.readFile(path.join(moved,'replacement'),'utf8'),'keep');await fs.access(trashed);
});
