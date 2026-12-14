'use strict';
// Invoked by main only. The caller's bind verifies the trusted main frame.
const fs=require('node:fs/promises');
const {randomBytes}=require('node:crypto');
function registerRequestDetails({bind,localLogs,dialog,getWindow}){
 const valid=id=>{if(typeof id!=='string'||!id||id.length>1024)throw Error('Mã yêu cầu không hợp lệ.');return id;};
 bind('requestDetail',query=>{
  if(!query||typeof query!=='object'||Array.isArray(query))throw Error('Yêu cầu không hợp lệ.');
  return localLogs({id:valid(query.id),view:['data','response','json'].includes(query.view)?query.view:'json',offset:Number.isSafeInteger(query.offset)&&query.offset>=0?query.offset:0},false,true);
 },1);
 bind('exportRequest',async id=>{
  valid(id);const out=await dialog.showSaveDialog(getWindow(),{defaultPath:'Chi_tiet_yeu_cau_Codex.json',filters:[{name:'JSON',extensions:['json']}]});
  if(out.canceled)return false;
  const temporary=out.filePath+'.'+randomBytes(8).toString('hex')+'.tmp';
  const handle=await fs.open(temporary,'wx',0o600);
  try{
   let offset=0;do{const page=await localLogs({id,view:'json',offset},false,true);await handle.writeFile(page.text);offset=page.nextOffset;}while(offset!==null);
   await handle.sync();await handle.close();await fs.rename(temporary,out.filePath);return true;
  }catch(error){await handle.close().catch(()=>{});await fs.unlink(temporary).catch(()=>{});throw error;}
 },1);
}
module.exports={registerRequestDetails};
