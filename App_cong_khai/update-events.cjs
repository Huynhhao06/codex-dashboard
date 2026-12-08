'use strict';
// SSE only signals a re-check. Executable artifacts still require the pinned release signature.
function subscribeUpdates({origin,onRevision,fetcher=fetch,retryMs=5000}){
 let stopped=false,controller,timer;
 async function connect(){
  if(stopped)return;controller=new AbortController();
  try{
   const response=await fetcher(origin+'/api/v2/updates/events',{headers:{Accept:'text/event-stream'},redirect:'error',cache:'no-store',signal:controller.signal});
   if(!response.ok||!response.headers.get('content-type')?.startsWith('text/event-stream')||!response.body)throw Error('No update stream');
   let pending='';const decoder=new TextDecoder();
   for await(const chunk of response.body){
    pending+=decoder.decode(chunk,{stream:true});if(pending.length>8192)throw Error('Oversized update event');
    let end;while((end=pending.indexOf('\n\n'))>=0){const event=pending.slice(0,end);pending=pending.slice(end+2);if(/^event: revision$/m.test(event))await onRevision();}
   }
  }catch{}finally{if(!stopped){timer=setTimeout(connect,retryMs);timer.unref?.();}}
 }
 void connect();return ()=>{stopped=true;clearTimeout(timer);controller?.abort();};
}
module.exports={subscribeUpdates};
