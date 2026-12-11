'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),{join}=require('node:path'),{tmpdir}=require('node:os');
const {registerRequestDetails}=require('../request-detail-ipc.cjs');
function setup(localLogs,showSaveDialog){const handlers={};registerRequestDetails({bind:(name,handler,count)=>{assert.equal(count,1);handlers[name]=handler;},localLogs,dialog:{showSaveDialog},getWindow:()=>null});return handlers;}
test('detail IPC forwards only validated fields and never a renderer path',async()=>{
 let sent;const h=setup((...args)=>{sent=args;return {};});await h.requestDetail({id:'r1',path:'/secret',view:'unknown',offset:-1});assert.deepEqual(sent,[{id:'r1',view:'json',offset:0},false,true]);assert.throws(()=>h.requestDetail({id:'x'.repeat(1025)}));
});
test('export is complete, private, and leaves existing destination intact on failure',async t=>{
 const dir=await fs.mkdtemp(join(tmpdir(),'request-export-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));const path=join(dir,'out.json');await fs.writeFile(path,'old');
 const h=setup(async q=>q.offset?{text:']',nextOffset:null}:{text:'[1',nextOffset:2},async()=>({filePath:path}));assert.equal(await h.exportRequest('r'),true);assert.equal(await fs.readFile(path,'utf8'),'[1]');assert.equal((await fs.stat(path)).mode&0o777,0o600);
 const bad=setup(async()=>{throw Error('gone');},async()=>({filePath:path}));await assert.rejects(bad.exportRequest('r'));assert.equal(await fs.readFile(path,'utf8'),'[1]');assert.deepEqual(await fs.readdir(dir),['out.json']);
});
test('cancel export performs no reads',async()=>{const h=setup(()=>{throw Error('unexpected');},async()=>({canceled:true}));assert.equal(await h.exportRequest('r'),false);});
