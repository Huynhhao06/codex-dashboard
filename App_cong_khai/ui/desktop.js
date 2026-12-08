'use strict';
const $=id=>document.getElementById(id);
const labels={connected:'Đã kết nối Codex',missing:'Chưa tìm thấy Codex trên máy',timeout:'Codex phản hồi chậm',unavailable:'Chưa kết nối được Codex','signed-out':'Chưa đăng nhập Codex'};
const date=t=>new Date(t).toLocaleString('vi-VN');
let deviceCode=null,mode='now',checking=false,logPage=0,logSequence=0,chartData=null,chartFrame=0,logFilter='all';
let activeView=null,chartNeedsReveal=false,chartAnimationStart=null,chartHover=null,chosenPoint=null;
const usageFields=['input_tokens','output_tokens','reasoning_output_tokens','total_tokens'];
function node(tag,text,className){const n=document.createElement(tag);n.textContent=text;if(className)n.className=className;return n;}
const tabs={overview:'Tổng quan',journal:'Nhật ký',users:'Quản trị',settings:'Cài đặt',support:'Hỗ trợ'};
for(const [name,title] of Object.entries(tabs)){const a=node('a',title);a.href='#'+name;if(name==='users')a.hidden=true;$('tabs').append(a);}
function choose(){
  const requested=location.hash.slice(1),name=Object.hasOwn(tabs,requested) && (requested!=='users' || !$('tabs').querySelector('[href="#users"]').hidden)?requested:'overview';
  if(activeView===name)return false;if(name==='overview'&&chosenPoint){chosenPoint=null;chartHover=null;logPage=0;void range();}activeView=name;chartNeedsReveal=name==='overview'||name==='journal';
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
  return true;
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
  showRequiredUpdate(s.update);
  const p=s.profile,pr=s.proxy||{},w=s.wallet||{},status=labels[p.status]||labels.unavailable;
  const isDev=Boolean(w.admin || pr.accountRole==='developer');
  $('account-source').textContent=p.email||status;$('codex-plan').hidden=!p.plan;$('codex-plan').textContent=p.plan?'ChatGPT '+p.plan.charAt(0).toUpperCase()+p.plan.slice(1):'';
  $('status-dot').classList.toggle('online',p.status==='connected' || pr.state==='active');$('status-dot').title=status;
  $('role-badge').textContent=isDev?'Nhà phát triển':'Tài khoản';$('role-badge').dataset.role=isDev?'developer':'licensed';
  $('current-version').textContent=s.version||'—';
  $('release-message').replaceChildren(...(s.releaseNotes?.message||[]).map(text=>node('p',text)));
  $('speed').textContent=p.speed===1.5?'x1.5':p.speed===1?'x1':'—';
  $('speed').title=p.speed?'Chế độ tốc độ được cấu hình trong Codex.':'Chưa đọc được chế độ tốc độ từ Codex.';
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
  const serverAccount=Number.isSafeInteger(w.balance)||w.unlimited===true?w:pr;
  const authBalance=Number.isSafeInteger(serverAccount.balance)?serverAccount.balance:null;
  const accountLabel=isDev?'Nhà phát triển':(pr.linked?'Đã kích hoạt Proxy':walletState[w.state]);
  const facts=[['Mã thiết bị',deviceCode||'Chưa xác minh'],['Loại tài khoản',accountLabel],['Token còn lại',serverAccount.unlimited===true?'Vô Hạn':authBalance!==null?tokenText(authBalance):'Chưa có dữ liệu từ máy chủ']];
  $('device-facts').replaceChildren(...facts.flatMap(([k,v])=>[node('dt',k),node('dd',v)]));

}
async function refresh(){
  if(checking)return;checking=true;
  try{
    const s=await window.desktop.inspect();
    renderSnapshot(s);
    if(s.proxy?.state==='connecting' || (s.proxy?.autoConnect!==false && !s.proxy?.daemonHealthy && !s.proxy?.lastError)){
      setTimeout(()=>{if(!document.hidden)refresh();},2200);
    }
  }catch{notify('Không đọc được trạng thái. App sẽ tự kiểm tra lại.','error');}
  finally{checking=false;}
}
function drawChart(animate=false){
 if(!chartData?.series)return;cancelAnimationFrame(chartFrame);
 const canvas=$('activity-chart'),ctx=canvas.getContext('2d'),box=canvas.getBoundingClientRect(),ratio=devicePixelRatio||1;
 if(!box.width||!box.height)return;canvas.width=Math.round(box.width*ratio);canvas.height=Math.round(box.height*ratio);ctx.scale(ratio,ratio);
 const {series}=chartData,n=series.success.length,w=box.width,h=box.height,baseline=h-3,top=10,step=w/n;
 if(animate)chartAnimationStart=performance.now();
 const total=series.success.map((v,i)=>v+series.error[i]),peak=Math.max(1,...total),y=v=>baseline-(baseline-top)*v/peak;
 function paint(now){
  const progress=chartAnimationStart===null||matchMedia('(prefers-reduced-motion: reduce)').matches?1:Math.min(1,(now-chartAnimationStart)/840);
  ctx.clearRect(0,0,w,h);ctx.setLineDash([]);ctx.strokeStyle='#d0d1d3';ctx.lineWidth=1;
  for(let i=0;i<5;i++){const row=top+(baseline-top)*i/4;ctx.beginPath();ctx.moveTo(0,row);ctx.lineTo(w,row);ctx.stroke();}
  ctx.save();ctx.beginPath();ctx.rect(0,0,w*(1-(1-progress)**3),h);ctx.clip();
  function fillWave(values,color){
   if(!values.some(v=>v>0))return;ctx.beginPath();ctx.moveTo(0,baseline);ctx.lineTo(0,y(values[0]));let lastX=0,lastY=y(values[0]);
   values.forEach((v,i)=>{const x=(i+.5)*step,nextY=y(v),mid=(lastX+x)/2;ctx.bezierCurveTo(mid,lastY,mid,nextY,x,nextY);lastX=x;lastY=nextY;});
   ctx.lineTo(w,lastY);ctx.lineTo(w,baseline);ctx.closePath();ctx.fillStyle=color;ctx.fill();ctx.strokeStyle='#151515';ctx.lineWidth=2;ctx.stroke();
  }
  fillWave(total,'#5294ff');fillWave(series.error,'#facc00');ctx.restore();
  if(chosenPoint&&chosenPoint.from===chartData.from){ctx.fillStyle='rgba(26,77,161,.13)';ctx.fillRect(chosenPoint.slot*step,top,step,baseline-top);}
  const tip=$('chart-tip');tip.hidden=chartHover===null;
  if(chartHover!==null){
   const i=chartHover,x=(i+.5)*step;ctx.beginPath();ctx.setLineDash([4,4]);ctx.strokeStyle='#232323';ctx.lineWidth=1;ctx.moveTo(x,top);ctx.lineTo(x,baseline);ctx.stroke();
   tip.textContent=chartTime(chartData.from+i*(chartData.to-chartData.from)/n)+' · '+series.success[i]+' thành công · '+series.error[i]+' lỗi';
  }
  if(progress<1)chartFrame=requestAnimationFrame(paint);else chartAnimationStart=null;
 }chartFrame=requestAnimationFrame(paint);
}
async function range(){
 const now=Date.now(),offset=7*3600000,stamp=t=>new Date(t+offset).toISOString().slice(0,16);
 const day=$('chart-day'),start=$('chart-start'),end=$('chart-end');
 day.value||=stamp(now).slice(0,10);start.value||=stamp(now-3600000);end.value||=stamp(now);
 $('date-pick').hidden=mode==='now';$('day-field').hidden=mode!=='day';$('hour-field').hidden=mode!=='hour';
 const parse=v=>Date.parse(v+':00+07:00');
 const a=chosenPoint?chosenPoint.from:mode==='hour'?parse(start.value):mode==='day'?parse(day.value+'T00:00'):now-3600000;
 const b=chosenPoint?chosenPoint.to:mode==='hour'?parse(end.value):mode==='day'?a+86400000:now;
 const valid=Number.isFinite(a)&&Number.isFinite(b)&&b>a,id=++logSequence;
 for(const [key,v] of [['from',a],['middle',(a+b)/2],['until',b]])$(key).textContent=valid?new Date(v).toLocaleTimeString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit'}):'—';
 try{
  const data=await window.desktop.localLogs({from:valid?a:0,to:valid?b:0,search:$('journal-search').value,offset:logPage*100,filter:logFilter,...selectedInterval()});if(id!==logSequence)return;
  for(const [row,values] of [['used-tokens',data.totals],['actual-tokens',data.latest?.usage]]){
    usageFields.forEach((k,i)=>renderTokenCell($(row).children[i+1],values?.[k]));
  }
  $('model').textContent=data.latest?.model||'—';$('effort').textContent=({low:'Thấp',medium:'Trung bình',high:'Cao',xhigh:'Rất cao',ultra:'Ultra'})[data.latest?.effort]||data.latest?.effort||'—';
  $('total-tokens').textContent=compactTokens(data.allTimeTotal);$('total-tokens').title=tokenText(data.allTimeTotal)+' token từ nhật ký trên máy';
  $('chart-help').textContent=`${data.total.toLocaleString('vi-VN')} yêu cầu từ nhật ký trên máy · UTC+7 · Không dùng để tính phí`+(data.errors?' · Một số tệp chưa đọc được.':'');
  $('chart-help').title='Số liệu theo nhật ký cục bộ, chỉ phục vụ theo dõi cá nhân, tuyệt đối không dùng để tính số dư ví. Token suy luận nằm trong đầu ra, token lưu đệm nằm trong đầu vào; không cộng lại vào tổng.';
  const plottedCount=data.series.success.reduce((a,b)=>a+b,0)+data.series.error.reduce((a,b)=>a+b,0);
  $('plot-empty').hidden=valid&&plottedCount>0;$('plot-empty').textContent=valid?'Chưa có yêu cầu đã ghi nhận kết quả trong khoảng này.':'Chọn thời gian kết thúc sau thời gian bắt đầu.';
  chartData={...data,from:a,to:b};drawChart(chartNeedsReveal);chartNeedsReveal=false;journal(data);$('clear-point').hidden=!chosenPoint;$('point-selection').hidden=!chosenPoint;if(chosenPoint){const interval=selectedInterval();$('point-selection').textContent=chartTime(interval.selectionFrom)+' – '+chartTime(interval.selectionTo);}
  $('activity-chart').setAttribute('aria-label',plottedCount+' yêu cầu có kết quả thành công hoặc lỗi trong khoảng');
 }catch{if(id===logSequence)$('chart-help').textContent='Không đọc được nhật ký Codex trên máy. Thử kiểm tra lại.';}
}
for(const b of $('modes').children)b.onclick=()=>{chosenPoint=null;chartHover=null;logPage=0;mode=b.dataset.mode;for(const x of $('modes').children)x.setAttribute('aria-pressed',String(x===b));range();};
for(const id of ['chart-day','chart-start','chart-end'])$(id).onchange=()=>{chosenPoint=null;chartHover=null;logPage=0;range();};
$('nav-toggle').onclick=()=>{$('nav-toggle').setAttribute('aria-expanded',String($('nav-toggle').getAttribute('aria-expanded')!=='true'));};
let searchTimer;$('journal-search').oninput=()=>{logPage=0;clearTimeout(searchTimer);searchTimer=setTimeout(range,180);};
$('log-prev').onclick=()=>{logPage=Math.max(0,logPage-1);range();};$('log-next').onclick=()=>{logPage++;range();};
$('export').onclick=async()=>{try{if(await window.desktop.exportLog())notify('Đã lưu nhật ký Codex trên máy.','success');}catch{notify('Không lưu được nhật ký.','error');}};
for(const b of document.querySelectorAll('#buy-tokens'))b.onclick=async()=>{try{await window.desktop.checkout();}catch{notify('Không mở được trình duyệt.','error');}};
window.addEventListener('hashchange',()=>{if(choose()&&chartData&&chartNeedsReveal){drawChart(true);chartNeedsReveal=false;}window.dispatchEvent(new Event('portal-view'));});choose();range();refresh();
setInterval(()=>{if(!document.hidden)range();},15000);
setInterval(()=>{if(!document.hidden)refresh();},60000);setInterval(()=>{$('clock').textContent=new Date().toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'});},1000);new ResizeObserver(()=>drawChart(false)).observe($('activity-chart'));

$('wallet-login').onclick=async()=>{
  $('wallet-login').disabled=true;
  const poll=setInterval(async()=>{const c=await window.desktop.loginCode();if(c)$('wallet-login-status').textContent='Mã xác nhận: '+c;},700);
  try{await window.desktop.login();await refresh();}
  catch{$('wallet-login-status').textContent='Chưa hoàn tất xác minh tài khoản.';}
  finally{clearInterval(poll);$('wallet-login').disabled=false;}
};
$('copy-device').onclick=async()=>{if(await window.desktop.copyDevice())notify('Đã chép mã thiết bị.','success');};

// Same bucket center, dashed cursor and click-to-journal behavior as the web Dashboard.
function chartTime(t){return new Intl.DateTimeFormat('vi-VN',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Ho_Chi_Minh'}).format(t);}
function selectedInterval(){if(!chosenPoint)return {};const step=(chosenPoint.to-chosenPoint.from)/chosenPoint.count;return {selectionFrom:chosenPoint.from+chosenPoint.slot*step,selectionTo:chosenPoint.from+(chosenPoint.slot+1)*step};}
function pointAt(e){const r=e.currentTarget.getBoundingClientRect(),n=chartData?.series.success.length||60;return Math.min(n-1,Math.max(0,Math.floor((e.clientX-r.left)/r.width*n)));}
function selectPoint(slot){
 if(!chartData)return;chartHover=null;chartAnimationStart=null;
 chosenPoint={slot,from:chartData.from,to:chartData.to,count:chartData.series.success.length};logPage=0;
 location.hash='journal';if(choose()){drawChart(true);chartNeedsReveal=false;window.dispatchEvent(new Event('portal-view'));}else drawChart(false);
 void range();
}
const plot=$('activity-chart');
plot.onpointermove=e=>{chartHover=pointAt(e);chartAnimationStart=null;drawChart(false);};
plot.onpointerleave=()=>{chartHover=null;drawChart(false);};
plot.onclick=e=>selectPoint(pointAt(e));
plot.onfocus=()=>{chartHover??=29;drawChart(false);};plot.onblur=()=>{chartHover=null;drawChart(false);};
plot.onkeydown=e=>{
 const n=chartData?.series.success.length||60;
 if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();chartHover=e.key==='Home'?0:e.key==='End'?n-1:Math.max(0,Math.min(n-1,(chartHover??29)+(e.key==='ArrowLeft'?-1:1)));chartAnimationStart=null;drawChart(false);}
 else if(e.key==='Enter'||e.key===' '){e.preventDefault();selectPoint(chartHover??29);}
 else if(e.key==='Escape'){e.preventDefault();clearPoint();}
};
function clearPoint(){chosenPoint=null;chartHover=null;logPage=0;void range();}
$('clear-point').onclick=clearPoint;

for(const b of document.querySelectorAll('button:not([data-action]):not(#modes button):not(#journal-filter button)'))b.dataset.action='neutral';
for(const id of ['buy-tokens','wallet-login'])$(id).dataset.action='primary';
document.querySelector('#add-tokens button').dataset.action='primary';document.querySelector('#ban-user button').dataset.action='danger';


for(const [key,label] of journalColumns){const box=node('label',''),input=node('input','');input.type='checkbox';input.checked=!hiddenColumns.has(key);input.onchange=()=>{if(input.checked)hiddenColumns.delete(key);else hiddenColumns.add(key);if(journalData)journal(journalData);};box.append(input,node('span',label));$('visible-columns').append(box);}
for(const button of $('journal-filter').children)button.onclick=()=>{logFilter=button.dataset.result;logPage=0;for(const b of $('journal-filter').children)b.setAttribute('aria-pressed',String(b===button));range();};

$('uninstall-app').onclick=async()=>{try{await window.desktop.uninstall();}catch(e){notify(e.message||'Chưa gỡ được ứng dụng.','error');}};
$('nav-toggle').addEventListener('keydown',e=>{if(e.key==='ArrowDown'){e.preventDefault();$('nav-toggle').setAttribute('aria-expanded','true');$('tabs').querySelector('a:not([hidden])')?.focus();}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('nav-toggle').getAttribute('aria-expanded')==='true'){$('nav-toggle').setAttribute('aria-expanded','false');$('nav-toggle').focus();}});
document.addEventListener('pointerdown',e=>{if(!$('tabs').contains(e.target)&&!$('nav-toggle').contains(e.target))$('nav-toggle').setAttribute('aria-expanded','false');});

$('support-group').onclick=()=>window.desktop.support('group');
$('support-developer').onclick=()=>window.desktop.support('developer');
function showRequiredUpdate(value){
 const d=$('required-update');if(!value?.required)return;
 $('desk').inert=true;document.body.dataset.updateRequired='true';
 $('required-update-message').textContent=value.ready?'Bản '+value.version+' đã sẵn sàng. Ứng dụng sẽ tự cập nhật và khởi động lại.':'Phiên bản này cần được cập nhật. '+value.status;
 $('update-agree').disabled=!value.ready;if(!d.open)d.showModal();
}
$('required-update').addEventListener('cancel',e=>e.preventDefault());
$('update-cancel').onclick=()=>window.desktop.quitForUpdate();
$('update-agree').onclick=()=>window.desktop.installUpdate();
window.desktop.onUpdateState?.(showRequiredUpdate);
