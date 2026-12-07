'use strict';
const {deviceSigner}=require('./device-signer.cjs');
const {setTimeout:delay}=require('node:timers/promises');

// The browser uses the service's own identity provider. The device code is a payment address.
function walletClient({origin,stateDir,storage,identity,openBrowser,fetcher=fetch}){
  let session,loginTask,prompt=null,inspection;
  const signer=deviceSigner({stateDir,storage});
  async function request(route,body,bearer){
    const response=await fetcher(new URL('/api/v2/'+route,origin),{
      method:body?'POST':'GET',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000),
      headers:{...(body?{'Content-Type':'application/json'}:{}),...(bearer?{Authorization:'Bearer '+bearer}:{})},
      ...(body?{body:JSON.stringify(body)}:{})
    });
    const data=await response.json();
    if(!response.ok)throw Object.assign(new Error('Dịch vụ ví chưa sẵn sàng.'),{code:data.error,status:response.status});
    return data;
  }
  async function proof(action,cred,account){
    return signer.proof(cred,action,await request('devices/challenge',{action}),account);
  }
  async function register(assertion){
    const auth=await request('auth/exchange',{provider:identity.provider,assertion});
    const cred=await signer.load(true);
    const registration={...await proof('register',cred,auth.account),publicKey:signer.publicKey(cred)};
    try{session=(await request('devices/register',registration,auth.accountToken)).session;}
    catch(e){
      if(e.code!=='device_key_already_registered')throw e;
      const existing=await request('devices/session',await proof('session',cred));
      if(existing.account.id!==auth.account.id)throw Error('Thiết bị thuộc một tài khoản khác.');
      session=existing;
    }
    await signer.registered(cred);
  }
  async function providerPost(url,params){
    if(new URL(url).protocol!=='https:')throw Error('Địa chỉ đăng nhập không hợp lệ.');
    const res=await fetcher(url,{method:'POST',body:new URLSearchParams(params),redirect:'error',signal:AbortSignal.timeout(10000)});
    return res.json();
  }
  async function authorize(){
    if(!identity)throw Error('Bản thử chưa cấu hình nhà cung cấp đăng nhập của ví.');
    const {clientId,deviceEndpoint,tokenEndpoint,verificationOrigin}=identity;
    const flow=await providerPost(deviceEndpoint,{client_id:clientId,scope:'openid'});
    const url=new URL(flow.verification_uri);
    if(url.protocol!=='https:' || url.origin!==verificationOrigin || !flow.device_code || typeof flow.user_code!=='string')throw Error('Không thể mở xác minh tài khoản.');
    prompt=flow.user_code;await openBrowser(url.href);
    let seconds=Math.max(5,Number(flow.interval)||5);
    const until=Date.now()+Math.min(900,Number(flow.expires_in)||0)*1000;
    while(Date.now()+seconds*1000<until){
      await delay(seconds*1000);
      const token=await providerPost(tokenEndpoint,{client_id:clientId,device_code:flow.device_code,grant_type:'urn:ietf:params:oauth:grant-type:device_code'});
      if(token.error==='authorization_pending')continue;
      if(token.error==='slow_down'){seconds+=5;continue;}
      if(!token.id_token)throw Error('Đăng nhập ví chưa được xác nhận.');
      await register(token.id_token);return;
    }
    throw Error('Yêu cầu đăng nhập đã hết hạn.');
  }
  async function inspectCore(){
    const base={loginReady:Boolean(identity),userCode:prompt};
    try{
      const cred=await signer.load(true);
      Object.assign(base,signer.describe(cred));
      if(cred.registered===false)return {...base,state:'unlinked'};
      if(!session || Date.parse(session.expiresAt)<=Date.now()+10000)session=await request('devices/session',await proof('session',cred));
      const data=await request('account/me',null,session.sessionToken);
      let admin=false;
      try{admin=Array.isArray((await request('admin/accounts?limit=1',null,session.sessionToken)).rows);}catch{}
      return {...base,admin,state:'connected',deviceCode:data.device.deviceCode,devices:data.devices,balance:data.account.balanceTokens??Math.round(data.account.balanceB*1e9)};
    }catch(e){
      if(e.status===401 || e.status===403)session=null;
      return {...base,state:e.code==='device_not_found'?'unlinked':e.status===403?'blocked':'unavailable'};
    }
  }
  async function inspect(){
    if(!inspection)inspection=inspectCore().finally(()=>{inspection=null;});
    let timer;
    try{return await Promise.race([inspection,new Promise(resolve=>{timer=setTimeout(()=>resolve({loginReady:Boolean(identity),state:'unavailable',admin:false}),3000);timer.unref?.();})]);}
    finally{clearTimeout(timer);}
  }
  async function adminRequest(action,payload){
    if(!session)throw Error('Hãy đăng nhập tài khoản quản trị.');
    if(action==='accounts'){
      if(typeof payload.q!=='string' || payload.q.length>100 || !Number.isSafeInteger(payload.page) || payload.page<0)throw Error('Bộ lọc không hợp lệ.');
      return request('admin/accounts?'+new URLSearchParams({q:payload.q,offset:payload.page*25,limit:25}),null,session.sessionToken);
    }
    if(!['ban','credit'].includes(action) || !/^acc[_-][A-Za-z0-9_-]{1,120}$/.test(payload.accountId))throw Error('Tài khoản không hợp lệ.');
    if(action==='credit'){
      if(!Number.isSafeInteger(payload.tokens) || payload.tokens<1 || !/^[a-f0-9-]{36}$/.test(payload.requestId))throw Error('Số token không hợp lệ.');
      return request('admin/credit',{accountId:payload.accountId,tokens:payload.tokens,requestId:payload.requestId},session.sessionToken);
    }
    if(typeof payload.reason!=='string' || payload.reason.trim().length<6 || payload.reason.length>256)throw Error('Cần lý do khóa tài khoản.');
    return request('admin/ban',{accountId:payload.accountId,reason:payload.reason},session.sessionToken);
  }
  return {inspect,register,adminRequest,login(){
    if(!loginTask)loginTask=authorize().finally(()=>{loginTask=null;prompt=null;});
    return loginTask;
  },get loginCode(){return prompt;}};
}
module.exports={walletClient};
