'use strict';
const $=id=>document.getElementById(id);
const labels={connected:'Đã kết nối Codex',missing:'Chưa tìm thấy Codex trên máy',timeout:'Codex phản hồi chậm',unavailable:'Chưa kết nối được Codex','signed-out':'Chưa đăng nhập Codex'};
const date=t=>new Date(t).toLocaleString('vi-VN');
let deviceCode=null,mode='now',checking=false,logPage=0,logSequence=0,chartData=null,chartFrame=0,logFilter='all';
let activeView=null,chartNeedsReveal=false,chartAnimationStart=null,chartHover=null,chosenPoint=null,lastAllTimeTotal=null;
const usageFields=['input_tokens','output_tokens','reasoning_output_tokens','total_tokens'];
function node(tag,text,className){const n=document.createElement(tag);n.textContent=text;if(className)n.className=className;return n;}
const tabs={overview:'Tổng quan',journal:'Nhật ký',users:'Quản trị',settings:'Cài đặt',support:'Hỗ trợ'};
for(const [name,title] of Object.entries(tabs)){const a=node('a',title);a.href='#'+name;if(name==='users')a.hidden=true;$('tabs').append(a);}
function choose(){
  const requested=location.hash.slice(1),name=Object.hasOwn(tabs,requested) && (requested!=='users' || !$('tabs').querySelector('[href="#users"]').hidden)?requested:'overview';
  if(activeView===name)return false;if(name==='overview'&&chosenPoint){chosenPoint=null;chartHover=null;logPage=0;}activeView=name;chartNeedsReveal=name==='overview'||name==='journal';
  for(const p of document.querySelectorAll('[data-panel]'))p.hidden=p.dataset.panel!==name;
  for(const a of $('tabs').children){if(a.hash==='#'+name)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');}
  window.scrollTo({top:0,behavior:'instant'});$('desk').scrollTop=0;
  for(const scroller of document.querySelectorAll('.history-scroll'))scroller.scrollTop=0;
  if(name==='journal'){
    $('journal-tools').prepend($('request-wave'));
    $('request-wave').querySelector('.journal-chart-toolbar').prepend($('modes'));
  }else{
    $('overview-report').prepend($('request-wave'));
    $('request-wave').querySelector('figcaption').append($('modes'));
  }
  $('desk').toggleAttribute('data-overview',name==='overview');$('nav-current').textContent=tabs[name];$('nav-toggle').setAttribute('aria-expanded','false');
  if(name==='settings')void refresh();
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
const journalColumns=[['result','Kết quả'],['id','Mã yêu cầu'],['at','Thời điểm'],['input_tokens','Đầu vào'],['output_tokens','Đầu ra'],['reasoning_output_tokens','Suy luận'],['total_tokens','Tổng token']];
const hiddenColumns=new Set(['reasoning_output_tokens']);
const selectedRows=new Set();
const resultLabels={success:'Thành công',error:'Lỗi',unknown:'—'};
const datePart=new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'});
const timePart=new Intl.DateTimeFormat('vi-VN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Asia/Ho_Chi_Minh'});
let journalData,menuRow;

function syncSelection(){
  const boxes=$('usage').querySelectorAll('tbody input[type=checkbox]');
  for(const box of boxes){
    box.checked=selectedRows.has(box.value);
    box.closest('tr').toggleAttribute('data-selected',box.checked);
  }
  const all=$('usage').querySelector('thead input');
  if(all){
    all.checked=boxes.length>0&&selectedRows.size===boxes.length;
    all.indeterminate=selectedRows.size>0&&!all.checked;
    all.disabled=!boxes.length;
  }
  $('delete-logs').hidden=!selectedRows.size;
  $('delete-logs').textContent='Xóa đã chọn ('+compactTokens(selectedRows.size)+')';
  $('clean-logs').hidden=Boolean(selectedRows.size)||!boxes.length;
}

function checkPage(flag){
  selectedRows.clear();
  if(flag)for(const row of journalData.rows)selectedRows.add(row.id);
  syncSelection();
}

async function dismissRows(ids){
  if(!ids.length)return;
  try{
    if(await window.desktop.dismissLogs({scope:journalData.scope,ids})){
      selectedRows.clear();
      await range();
      notify('Đã xóa '+compactTokens(ids.length)+' yêu cầu khỏi nhật ký trên máy.','success');
    }
  }catch(error){notify(error.message,'error');}
}

function closeRowMenu(restore=false){
  $('row-menu').hidden=true;
  if(restore)menuRow?.anchor.focus();
  menuRow=null;
}

function openRowMenu(record,anchor,x,y){
  const menu=$('row-menu');
  menuRow={record,anchor,scope:journalData.scope};
  menu.hidden=false;
  menu.style.left=Math.max(4,Math.min(x,innerWidth-menu.offsetWidth-5))+'px';
  menu.style.top=Math.max(4,Math.min(y,innerHeight-menu.offsetHeight-5))+'px';
  menu.querySelector('button').focus({preventScroll:true});
}

$('clean-logs').onclick=async()=>{
  try{
    if(await window.desktop.cleanJournal(journalData.scope)){selectedRows.clear();logPage=0;await range();notify('Đã dọn nhật ký trên máy.','success');}
  }catch(error){notify(error.message,'error');}
};
$('delete-logs').onclick=()=>dismissRows([...selectedRows]);
$('row-menu').onclick=async event=>{
  const command=event.target.closest('button')?.dataset.command;
  if(!command||!menuRow)return;
  const {record}=menuRow;
  closeRowMenu(true);
  if(command==='detail')showLog(record);
  if(command==='select'){if(selectedRows.has(record.id))selectedRows.delete(record.id);else selectedRows.add(record.id);syncSelection();}
  if(command==='delete')await dismissRows(selectedRows.has(record.id)?[...selectedRows]:[record.id]);
  if(command==='copy'){try{await window.desktop.copyRequest(record.id);notify('Đã chép mã yêu cầu.','success');}catch{notify('Chưa chép được mã yêu cầu.','error');}}
};
document.addEventListener('pointerdown',event=>{if(menuRow&&!$('row-menu').contains(event.target))closeRowMenu();});
$('row-menu').onkeydown=event=>{
  if(event.key==='Escape'){event.preventDefault();closeRowMenu(true);return;}
  const items=[...$('row-menu').querySelectorAll('button')],i=items.indexOf(document.activeElement);
  if(event.key==='Tab'){closeRowMenu(true);return;}
  if(['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();items[(i+(event.key==='ArrowDown'?1:-1)+items.length)%items.length].focus();}
};

function journal(data){
  if(journalData?.scope!==data.scope)selectedRows.clear();
  journalData=data;
  const visibleIds=new Set(data.rows.map(row=>row.id));
  for(const id of selectedRows)if(!visibleIds.has(id))selectedRows.delete(id);
  const table=node('table',''),head=table.createTHead().insertRow(),body=table.createTBody();
  const selection=node('th','','journal-selection'),all=document.createElement('input');
  all.type='checkbox';all.setAttribute('aria-label','Chọn tất cả yêu cầu trên trang');
  all.onchange=()=>checkPage(all.checked);selection.append(all);head.append(selection);
  const columns=journalColumns.filter(([key])=>!hiddenColumns.has(key));
  for(const [,label] of columns){const cell=node('th',label);cell.scope='col';head.append(cell);}
  for(const record of data.rows){
    const tr=body.insertRow(),cb=document.createElement('input');
    tr.dataset.result=record.result||'unknown';
    cb.type='checkbox';cb.value=record.id;cb.setAttribute('aria-label','Chọn yêu cầu '+record.id);
    const pick=tr.insertCell();pick.className='journal-selection';pick.append(cb);
    tr.onclick=()=>{if(selectedRows.has(record.id))selectedRows.delete(record.id);else selectedRows.add(record.id);syncSelection();};
    tr.oncontextmenu=e=>{e.preventDefault();openRowMenu(record,cb,e.clientX,e.clientY);};
    tr.onkeydown=e=>{if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){e.preventDefault();const box=cb.getBoundingClientRect();openRowMenu(record,cb,box.left,box.bottom);}};
    for(const [key] of columns){
      const cell=tr.insertCell();
      if(key==='result'){
        const badge=node('span',resultLabels[record.result]||'—','journal-result');badge.dataset.result=tr.dataset.result;cell.append(badge);
      }else if(key==='id'){
        const action=node('button',record.id,'request-link');action.type='button';action.title=record.id;action.setAttribute('aria-haspopup','dialog');
        action.onclick=e=>{e.stopPropagation();showLog(record);};cell.append(action);
      }else if(key==='at'){
        const at=new Date(record.at);cell.textContent=timePart.format(at);cell.append(node('small',datePart.format(at),'history-date'));
      }else{
        const value=record.usage[key];cell.className='numeric';cell.textContent=(record.estimated&&value!=null?'~':'')+tokenText(value);
      }
    }
  }
  if(!data.rows.length){const cell=table.createTFoot().insertRow().insertCell();cell.colSpan=head.cells.length;cell.textContent='Chưa có yêu cầu khớp bộ lọc.';}
  if(menuRow && (!visibleIds.has(menuRow.record.id)||menuRow.scope!==data.scope))closeRowMenu();
  if(!menuRow)$('usage').replaceChildren(table);
  $('log-count').textContent=compactTokens(data.matched)+' yêu cầu';$('log-count').title=tokenText(data.matched)+' yêu cầu';
  $('journal-pages').hidden=data.matched<=100&&logPage===0;
  $('journal-page').textContent='Trang '+(logPage+1);
  $('log-prev').disabled=logPage===0;$('log-next').disabled=(logPage+1)*100>=data.matched;
  for(const button of $('journal-filter').children){
    const count=data.filters[button.dataset.result]||0,badge=button.querySelector('span');
    badge.textContent=compactTokens(count);badge.title=tokenText(count);
  }
  syncSelection();
}
function showLog(record){window.requestDetails.open(record,journalData.scope);}

const walletState={connected:'Đã xác minh',unlinked:'Chưa liên kết',blocked:'Đã khóa',unavailable:'Chưa kết nối được ví'};
const proxyLabels={
  active:'Đang chạy HuynhHao Server (127.0.0.1:8787)',
  standby:'Đã nối · Chờ kích hoạt tài khoản (Chuyển tiếp trực tiếp)',
  connecting:'Đang tự thiết lập & nối Proxy…',
  unsynced:'Tiến trình đang chạy · Chưa đồng bộ config.toml',
  degraded:'Đã cấu hình config.toml · Tiến trình nền đang dừng',
  disconnected:'Đã tắt (Kết nối trực tiếp OpenAI)',
};
function renderSnapshot(s){
  showRequiredUpdate(s.update);
  const p=s.profile,pr=s.proxy||{},w=s.wallet||{},status=labels[p.status]||labels.unavailable;
  const hasPrAccount=pr.unlimited===true||Number.isSafeInteger(pr.balance);
  const hasWalletAccount=w.unlimited===true||(w.state==='connected'&&Number.isSafeInteger(w.balance));
  const serverAccount=hasPrAccount&&hasWalletAccount
    ? ((pr.unlimited||(!w.unlimited&&(pr.balance??0)>=(w.balance??0)))?pr:w)
    : (hasPrAccount?pr:(hasWalletAccount?w:pr));
  const authBalance=Number.isSafeInteger(serverAccount.balance)?serverAccount.balance:null;
  const isDev=pr.developerVerified===true;
  const isUnlimited=Boolean(isDev || serverAccount.unlimited===true);
  const isBlocked=Boolean(w.state==='blocked' || ['revoked','suspended'].includes(pr.accountState));
  const effectiveRole=isDev?'developer':(pr.accountRole||(w.balance>0?'licensed':'free'));
  const isPaid=!isDev && !isBlocked && effectiveRole==='licensed' && Boolean(isUnlimited || (authBalance!==null && authBalance>0) || (pr.linked && authBalance!==0));
  const accountLabel=isBlocked?'Đã khóa':isDev?'Nhà phát triển':isPaid?'Trả Phí':'Dùng Thử';
  $('account-source').textContent=p.email||status;$('codex-plan').hidden=!p.plan;$('codex-plan').textContent=p.plan?'ChatGPT '+p.plan.charAt(0).toUpperCase()+p.plan.slice(1):'';
  $('status-dot').classList.toggle('online',p.status==='connected' || pr.state==='active');$('status-dot').title=status;
  $('role-badge').textContent=accountLabel;$('role-badge').dataset.role=isBlocked?'blocked':isDev?'developer':isPaid?'licensed':'trial';
  $('current-version').textContent=(s.version||'—')+(s.releaseNotes?.channel==='beta'?' Beta':'');
  $('release-message').replaceChildren(...(s.releaseNotes?.message||[]).map(text=>node('p',text)));
  $('speed').textContent=p.speed===1.5?'x1.5':p.speed===1?'x1':'—';
  $('speed').title=p.speed?'Chế độ tốc độ được cấu hình trong Codex.':'Chưa đọc được chế độ tốc độ từ Codex.';
  for(const key of ['five','week']){
    const v=p[key],meter=$('limit-'+key);meter.value=v??0;const msg=v==null?'Chưa có dữ liệu':v+'% còn lại';
    meter.setAttribute('aria-valuetext',msg);$('out-'+key).textContent=msg;
  }
  const adminTab=$('tabs').querySelector('[href="#users"]');
  if(adminTab.hidden===Boolean(w.admin)){adminTab.hidden=!w.admin;choose();if(!w.admin)window.dispatchEvent(new Event('wallet-signout'));}
  deviceCode=pr.deviceCode||(w.loginReady?w.deviceCode:null)||null;
  $('copy-device').hidden=!deviceCode;$('wallet-login').hidden=w.state!=='unlinked' || !w.loginReady;
  $('wallet-login').disabled=!w.loginReady;
  $('wallet-login-status').textContent='';
  const remainingLabel=isUnlimited?'Vô Hạn':(authBalance!==null && authBalance>0?tokenText(authBalance):'0');
  const facts=[['Mã thiết bị',deviceCode||'Chưa xác minh'],['Loại tài khoản',accountLabel],['Token còn lại',remainingLabel]];
  $('device-facts').replaceChildren(...facts.flatMap(([k,v])=>[node('dt',k),node('dd',v)]));
  renderMultiAgentSettings(pr.multiAgent);
  renderUpdateSettings(s.update);
}

function renderMultiAgentSettings(ma){
  if(!ma)return;
  const specsEl=$('multi-agent-specs');
  const sel=$('multi-agent-select');
  const statusEl=$('multi-agent-status');
  if(specsEl){
    specsEl.textContent=`Cấu hình máy: ${ma.cpuCores||'—'} nhân CPU · ${ma.ramGb||'—'} GB RAM (Mức khuyên dùng tự động: ${ma.recommended||8} tác nhân con)`;
  }
  if(sel && !sel.disabled){
    const val=ma.mode==='off'?'off':(ma.mode==='custom'?String(ma.maxThreads):'auto');
    if([...sel.options].some(o=>o.value===val))sel.value=val;
    else{
      const opt=document.createElement('option');
      opt.value=String(ma.maxThreads);
      opt.textContent=`${ma.maxThreads} tác nhân con (Tuỳ chỉnh)`;
      sel.append(opt);
      sel.value=opt.value;
    }
  }
  if(statusEl){
    statusEl.textContent=ma.enabled===false
      ? 'Đang tắt chế độ Đa tác nhân (Multi-Agent) trong Codex.'
      : `Đang bật tối đa ${ma.maxThreads} tác nhân con song song · Đã kích hoạt bộ điều phối chống rò hạn mức.`;
  }
}

function renderUpdateSettings(u){
  if(!u)return;
  const ch=u.channel==='beta'?'beta':'stable';
  const btnStable=$('channel-stable');
  const btnBeta=$('channel-beta');
  const statusEl=$('update-channel-status');
  const applyBtn=$('apply-update-now');
  if(btnStable)btnStable.setAttribute('aria-pressed',String(ch==='stable'));
  if(btnBeta)btnBeta.setAttribute('aria-pressed',String(ch==='beta'));
  if(applyBtn){
    applyBtn.hidden=!u.ready;
    if(u.ready && u.version)applyBtn.textContent='Cập nhật ngay lên '+u.version;
  }
  if(statusEl){
    const prefix=ch==='beta'?'Beta: ':'Bản thường: ';
    statusEl.textContent=prefix+(u.status||'Tự cập nhật ngầm đang bật.');
  }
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
 if(activeView!=='overview'&&activeView!=='journal')return;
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
  const data=await window.desktop.localLogs({from:valid?a:0,to:valid?b:0,search:$('journal-search').value,offset:logPage*100,filter:logFilter,mode,slot:chosenPoint?.slot,...selectedInterval()});if(id!==logSequence)return;
  for(const [row,values] of [['used-tokens',data.totals],['actual-tokens',data.latest?.usage]]){
    usageFields.forEach((k,i)=>renderTokenCell($(row).children[i+1],values?.[k]));
  }
  $('model').textContent=data.latest?.model||'—';$('effort').textContent=({low:'Thấp',medium:'Trung bình',high:'Cao',xhigh:'Rất cao',ultra:'Ultra'})[data.latest?.effort]||data.latest?.effort||'—';
  $('total-tokens').textContent=tokenText(data.allTimeTotal);$('total-tokens').title=Number.isSafeInteger(data.allTimeTotal)?compactTokens(data.allTimeTotal)+' ('+tokenText(data.allTimeTotal)+' token)':'Chưa có dữ liệu token';
  if(Number.isSafeInteger(data.allTimeTotal)){if(lastAllTimeTotal!==null&&data.allTimeTotal!==lastAllTimeTotal)void refresh();lastAllTimeTotal=data.allTimeTotal;}
  $('chart-help').textContent=compactTokens(data.requestCount)+' yêu cầu · '+(data.scope==='local'?'Nhật ký trên máy':'Dashboard')+' · UTC+7';
  const plottedCount=data.series.success.reduce((a,b)=>a+b,0)+data.series.error.reduce((a,b)=>a+b,0);
  $('plot-empty').hidden=valid&&plottedCount>0;$('plot-empty').textContent=valid?'Chưa có yêu cầu đã ghi nhận kết quả trong khoảng này.':'Chọn thời gian kết thúc sau thời gian bắt đầu.';
  if(logPage>0 && logPage*100>=data.matched){logPage=Math.max(0,Math.ceil(data.matched/100)-1);return range();}
  chartData={...data,from:data.from??a,to:data.to??b};
  for(const [key,at] of [['from',chartData.from],['middle',(chartData.from+chartData.to)/2],['until',chartData.to]])$(key).textContent=valid?timePart.format(at):'—';
  drawChart(chartNeedsReveal);chartNeedsReveal=false;journal(data);$('clear-point').hidden=!chosenPoint;$('point-selection').hidden=!chosenPoint;if(chosenPoint){const interval=selectedInterval();$('point-selection').textContent=chartTime(interval.selectionFrom)+' – '+chartTime(interval.selectionTo);}
  $('activity-chart').setAttribute('aria-label',plottedCount+' yêu cầu có kết quả thành công hoặc lỗi trong khoảng');
 }catch(error){
   if(id!==logSequence)return;
   chartData=null;cancelAnimationFrame(chartFrame);const canvas=$('activity-chart');canvas.getContext('2d').clearRect(0,0,canvas.width,canvas.height);
   $('chart-tip').hidden=true;$('plot-empty').hidden=false;$('plot-empty').textContent='Chưa tải được dữ liệu nhật ký.';
   $('chart-help').textContent=$('plot-empty').textContent;closeRowMenu();journal({scope:null,rows:[],matched:0,filters:{}});
   notify(error.message||'Chưa tải được dữ liệu nhật ký.','error');
 }
}
for(const b of $('modes').children)b.onclick=()=>{chosenPoint=null;chartHover=null;logPage=0;mode=b.dataset.mode;for(const x of $('modes').children)x.setAttribute('aria-pressed',String(x===b));range();};
for(const id of ['chart-day','chart-start','chart-end'])$(id).onchange=()=>{chosenPoint=null;chartHover=null;logPage=0;range();};
$('nav-toggle').onclick=()=>{$('nav-toggle').setAttribute('aria-expanded',String($('nav-toggle').getAttribute('aria-expanded')!=='true'));};
let searchTimer;$('journal-search').oninput=()=>{logPage=0;clearTimeout(searchTimer);searchTimer=setTimeout(range,180);};
$('log-prev').onclick=()=>{logPage=Math.max(0,logPage-1);range();};$('log-next').onclick=()=>{logPage++;range();};
$('export').onclick=async()=>{try{if(await window.desktop.exportLog())notify('Đã lưu nhật ký Codex trên máy.','success');}catch{notify('Không lưu được nhật ký.','error');}};
for(const b of document.querySelectorAll('#buy-tokens'))b.onclick=async()=>{try{await window.desktop.checkout();}catch{notify('Không mở được trình duyệt.','error');}};
window.addEventListener('hashchange',()=>{closeRowMenu();if(choose()&&chartNeedsReveal){if(chartData){drawChart(true);chartNeedsReveal=false;}void range();}window.dispatchEvent(new Event('portal-view'));});choose();range();refresh();
setInterval(()=>{if(!document.hidden)range();},15000);
setInterval(()=>{if(!document.hidden)refresh();},20000);
window.addEventListener('focus',()=>{if(!document.hidden)refresh();});
setInterval(()=>{$('clock').textContent=new Date().toLocaleString('en-GB',{timeZone:'Asia/Ho_Chi_Minh',hour12:false}).replace(', ',' · ');},1000);new ResizeObserver(()=>drawChart(false)).observe($('activity-chart'));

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

for(const b of document.querySelectorAll('button:not([data-action]):not(#modes button):not(#journal-filter button):not(#update-channel-group button):not(#row-menu button):not(#nav-toggle)'))b.dataset.action='neutral';
for(const id of ['buy-tokens','wallet-login'])$(id).dataset.action='primary';
document.querySelector('#add-tokens button').dataset.action='primary';document.querySelector('#ban-user button').dataset.action='danger';


for(const [key,label] of journalColumns){const box=node('label',''),input=node('input','');input.type='checkbox';input.checked=!hiddenColumns.has(key);input.onchange=()=>{if(input.checked)hiddenColumns.delete(key);else hiddenColumns.add(key);if(journalData)journal(journalData);};box.append(input,node('span',label));$('visible-columns').append(box);}
for(const button of $('journal-filter').children)button.onclick=()=>{logFilter=button.dataset.result;logPage=0;for(const b of $('journal-filter').children)b.setAttribute('aria-pressed',String(b===button));range();};

window.confirmAppRemoval=()=>{
  const dialog=$('uninstall-confirm');
  if(dialog.open)return false;
  dialog.returnValue='cancel';
  dialog.showModal();
  return new Promise(resolve=>{
    dialog.addEventListener('close',()=>resolve(dialog.returnValue==='remove'),{once:true});
  });
};
window.desktop.onUninstallError?.(message=>notify(message,'error'));
$('uninstall-app').onclick=async()=>{try{await window.desktop.uninstall();}catch(e){notify(e.message||'Chưa gỡ được ứng dụng.','error');}};
$('nav-toggle').addEventListener('keydown',e=>{if(e.key==='ArrowDown'){e.preventDefault();$('nav-toggle').setAttribute('aria-expanded','true');$('tabs').querySelector('a:not([hidden])')?.focus();}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('nav-toggle').getAttribute('aria-expanded')==='true'){$('nav-toggle').setAttribute('aria-expanded','false');$('nav-toggle').focus();}});
document.addEventListener('pointerdown',e=>{if(!$('tabs').contains(e.target)&&!$('nav-toggle').contains(e.target))$('nav-toggle').setAttribute('aria-expanded','false');});

