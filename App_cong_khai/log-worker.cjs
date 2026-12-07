'use strict';
const {parentPort}=require('node:worker_threads');
const {LocalLogs}=require('./local-logs.cjs');
const reader=new LocalLogs();
parentPort.on('message',async({id,query,exportAll})=>{
 try{await reader.scan();parentPort.postMessage({id,result:exportAll?reader.rows:reader.query(query)});}
 catch{parentPort.postMessage({id,error:'Không đọc được thư mục nhật ký Codex trên máy.'});}
});
