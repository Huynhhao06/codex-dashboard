'use strict';
const {parentPort}=require('node:worker_threads');
const {LocalLogs}=require('./local-logs.cjs');
const reader=new LocalLogs();
parentPort.on('message',async({id,query,exportAll,detail})=>{
 try{await reader.scan();parentPort.postMessage({id,result:detail?await reader.detail(query):exportAll?reader.rows:reader.query(query)});}
 catch(error){const message=detail&&/^(?:Mã yêu cầu|Yêu cầu không|Không tìm thấy nội dung|Đường dẫn nhật ký|Nhật ký đã thay đổi|Khoảng nhật ký vượt|Vị trí nội dung)/.test(error.message)?error.message:'Không đọc được thư mục nhật ký Codex trên máy.';parentPort.postMessage({id,error:message});}
});