$('support-group').onclick=()=>window.desktop.support('group');
$('support-developer').onclick=()=>window.desktop.support('developer');
function showRequiredUpdate(state){
 // Silent background updates (Chrome / Discord Side-by-Side model): never show blocking update popups.
 const d=$('required-update');
 if(d?.open)d.close();
 $('desk').inert=false;
 delete document.body.dataset.updateRequired;
 if(state)renderUpdateSettings(state);
}
for(const btn of ['channel-stable','channel-beta']){
 $(btn)?.addEventListener('click',async e=>{
  const next=e.currentTarget.dataset.channel==='beta'?'beta':'stable';
  $('channel-stable').disabled=true;$('channel-beta').disabled=true;
  try{
   const s=await window.desktop.setUpdateChannel(next);
   renderSnapshot(s);
   notify(next==='beta'?'Đã chuyển sang kênh Beta.':'Đã chuyển về kênh Bản thường.','success');
  }catch(err){notify(err.message||'Chưa đổi được kênh cập nhật.','error');}
  finally{$('channel-stable').disabled=false;$('channel-beta').disabled=false;}
 });
}
$('check-updates')?.addEventListener('click',async()=>{
 const btn=$('check-updates');btn.disabled=true;
 try{
  await window.desktop.updates();
  await refresh();
  notify('Đã kiểm tra phiên bản mới nhất.','success');
 }catch(err){notify(err.message||'Chưa kiểm tra được bản cập nhật.','error');}
 finally{btn.disabled=false;}
});
$('apply-update-now')?.addEventListener('click',async()=>{
 const btn=$('apply-update-now');btn.disabled=true;
 try{await window.desktop.installUpdate();}
 catch(err){btn.disabled=false;notify(err.message||'Chưa áp dụng được bản cập nhật.','error');}
});
$('multi-agent-select')?.addEventListener('change',async e=>{
 const sel=e.currentTarget,val=sel.value;
 sel.disabled=true;
 try{
  const payload=val==='off'?{mode:'off'}:(val==='auto'?{mode:'auto'}:{mode:'custom',maxThreads:Number(val)});
  const s=await window.desktop.setMultiAgent(payload);
  renderSnapshot(s);
  notify('Đã cập nhật cấu hình Đa tác nhân (Multi-Agent) cho Codex.','success');
 }catch(err){notify(err.message||'Chưa lưu được cấu hình Đa tác nhân.','error');}
 finally{sel.disabled=false;}
});
$('required-update').addEventListener('cancel',e=>e.preventDefault());
$('update-cancel').onclick=async()=>{
 const r=await window.desktop.quitForUpdate();
 if(r?.dismissed){
  showRequiredUpdate({required:false});
  void refresh();void range();
 }
};
$('update-agree').onclick=async()=>{
 $('update-agree').disabled=true;
 $('required-update-message').textContent='Đang áp dụng bản cập nhật và khởi động lại…';
 try{await window.desktop.installUpdate();}
 catch(e){$('update-agree').disabled=false;$('required-update-message').textContent=e.message||'Chưa áp dụng được bản cập nhật. Vui lòng thử lại.';}
};
window.desktop.onUpdateState?.(showRequiredUpdate);
