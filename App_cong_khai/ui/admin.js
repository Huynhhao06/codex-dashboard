'use strict';
(()=>{
 let page=0,selected=null,revision=0,creditId='',lastAmount=null;
 const authorized=()=>!$('tabs').querySelector('[href="#users"]').hidden;
 const dialog=$('account-dialog');
 async function list(){
  if(!authorized() || location.hash!=='#users')return;
  const epoch=++revision;
  $('admin-rows').replaceChildren(node('p','Đang tải danh sách tài khoản…'));
  try{
   const data=await window.desktop.admin('accounts',{page,q:$('admin-query').value.trim()});
   if(epoch!==revision || !authorized())return;
   const table=node('table',''),head=table.createTHead().insertRow();
   head.append(
    node('th','Tài khoản'),
    node('th','Thiết bị','num'),
    node('th','Token còn lại','num'),
    node('th','Trạng thái'),
    node('th','Thao tác'),
   );
   const body=table.createTBody();
   for(const row of data.rows){
    const line=body.insertRow(),button=node('button','Thao tác');
    button.type='button';
    const balanceCell=node('td',compactTokens(row.balanceTokens),'num');
    if(Number.isSafeInteger(row.balanceTokens) && row.balanceTokens>=1000){
     balanceCell.append(node('small',tokenText(row.balanceTokens),'token-exact'));
    }
    balanceCell.title=tokenText(row.balanceTokens)+' token';
    line.append(
     node('td',row.id),
     node('td',String(row.deviceCount ?? 0),'num'),
     balanceCell,
     node('td',row.status==='banned'?'Đã khóa':'Đang hoạt động'),
    );
    button.dataset.action='neutral';line.insertCell().append(button);
    button.onclick=()=>{
     selected=row;creditId='';lastAmount=null;$('add-tokens').reset();$('ban-user').reset();
     $('admin-id').textContent=row.id;
     const fields=[['Số dư chính xác',tokenText(row.balanceTokens)+' token'],['Rút gọn',compactTokens(row.balanceTokens)],['Thiết bị',String(row.deviceCount ?? 0)],['Lần kết nối cuối',row.lastSeenAt?date(row.lastSeenAt):'—']];
     $('admin-facts').replaceChildren(...fields.map(([k,v])=>{const item=node('div','');item.append(node('dt',k),node('dd',v));return item;}));
     dialog.showModal();
    };
   }
   $('admin-rows').replaceChildren(data.rows.length?table:node('p','Chưa có tài khoản phù hợp.'));
   $('admin-page').textContent='Trang '+(page+1);$('admin-prev').disabled=page===0;
   $('admin-next').disabled=typeof data.total==='number'?(page+1)*25>=data.total:data.rows.length<25;
  }catch{$('admin-rows').replaceChildren(node('p','Chưa tải được danh sách tài khoản.'));}
 }
 $('admin-search').onsubmit=e=>{e.preventDefault();page=0;list();};
 $('admin-prev').onclick=()=>{if(page>0){page--;list();}};$('admin-next').onclick=()=>{page++;list();};
 for(const [id,action] of [['add-tokens','credit'],['ban-user','ban']]){
  $(id).onsubmit=async e=>{
   e.preventDefault();if(!selected || !authorized())return;
   const button=$(id).querySelector('button');if(button.disabled)return;button.disabled=true;
   try{
    const amount=$('credit-amount').valueAsNumber;
    if(action==='credit' && amount!==lastAmount){lastAmount=amount;creditId=crypto.randomUUID();}
    const result=await window.desktop.admin(action,{accountId:selected.id,tokens:amount,requestId:creditId,reason:$('ban-reason').value.trim()});
    if(!result.cancelled){dialog.close();await list();}
   }catch{$('notice').textContent='Không lưu được thay đổi. Hãy kiểm tra lại trạng thái tài khoản.';}
   finally{button.disabled=false;}
  };
 }
 window.addEventListener('hashchange',list);window.addEventListener('wallet-signout',()=>{revision++;selected=null;dialog.close();$('admin-rows').replaceChildren();});
 new MutationObserver(list).observe($('tabs').querySelector('[href="#users"]'),{attributes:true,attributeFilter:['hidden']});
})();
