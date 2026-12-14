'use strict';
// SSE only signals a re-check. Executable artifacts still require the pinned release signature.
function subscribeUpdates({origin,onRevision,fetcher=fetch,retryMs=5000,idleMs=45000}){
 let stopped=false,controller,retry;
 async function connect(){
  if(stopped)return;
  controller=new AbortController();
  const {signal}=controller;
  let idle;
  function resetIdle(){
   clearTimeout(idle);
   idle=setTimeout(()=>controller.abort(),idleMs);
   idle.unref?.();
  }
  try{
   resetIdle();
   const response=await fetcher(origin+'/api/v2/updates/events',{headers:{Accept:'text/event-stream'},redirect:'error',cache:'no-store',signal});
   if(!response.ok||!response.headers.get('content-type')?.startsWith('text/event-stream')||!response.body)throw Error('No update stream');
   let pending='';const decoder=new TextDecoder();
   for await(const chunk of response.body){
    if(signal.aborted)break;
    clearTimeout(idle);
    pending=(pending+decoder.decode(chunk,{stream:true})).replace(/\r\n/g,'\n');
    let end;
    while((end=pending.indexOf('\n\n'))>=0){
     if(end>8192)throw Error('Oversized update event');
     const event=pending.slice(0,end);pending=pending.slice(end+2);
     if(signal.aborted)return;
     if(/^event: ?revision$/m.test(event))await onRevision();
    }
    if(pending.length>8192)throw Error('Oversized update event');
    resetIdle();
   }
  }catch{}finally{
   clearTimeout(idle);
   controller.abort();
   if(!stopped){retry=setTimeout(connect,retryMs);retry.unref?.();}
  }
 }
 void connect();return ()=>{stopped=true;clearTimeout(retry);controller?.abort();};
}
module.exports={subscribeUpdates};
