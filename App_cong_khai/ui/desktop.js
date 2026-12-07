'use strict';
const $=id=>document.getElementById(id);
const labels={connected:'Đã kết nối Codex',missing:'Chưa tìm thấy Codex trên máy',timeout:'Codex phản hồi chậm',unavailable:'Chưa kết nối được Codex','signed-out':'Chưa đăng nhập Codex'};
const date=t=>new Date(t).toLocaleString('vi-VN');
let deviceCode=null,mode='now',checking=false,logPage=0,logSequence=0,chartData=null,chartFrame=0,logFilter='all';
const usageFields=['input_tokens','output_tokens','reasoning_output_tokens','total_tokens'];
function node(tag,text,className){const n=document.createElement(tag);n.textContent=text;if(className)n.className=className;return n;}
const tabs={overview:'Tổng quan',journal:'Nhật ký',users:'Quản trị',settings:'Cài đặt',devices:'Thiết bị'};
for(const [name,title] of Object.entries(tabs)){const a=node('a',title);a.href='#'+name;if(name==='users')a.hidden=true;$('tabs').append(a);}
function choose(){
  const requested=location.hash.slice(1),name=Object.hasOwn(tabs,requested) && (requested!=='users' || !$('tabs').querySelector('[href="#users"]').hidden)?requested:'overview';
  for(const p of document.querySelectorAll('[data-panel]'))p.hidden=p.dataset.panel!==name;
  for(const a of $('tabs').children){if(a.hash==='#'+name)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');}
  window.scrollTo({top:0,behavior:'instant'});$('desk').scrollTop=0;
  for(const scroller of document.querySelectorAll('.history-scroll'))scroller.scrollTop=0;
  if(name==='journal'){
    $('journal-tools').prepend($('request-wave'));
    $('request-wave').insertBefore($('modes'),$('request-wave').querySelector('.journal-chart-frame'));
  }else{
    $('overview-report').prepend($('request-wave'));
    $('request-wave').querySelector('figcaption').append($('modes'));
  }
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
  cell.title=tokenText(value)+' token';
}
const journalColumns=[['id','Mã yêu cầu'],['at','Thời điểm'],['input_tokens','Đầu vào'],['output_tokens','Đầu ra'],['reasoning_output_tokens','Suy luận'],['total_tokens','Tổng token']];
const hiddenColumns=new Set(['reasoning_output_tokens']);
let journalData;
function journal(data){
 journalData=data;
 const table=node('table',''),head=table.createTHead().insertRow();
 for(const [key,label] of journalColumns){const th=node('th',label);th.hidden=hiddenColumns.has(key);head.append(th);}
 const body=table.createTBody();
 for(const r of data.rows){const row=body.insertRow();for(const [key] of journalColumns){
  const cell=node('td','');cell.hidden=hiddenColumns.has(key);
  if(key==='id'){const action=node('button',r.id,'journal-request-link');action.type='button';action.setAttribute('aria-haspopup','dialog');action.onclick=()=>showLog(r);cell.append(action);}
  else if(key==='at')cell.textContent=date(r.at);
  else {cell.className='num';cell.textContent=tokenText(r.usage[key]);}
  row.append(cell);
 }}
 $('usage').replaceChildren(data.rows.length?table:node('p',data.total===0?'Chưa có dữ liệu nhật ký Codex trên máy.':'Không có yêu cầu khớp bộ lọc.'));
 $('log-count').textContent=data.matched?`${logPage*100+1}–${Math.min((logPage+1)*100,data.matched)} / ${data.matched} yêu cầu`:'0 yêu cầu';
 $('log-prev').disabled=logPage===0;$('log-next').disabled=(logPage+1)*100>=data.matched;
 for(const button of $('journal-filter').children)button.querySelector('span').textContent=data.filters?.[button.dataset.result]??0;
}
function showLog(r){window.requestDetails.open(r);}

const walletState={connected:'Đã xác minh',unlinked:'Chưa liên kết',blocked:'Đã khóa',unavailable:'Chưa kết nối được ví'};
const proxyLabels={
  active:'Đang chạy X100 (127.0.0.1:8787)',
  standby:'Đã nối · Chờ kích hoạt tài khoản (Chuyển tiếp trực tiếp)',
  connecting:'Đang tự thiết lập & nối Proxy…',
  unsynced:'Tiến trình đang chạy · Chưa đồng bộ config.toml',
  degraded:'Đã cấu hình config.toml · Tiến trình nền đang dừng',
  disconnected:'Đã tắt (Kết nối trực tiếp OpenAI)',
};
function renderSnapshot(s){
  const p=s.profile,pr=s.proxy||{},w=s.wallet||{},status=labels[p.status]||labels.unavailable;
  const isDev=Boolean(w.admin || pr.accountRole==='developer');
  $('account-source').textContent=p.email||status;$('codex-plan').hidden=!p.plan;$('codex-plan').textContent=p.plan?'ChatGPT '+p.plan.charAt(0).toUpperCase()+p.plan.slice(1):'';
  $('status-dot').classList.toggle('online',p.status==='connected' || pr.state==='active');$('status-dot').title=status;
  $('role-badge').textContent=isDev?'Nhà phát triển':'Tài khoản';$('role-badge').dataset.role=isDev?'developer':'licensed';$('update-status').textContent=s.updateStatus;
  const pill=$('proxy-pill');
  if(pill){
    pill.textContent='Proxy: '+(proxyLabels[pr.state]||proxyLabels.disconnected);
    if(pr.state==='active')pill.dataset.tone='ok';
    else if(pr.state==='standby'||pr.state==='connecting'||pr.state==='degraded')pill.dataset.tone='warn';
    else delete pill.dataset.tone;
  }
  for(const key of ['five','week']){
    const v=p[key],meter=$('limit-'+key);meter.value=v??0;const msg=v==null?'Chưa có dữ liệu':v+'% còn lại';
    meter.setAttribute('aria-valuetext',msg);$('out-'+key).textContent=msg;
  }
  const adminTab=$('tabs').querySelector('[href="#users"]');
  if(adminTab.hidden===Boolean(w.admin)){adminTab.hidden=!w.admin;choose();if(!w.admin)window.dispatchEvent(new Event('wallet-signout'));}
  deviceCode=pr.deviceCode||w.deviceCode||null;
  $('copy-device').hidden=!deviceCode;$('wallet-login').hidden=w.state!=='unlinked' || !w.loginReady;
  $('wallet-login').disabled=!w.loginReady;
  $('wallet-login-status').textContent='';
  $('install-update').hidden=!s.updateReady;
  const list=$('account-devices');list.replaceChildren();
  if(w.devices?.length){
    const table=node('table','');table.createTHead().insertRow().append(node('th','Mã thiết bị'),node('th','Trạng thái'),node('th','Lần kết nối gần nhất'));
    const body=table.createTBody();
    for(const dev of w.devices)body.insertRow().append(node('td',dev.deviceCode+(dev.deviceCode===deviceCode?' · Máy này':'')),node('td',dev.status==='active'?'Đang liên kết':'Đã thu hồi'),node('td',dev.lastSeenAt?date(dev.lastSeenAt):'—'));
    list.append(table);
  }else if(pr.deviceCode){
    const table=node('table','');table.createTHead().insertRow().append(node('th','Mã thiết bị'),node('th','Trạng thái'),node('th','Chế độ'));
    const body=table.createTBody();
    body.insertRow().append(node('td',pr.deviceCode+' · Máy này'),node('td',pr.linked?'Đã liên kết':'Chờ kích hoạt'),node('td',proxyLabels[pr.state]||'—'));
    list.append(table);
  }else list.append(node('p',walletState[w.state]||'Chưa có thiết bị.'));
  const authBalance=Number.isSafeInteger(w.balance)?w.balance:(Number.isSafeInteger(pr.balance)?pr.balance:null);
  const accountLabel=isDev?'Nhà phát triển':(pr.linked?'Đã kích hoạt Proxy':walletState[w.state]);
  const facts=[['Mã thiết bị',deviceCode||'Chưa xác minh'],['Loại tài khoản',accountLabel],['Token còn lại',authBalance!==null?tokenText(authBalance):'Chưa có dữ liệu từ máy chủ'],['Tình trạng Codex',status],['Email Codex',p.email||'—'],['Gói Codex',p.plan||'—']];
  $('device-facts').replaceChildren(...facts.flatMap(([k,v])=>[node('dt',k),node('dd',v)]));
  if($('proxy-facts')){
    const pFacts=[
      ['Trạng thái Proxy',proxyLabels[pr.state]||proxyLabels.disconnected],
      ['Tự động nối khi mở App',pr.autoConnect===false?'Đang tắt':'Đang bật'],
      ['Cấu hình ~/.codex/config.toml',pr.configSynced?'Đã trỏ qua 127.0.0.1:'+(pr.port||8787):'Kết nối trực tiếp mặc định'],
      ['Liên kết máy chủ',pr.linked?'Đã xác thực thiết bị':'Chưa kích hoạt (Codex vẫn chạy trực tiếp bình thường)'],
    ];
    $('proxy-facts').replaceChildren(...pFacts.flatMap(([k,v])=>[node('dt',k),node('dd',v)]));
    $('proxy-connect').disabled=pr.state==='connecting';
    $('proxy-connect').textContent=(pr.state==='active'||pr.state==='standby')?'Kiểm tra & đồng bộ lại Proxy':'Bật tự nối Proxy';
    $('proxy-disconnect').disabled=pr.state==='connecting'||(!pr.daemonHealthy && !pr.configSynced && pr.autoConnect===false);
    if(pr.lastError)$('proxy-status-note').textContent=pr.lastError;
  }
  const security=[['Khóa ký',w.signing?.ready?'Ed25519 · Đã tạo':'Chưa sẵn sàng'],['Bảo vệ khóa',w.signing?.ready?'Mã hóa bằng hệ điều hành':'—'],['Dấu vân tay khóa công khai',w.signing?.fingerprint||'—'],['Phiên bản',s.version],['Kiểm tra gần nhất',date(s.checkedAt)]];
  $('signing-facts').replaceChildren(...security.flatMap(([k,v])=>[node('dt',k),node('dd',v)]));
}
async function refresh(){
  if(checking)return;checking=true;$('retry').disabled=true;
  try{
    const s=await window.desktop.inspect();
    renderSnapshot(s);
    if(s.proxy?.state==='connecting' || (s.proxy?.autoConnect!==false && !s.proxy?.daemonHealthy && !s.proxy?.lastError)){
      setTimeout(()=>{if(!document.hidden)refresh();},2200);
    }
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
  ctx.clearRect(0,0,w,h);ctx.strokeStyle='#d0d1d3';ctx.lineWidth=1;
  for(let i=0;i<5;i++){const y=10+(h-13)*i/4;ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();}
  ctx.save();ctx.beginPath();ctx.rect(0,0,w*(1-(1-progress)**3),h);ctx.clip();
  const points=buckets.map((v,i)=>[i*w/59,h-3-v/peak*(h-8)]);
  ctx.beginPath();ctx.moveTo(...points[0]);
  for(let i=1;i<points.length;i++){const [x,y]=points[i],[px,py]=points[i-1],m=(x+px)/2;ctx.bezierCurveTo(m,py,m,y,x,y);}
  ctx.lineTo(w,h-3);ctx.lineTo(0,h-3);ctx.closePath();ctx.fillStyle='#5294ff';ctx.fill();ctx.strokeStyle='#151515';ctx.lineWidth=2;ctx.stroke();ctx.restore();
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
  const data=await window.desktop.localLogs({from:valid?a:0,to:valid?b:0,search:$('journal-search').value,offset:logPage*100,filter:logFilter});if(id!==logSequence)return;
  for(const [row,values] of [['used-tokens',data.totals],['actual-tokens',data.latest?.usage]]){
    usageFields.forEach((k,i)=>renderTokenCell($(row).children[i+1],values?.[k]));
  }
  $('model').textContent=data.latest?.model||'—';$('effort').textContent=({low:'Thấp',medium:'Trung bình',high:'Cao',xhigh:'Rất cao',ultra:'Ultra'})[data.latest?.effort]||data.latest?.effort||'—';$('speed').textContent='—';
  $('speed').title='Nhật ký không cung cấp thời gian sinh token đủ để tính tốc độ.';
  $('total-tokens').textContent=compactTokens(data.allTimeTotal);$('total-tokens').title=tokenText(data.allTimeTotal)+' token từ nhật ký trên máy';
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
setInterval(()=>{if(!document.hidden)refresh();},60000);setInterval(()=>{$('clock').textContent=new Date().toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'});},1000);new ResizeObserver(()=>drawChart(false)).observe($('activity-chart'));

$('wallet-login').onclick=async()=>{
  $('wallet-login').disabled=true;
  const poll=setInterval(async()=>{const c=await window.desktop.loginCode();if(c)$('wallet-login-status').textContent='Mã xác nhận: '+c;},700);
  try{await window.desktop.login();await refresh();}
  catch{$('wallet-login-status').textContent='Chưa hoàn tất xác minh tài khoản.';}
  finally{clearInterval(poll);$('wallet-login').disabled=false;}
};
$('copy-device').onclick=async()=>{if(await window.desktop.copyDevice())$('notice').textContent='Đã chép mã thiết bị.';};
$('install-update').onclick=async()=>{try{await window.desktop.installUpdate();}catch{$('update-status').textContent='Không mở được gói cập nhật đã xác minh.';}};
if($('proxy-connect'))$('proxy-connect').onclick=async()=>{
  $('proxy-connect').disabled=true;$('proxy-status-note').textContent='Đang tự tải, xác minh SHA-256 và nối Proxy…';
  try{renderSnapshot(await window.desktop.connectProxy());$('proxy-status-note').textContent='Đã nối Proxy tại 127.0.0.1:8787. Nếu Codex đang mở sẵn, hãy mở đoạn chat mới hoặc khởi động lại Codex.';}
  catch(e){$('proxy-status-note').textContent=e?.message||'Không nối được Proxy.';}
  finally{$('proxy-connect').disabled=false;}
};
if($('proxy-disconnect'))$('proxy-disconnect').onclick=async()=>{
  $('proxy-disconnect').disabled=true;$('proxy-status-note').textContent='Đang ngắt Proxy và khôi phục cấu hình gốc…';
  try{renderSnapshot(await window.desktop.disconnectProxy());$('proxy-status-note').textContent='Đã tắt Proxy và khôi phục config.toml gốc. Khóa thiết bị vẫn được bảo toàn.';}
  catch(e){$('proxy-status-note').textContent=e?.message||'Không tắt được Proxy.';}
  finally{$('proxy-disconnect').disabled=false;}
};
if($('proxy-web-link'))$('proxy-web-link').onclick=async()=>{
  try{await window.desktop.openWebDashboard();$('proxy-status-note').textContent='Đã mở Dashboard Web. Đăng nhập trên trình duyệt sẽ tự động kích hoạt Proxy cho máy này.';}
  catch{$('notice').textContent='Không mở được trình duyệt.';}
};
if($('proxy-key-form'))$('proxy-key-form').onsubmit=async e=>{
  e.preventDefault();const key=$('proxy-key-input').value.trim();if(!key)return;
  $('proxy-key-submit').disabled=true;$('proxy-status-note').textContent='Đang xác minh mã dịch vụ và liên kết thiết bị…';
  try{
    const s=await window.desktop.activateProxyKey(key);$('proxy-key-input').value='';renderSnapshot(s);
    $('proxy-status-note').textContent='Đã kích hoạt và bật Proxy X100 thành công.';
  }catch(err){$('proxy-status-note').textContent=err?.message||'Mã dịch vụ không hợp lệ hoặc đã gắn với máy khác.';}
  finally{$('proxy-key-submit').disabled=false;}
};

function chartTip(index){
 if(!chartData)return;index=Math.max(0,Math.min(59,index));
 const time=new Date(chartData.from+(chartData.to-chartData.from)*index/60).toLocaleTimeString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit'});
 $('chart-tip').textContent=time+' · '+tokenText(chartData.buckets[index])+' token';$('chart-tip').hidden=false;
}
let chartIndex=0;$('activity-chart').onpointermove=e=>{const r=e.currentTarget.getBoundingClientRect();chartTip(Math.floor((e.clientX-r.left)/r.width*60));};
$('activity-chart').onpointerleave=()=>{$('chart-tip').hidden=true;};
$('activity-chart').onfocus=()=>chartTip(chartIndex);$('activity-chart').onblur=()=>{$('chart-tip').hidden=true;};
$('activity-chart').onkeydown=e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();chartIndex=e.key==='Home'?0:e.key==='End'?59:Math.max(0,Math.min(59,chartIndex+(e.key==='ArrowLeft'?-1:1)));chartTip(chartIndex);}};

for(const b of document.querySelectorAll('button:not([data-action]):not(#modes button):not(#journal-filter button)'))b.dataset.action='neutral';
for(const id of ['buy-tokens','wallet-login','install-update'])$(id).dataset.action='primary';
document.querySelector('#add-tokens button').dataset.action='primary';document.querySelector('#ban-user button').dataset.action='danger';
let noticeTimer;new MutationObserver(()=>{clearTimeout(noticeTimer);if($('notice').textContent)noticeTimer=setTimeout(()=>{$('notice').textContent='';},6000);}).observe($('notice'),{childList:true});

for(const [key,label] of journalColumns){const box=node('label',''),input=node('input','');input.type='checkbox';input.checked=!hiddenColumns.has(key);input.onchange=()=>{if(input.checked)hiddenColumns.delete(key);else hiddenColumns.add(key);if(journalData)journal(journalData);};box.append(input,node('span',label));$('visible-columns').append(box);}
for(const button of $('journal-filter').children)button.onclick=()=>{logFilter=button.dataset.result;logPage=0;for(const b of $('journal-filter').children)b.setAttribute('aria-pressed',String(b===button));range();};
