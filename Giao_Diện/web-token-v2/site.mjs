import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import {fileURLToPath,pathToFileURL} from 'node:url';

// Public static catalog & checkout UI server.
// Proxies /api/v2/* to a configured WALLET_API_ORIGIN (or injected apiHandler in tests), failing closed when unconfigured.
const assets=new Map();
function add(url,path,type){assets.set(url,{file:new URL(path,import.meta.url),type});}
add('/','catalog.html','text/html');
add('/mua-token','index.html','text/html');
for(const name of ['catalog.js','checkout.js','checkout.css']){
 add('/'+name,name,name.endsWith('.js')?'text/javascript':'text/css');
}
for(const [url,name,type] of [
 ['/assets/style.css','style.css','text/css'],
 ['/assets/dashboard-style.css','dashboard-style.css','text/css'],
 ['/assets/classic-theme.css','classic-theme.css','text/css'],
 ['/assets/classic-portal.css','classic-portal.css','text/css'],
 ['/assets/Manrope-Vietnamese.ttf','Manrope-Vietnamese.ttf','font/ttf'],
 ['/assets/DM-Sans.ttf','DM-Sans.ttf','font/ttf'],
 ['/portal-viet.ttf','Manrope-Vietnamese.ttf','font/ttf'],
 ['/portal-font.ttf','DM-Sans.ttf','font/ttf'],
]){
 add(url,'../'+name,type);
}
for(const [platform,filename] of [
 ['mac','Codex-Dashboard-mac-arm64.zip'],
 ['windows','Codex-Dashboard-windows-x64.zip'],
]){
 add('/tai/'+platform,'../../App_cong_khai/dist/'+filename,'application/zip');
}

function proxyApiToOrigin(req,res,apiOrigin){
 let target;
 try{
  target=new URL(req.url||'/',apiOrigin);
 }catch{
  res.writeHead(502,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
  res.end(JSON.stringify({error:'invalid_api_origin',message:'Địa chỉ máy chủ ví không hợp lệ.'}));
  return;
 }
 const mod=target.protocol==='https:'?https:http;
 const fwdHeaders={host:target.host};
 for(const [k,v] of Object.entries(req.headers)){
  if(v===undefined)continue;
  const kl=k.toLowerCase();
  if(['host','connection','keep-alive','transfer-encoding','upgrade'].includes(kl))continue;
  fwdHeaders[k]=v;
 }
 const upReq=mod.request(target,{method:req.method,headers:fwdHeaders,timeout:15000},(upRes)=>{
  const outHeaders={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
  for(const [k,v] of Object.entries(upRes.headers)){
   if(v===undefined)continue;
   const kl=k.toLowerCase();
   if(['connection','keep-alive','transfer-encoding'].includes(kl))continue;
   outHeaders[k]=v;
  }
  res.writeHead(upRes.statusCode||502,outHeaders);
  upRes.pipe(res);
 });
 upReq.on('timeout',()=>upReq.destroy(new Error('upstream_timeout')));
 upReq.on('error',()=>{
  if(!res.headersSent){
   res.writeHead(503,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
   res.end(JSON.stringify({error:'wallet_api_unreachable',message:'Máy chủ ví tạm thời chưa phản hồi.'}));
  }else{
   res.destroy();
  }
 });
 req.pipe(upReq);
}

export function createSite(options={}){
 const apiHandler=typeof options.apiHandler==='function'?options.apiHandler:null;
 const apiOrigin=typeof options.apiOrigin==='string' && options.apiOrigin.trim()
  ? options.apiOrigin.trim()
  : (process.env.WALLET_API_ORIGIN||'').trim()||null;

 const server=http.createServer(async(req,res)=>{
  const rawUrl=req.url||'/';
  const path=rawUrl.split('?')[0];
  if(path.startsWith('/api/v2/') || path==='/healthz'){
   if(apiHandler)return apiHandler(req,res);
   if(apiOrigin)return proxyApiToOrigin(req,res,apiOrigin);
   res.writeHead(503,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
   res.end(JSON.stringify({error:'wallet_api_unconfigured',message:'Chưa cấu hình máy chủ ví (WALLET_API_ORIGIN).'}));
   return;
  }
  if(path.toLowerCase()==='/dashboard'){
   res.writeHead(302,{location:'/'});
   res.end();
   return;
  }
  const asset=assets.get(path);
  if(!asset || !['GET','HEAD'].includes(req.method)){
   res.writeHead(404,{'Cache-Control':'no-store'});
   res.end();
   return;
  }
  try{
   const info=await stat(asset.file);
   res.writeHead(200,{
    'Content-Type':asset.type+(asset.type.startsWith('text/')?'; charset=utf-8':''),
    'Content-Length':info.size,
    'X-Content-Type-Options':'nosniff',
    'Referrer-Policy':'no-referrer',
    'Cache-Control':'no-store',
    'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https://img.vietqr.io; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    ...(asset.type==='application/zip'?{'Content-Disposition':'attachment; filename="'+fileURLToPath(asset.file).split('/').at(-1)+'"'}:{}),
   });
   if(req.method==='HEAD')return res.end();
   const stream=createReadStream(asset.file);
   res.once('close',()=>stream.destroy());
   stream.on('error',()=>res.destroy()).pipe(res);
  }catch{
   if(!res.headersSent)res.writeHead(404,{'Cache-Control':'no-store'});
   res.end();
  }
 });

 return {
  server,
  async start({port=Number(options.port??process.env.PORT??0),host=options.host||'127.0.0.1'}={}){
   await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(port,host,resolve);
   });
   const addr=server.address();
   const actualPort=typeof addr==='object' && addr?addr.port:port;
   const formattedHost=host.includes(':')?`[${host}]`:host;
   return {port:actualPort,host,baseUrl:`http://${formattedHost}:${actualPort}`};
  },
  async stop(){
   if(!server.listening)return;
   await new Promise((resolve)=>server.close(()=>resolve()));
  },
 };
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
 const site=createSite();
 const {baseUrl}=await site.start({host:'127.0.0.1',port:Number(process.env.PORT||18787)});
 console.log(baseUrl);
 for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>site.stop());
}
