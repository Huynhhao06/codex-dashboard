'use strict';
(()=>{
 let page=0,selected=null,acting=null,actionNotice=null;
 const pendingCredits=new Map();
 // A cancelled or inconclusive reply must not trigger a success toast, discard
 // form input or rotate the request ID used to retry an unconfirmed credit.
 function outcome(result){
  if(result?.cancelled===true||result?.canceled===true)return 'cancelled';
  if(result===false||result?.ok===false||result?.success===false||result?.error)return 'failed';
  if(result===true||result?.ok===true||result?.success===true)return 'confirmed';
  return 'unknown';
 }
 function feedback(text,tone=''){
  message.textContent=text;
  message.dataset.state=tone;
  if(dialog.open&&text)message.scrollIntoView?.({block:'nearest'});
 }
 const tab=$('tabs').querySelector('[href="#users"]'),dialog=$('account-dialog');
 const doc=dialog.ownerDocument;
 const authorized=()=>!tab.hidden,visible=()=>authorized()&&location.hash==='#users';
 const status=value=>value==='active'?'Được phép sử dụng':value==='banned'?'Đã khóa':'Chưa xác định';
 const seen=value=>value&&Number.isFinite(Date.parse(value))?date(value):'Chưa ghi nhận';
 const message=node('p','','notice-inline');message.id='admin-action-status';message.setAttribute('role','status');message.setAttribute('aria-live','polite');
 if($('add-tokens').before)$('add-tokens').before(message);
 else dialog.append(message);
 const refresh=$('admin-refresh');
 refresh.onclick=()=>list();
 function actionState(){
  for(const id of ['add-tokens','ban-user']){
   const disabled=Boolean(acting)||!selected||!authorized()||(id==='ban-user'&&selected.status==='banned');
   $(id).querySelector('button').disabled=disabled;
  }
  $('credit-amount').readOnly=$('ban-reason').readOnly=Boolean(acting);
  dialog.setAttribute('aria-busy',String(Boolean(acting)));
 }
 function resetDialog(){
  selected=null;
  $('admin-id').textContent=message.textContent='';
  delete message.dataset.state;
  $('admin-facts').replaceChildren();
  $('add-tokens').reset();
  $('ban-user').reset();
  const details=dialog.querySelector('details');
  if(details)details.open=false;
  actionState();
 }
 // A queued close event may belong to the previous account.
 dialog.onclose=()=>{if(!dialog.open)resetDialog();};
 function show(row){
  if(acting||!visible())return;
  resetDialog();
  selected=row;
  $('admin-id').textContent=row.id;
  const facts=[['Trạng thái',status(row.status)],['Token còn lại',tokenText(row.balanceTokens)],['Thiết bị đã liên kết',Number.isSafeInteger(row.deviceCount)?String(row.deviceCount):'—'],['Lần kết nối cuối',seen(row.lastSeenAt)],['Đang chạy proxy','Chưa có dữ liệu phiên trực tiếp']];
  $('admin-facts').replaceChildren(...facts.map(([k,v])=>{const item=node('div','');item.append(node('dt',k),node('dd',v));return item;}));
  actionState();
  if(!dialog.open)dialog.showModal();
  dialog.scrollTop=0;
 }
 const rows=$('admin-rows'),pageLabel=$('admin-page'),input=$('admin-query');
 const prev=$('admin-prev'),next=$('admin-next'),clear=$('admin-clear');
 const filter=$('admin-filter'),pageSize=25;
 let query='',pending=null;
 let compositionStart=null;
 const composing=e=>compositionStart!==null||e.isComposing||e.keyCode===229;

 function renderAccounts(accounts){
  const table=node('table',''),head=table.createTHead().insertRow();
  table.setAttribute('aria-label','Danh sách tài khoản');
  table.setAttribute('role','table');
  for(const [text,cls] of [['Tài khoản',''],['Thiết bị','num'],['Token còn lại','num'],['Trạng thái',''],['Kết nối gần nhất',''],['Thao tác','']]){
   const th=node('th',text,cls);th.scope='col';head.append(th);
   if(text==='Kết nối gần nhất')th.title='Giờ trên thiết bị';
  }
  const body=table.createTBody();
  for(const row of accounts){
   const line=body.insertRow(),button=node('button','Chi tiết');
   button.type='button';button.dataset.action='neutral';
   button.setAttribute('aria-label','Chi tiết tài khoản '+row.id);
   const balance=node('td',compactTokens(row.balanceTokens),'num');
   if(Number.isSafeInteger(row.balanceTokens)&&row.balanceTokens>=1000){
    balance.append(node('small',tokenText(row.balanceTokens),'token-exact'));
   }
   balance.title=tokenText(row.balanceTokens)+' token';
   const state=node('td',status(row.status),'account-state');
   if(['active','banned'].includes(row.status))state.dataset.state=row.status;
   const lastSeen=node('td',seen(row.lastSeenAt),'account-seen');
   lastSeen.title='Giờ trên thiết bị';
   line.append(node('td',row.id),node('td',Number.isSafeInteger(row.deviceCount)?String(row.deviceCount):'—','num'),balance,state,lastSeen);
   line.insertCell().append(button);
   button.setAttribute('aria-haspopup','dialog');
   button.onclick=()=>{
    if(acting||!visible())return;
    button.focus?.({preventScroll:true});
    show(row);
   };
  }
  return table;
 }

 function showFilter(){
  filter.hidden=!query;
  $('admin-filter-text').textContent=query?'Đang lọc theo “'+query+'”':'';
 }
 function busy(value){
  if(value)rows.setAttribute('aria-busy','true');
  else rows.removeAttribute('aria-busy');
  for(const button of [prev,next,refresh]){
   if(value)button.setAttribute('aria-disabled','true');
   else button.removeAttribute('aria-disabled');
  }
 }
 function leave(clearSession){
  pending=null;
  busy(false);
  if(dialog.open)dialog.close();
  rows.replaceChildren();
  pageLabel.textContent='';
  prev.disabled=next.disabled=true;
  $('admin-notices').replaceChildren();
  if(clearSession){
   // Host writes may still complete. Release this view without replaying
   // the old command or letting its completion unlock a new submission.
   acting=null;
   actionNotice?.remove();
   actionNotice=null;
   page=0;query='';compositionStart=null;
   resetDialog();
   $('admin-search').reset();
   showFilter();
  }
 }
 async function list(target=page,search=query,corrected=false){
  if(!visible()){leave(!authorized());return;}
  if(pending&&target===page&&search===query)return;
  const request={page:target,q:search};
  const current=()=>pending===request&&visible();
  pending=request;
  const same=target===page&&search===query;
  page=target;query=search;
  showFilter();
  const position=same?rows.scrollTop:0;
  const retry=same&&rows.querySelector('.admin-retry');
  if(retry){
   retry.setAttribute('aria-disabled','true');
   rows.querySelector('p').textContent='Đang tải lại danh sách…';
  }else rows.replaceChildren(node('p','Đang tải danh sách tài khoản…'));
  busy(true);
  pageLabel.textContent='Đang tải trang '+(page+1)+'…';
  try{
   const read=window.desktop.admin('accounts',request);
   const data=await (typeof boundedRead==='function'?boundedRead(read):read);
   if(!current())return;
   if(!Array.isArray(data?.rows)||data.rows.some(row=>row?.id==null))throw Error();
   const total=Number.isSafeInteger(data.total)&&data.total>=0?data.total:null;
   const last=total===null?null:Math.max(0,Math.ceil(total/pageSize)-1);
   // A removal can invalidate the last page. Never retry a moving boundary indefinitely.
   if(page>0&&((last!==null&&page>last)||(last===null&&!data.rows.length))){
    if(total===0)page=0;
    else if(!corrected)return list(last??page-1,query,true);
    else throw Error();
   }
   if(total!==null&&(data.rows.length>total||(!data.rows.length&&total>0)))throw Error();
   const content=data.rows.length?renderAccounts(data.rows):node('p',query?'Không tìm thấy tài khoản phù hợp.':'Chưa có tài khoản.');
   const restore=retry&&doc?.activeElement===retry;
   rows.replaceChildren(content);
   rows.scrollTop=position;
   pageLabel.textContent='Trang '+(page+1)+(last===null?'':' / '+(last+1)+' · '+tokenText(total)+' tài khoản');
   const atEnd=last===null?corrected||data.rows.length<pageSize:page>=last;
   const focused=doc?.activeElement;
   prev.disabled=page===0;next.disabled=atEnd;
   if(restore)input.focus({preventScroll:true});
   else if(focused===next&&next.disabled)(prev.disabled?input:prev).focus({preventScroll:true});
   else if(focused===prev&&prev.disabled)(next.disabled?input:next).focus({preventScroll:true});
  }catch(error){
   if(!current())return;
   const timedOut=typeof readTimeout!=='undefined'&&error===readTimeout;
   const message=timedOut?'Danh sách chưa phản hồi sau 20 giây.':'Chưa tải được danh sách. Kiểm tra kết nối và quyền nhà phát triển.';
   const again=retry||node('button','Thử lại','admin-retry');
   again.type='button';again.dataset.action='neutral';again.onclick=()=>list();
   again.removeAttribute('aria-disabled');
   if(retry)rows.querySelector('p').textContent=message;
   else rows.replaceChildren(node('p',message),again);
   pageLabel.textContent=timedOut?'Quá thời gian chờ':'Chưa có dữ liệu';
   const fromPager=doc?.activeElement===prev||doc?.activeElement===next;
   prev.disabled=page===0;next.disabled=true;
   if(fromPager)again.focus();
  }finally{
   if(current()){pending=null;busy(false);}
  }
 }
 // Typing is a draft. Only explicit submission changes the account list.
 input.addEventListener?.('compositionstart',()=>{compositionStart=input.value;});
 input.addEventListener?.('compositionend',()=>{compositionStart=null;});
 input.addEventListener?.('blur',()=>{
  if(compositionStart===null)return;
  input.value=compositionStart;
  compositionStart=null;
 });
 $('admin-search').onsubmit=e=>{
  e.preventDefault();
  if(composing(e)||!visible()||dialog.open)return;
  input.value=input.value.trim();
  // A submitted search supersedes any in-flight automatic refresh.
  pending=null;
  void list(0,input.value);
 };
 function clearFilter(){
  input.value='';
  input.focus();
  if(query)void list(0,'');
 }
 clear.onclick=$('admin-reset').onclick=clearFilter;
 input.parentElement?.addEventListener('click',e=>{
  if(!e.target.closest('button')&&e.target!==input)input.focus();
 });
 // The native cancel control sends search with an empty field. A plain
 // input event can also mean the user is still replacing their draft.
 input.addEventListener?.('search',e=>{
  if(!composing(e)&&!input.value&&query&&visible()&&!dialog.open)clearFilter();
 });
 function focusResult(button){
  if(!button)return;
  button.focus({preventScroll:true});
  const box=rows.getBoundingClientRect();
  const head=rows.querySelector('thead')?.getBoundingClientRect().height||0;
  const row=button.closest('tr')?.getBoundingClientRect();
  // On narrow screens the account's balance and status sit below its button.
  const rect=row&&row.height<=rows.clientHeight-head?row:button.getBoundingClientRect();
  if(rect.top<box.top+head)rows.scrollTop+=rect.top-box.top-head;
  else if(rect.bottom>box.bottom)rows.scrollTop+=rect.bottom-box.bottom;
  button.scrollIntoView({block:'nearest',inline:'nearest'});
 }
 const resultButtons=()=>[...rows.querySelectorAll('tbody button,.admin-retry')];
 input.addEventListener?.('keydown',e=>{
  // Keep the input method in charge of Enter, Escape and candidate selection.
  if(composing(e)){e.stopPropagation();return;}
  if(e.defaultPrevented||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||!visible())return;
  if(e.key==='Enter'&&e.repeat){e.preventDefault();return;}
  if(e.key==='Escape'){
   e.preventDefault();
   if(e.repeat)return;
   if(input.value!==query){
    input.value=query;
    input.select();
   }else if(query)clearFilter();
   else if(!pending){
    const first=resultButtons()[0];
    if(first)focusResult(first);
    else rows.focus();
   }
   return;
  }
  if(!['ArrowDown','ArrowUp'].includes(e.key)||pending||input.value.trim()!==query)return;
  const items=resultButtons();
  if(!items.length)return;
  e.preventDefault();
  focusResult(e.key==='ArrowDown'?items[0]:items.at(-1));
 });
 rows.addEventListener?.('keydown',e=>{
  if(!visible()||e.defaultPrevented||composing(e)||e.metaKey||e.ctrlKey||e.altKey||e.shiftKey)return;
  if(e.key==='Escape'){
   e.preventDefault();
   if(!e.repeat)input.focus();
   return;
  }
  if(pending||!e.target.matches('button')||!['Home','End','ArrowDown','ArrowUp'].includes(e.key))return;
  const items=resultButtons(),index=items.indexOf(e.target);
  if(index<0)return;
  e.preventDefault();
  if(e.key==='ArrowUp'&&index===0){input.focus();return;}
  const target={Home:0,End:items.length-1,ArrowUp:index-1,ArrowDown:index+1}[e.key];
  focusResult(items[target]);
 });
 prev.onclick=()=>{if(!pending&&page>0)void list(page-1);};
 next.onclick=()=>{if(!pending)void list(page+1);};
 for(const [id,action] of [['add-tokens','credit'],['ban-user','ban']]){
  $(id).onsubmit=async e=>{
   e.preventDefault();if(!dialog.open||!selected||!visible()||acting)return;
   const target=selected,amount=$('credit-amount').valueAsNumber,reason=$('ban-reason').value.trim();
   if(action==='credit'&&(!Number.isSafeInteger(amount)||amount<1)){feedback('Nhập số token nguyên dương trong giới hạn an toàn.','error');return;}
   if(action==='ban'&&(target.status==='banned'||reason.length<6||reason.length>256)){feedback('Nhập lý do khóa từ 6 đến 256 ký tự.','error');return;}
   // An inconclusive credit belongs to this operator and device only.
   // Preserve its request ID across a return to the same account.
   const creditKey=JSON.stringify([
    typeof accountEmail==='string'?accountEmail:null,
    typeof deviceCode==='string'?deviceCode:null,target.id,amount
   ]);
   const credit=action==='credit',operation={pending:true};
   const current=()=>acting===operation&&visible()&&dialog.open&&selected===target;
   const unconfirmed=credit
    ?'Chưa xác nhận được kết quả. Kiểm tra số dư trước khi thử lại.'
    :'Chưa xác nhận được kết quả. Kiểm tra trạng thái tài khoản trước khi thử lại.';
   acting=operation;
   actionState();
   feedback('Đang chờ xác nhận…','pending');
   try{
    if(credit&&!pendingCredits.has(creditKey))pendingCredits.set(creditKey,crypto.randomUUID());
    const requestId=credit?pendingCredits.get(creditKey):'';
    const result=await window.desktop.admin(action,{
     accountId:target.id,...(credit?{tokens:amount,requestId}:{reason})
    });
    operation.pending=false;
    const state=outcome(result);
    if(credit&&state==='confirmed'&&pendingCredits.get(creditKey)===requestId)pendingCredits.delete(creditKey);
    if(acting!==operation)return;
    if(!current()){
     if(visible()&&state==='confirmed'&&!pending)await list();
     return;
    }
    if(state==='cancelled'){feedback('Đã hủy thao tác.');return;}
    if(state==='failed'){
     feedback(credit?'Không thể cộng token. Kiểm tra lại số dư.':'Không thể khóa tài khoản. Kiểm tra lại trạng thái.','error');
     return;
    }
    if(state!=='confirmed'){feedback(unconfirmed,'error');return;}
    message.textContent='';
    dialog.close();
    actionNotice?.remove();
    actionNotice=notify(credit?'Đã cộng token cho tài khoản.':'Đã khóa tài khoản.','success');
    selected=null;
    await list();
   }catch{if(current())feedback(unconfirmed,'error');}
   finally{
    if(acting===operation){acting=null;actionState();}
   }
  };
 }
 window.addEventListener('hashchange',()=>void list());
 window.addEventListener('wallet-signout',()=>leave(true));
 doc?.addEventListener('desk-identity',()=>{
  const formOpen=dialog.open;
  const waiting=acting?.pending;
  const restore=formOpen||rows.contains(doc?.activeElement)||[prev,next,clear,$('admin-reset')].includes(doc?.activeElement);
  leave(true);
  if(!visible())return;
  if(restore)input.focus({preventScroll:true});
  if(waiting||formOpen){
   const text=waiting?'Phiên quản trị đã đổi. Hãy kiểm tra kết quả thao tác trước khi thử lại.':
    'Phiên quản trị đã đổi. Biểu mẫu cũ đã đóng.';
   actionNotice=notify(text,waiting?'warning':'info',$('admin-notices'));
   actionNotice.querySelector('.notice-close').addEventListener('click',()=>input.focus({preventScroll:true}));
  }
  void list();
 });
 new MutationObserver(()=>void list()).observe(tab,{attributes:true,attributeFilter:['hidden']});
 void list();
})();
