'use strict';
const $=id=>document.getElementById(id);
const statusText={pending:'Đang chờ thanh toán',paid:'Đã thanh toán',expired:'Đơn đã hết hạn',cancelled:'Đã hủy đơn'};
const statusTone={pending:'info',paid:'success',expired:'warning',cancelled:'warning'};
function setNotice(id,text,tone='info'){
 const el=$(id);el.textContent=text||'';
 if(text)el.dataset.notice=tone;else delete el.dataset.notice;
}
const recipient=new URL(location.href).searchParams.get('device');
if(/^TB-[0-9A-F]{24}$/.test(recipient||''))$('recipient').value=recipient;
let purchase=null,timer=null,busy=false,available=false,signature='',requestId='';
const money=v=>v.toLocaleString('vi-VN')+' ₫';
async function api(url,body){
 const r=await fetch('/api/v2/'+url,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined,credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error('Máy chủ chưa xử lý được yêu cầu (HTTP '+r.status+').');
 return r.json();
}
function cost(){const n=$('blocks').valueAsNumber;$('cost').textContent=Number.isInteger(n)&&n>=1&&n<=100?money(n*10000):'—';}
function draw(p){
 purchase=p;sessionStorage.setItem('wallet-order',p.id);
 const exactTokens=(Number(p.blocks)||0)*1000000000;
 const facts=[['Mã đơn',p.id],['Thiết bị',p.deviceCode],['Số lượng',`${p.blocks}b (${exactTokens.toLocaleString('vi-VN')} token)`],['Thành tiền',money(p.amount)],['Ngân hàng',p.bank],['Số tài khoản',p.accountNumber],['Chủ tài khoản',p.accountName],['Nội dung',p.transferNote]];
 $('lines').replaceChildren(...facts.filter(([,v])=>v!=null).flatMap(([k,v])=>['dt','dd'].map((tag,i)=>{const el=document.createElement(tag);el.textContent=i?v:k;return el;})));
 setNotice('bill-status',statusText[p.status]||'Chưa xác nhận',statusTone[p.status]||'info');
 let image=null;try{const u=new URL(p.qrUrl);if(u.protocol==='https:' && u.hostname==='img.vietqr.io')image=u.href;}catch{}
 $('qr').hidden=!(image && p.status==='pending');if(!$('qr').hidden)$('qr').src=image;else $('qr').removeAttribute('src');
 $('cancel-order').hidden=p.status!=='pending';
 if(!$('bill').open)$('bill').showModal();
 if(p.status!=='pending'){clearInterval(timer);timer=null;requestId='';}
 clock();
}
function clock(){
 const seconds=Math.max(0,Math.ceil((Date.parse(purchase?.expiresAt)-Date.now())/1000));
 $('timer').textContent=purchase?.status==='pending'?'Còn '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):'';
}
async function refresh(){if(busy || !purchase || !$('bill').open)return;busy=true;try{const id=purchase.id;const data=await api('orders/'+encodeURIComponent(id)+'/verify-payment',{});if(purchase?.id===id && $('bill').open)draw(data.order);}catch(e){setNotice('bill-status',e.message,'error');}finally{busy=false;}}
function poll(){clearInterval(timer);if(purchase?.status==='pending')timer=setInterval(refresh,5000);}
$('recipient').oninput=e=>e.target.value=e.target.value.toUpperCase();$('blocks').oninput=cost;
$('order-form').onsubmit=async e=>{
 e.preventDefault();if(busy || !available)return;
 const deviceCode=$('recipient').value,blocks=$('blocks').valueAsNumber,sig=deviceCode+'/'+blocks;
 if(sig!==signature || !requestId){signature=sig;requestId=crypto.randomUUID();}
 busy=true;$('create-order').disabled=true;setNotice('store-status','Đang tạo hóa đơn…','info');
 try{setNotice('store-status','');draw(await api('orders',{deviceCode,blocks,requestId}));poll();}catch(err){setNotice('store-status',err.message,'error');}finally{busy=false;$('create-order').disabled=!available;}
};
$('cancel-order').onclick=async()=>{if(busy || !purchase)return;busy=true;$('cancel-order').disabled=true;try{draw(await api('orders/'+encodeURIComponent(purchase.id)+'/cancel',{}));}catch(e){setNotice('bill-status',e.message,'error');}finally{busy=false;$('cancel-order').disabled=false;}};
$('close-bill').onclick=()=>$('bill').close();$('bill').onclose=()=>{clearInterval(timer);if(purchase?.status!=='pending')sessionStorage.removeItem('wallet-order');};
setInterval(()=>{
 clock();
 if(purchase?.status==='pending' && Date.parse(purchase.expiresAt)<=Date.now() && $('bill').open){
  clearInterval(timer);timer=null;purchase=null;requestId='';$('bill').close();sessionStorage.removeItem('wallet-order');
  setNotice('store-status','Đơn đã hết 5 phút. Tạo đơn mới để tiếp tục.','warning');
 }
},1000);
setNotice('store-status','Đang kiểm tra trạng thái cổng thanh toán…','info');
(async()=>{try{
 const config=await api('store');available=config.paymentReady===true && config.pricePerB===10000 && config.currency==='VND';
 $('create-order').disabled=!available;setNotice('store-status',available?'':'Thanh toán chưa mở trên môi trường này.',available?'info':'warning');
 const id=sessionStorage.getItem('wallet-order');if(id){draw(await api('orders/'+encodeURIComponent(id)));poll();}
}catch(e){setNotice('store-status',e.message,'error');}})();
