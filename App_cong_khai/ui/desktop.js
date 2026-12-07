'use strict';
const $=id=>document.getElementById(id);
const labels={connected:'Đã kết nối Codex',missing:'Chưa tìm thấy Codex trên máy',timeout:'Codex phản hồi chậm',unavailable:'Chưa kết nối được Codex','signed-out':'Chưa đăng nhập Codex'};
const date=t=>new Date(t).toLocaleString('vi-VN');
let deviceCode=null,mode='now',checking=false,logPage=0,logSequence=0,chartData=null,chartFrame=0;
const usageFields=['input_tokens','output_tokens','reasoning_output_tokens','total_tokens'];
function node(tag,text,className){const n=document.createElement(tag);n.textContent=text;if(className)n.className=className;return n;}
const tabs={overview:'Tổng quan',journal:'Nhật ký',devices:'Thiết bị',settings:'Cài đặt',users:'Người dùng'};
for(const [name,title] of Object.entries(tabs)){const a=node('a',title);a.href='#'+name;if(name==='users')a.hidden=true;$('tabs').append(a);}
function choose(){
  const requested=location.hash.slice(1),name=Object.hasOwn(tabs,requested) && (requested!=='users' || !$('tabs').querySelector('[href="#users"]').hidden)?requested:'overview';
  for(const p of document.querySelectorAll('[data-panel]'))p.hidden=p.dataset.panel!==name;
  for(const a of $('tabs').children){if(a.hash==='#'+name)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');}
  window.scrollTo({top:0,behavior:'instant'});$('desk').scrollTop=0;
  for(const scroller of document.querySelectorAll('.history-scroll'))scroller.scrollTop=0;
  $('desk').toggleAttribute('data-overview',name==='overview');$('nav-current').textContent=tabs[name];$('nav-toggle').setAttribute('aria-expanded','false');
}
const tokenText=v=>Number.isSafeInteger(v)?v.toLocaleString('vi-VN'):'—';
function compactTokens(v){if(!Number.isSafeInteger(v))return '—';for(const [n,label] of [[1e12,'t'],[1e9,'b'],[1e6,'m'],[1e3,'k']])if(v>=n)return (v/n).toLocaleString('vi-VN',{maximumFractionDigits:2})+label;return tokenText(v);}
function renderTokenCell(cell,value){
  cell.replaceChildren();
  if(!Number.isSafeInteger(value)){
    cell.textContent='—';cell.title='Chưa có dữ liệu';
    return;
  }
  cell.append(document.createTextNode(compactTokens(value)));
  if(value>=1000){
    cell.append(node('small',tokenText(value),'token-exact'));
  }
  cell.title=tokenText(value)+' token';
}
function journal(data){
  const table=node('table',''),head=table.createTHead().insertRow();
  head.append(
    node('th','Thời gian'),
    node('th','Mô hình'),
    ...['Đầu vào','Đầu ra','Suy luận','Tổng'].map(t=>node('th',t,'num')),
    node('th',''),
  );
  const body=table.createTBody();
  for(const r of data.rows){
    const row=body.insertRow();
    row.append(
      node('td',date(r.at)),
      node('td',r.model||'—'),
      ...usageFields.map(k=>{
        const v=r.usage[k],td=node('td',tokenText(v),'num');
        td.title=Number.isSafeInteger(v)?`${compactTokens(v)} (${tokenText(v)} token)`:'Chưa có dữ liệu';
        return td;
      }),
    );
    const action=node('button','Chi tiết');action.type='button';action.dataset.action='neutral';action.onclick=()=>showLog(r);
    const cell=node('td','');cell.append(action);row.append(cell);
  }
  $('usage').replaceChildren(data.rows.length?table:node('p',data.total===0?'Chưa có dữ liệu nhật ký Codex trên máy.':'Không có yêu cầu khớp bộ lọc.'));
  $('log-count').textContent=data.matched?`${logPage*100+1}–${Math.min((logPage+1)*100,data.matched)} / ${data.matched}`:'0 yêu cầu';
  $('log-prev').disabled=logPage===0;$('log-next').disabled=(logPage+1)*100>=data.matched;
}
function showLog(r){
 const items=[['Mã yêu cầu',r.id],['Thời gian',date(r.at)],['Mô hình',r.model||'—'],['Mức suy luận',r.effort||'—'],['Đầu vào',tokenText(r.usage.input_tokens)],['Đầu ra',tokenText(r.usage.output_tokens)],['Suy luận',tokenText(r.usage.reasoning_output_tokens)],['Token lưu đệm',tokenText(r.usage.cached_input_tokens)],['Tổng',tokenText(r.usage.total_tokens)],['Nguồn',r.source==='token_usage_record'?'Bản ghi token Codex':'Chênh lệch bộ đếm Codex']];
 $('log-facts').replaceChildren(...items.map(([k,v])=>{const item=node('div','');item.append(node('dt',k),node('dd',v));return item;}));
 $('log-detail').showModal();
}
const walletState={connected:'Đã xác minh',unlinked:'Chưa liên kết',blocked:'Đã khóa',unavailable:'Chưa kết nối được ví'};
async function refresh(){
  if(checking)return;checking=true;$('retry').disabled=true;
  try{
    const s=await window.desktop.inspect(),p=s.profile,status=labels[p.status]||labels.unavailable;
    $('account-source').textContent=p.email||status;$('codex-plan').hidden=!p.plan;$('codex-plan').textContent=p.plan?'ChatGPT '+p.plan:'';
    $('status-dot').classList.toggle('online',p.status==='connected');$('status-dot').title=status;
    $('role-badge').textContent='Thiết bị';$('update-status').textContent=s.updateStatus;
    for(const key of ['five','week']){
      const v=p[key],meter=$('limit-'+key);meter.value=v??0;const msg=v==null?'Chưa có dữ liệu':v+'% còn lại';
      meter.setAttribute('aria-valuetext',msg);$('out-'+key).textContent=msg;
    }
    const w=s.wallet;const adminTab=$('tabs').querySelector('[href="#users"]');
    if(adminTab.hidden===Boolean(w.admin)){adminTab.hidden=!w.admin;choose();if(!w.admin)window.dispatchEvent(new Event('wallet-signout'));}
    deviceCode=w.deviceCode||null;
    $('copy-device').hidden=!deviceCode;$('wallet-login').hidden=w.state!=='unlinked';
    $('wallet-login').disabled=!w.loginReady;
    $('wallet-login-status').textContent=!w.loginReady && w.state==='unlinked'?'Bản local chưa cấu hình đăng nhập ví.':'';
    $('install-update').hidden=!s.updateReady;
    if(Number.isSafeInteger(w.balance)){
      $('total-tokens').textContent=compactTokens(w.balance);
      $('total-tokens').title=tokenText(w.balance)+' token (số dư có thẩm quyền từ máy chủ)';
      $('total-tokens-exact').textContent=w.balance>=1000?`${tokenText(w.balance)} token`:'Số dư từ máy chủ';
    }else{
      const emptyReason=w.state==='unlinked'?'Chưa liên kết ví máy chủ':'Chưa có dữ liệu từ máy chủ';
      $('total-tokens').textContent='—';
      $('total-tokens').title=emptyReason;
      $('total-tokens-exact').textContent=emptyReason;
    }
    const list=$('account-devices');list.replaceChildren();
    if(w.devices?.length){
      const table=node('table','');table.createTHead().insertRow().append(node('th','Mã thiết bị'),node('th','Trạng thái'),node('th','Lần kết nối gần nhất'));
      const body=table.createTBody();
      for(const dev of w.devices)body.insertRow().append(node('td',dev.deviceCode+(dev.deviceCode===deviceCode?' · Máy này':'')),node('td',dev.status==='active'?'Đang liên kết':'Đã thu hồi'),node('td',dev.lastSeenAt?date(dev.lastSeenAt):'—'));
      list.append(table);
    }else list.append(node('p',walletState[w.state]||'Chưa có thiết bị.'));
    const facts=[['Ví token',walletState[w.state]],['Mã thiết bị',deviceCode||'Chưa xác minh'],['Token còn lại',Number.isSafeInteger(w.balance)?`${tokenText(w.balance)} token`:'Chưa có dữ liệu'],['Phiên bản',s.version],['Trạng thái',status],['Email Codex',p.email||'—'],['Loại tài khoản',p.plan||'—'],['Kiểm tra gần nhất',date(s.checkedAt)]];
    $('device-facts').replaceChildren(...facts.map(([k,v])=>{const box=node('div','');box.append(node('dt',k),node('dd',v));return box;}));
  }catch{$('notice').textContent='Không đọc được trạng thái. Bạn có thể kiểm tra lại trong Cài đặt.';}
  finally{checking=false;$('retry').disabled=false;}
}
function drawChart(animate=false){
 if(!chartData)return;
 cancelAnimationFrame(chartFrame);
 const canvas=$('activity-chart'),ctx=canvas.getContext('2d'),box=canvas.getBoundingClientRect(),ratio=window.devicePixelRatio||1;
 if(!box.width||!box.height)return;
 canvas.width=Math.round(box.width*ratio);canvas.height=Math.round(box.height*ratio);ctx.scale(ratio,ratio);
 const {buckets}=chartData,peak=Math.max(1,...buckets),w=box.width,h=box.height,started=performance.now();
 function paint(now){
  const progress=!animate||matchMedia('(prefers-reduced-motion: reduce)').matches?1:Math.min(1,(now-started)/840);
  ctx.clearRect(0,0,w,h);ctx.strokeStyle='#d6dbe2';ctx.lineWidth=1;
  for(let i=1;i<4;i++){ctx.beginPath();ctx.moveTo(0,h*i/4);ctx.lineTo(w,h*i/4);ctx.stroke();}
  ctx.save();ctx.beginPath();ctx.rect(0,0,w*(1-(1-progress)**3),h);ctx.clip();
  const points=buckets.map((v,i)=>[i*w/59,h-3-v/peak*(h-8)]);
  ctx.beginPath();ctx.moveTo(...points[0]);
  for(let i=1;i<points.length;i++){const [x,y]=points[i],[px,py]=points[i-1],m=(x+px)/2;ctx.bezierCurveTo(m,py,m,y,x,y);}
  ctx.strokeStyle='#2868b8';ctx.lineWidth=2;ctx.stroke();ctx.lineTo(w,h);ctx.lineTo(0,h);ctx.closePath();ctx.fillStyle='#5294ff40';ctx.fill();ctx.restore();
  if(progress<1)chartFrame=requestAnimationFrame(paint);
 }
 chartFrame=requestAnimationFrame(paint);
}
async function range(){
 const now=Date.now(),offset=7*3600000,stamp=t=>new Date(t+offset).toISOString().slice(0,16);
 const day=$('chart-day'),start=$('chart-start'),end=$('chart-end');
 day.value||=stamp(now).slice(0,10);start.value||=stamp(now-3600000);end.value||=stamp(now);
 $('date-pick').hidden=mode==='now';$('day-field').hidden=mode!=='day';$('hour-field').hidden=mode!=='hour';
 const parse=v=>Date.parse(v+':00+07:00');
 const a=mode==='hour'?parse(start.value):mode==='day'?parse(day.value+'T00:00'):now-3600000;
 const b=mode==='hour'?parse(end.value):mode==='day'?a+86400000:now;
 const valid=Number.isFinite(a)&&Number.isFinite(b)&&b>a,id=++logSequence;
 for(const [key,v] of [['from',a],['middle',(a+b)/2],['until',b]])$(key).textContent=valid?new Date(v).toLocaleTimeString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit'}):'—';
 try{
  const data=await window.desktop.localLogs({from:valid?a:0,to:valid?b:0,search:$('journal-search').value,offset:logPage*100});if(id!==logSequence)return;
  for(const [row,values] of [['used-tokens',data.totals],['actual-tokens',data.latest?.usage]]){
    usageFields.forEach((k,i)=>renderTokenCell($(row).children[i+1],values?.[k]));
  }
  $('model').textContent=data.latest?.model||'—';$('effort').textContent=data.latest?.effort||'—';$('speed').textContent='—';
  $('speed').title='Nhật ký không cung cấp thời gian sinh token đủ để tính tốc độ.';
  $('chart-help').textContent=`${data.total.toLocaleString('vi-VN')} yêu cầu từ nhật ký trên máy · UTC+7 · Không dùng để tính phí`+(data.errors?' · Một số tệp chưa đọc được.':'');
  $('chart-help').title='Số liệu theo nhật ký cục bộ, chỉ phục vụ theo dõi cá nhân, tuyệt đối không dùng để tính số dư ví. Token suy luận nằm trong đầu ra, token lưu đệm nằm trong đầu vào; không cộng lại vào tổng.';
  $('plot-empty').hidden=valid&&data.count>0;$('plot-empty').textContent=valid?'Chưa có dữ liệu yêu cầu trong khoảng này.':'Chọn thời gian kết thúc sau thời gian bắt đầu.';
  const changed=JSON.stringify(chartData?.buckets)!==JSON.stringify(data.buckets);chartData={...data,from:a,to:b};drawChart(changed);journal(data);
  $('activity-chart').setAttribute('aria-label','Token trong khoảng: '+tokenText(data.totals.total_tokens));
 }catch{if(id===logSequence)$('chart-help').textContent='Không đọc được nhật ký Codex trên máy. Thử kiểm tra lại.';}
}
for(const b of $('modes').children)b.onclick=()=>{mode=b.dataset.mode;for(const x of $('modes').children)x.setAttribute('aria-pressed',String(x===b));range();};
for(const id of ['chart-day','chart-start','chart-end'])$(id).onchange=range;
$('nav-toggle').onclick=()=>{$('nav-toggle').setAttribute('aria-expanded',String($('nav-toggle').getAttribute('aria-expanded')!=='true'));};
$('retry').onclick=()=>{refresh();range();};let searchTimer;$('journal-search').oninput=()=>{logPage=0;clearTimeout(searchTimer);searchTimer=setTimeout(range,180);};
$('log-prev').onclick=()=>{logPage=Math.max(0,logPage-1);range();};$('log-next').onclick=()=>{logPage++;range();};
$('export').onclick=async()=>{try{if(await window.desktop.exportLog())$('notice').textContent='Đã lưu nhật ký Codex trên máy.';}catch{$('notice').textContent='Không lưu được nhật ký.';}};
for(const b of document.querySelectorAll('[data-buy],#buy-tokens'))b.onclick=async()=>{try{await window.desktop.checkout();}catch{$('notice').textContent='Không mở được trình duyệt.';}};
$('check-update').onclick=async()=>{$('update-status').textContent=await window.desktop.updates();};
window.addEventListener('hashchange',()=>{choose();drawChart();window.dispatchEvent(new Event('portal-view'));});choose();range();refresh();
setInterval(()=>{if(!document.hidden)range();},15000);
setInterval(()=>{if(!document.hidden)refresh();},60000);setInterval(()=>{$('clock').textContent=new Date().toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'});},1000);new ResizeObserver(()=>drawChart(false)).observe($('request-wave'));

$('wallet-login').onclick=async()=>{
  $('wallet-login').disabled=true;
  const poll=setInterval(async()=>{const c=await window.desktop.loginCode();if(c)$('wallet-login-status').textContent='Mã xác nhận: '+c;},700);
  try{await window.desktop.login();await refresh();}
  catch{$('wallet-login-status').textContent='Chưa hoàn tất xác minh tài khoản.';}
  finally{clearInterval(poll);$('wallet-login').disabled=false;}
};
$('copy-device').onclick=async()=>{if(await window.desktop.copyDevice())$('notice').textContent='Đã chép mã thiết bị.';};
$('install-update').onclick=async()=>{try{await window.desktop.installUpdate();}catch{$('update-status').textContent='Không mở được gói cập nhật đã xác minh.';}};

function chartTip(index){
 if(!chartData)return;index=Math.max(0,Math.min(59,index));
 const time=new Date(chartData.from+(chartData.to-chartData.from)*index/60).toLocaleTimeString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit'});
 $('chart-tip').textContent=time+' · '+tokenText(chartData.buckets[index])+' token';$('chart-tip').hidden=false;
}
let chartIndex=0;$('activity-chart').onpointermove=e=>{const r=e.currentTarget.getBoundingClientRect();chartTip(Math.floor((e.clientX-r.left)/r.width*60));};
$('activity-chart').onpointerleave=()=>{$('chart-tip').hidden=true;};
$('activity-chart').onfocus=()=>chartTip(chartIndex);$('activity-chart').onblur=()=>{$('chart-tip').hidden=true;};
$('activity-chart').onkeydown=e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();chartIndex=e.key==='Home'?0:e.key==='End'?59:Math.max(0,Math.min(59,chartIndex+(e.key==='ArrowLeft'?-1:1)));chartTip(chartIndex);}};

for(const b of document.querySelectorAll('button:not([data-action]):not(#modes button)'))b.dataset.action='neutral';
for(const id of ['buy-tokens','wallet-login','install-update'])$(id).dataset.action='primary';
document.querySelector('#add-tokens button').dataset.action='primary';document.querySelector('#ban-user button').dataset.action='danger';
let noticeTimer;new MutationObserver(()=>{clearTimeout(noticeTimer);if($('notice').textContent)noticeTimer=setTimeout(()=>{$('notice').textContent='';},6000);}).observe($('notice'),{childList:true});
