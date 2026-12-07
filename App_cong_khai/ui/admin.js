'use strict';
(()=>{
 let page=0,selected=null,revision=0,acting=false;
 const pendingCredits=new Map();
 const tab=$('tabs').querySelector('[href="#users"]'),dialog=$('account-dialog');
 const authorized=()=>!tab.hidden,visible=()=>authorized()&&location.hash==='#users';
 const status=value=>({active:'Được phép sử dụng',banned:'Đã khóa'}[value]||'Chưa xác định');
 const seen=value=>value&&Number.isFinite(Date.parse(value))?date(value):'Chưa ghi nhận';
 const message=node('p','','notice-inline');message.id='admin-action-status';message.setAttribute('role','status');message.setAttribute('aria-live','polite');dialog.append(message);
 const refresh=node('button','Làm mới');refresh.type='button';refresh.dataset.action='neutral';refresh.onclick=()=>list();$('admin-search').append(refresh);
 function actionState(){
  for(const id of ['add-tokens','ban-user']){
   const disabled=acting||!selected||!authorized()||(id==='ban-user'&&selected.status==='banned');
   $(id).querySelector('button').disabled=disabled;
  }
  dialog.setAttribute('aria-busy',String(acting));
 }
 function show(row){
  if(acting)return;
  selected=row;$('add-tokens').reset();$('ban-user').reset();message.textContent='';
  $('admin-id').textContent=row.id;
  const facts=[['Mã tài khoản',row.id],['Trạng thái',status(row.status)],['Token còn lại',tokenText(row.balanceTokens)],['Thiết bị đã liên kết',Number.isSafeInteger(row.deviceCount)?String(row.deviceCount):'—'],['Lần kết nối cuối',seen(row.lastSeenAt)],['Đang chạy proxy','Chưa có dữ liệu phiên trực tiếp']];
  $('admin-facts').replaceChildren(...facts.map(([k,v])=>{const item=node('div','');item.append(node('dt',k),node('dd',v));return item;}));
  actionState();if(!dialog.open)dialog.showModal();
 }
 async function list(){
  const epoch=++revision;if(!visible())return;
  const current=()=>epoch===revision&&visible();
  $('admin-rows').replaceChildren(node('p','Đang tải danh sách tài khoản…'));
  $('admin-rows').setAttribute('aria-busy','true');$('admin-page').textContent='Đang tải…';
  $('admin-prev').disabled=$('admin-next').disabled=true;
  try{
   const data=await window.desktop.admin('accounts',{page,q:$('admin-query').value.trim()});
   if(!current())return;
   if(!Array.isArray(data.rows))throw Error('Invalid account list');
   const table=node('table',''),head=table.createTHead().insertRow();table.setAttribute('aria-label','Danh sách tài khoản');
   for(const [text,cls] of [['Tài khoản',''],['Thiết bị','num'],['Token còn lại','num'],['Trạng thái',''],['Kết nối gần nhất',''],['Thao tác','']]){const th=node('th',text,cls);th.scope='col';head.append(th);}
   const body=table.createTBody();
   for(const row of data.rows){
    const line=body.insertRow(),button=node('button','Chi tiết');button.type='button';button.dataset.action='neutral';button.setAttribute('aria-label','Chi tiết tài khoản '+row.id);
    const balance=node('td',compactTokens(row.balanceTokens),'num');
    if(Number.isSafeInteger(row.balanceTokens)&&row.balanceTokens>=1000)balance.append(node('small',tokenText(row.balanceTokens),'token-exact'));
    balance.title=tokenText(row.balanceTokens)+' token';
    line.append(node('td',row.id),node('td',Number.isSafeInteger(row.deviceCount)?String(row.deviceCount):'—','num'),balance,node('td',status(row.status)),node('td',seen(row.lastSeenAt)));
    line.insertCell().append(button);button.onclick=()=>show(row);
   }
   $('admin-rows').replaceChildren(data.rows.length?table:node('p','Chưa có tài khoản phù hợp.'));
   $('admin-page').textContent='Trang '+(page+1)+(Number.isSafeInteger(data.total)?' · '+data.total.toLocaleString('vi-VN')+' tài khoản':'');
   $('admin-prev').disabled=page===0;$('admin-next').disabled=Number.isSafeInteger(data.total)?(page+1)*25>=data.total:data.rows.length<25;
  }catch{
   if(!current())return;
   const retry=node('button','Thử lại');retry.type='button';retry.dataset.action='neutral';retry.onclick=()=>list();
   $('admin-rows').replaceChildren(node('p','Chưa tải được danh sách. Kiểm tra kết nối và quyền nhà phát triển.'),retry);$('admin-page').textContent='Chưa có dữ liệu';
   $('admin-prev').disabled=page===0;
  }finally{if(current())$('admin-rows').removeAttribute('aria-busy');}
 }
 $('admin-search').onsubmit=e=>{e.preventDefault();page=0;list();};
 $('admin-prev').onclick=()=>{if(page>0){page--;list();}};$('admin-next').onclick=()=>{page++;list();};
 for(const [id,action] of [['add-tokens','credit'],['ban-user','ban']]){
  $(id).onsubmit=async e=>{
   e.preventDefault();if(!selected||!authorized()||acting)return;
   const target=selected,amount=$('credit-amount').valueAsNumber,reason=$('ban-reason').value.trim();
   if(action==='credit'&&(!Number.isSafeInteger(amount)||amount<1)){message.textContent='Nhập số token nguyên dương trong giới hạn an toàn.';return;}
   if(action==='ban'&&(target.status==='banned'||reason.length<6||reason.length>256)){message.textContent='Nhập lý do khóa từ 6 đến 256 ký tự.';return;}
   const creditKey=target.id+':'+amount;
   if(action==='credit'&&!pendingCredits.has(creditKey))pendingCredits.set(creditKey,crypto.randomUUID());
   acting=true;message.textContent='Đang chờ xác nhận và xử lý…';actionState();
   try{
    const result=await window.desktop.admin(action,{accountId:target.id,tokens:amount,requestId:pendingCredits.get(creditKey)||'',reason});
    if(selected!==target||!authorized())return;
    if(result.cancelled){message.textContent='Đã hủy thao tác.';return;}
    if(action==='credit')pendingCredits.delete(creditKey);
    message.textContent='';$('notice').textContent=action==='credit'?'Đã cộng token cho tài khoản.':'Đã khóa tài khoản.';
    dialog.close();selected=null;await list();
   }catch{if(selected===target&&authorized())message.textContent='Chưa xác nhận được kết quả. Có thể thử lại cùng thao tác; yêu cầu cộng token được chống ghi trùng.';}
   finally{acting=false;actionState();}
  };
 }
 window.addEventListener('hashchange',list);
 window.addEventListener('wallet-signout',()=>{revision++;selected=null;dialog.close();message.textContent='';$('admin-rows').replaceChildren();$('admin-rows').removeAttribute('aria-busy');actionState();});
 new MutationObserver(list).observe(tab,{attributes:true,attributeFilter:['hidden']});
 void list();
})();
