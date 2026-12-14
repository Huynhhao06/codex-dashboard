'use strict';
const $=id=>document.getElementById(id);
// Resolve the platform before the first journal read, even with a synchronous demo.
const desktopWindows=/Win/.test(navigator.userAgentData?.platform||navigator.platform);
const desktopMac=!desktopWindows&&/Mac/.test(navigator.platform);
document.documentElement.dataset.platform=desktopWindows?'windows':desktopMac?'mac':'linux';
document.documentElement.dataset.theme=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';

// Only transient positions and lighting coordinates change at runtime.
// Keep these declarations in one stylesheet, including on file:// under CSP.
const liveStyle=(()=>{
  const sheet=new CSSStyleSheet(),rules=new Map();
  document.adoptedStyleSheets=[...document.adoptedStyleSheets,sheet];
  return (element)=>{
    // Reuse each trigger's rule whenever its popover is recreated.
    const selector=element.id?'#'+CSS.escape(element.id):'.'+CSS.escape(element.classList[0]);
    if(!rules.has(selector)){
      const index=sheet.insertRule(selector+'{}',sheet.cssRules.length);
      rules.set(selector,sheet.cssRules[index].style);
    }
    return rules.get(selector);
  };
})();
const labels={connected:'Đã kết nối Codex',missing:'Chưa tìm thấy Codex trên máy',timeout:'Codex phản hồi chậm',unavailable:'Chưa kết nối được Codex','signed-out':'Chưa đăng nhập Codex'};
const date=t=>new Date(t).toLocaleString('vi-VN');
// A direct Journal link opens the current hour. Overview opens the calendar trend.
const initialPeriod=new URLSearchParams(location.search).get('period');
let deviceCode=null,mode=requestTrends.isTrend(initialPeriod)?initialPeriod:
  initialPeriod==='now'||location.hash==='#journal'?'now':'daily',logPage=0,logSequence=0,chartData=null,chartFrame=0,logFilter='all';
let activeView=null,chartNeedsReveal=false,chartAnimationStart=null,chartHover=null,chosenPoint=null,lastAllTimeTotal=null;
const usageFields=['input_tokens','output_tokens','reasoning_output_tokens','total_tokens'];
function node(tag,text,className){const n=document.createElement(tag);n.textContent=text;if(className)n.className=className;return n;}
const tabs={overview:'Tổng quan',journal:'Nhật ký',users:'Quản trị',settings:'Cài đặt',support:'Hỗ trợ'};
for(const [name,title] of Object.entries(tabs)){const a=node('a',title);a.href='#'+name;if(name==='users')a.hidden=true;$('tabs').append(a);}
let permissionsKnown=false;
function choose(){
  const requested=location.hash.slice(1),name=Object.hasOwn(tabs,requested) && (requested!=='users' || !$('tabs').querySelector('[href="#users"]').hidden)?requested:'overview';
  // Keep an initial deep link until the first account check finishes.
  if(permissionsKnown&&requested==='users'&&name!=='users'){
    history.replaceState(history.state,'','#overview');
  }
  if(activeView===name)return false;
  if(name==='overview'&&chosenPoint){
    chosenPoint=chartHover=null;
    beginJournalChange();
  }
  if(activeView!==null&&chartHover!==null){
    chartHover=null;
    showChartReadout(null);
  }
  activeView=name;
  chartNeedsReveal=name==='overview'||name==='journal';
  for(const p of document.querySelectorAll('[data-panel]'))p.hidden=p.dataset.panel!==name;
  for(const a of $('tabs').querySelectorAll('a')){if(a.hash==='#'+name)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');}
  document.querySelector('.proxy-content').scrollTop=0;
  for(const scroller of document.querySelectorAll('.history-scroll'))scroller.scrollTop=0;
  if(name==='journal'){
    $('journal-tools').prepend($('request-wave'));
    $('request-wave').querySelector('.journal-chart-toolbar').prepend($('modes'));
  }else{
    $('overview-report').prepend($('request-wave'));
    $('request-wave').querySelector('figcaption').append($('modes'));
  }
  $('desk').toggleAttribute('data-overview',name==='overview');$('nav-current').textContent=tabs[name];
  if(name==='settings'&&!pendingLogin&&window.settingsCenter)void refresh();
  document.title=tabs[name]+' · Huynh Hảo';
  document.dispatchEvent(new Event('desk-view'));
  return true;
}
const tokenText=v=>Number.isSafeInteger(v)?v.toLocaleString('vi-VN'):'—';
function compactTokens(v){if(!Number.isSafeInteger(v))return '—';for(const [unit,suffix] of [[1e12,'t'],[1e9,'b'],[1e6,'m'],[1e3,'k']]){if(v>=unit-(unit===1e3?0:unit/200000)){return (v/unit).toLocaleString('vi-VN',{maximumFractionDigits:2})+suffix;}}return tokenText(v);}
function renderTokenCell(cell,value){
  cell.textContent=compactTokens(value);
  cell.title=Number.isSafeInteger(value)?tokenText(value)+' token':'Chưa có dữ liệu';
  cell.setAttribute('aria-label',cell.title);
}
const journalColumns=[['result','Kết quả'],['id','Mã yêu cầu'],['at','Thời điểm'],['input_tokens','Đầu vào'],['output_tokens','Đầu ra'],['reasoning_output_tokens','Suy luận'],['total_tokens','Tổng token']];
const defaultHiddenColumns=['reasoning_output_tokens'];
const hiddenColumns=new Set(defaultHiddenColumns);
const selectedRows=new Set();
// Checkbox values stringify numeric IDs. Keep the bridge ID intact through redraws.
const rowIds=new WeakMap();
const resultLabels={success:'Thành công',error:'Lỗi',unknown:'—'};
const datePart=new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'});
const chartDate=new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'2-digit',timeZone:'Asia/Ho_Chi_Minh'});
const timePart=new Intl.DateTimeFormat('vi-VN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Asia/Ho_Chi_Minh'});
let journalData,menuRow,selectionAnchor=null,changingPage=false,editingLogs=false,searchTimer=null;
const journalSearch=$('journal-search');
let journalComposing=false,journalQuery=journalSearch.value;
let journalRevision=0;
const pageSize=100;
const cleanupDialog=$('journal-cleanup');
function invalidateJournal(){
  journalRevision++;
  if(activeView==='journal')invalidateCopy();
  if(cleanupDialog.open)cleanupDialog.close();
  if(logDrawer.open){
    detailOrigin=null;
    logDrawer.close();
    requestFind.reset();
    $('journal-details').replaceChildren();
    if(activeView==='journal')journalGrid.focus({preventScroll:true});
  }
}

$('journal-page').setAttribute('role','status');

function resetSelection(){
  selectedRows.clear();
  selectionAnchor=null;
}

function updateJournalActions(){
  const unavailable=changingPage||editingLogs||!journalData?.rows.length;
  $('clean-logs').disabled=unavailable||Boolean(selectedRows.size);
  updateTableExports();
  if(cleanupDialog.open&&$('clean-logs').disabled)cleanupDialog.close();
  $('delete-logs').disabled=unavailable||!selectedRows.size;
  $('row-menu').querySelector('[data-command=delete]').disabled=unavailable;
  $('log-prev').disabled=changingPage||logPage===0;
  $('log-next').disabled=changingPage||!journalData||(logPage+1)*pageSize>=journalData.matched;
}

// Only a change of results resets selection and scroll. A background read keeps both.
function beginJournalChange(page=0){
  clearTimeout(searchTimer);
  searchTimer=null;
  logSequence++;
  invalidateJournal();
  logPage=page;
  resizePosition=null;
  changingPage=true;
  $('journal-new').hidden=true;
  closeRowMenu();
  resetSelection();
  syncSelection();
  $('usage').setAttribute('aria-busy','true');
  const table=$('usage').querySelector('table');
  if(table){
    if(table.contains(document.activeElement))$('usage').focus({preventScroll:true});
    table.inert=true;
  }
  $('log-count').textContent='Đang tải…';
  $('log-count').removeAttribute('title');
}

function selectRow(id,extend=false){
  if(changingPage)return;
  const selected=!selectedRows.has(id);
  const rows=journalData.rows;
  const anchor=extend&&selectionAnchor!==null?rows.findIndex(row=>row.id===selectionAnchor):-1;
  const end=rows.findIndex(row=>row.id===id);
  if(end<0)return;
  if(anchor===-1)selectionAnchor=id;
  const start=anchor===-1?end:anchor;
  for(let i=Math.min(start,end);i<=Math.max(start,end);i++){
    if(selected)selectedRows.add(rows[i].id);
    else selectedRows.delete(rows[i].id);
  }
  syncSelection();
}

function syncSelection(){
  const boxes=$('usage').querySelectorAll('tbody input[type=checkbox]');
  for(const box of boxes){
    box.checked=selectedRows.has(rowIds.get(box));
    box.closest('tr').toggleAttribute('data-selected',box.checked);
  }
  const all=$('usage').querySelector('thead input');
  if(all){
    all.checked=boxes.length>0&&selectedRows.size===boxes.length;
    all.indeterminate=selectedRows.size>0&&!all.checked;
    all.disabled=!boxes.length;
  }
  const actions=$('selected-actions');
  if(!selectedRows.size&&actions.contains(document.activeElement)&&activeView==='journal'){
    $('usage').focus({preventScroll:true});
  }
  actions.hidden=!selectedRows.size;
  const status=$('selection-status');
  const summary=selectedRows.size?'Đã chọn '+selectedRows.size+' trên '+boxes.length+' yêu cầu trong trang.':'';
  if(status.textContent!==summary)status.textContent=summary;
  $('delete-logs').hidden=!selectedRows.size;
  $('delete-logs').textContent='Xóa đã chọn ('+compactTokens(selectedRows.size)+')';
  $('clean-logs').hidden=Boolean(selectedRows.size)||!boxes.length;
  updateJournalActions();
  if(menuRow){
    const selected=selectedRows.has(menuRow.record.id);
    const menu=$('row-menu');
    menu.querySelector('[data-command=select]').textContent=selected?'Bỏ chọn dòng':'Chọn dòng';
    menu.querySelector('[data-command=delete]').textContent=selected&&selectedRows.size>1
      ?'Xóa '+tokenText(selectedRows.size)+' yêu cầu đã chọn':'Xóa khỏi nhật ký';
  }
}

function checkPage(flag){
  if(changingPage)return;
  resetSelection();
  if(flag)for(const row of journalData.rows)selectedRows.add(row.id);
  syncSelection();
}

async function editJournal(ids){
  if(editingLogs||changingPage||activeView!=='journal'||!journalData?.rows.length)return;
  if(ids && !ids.length)return;
  if(!ids && selectedRows.size)return;
  const {scope}=journalData,revision=journalRevision;
  const current=()=>activeView==='journal'&&revision===journalRevision&&scope===journalData?.scope;
  editingLogs=true;
  updateJournalActions();
  try{
    const result=ids?await window.desktop.dismissLogs({scope,ids}):await window.desktop.cleanJournal(scope);
    if(!current()||result===false||result?.canceled||result?.cancelled)return;
    if(result?.ok===false||result?.success===false||result?.error||result?.deleted===false){
      notify('Chưa xóa được dữ liệu trong nhật ký.','error');
      return;
    }
    // An unrecognized reply is not proof of deletion. Leave the selection intact.
    if(result!==true&&result?.ok!==true&&result?.success!==true&&result?.deleted!==true){
      notify('Chưa rõ kết quả xóa. Hãy làm mới nhật ký để kiểm tra.','warning');
      return;
    }
    if(ids){
      for(const id of ids)selectedRows.delete(id);
      if(ids.includes(selectionAnchor))selectionAnchor=null;
      syncSelection();
    }else beginJournalChange();
    notify(ids?'Đã xóa '+tokenText(ids.length)+' yêu cầu khỏi nhật ký.':'Đã dọn các yêu cầu khớp bộ lọc.','success');
    await range();
  }catch{
    if(current())notify('Chưa cập nhật được nhật ký.','error');
  }finally{
    editingLogs=false;
    updateJournalActions();
  }
}

// Rows are rebuilt on refresh. Remember the request and control, not a detached node.
function journalOrigin(record,control){
  return {id:record.id,scope:journalData.scope,link:control?.matches('.request-link')};
}
function restoreJournalFocus(origin){
  if(!origin||activeView!=='journal')return;
  const table=$('usage');
  let target=table;
  if(origin.scope===journalData?.scope){
    const box=[...table.querySelectorAll('tbody input[type=checkbox]')].find(el=>rowIds.get(el)===origin.id);
    if(box)target=(origin.link&&box.closest('tr').querySelector('.request-link'))||box;
  }
  target.focus({preventScroll:true});
  if(target!==table){
    const bounds=table.getBoundingClientRect(),rect=target.getBoundingClientRect();
    const header=table.querySelector('thead')?.offsetHeight||0;
    if(rect.top<bounds.top+header||rect.bottom>bounds.bottom||rect.left<bounds.left||rect.right>bounds.right){
      target.scrollIntoView({block:'nearest',inline:'nearest'});
    }
  }
}

function closeRowMenu(restore=false){
  const origin=menuRow?.origin;
  menuRow=null;
  $('row-menu').hidden=true;
  if(restore)restoreJournalFocus(origin);
}

// DOM rects use viewport pixels. Preview zoom changes the fixed-position coordinate space.
function previewZoom(){
  return Number(document.documentElement.dataset.previewScale)/100||1;
}
function openRowMenu(record,anchor,x,y){
  const menu=$('row-menu');
  if(changingPage)return;
  const row=anchor.closest('tr');
  menuRow={record,origin:journalOrigin(record,anchor),row,position:row.getBoundingClientRect()};
  syncSelection();
  menu.hidden=false;
  const zoom=previewZoom();
  liveStyle(menu).left=Math.max(4,Math.min(x/zoom,innerWidth/zoom-menu.offsetWidth-5))+'px';
  liveStyle(menu).top=Math.max(4,Math.min(y/zoom,innerHeight/zoom-menu.offsetHeight-5))+'px';
  menu.querySelector('button').focus({preventScroll:true});
}

// A fixed menu must not act on a row that has moved away from it.
function checkRowMenu(){
  if(!menuRow)return;
  const {row,position}=menuRow;
  const rect=row.getBoundingClientRect();
  if(Math.abs(rect.top-position.top)<1&&Math.abs(rect.left-position.left)<1)return;
  const hadFocus=$('row-menu').contains(document.activeElement);
  closeRowMenu();
  if(hadFocus)$('usage').focus({preventScroll:true});
}
document.addEventListener('scroll',checkRowMenu,{capture:true,passive:true});

// Only show a confirmation for a positive host acknowledgement. A void
// response may come from an earlier bridge with no completion signal.
const copyCommand=$('row-menu').querySelector('[data-command=copy]');
const copyShortcut=desktopMac?'Meta+C':'Control+C';
copyCommand.querySelector('kbd').textContent=desktopMac?'⌘C':'Ctrl+C';
copyCommand.setAttribute('aria-keyshortcuts',copyShortcut);
let copyRevision=0,copyNotice=null;
function invalidateCopy(){
  copyRevision++;
  copyNotice?.remove();
  copyNotice=null;
}
document.addEventListener('desk-view',invalidateCopy);

async function copyCode(button,subject,write){
  if(button.disabled||button.hidden)return;
  invalidateCopy();
  const revision=copyRevision;
  const focused=button===document.activeElement;
  button.disabled=true;
  button.setAttribute('aria-busy','true');
  let answer;
  try{answer=await write();}
  catch{answer={ok:false};}
  finally{
    button.disabled=false;
    button.removeAttribute('aria-busy');
  }
  if(revision!==copyRevision)return;
  if(focused&&document.activeElement===document.body)button.focus({preventScroll:true});
  if(answer===false||answer?.cancelled||answer?.canceled)return;
  const flags=[answer?.ok,answer?.success,answer?.copied];
  if(answer?.error||flags.includes(false)){
    copyNotice=notify('Chưa chép được '+subject+'. Vui lòng thử lại.','error',$('notices'));
  }else if(answer===true||flags.includes(true)){
    copyNotice=notify('Đã chép '+subject+'.','success',$('notices'));
  }else{
    copyNotice=notify('Chưa thể xác nhận đã chép '+subject+'.','warning',$('notices'));
  }
}
function copyJournalRequest(id){
  if(activeView!=='journal'||changingPage)return;
  return copyCode(copyCommand,'mã yêu cầu',()=>window.desktop.copyRequest(id));
}
function isCopyShortcut(event){
  return !event.defaultPrevented&&!event.isComposing&&event.keyCode!==229&&
    !event.altKey&&!event.shiftKey&&event.key.toLowerCase()==='c'&&
    (desktopMac?event.metaKey&&!event.ctrlKey:event.ctrlKey&&!event.metaKey)&&
    !window.getSelection()?.toString();
}

// After deselecting rows this button may move under the pointer. Opening the
// alert is separate from the only action that can submit a full cleanup.
$('clean-logs').onclick=()=>{
  const trigger=$('clean-logs');
  if(activeView!=='journal'||trigger.disabled||trigger.hidden||cleanupDialog.open)return;
  trigger.focus({preventScroll:true});
  cleanupDialog.showModal();
};
$('confirm-cleanup').onclick=event=>{
  if(!cleanupDialog.open||event.detail>1)return;
  cleanupDialog.close();
  if($('clean-logs').disabled||$('clean-logs').hidden)return;
  $('usage').focus({preventScroll:true});
  void editJournal(null);
};
$('delete-logs').onclick=()=>editJournal([...selectedRows]);
$('row-menu').onclick=async event=>{
  const command=event.target.closest('button')?.dataset.command;
  if(!command||!menuRow)return;
  const {record,origin}=menuRow;
  closeRowMenu(true);
  if(command==='detail')showLog(record,origin);
  if(command==='select')selectRow(record.id);
  if(command==='delete')await editJournal(selectedRows.has(record.id)?[...selectedRows]:[record.id]);
  if(command==='copy')await copyJournalRequest(record.id);
};
document.addEventListener('pointerdown',event=>{if(menuRow&&!$('row-menu').contains(event.target))closeRowMenu();});
document.addEventListener('focusin',event=>{
  if(menuRow&&!$('row-menu').contains(event.target))closeRowMenu();
});
window.addEventListener('resize',()=>{if(menuRow)closeRowMenu(true);});
$('row-menu').onkeydown=event=>{
  if(menuRow&&isCopyShortcut(event)){
    event.preventDefault();
    if(!event.repeat)copyCommand.click();
    return;
  }
  if(event.key==='Escape'){event.preventDefault();closeRowMenu(true);return;}
  const items=[...$('row-menu').querySelectorAll('button:not(:disabled)')],i=items.indexOf(document.activeElement);
  if(event.key==='Tab'){closeRowMenu(true);return;}
  const destinations={
    Home:0,End:items.length-1,ArrowDown:(i+1)%items.length,ArrowUp:(i+items.length-1)%items.length
  };
  if(Object.hasOwn(destinations,event.key)){
    event.preventDefault();
    items[destinations[event.key]].focus();
  }
};

const journalGrid=$('usage'),newRequests=$('journal-new');
$('clear-rows').onclick=()=>{
  journalGrid.focus({preventScroll:true});
  checkPage(false);
};
// Read rows on demand. Polling replaces the table, and hiding the ID
// column leaves only a checkbox as the keyboard target for each request.
function focusJournalResult(row,checkbox=false){
  const target=(!checkbox&&row.querySelector('.request-link'))||row.querySelector('input');
  if(!target)return;
  target.focus({preventScroll:true});
  const view=journalViewport();
  const box=row.getBoundingClientRect(),control=target.getBoundingClientRect();
  const area=box.height<=view.bottom-view.top?box:control;
  if(area.top<view.top)journalGrid.scrollTop+=Math.floor(area.top-view.top);
  else if(area.bottom>view.bottom)journalGrid.scrollTop+=Math.ceil(area.bottom-view.bottom);
  // In a short window the table can extend below the outer scrollport.
  // Reveal the whole row when it fits, leaving room for the focus ring.
  const bounds=journalGrid.getBoundingClientRect(),rect=target.getBoundingClientRect();
  if(rect.left<bounds.left||rect.right>bounds.right){
    target.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  const content=journalGrid.closest('.proxy-content');
  const outer=content.getBoundingClientRect();
  const top=Math.max(outer.top,document.querySelector('.proxy-topbar').getBoundingClientRect().bottom)+5;
  const bottom=outer.bottom-5;
  const visible=box.height<=Math.min(view.bottom-view.top,bottom-top)?row:target;
  const result=visible.getBoundingClientRect();
  if(result.bottom>bottom)content.scrollTop+=Math.ceil(result.bottom-bottom);
  else if(result.top<top)content.scrollTop+=Math.floor(result.top-top);
  // A pending resize must not undo the user's more recent keyboard move.
  // Save the revealed row now, before the next scroll or resize event.
  resizePosition=null;
  rememberJournalPosition();
}

function navigateJournal(event){
  if(event.metaKey||event.ctrlKey||event.keyCode===229||
     !['ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
  const rows=journalGrid.querySelector('tbody')?.rows;
  if(!rows?.length)return;
  const current=event.target.closest('tbody tr');
  const {key}=event;
  event.preventDefault();
  if(key==='ArrowUp'&&current===rows[0]){
    journalSearch.focus();
    return;
  }
  const index=key==='Home'?0:key==='End'?rows.length-1:
    key==='ArrowDown'?(current?current.sectionRowIndex+1:0):
    (current?current.sectionRowIndex-1:rows.length-1);
  if(rows[index])focusJournalResult(rows[index],event.target.matches('input[type=checkbox]'));
}

journalGrid.addEventListener('keydown',event=>{
  if(event.defaultPrevented||event.isComposing||event.altKey||event.shiftKey||menuRow||
    activeView!=='journal'||changingPage||!journalData?.rows.length)return;
  if(event.target.closest('input:not([type=checkbox]),textarea,select,[contenteditable]'))return;
  navigateJournal(event);
  if(event.defaultPrevented)return;
  const selectAll=event.key.toLowerCase()==='a'&&event.metaKey!==event.ctrlKey;
  const clear=event.key==='Escape'&&!event.metaKey&&!event.ctrlKey&&selectedRows.size;
  if(!selectAll&&!clear)return;
  event.preventDefault();
  if(event.repeat)return;
  if(clear&&chartHover!==null&&!chartKeyboard){
    moveChartCursor(null,false);
    return;
  }
  checkPage(selectAll);
});
newRequests.onclick=()=>{
  resizePosition=null;
  journalGrid.scrollTop=0;
  journalGrid.focus({preventScroll:true});
  newRequests.hidden=true;
};
journalGrid.addEventListener('scroll',()=>{
  if(journalGrid.scrollTop<=0&&!newRequests.hidden){
    if(document.activeElement===newRequests)journalGrid.focus({preventScroll:true});
    newRequests.hidden=true;
  }
  rememberJournalPosition();
},{passive:true});

// The compact layout can more than double a row's height. A pixel scroll
// offset alone would move the reader to a different request. Keep references
// only for the current table. journal() handles replacement by request ID.
let resizePosition=null;
function journalViewport(){
  const grid=journalGrid, bounds=grid.getBoundingClientRect();
  // Wide tables pin individual cells. Compact lists pin the entire header.
  // Its rounded offsetHeight drifts by a pixel during repeated transitions.
  const top=grid.querySelector('thead th').getBoundingClientRect().bottom;
  return {top,bottom:bounds.top+grid.clientTop+grid.clientHeight,
    width:grid.clientWidth,height:grid.clientHeight};
}
function firstVisibleRow(rows,top){
  // Avoid measuring every row on each scroll event.
  let start=0,end=rows.length;
  while(start<end){
    const mid=(start+end)>>>1;
    if(rows[mid].getBoundingClientRect().bottom<=top)start=mid+1;
    else end=mid;
  }
  return start;
}
function rememberJournalPosition(){
  if(activeView!=='journal'||changingPage||!journalData?.rows.length)return;
  const body=journalGrid.querySelector('tbody');
  if(!body||!body.rows.length)return;
  const view=journalViewport();
  // A native scroll adjustment can arrive before the resize notification.
  if(resizePosition&&(view.width!==resizePosition.width||view.height!==resizePosition.height))return;
  const first=body.rows[firstVisibleRow(body.rows,view.top)];
  if(!first||!view.width)return;
  const r=first.getBoundingClientRect();
  const control=body.contains(document.activeElement)?document.activeElement:null;
  const rect=control?.getBoundingClientRect();
  const focused=rect&&rect.bottom>view.top&&rect.top<view.bottom?control:null;
  resizePosition={width:view.width,height:view.height,first,
    fraction:Math.max(0,(view.top-r.top)/Math.max(1,r.height)),
    atTop:journalGrid.scrollTop<=0,
    atBottom:journalGrid.scrollTop>0&&journalGrid.scrollHeight-journalGrid.scrollTop-view.height<=1,
    focused,offset:focused?focused.closest('tr').getBoundingClientRect().top-view.top:0};
}
function restoreJournalPosition(){
  const anchor=resizePosition;
  if(!anchor||activeView!=='journal'||changingPage||!anchor.first.isConnected)return;
  const view=journalViewport();
  if(!view.width||(view.width===anchor.width&&view.height===anchor.height))return;
  resizePosition=null;
  if(anchor.focused&&anchor.focused===document.activeElement){
    const row=anchor.focused.closest('tr').getBoundingClientRect();
    const rect=anchor.focused.getBoundingClientRect();
    const offset=Math.min(Math.max(0,anchor.offset),Math.max(0,view.bottom-view.top-row.height));
    // A long request can be taller than the viewport. Keep its control visible.
    const delta=Math.min(rect.top-view.top,Math.max(rect.bottom-view.bottom,row.top-view.top-offset));
    journalGrid.scrollTop+=delta;
  }else if(anchor.atTop){
    journalGrid.scrollTop=0;
  }else if(anchor.atBottom){
    journalGrid.scrollTop=journalGrid.scrollHeight;
  }else{
    const rect=anchor.first.getBoundingClientRect();
    journalGrid.scrollTop+=Math.round(rect.top-view.top+Math.min(rect.height-1,rect.height*anchor.fraction));
  }
}
journalGrid.addEventListener('focusin',rememberJournalPosition);
document.addEventListener('desk-view',()=>{resizePosition=null;});
new ResizeObserver(()=>{
  restoreJournalPosition();
  rememberJournalPosition();
}).observe(journalGrid);

// Keep the first surviving visible row at its measured offset. A visible keyboard
// or context-menu target takes priority. At the top let new requests stream in.
function readingPosition(visibleIds,focusedId){
  if(activeView!=='journal'||!journalData?.rows.length)return null;
  const preferred=menuRow?.origin.id??focusedId;
  if(journalGrid.scrollTop<=0&&preferred==null)return null;
  const bounds=journalGrid.getBoundingClientRect();
  const start=journalGrid.querySelector('thead th').getBoundingClientRect().bottom;
  const rows=journalGrid.querySelector('tbody').rows;
  let first=null;
  for(let i=firstVisibleRow(rows,start);i<rows.length;i++){
    const id=journalData.rows[i].id;
    if(!visibleIds.has(id))continue;
    const rect=rows[i].getBoundingClientRect();
    if(rect.top>=bounds.bottom)break;
    if(rect.bottom<=start)continue;
    const position={id,offset:rect.top-bounds.top};
    if(id===preferred)return position;
    if(!first)first=position;
    if(preferred==null)break;
  }
  return journalGrid.scrollTop>0?first:null;
}

function journal(data){
  const scopeChanged=journalData?.scope!==data.scope;
  const resetScroll=changingPage||scopeChanged;
  // A pending refresh can finish in the same frame as a layout change.
  if(!resetScroll)restoreJournalPosition();
  resizePosition=null;
  changingPage=false;
  $('usage').removeAttribute('aria-busy');
  if(scopeChanged){
    invalidateJournal();
    resetSelection();
  }
  const visibleIds=new Set(data.rows.map(row=>row.id));
  const focused=document.activeElement;
  const inTable=$('usage').contains(focused)&&focused!==$('usage');
  const focusedId=inTable&&!scopeChanged?rowIds.get(focused.closest('tbody tr')?.querySelector('input')):null;
  const position=resetScroll?null:readingPosition(visibleIds,focusedId);
  const arrived=logPage===0&&!resetScroll&&journalData?.rows.length&&data.rows.length&&
    !journalData.rows.some(row=>row.id===data.rows[0].id);
  journalData=data;
  if(logDrawer.open&&detailOrigin)syncRequestPager();
  let anchorRow=null,menuTarget=null;
  let nextFocus=null;
  for(const id of selectedRows)if(!visibleIds.has(id))selectedRows.delete(id);
  if(!visibleIds.has(selectionAnchor))selectionAnchor=null;
  const table=node('table',''),head=table.createTHead().insertRow(),body=table.createTBody();
  // The same cells become a stacked list in a narrow window. Explicit roles
  // preserve table navigation in engines that infer semantics from display.
  table.setAttribute('role','table');
  table.tHead.setAttribute('role','rowgroup');
  body.setAttribute('role','rowgroup');
  head.setAttribute('role','row');
  const selection=node('th','','journal-selection'),all=document.createElement('input');
  selection.setAttribute('role','columnheader');
  all.type='checkbox';all.setAttribute('aria-label','Chọn tất cả yêu cầu trên trang');
  all.title='Chọn tất cả yêu cầu trên trang ('+(desktopMac?'⌘A':'Ctrl+A')+')';
  all.onchange=()=>checkPage(all.checked);
  const pageLabel=node('label','');
  pageLabel.append(all,node('span','Chọn cả trang','journal-pick-label'));
  selection.append(pageLabel);
  head.append(selection);
  if(inTable&&focused.closest('thead'))nextFocus=all;
  const columns=journalColumns.filter(([key])=>!hiddenColumns.has(key));
  table.dataset.metrics=columns.filter(([key])=>usageFields.includes(key)).length;
  for(const [,label] of columns){
    const cell=node('th',label);
    cell.scope='col';
    cell.setAttribute('role','columnheader');
    head.append(cell);
  }
  for(const record of data.rows){
    const tr=body.insertRow(),cb=document.createElement('input');
    if(position&&record.id===position.id)anchorRow=tr;
    if(menuRow&&menuRow.origin.scope===data.scope&&menuRow.origin.id===record.id)menuTarget={record,row:tr};
    tr.setAttribute('role','row');
    tr.dataset.result=record.result||'unknown';
    if(inTable&&!nextFocus&&record.id===focusedId)nextFocus=cb;
    rowIds.set(cb,record.id);
    cb.type='checkbox';cb.value=record.id;cb.setAttribute('aria-label','Chọn yêu cầu '+record.id);
    const pick=tr.insertCell();pick.className='journal-selection';pick.append(cb);
    pick.setAttribute('role','cell');
    tr.onclick=event=>{
      if(changingPage)return;
      cb.focus({preventScroll:true});
      selectRow(record.id,event.shiftKey);
    };
    cb.onkeydown=event=>{
      if(event.defaultPrevented||event.isComposing||event.keyCode===229||event.ctrlKey||event.metaKey||event.altKey)return;
      if(event.key==='Enter'&&!event.shiftKey){
        event.preventDefault();
        if(!event.repeat)showLog(record,journalOrigin(record,cb));
      }else if(event.shiftKey&&event.key===' '){
        event.preventDefault();
        if(!event.repeat)selectRow(record.id,true);
      }
    };
    tr.oncontextmenu=e=>{
      e.preventDefault();
      const anchor=e.target.closest('input,.request-link')||cb;
      openRowMenu(record,anchor,e.clientX,e.clientY);
    };
    tr.onkeydown=e=>{
      if(e.target.matches('.request-link')&&isCopyShortcut(e)){
        e.preventDefault();
        if(!e.repeat)void copyJournalRequest(record.id);
        return;
      }
      if(e.key!=='ContextMenu'&&!(e.shiftKey&&e.key==='F10'))return;
      e.preventDefault();
      const anchor=e.target.closest('input,.request-link')||cb;
      const box=anchor.getBoundingClientRect();
      openRowMenu(record,anchor,box.left,box.bottom);
    };
    for(const [key,label] of columns){
      const cell=tr.insertCell();
      cell.setAttribute('role','cell');
      cell.dataset.field=key;
      if(key==='result'){
        const badge=node('span',resultLabels[record.result]||'—','journal-result');badge.dataset.result=tr.dataset.result;cell.append(badge);
      }else if(key==='id'){
        const action=node('button',record.id,'request-link');action.type='button';action.title=record.id;action.setAttribute('aria-haspopup','dialog');
        if(nextFocus===cb&&focused.matches('.request-link'))nextFocus=action;
        action.setAttribute('aria-keyshortcuts','Shift+F10 '+copyShortcut);
        action.onclick=e=>{
          e.stopPropagation();
          // WebKit can leave the previously clicked control focused when opening
          // a dialog. Make this request the native focus return target.
          action.focus({preventScroll:true});
          showLog(record,journalOrigin(record,action));
        };
        cell.append(action);
      }else if(key==='at'){
        const at=recordDate(record.at);
        if(Number.isNaN(at.getTime()))cell.textContent='—';
        else{
          cell.textContent=timePart.format(at);
          cell.append(node('small',datePart.format(at),'history-date'));
        }
      }else{
        const value=record.usage?.[key];
        cell.className='numeric';
        cell.dataset.caption=label;
        cell.textContent=(record.estimated&&Number.isSafeInteger(value)?'~':'')+tokenText(value);
        if(cell.textContent.length>8)tr.dataset.longValues='';
      }
    }
  }
  if(!data.rows.length){
    const cell=table.createTFoot().insertRow().insertCell();
    cell.colSpan=head.cells.length;
    cell.textContent=data.unavailable||'Chưa có yêu cầu khớp bộ lọc.';
  }
  journalGrid.replaceChildren(table);
  if(resetScroll){
    newRequests.hidden=true;
    journalGrid.scrollTop=0;
  }else if(arrived&&anchorRow)newRequests.hidden=false;
  if(menuRow){
    if(menuTarget)Object.assign(menuRow,menuTarget);
    else closeRowMenu(true);
  }
  $('log-count').textContent=data.unavailable?'Chưa có dữ liệu':compactTokens(data.matched)+' yêu cầu';
  $('log-count').title=data.unavailable?'':tokenText(data.matched)+' yêu cầu';
  $('journal-pages').hidden=Boolean(data.unavailable)||(data.matched<=pageSize&&logPage===0);
  $('journal-page').textContent='Trang '+(logPage+1);
  const pages=tokenText(Math.max(1,Math.ceil(data.matched/pageSize)));
  $('journal-page').dataset.pages=pages;
  $('journal-page').setAttribute('aria-label','Trang '+(logPage+1)+' trên '+pages);
  for(const button of $('journal-filter').children){
    const count=data.unavailable?null:(data.filters[button.dataset.result]||0),badge=button.querySelector('span');
    badge.textContent=compactTokens(count);badge.title=tokenText(count);
  }
  syncSelection();
  if(anchorRow){
    const offset=anchorRow.getBoundingClientRect().top-journalGrid.getBoundingClientRect().top;
    journalGrid.scrollTop+=offset-position.offset;
  }
  if(journalGrid.scrollTop<=0)newRequests.hidden=true;
  checkRowMenu();
  if(inTable&&!menuRow)(nextFocus&&!nextFocus.disabled?nextFocus:$('usage')).focus({preventScroll:true});
  rememberJournalPosition();
}
const logDrawer=$('log-drawer'),requestPager=$('request-pager');
const previousRequest=$('request-before'),nextRequest=$('request-after');
previousRequest.title='Yêu cầu trước ('+(desktopMac?'⌥↑':'Alt+↑')+')';
nextRequest.title='Yêu cầu tiếp theo ('+(desktopMac?'⌥↓':'Alt+↓')+')';
let detailOrigin=null;

// Resolve a request by its original typed ID, never by its old row number.
// A live refresh may reorder the page while the reader is in the drawer.
function requestIndex(){
  if(!detailOrigin||changingPage||!journalData||detailOrigin.scope!==journalData.scope)return -1;
  return journalData.rows.findIndex(row=>row.id===detailOrigin.id);
}
function syncRequestPager(){
  const index=requestIndex(),count=journalData?.rows.length||0;
  const position=$('request-position');
  const hide=count===1&&index===0;
  if(hide&&requestPager.contains(document.activeElement))$('detail-find-toggle').focus({preventScroll:true});
  requestPager.hidden=hide;
  const text=index<0?'—':(index+1)+' / '+count;
  const label=index<0?'Yêu cầu không còn trên trang này':'Yêu cầu '+(index+1)+' trên '+count+' trong trang';
  if(position.textContent!==text)position.textContent=text;
  position.title=label;
  position.setAttribute('aria-label',label);
  for(const [button,disabled] of [[previousRequest,index<=0],[nextRequest,index<0||index>=count-1]]){
    button.setAttribute('aria-disabled',String(disabled));
    button.tabIndex=disabled?-1:0;
  }
}
function showLog(record,origin,adjacent=false){
  if(activeView!=='journal'||changingPage||!journalData||origin.scope!==journalData.scope)return;
  detailOrigin=origin;
  syncRequestPager();
  window.requestDetails.open(record,journalData.scope,adjacent);
}
function stepRequest(step){
  if(!logDrawer.open||activeView!=='journal')return;
  const index=requestIndex();
  if(index<0)return;
  const record=journalData.rows[index+step];
  if(!record)return;
  const control=step<0?previousRequest:nextRequest;
  control.focus({preventScroll:true});
  showLog(record,{...detailOrigin,id:record.id},true);
}
previousRequest.onclick=()=>stepRequest(-1);
nextRequest.onclick=()=>stepRequest(1);
logDrawer.addEventListener('keydown',e=>{
  if(!detailOrigin||e.defaultPrevented||!e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||
    e.isComposing||e.keyCode===229||e.target.closest('input,textarea,select,[contenteditable]'))return;
  if(e.key!=='ArrowUp'&&e.key!=='ArrowDown')return;
  e.preventDefault();
  if(!e.repeat)stepRequest(e.key==='ArrowUp'?-1:1);
});
logDrawer.addEventListener('close',()=>{
  if(logDrawer.open)return;
  const origin=detailOrigin;
  detailOrigin=null;
  requestPager.hidden=true;
  // Native dialog restoration returns to the opener, which may now be
  // several requests away. Don't steal focus from unrelated controls.
  const focused=document.activeElement;
  if(focused===document.body||logDrawer.contains(focused)||journalGrid.contains(focused)){
    restoreJournalFocus(origin);
  }
});
document.addEventListener('desk-view',()=>{
  if(activeView==='journal')return;
  newRequests.hidden=true;
  if(journalData){
    invalidateJournal();
    resetSelection();
    syncSelection();
  }
  detailOrigin=null;
  if($('log-drawer').open)$('log-drawer').close();
});

let pendingLogin=null,accountEmail=null,journalIdentity=null,checking=null,reconnectTimer=0,linkRevision=0;

function loginStatus(message='',state='',offerCheck=false){
  const output=$('wallet-login-status'),check=$('wallet-login-check');
  const label=state==='code'?'Mã xác nhận ':'';
  $('wallet-link-panel').hidden=!message;
  check.hidden=!offerCheck;
  if(output.dataset.state===state&&output.textContent===label+message)return;
  output.dataset.state=state;
  if(state==='code')output.replaceChildren(node('span',label),node('strong',message));
  else output.textContent=message;
}

function finishLinkCheck(attempt,ticket){
  if(!ticket||attempt.check!==ticket)return;
  attempt.check=null;
  $('wallet-login-check').removeAttribute('aria-busy');
  $('wallet-login-check').removeAttribute('aria-disabled');
}

function stopLoginPolling(attempt){
  finishLinkCheck(attempt,attempt.check);
  clearTimeout(attempt.timer);
  attempt.timer=null;
  // Invalidate any read still owned by the old view or device.
  attempt.read=null;
}

function canPoll(attempt){
  return pendingLogin===attempt&&!attempt.obsolete&&!attempt.verifying&&!attempt.resuming&&
    !$('wallet-login').hidden&&activeView==='settings'&&!document.hidden;
}

function scheduleCode(attempt,delay=700){
  if(!canPoll(attempt)||attempt.paused||attempt.read||attempt.timer!==null)return;
  attempt.timer=setTimeout(()=>readLoginCode(attempt),delay);
}

async function readLoginCode(attempt){
  attempt.timer=null;
  if(!canPoll(attempt)||attempt.paused||attempt.read)return;
  const read=attempt.read={};
  const current=()=>attempt.read===read&&canPoll(attempt);
  try{
    const code=await boundedRead(window.desktop.loginCode());
    if(!current())return;
    attempt.failures=0;
    if(code)loginStatus(String(code),'code',attempt.slow);
    else if(attempt.slow)loginStatus('Vẫn đang chờ xác nhận liên kết.','pending',true);
    else loginStatus('Đang chờ xác nhận…','pending');
  }catch(error){
    if(!current())return;
    if(error===readTimeout){
      attempt.paused=true;
      loginStatus('Chưa nhận được mã sau 20 giây.','timeout',true);
    }else{
      attempt.failures++;
      loginStatus('Chưa đọc được mã. Đang thử lại…','retry',attempt.slow);
    }
  }finally{
    if(attempt.read===read){
      attempt.read=null;
      scheduleCode(attempt,700*2**Math.min(3,attempt.failures));
    }
  }
}

function presentLogin(attempt){
  if(activeView!=='settings'||document.hidden||$('wallet-login').hidden){
    stopLoginPolling(attempt);
    loginStatus();
    return;
  }
  if(attempt.obsolete){
    loginStatus('Đang chờ lượt liên kết trước kết thúc.','waiting',true);
    return;
  }
  if(attempt.verifying){
    loginStatus('Đang kiểm tra liên kết…','pending');
    return;
  }
  if(attempt.resuming){
    loginStatus('Đang kiểm tra tài khoản…','pending');
    return;
  }
  if(attempt.paused){
    loginStatus('Chưa nhận được mã sau 20 giây.','timeout',true);
    return;
  }
  const state=$('wallet-login-status').dataset.state;
  if(state==='code'||state==='retry')$('wallet-login-check').hidden=!attempt.slow;
  else if(attempt.slow)loginStatus('Vẫn đang chờ xác nhận liên kết.','pending',true);
  else loginStatus('Đang chờ xác nhận…','pending');
  scheduleCode(attempt);
}

function syncAccountActions(email,code,wallet,blocked,missing){
  const button=$('wallet-login');
  const canLink=wallet.state==='unlinked'&&wallet.loginReady&&!blocked;
  const changed=email!==accountEmail||code!==deviceCode;
  if(changed)invalidateCopy();
  // A failed status read is not a new identity. Preserve the journal's own
  // timeout and retry state until the next known identity can be compared.
  const switched=!missing&&journalIdentity&&(email!==journalIdentity.email||code!==journalIdentity.code);
  if(!missing)journalIdentity={email,code};
  accountEmail=email;
  deviceCode=code;
  if(switched){
    // Drop lookup terms and row-specific state before any read for the next
    // account, even if the journal is hidden or the host reuses its scope.
    if(journalComposing)journalSearch.blur();
    journalComposing=false;
    journalQuery=journalSearch.value='';
    chosenPoint=chartHover=null;
    $('clear-point').hidden=$('point-selection').hidden=true;
    $('point-selection').textContent='';
    setResultFilter('all');
    journalData=null;
    renderedPeriod=chartData=lastAllTimeTotal=null;
    journalGrid.replaceChildren();
    if(tokenDialog.open)tokenDialog.close();
    renderUsage();
    document.dispatchEvent(new Event('desk-identity'));
    void range();
  }else if(missing&&(changed||logDrawer.open)){
    invalidateJournal();
    closeRowMenu();
    resetSelection();
    syncSelection();
  }
  $('copy-device').hidden=!code;
  button.hidden=!canLink;
  const attempt=pendingLogin;
  button.disabled=!canLink||Boolean(attempt);
  if(!attempt){
    if(!canLink||changed)loginStatus();
    return;
  }
  if(changed||blocked){
    attempt.obsolete=true;
    stopLoginPolling(attempt);
  }
  if(attempt.verifying&&!attempt.obsolete&&!attempt.confirmed&&wallet.state==='connected'){
    attempt.confirmed=true;
    notify('Đã liên kết tài khoản.','success');
  }
  presentLogin(attempt);
}

async function syncLoginView(){
  const attempt=pendingLogin;
  if(!attempt)return;
  // A snapshot begun in another view cannot authorize showing its code here.
  const view=attempt.resuming={};
  stopLoginPolling(attempt);
  presentLogin(attempt);
  if(activeView!=='settings'||document.hidden||attempt.verifying)return;
  const current=()=>pendingLogin===attempt&&attempt.resuming===view&&!attempt.verifying;
  if(checking)await checking;
  if(!current())return;
  await refresh();
  if(!current())return;
  attempt.resuming=null;
  presentLogin(attempt);
}
document.addEventListener('desk-view',syncLoginView);
document.addEventListener('visibilitychange',syncLoginView);

const percentFormat=new Intl.NumberFormat('vi-VN',{maximumFractionDigits:2});
function quotaValue(raw){
  // The host reports percentage points, never fractions of a whole.
  if(typeof raw==='string'){
    const text=raw.trim();
    if(!/^\d+(?:[.,]\d+)?\s*%?$/.test(text))return null;
    raw=Number(text.replace('%','').replace(',','.'));
  }
  if(!Number.isFinite(raw)||raw<0||raw>100)return null;
  return raw===0?0:raw;
}
function renderQuota(key,raw){
  const meter=$('limit-'+key),output=$('out-'+key);
  const value=quotaValue(raw);
  if(value===null){
    meter.setAttribute('aria-hidden','true');
    meter.removeAttribute('value');
    meter.removeAttribute('aria-valuetext');
    meter.parentElement.dataset.quota='unknown';
    output.textContent='Chưa có dữ liệu';
    output.removeAttribute('title');
    return;
  }
  const percent=value>0&&value<0.01?'<0,01':value>99.99&&value<100?'>99,99':percentFormat.format(value);
  const label=percent+'% còn lại';
  meter.value=value;
  meter.setAttribute('aria-valuetext',label);
  meter.removeAttribute('aria-hidden');
  meter.parentElement.dataset.quota=value===0?'empty':'available';
  if(output.textContent!==label)output.replaceChildren(node('strong',percent+'%'),' còn lại');
  output.title=String(value).replace('.',',')+'% còn lại';
}

// Counts are exact token units. Validate each source before comparing it.
// Keep the journal's signed numeric formatter independent of wallet rules.
function tokenCount(value){
  return Number.isSafeInteger(value)&&value>=0?(value===0?0:value):null;
}
function accessBlocked(s){
  const denied=['blocked','revoked','suspended','banned'];
  return denied.includes(s?.wallet?.state)||denied.includes(s?.proxy?.accountState);
}
function canManage(s){
  return !accessBlocked(s)&&(s?.proxy?.developerVerified===true||s?.wallet?.admin===true);
}
function renderSnapshot(s){
  const missing=!s?.profile||typeof s.profile!=='object'||Array.isArray(s.profile);
  if(!missing)showRequiredUpdate(s.update);
  const snapshot=missing?{}:s;
  const p=snapshot.profile||{},pr=snapshot.proxy||{},w=snapshot.wallet||{};
  const email=typeof p.email==='string'?p.email.trim():'';
  const plan=typeof p.plan==='string'?p.plan.trim():'';
  const status=missing?'Chưa đọc được trạng thái':
    typeof p.status==='string'&&Object.hasOwn(labels,p.status)?labels[p.status]:labels.unavailable;
  const proxyBalance=tokenCount(pr.balance);
  // A device top-up can only affect the signed portal balance for that hardware.
  const walletBalance=w.state==='connected'?tokenCount(w.balance):null;
  const authBalance=pr.deviceCode?proxyBalance:(proxyBalance??walletBalance);
  const isAdmin=canManage(snapshot);
  const isDev=isAdmin&&pr.developerVerified===true;
  const isUnlimited=isDev||pr.unlimited===true||(!pr.deviceCode&&w.state==='connected'&&w.unlimited===true);
  const isBlocked=accessBlocked(snapshot);
  const effectiveRole=pr.accountRole||(walletBalance>0?'licensed':'free');
  const isPaid=!isDev&&!isBlocked&&effectiveRole==='licensed'&&
    (isUnlimited||authBalance>0||(pr.linked===true&&authBalance===null));
  const unknown=missing||(!isUnlimited&&!isBlocked&&authBalance===null&&!pr.accountRole&&!isAdmin&&
    (p.status==='signed-out'||p.status==='unavailable'||w.state==='unavailable'));
  const accountLabel=unknown?'Chưa xác định':isBlocked?'Đã khóa':isDev?'Nhà phát triển':isPaid?'Trả Phí':'Dùng Thử';
  $('account-greeting').textContent=email.split('@')[0]||'Tài khoản';
  $('account-greeting').title=email||status;
  $('settings-email').textContent=email||'Tài khoản';
  $('settings-email').title=email;
  $('connection-text').textContent=status;
  $('connection-text').parentElement.title=status;
  $('account-source').textContent=accountLabel;
  $('codex-plan').hidden=!plan;
  $('codex-plan').textContent=plan?'ChatGPT '+plan.charAt(0).toUpperCase()+plan.slice(1):'';
  $('status-dot').classList.toggle('online',p.status==='connected');$('status-dot').title=status;
  $('role-badge').parentElement.hidden=false;
  $('role-badge').textContent=accountLabel;$('role-badge').dataset.role=unknown?'unknown':isBlocked?'blocked':isDev?'developer':isPaid?'licensed':'trial';
  if(!missing){
    $('current-version').textContent=typeof s.version==='string'&&s.version?s.version+(s.releaseNotes?.channel==='beta'?' Beta':'')+(s.releaseNotes?.internalMac?' · Nội bộ Mac':''):'—';
    const messages=s.releaseNotes?.message;
    const lines=Array.isArray(messages)?messages:[messages];
    $('release-message').replaceChildren(...lines.filter(line=>typeof line==='string'&&line.trim()).map(line=>node('p',line)));
  }else if($('current-version').textContent==='…')$('current-version').textContent='—';
  $('speed').textContent=p.speed===1.5?'1,5×':p.speed===1?'1×':'—';
  $('speed').title=p.speed?'Chế độ tốc độ được cấu hình trong Codex.':'Chưa đọc được chế độ tốc độ từ Codex.';
  for(const key of ['five','week'])renderQuota(key,p[key]);
  const adminTab=$('tabs').querySelector('[href="#users"]');
  permissionsKnown=true;
  const hideAdmin=!isAdmin;
  if(adminTab.hidden!==hideAdmin){
    if(hideAdmin&&document.activeElement===adminTab)$('nav-search').focus({preventScroll:true});
    adminTab.hidden=hideAdmin;
    document.dispatchEvent(new Event('desk-permissions'));
    if(hideAdmin)window.dispatchEvent(new Event('wallet-signout'));
  }
  const code=pr.deviceCode||null;
  syncAccountActions(email||null,code,w,isBlocked,missing);
  if(location.hash==='#users'&&choose()){
    if(chartNeedsReveal)void range();
    window.dispatchEvent(new Event('portal-view'));
  }
  const remainingLabel=isBlocked?'Đã khóa':isUnlimited?'Vô hạn':tokenText(authBalance);
  for(const id of ['remaining','settings-remaining']){
    const field=$(id);
    field.textContent=remainingLabel;
    if(remainingLabel==='—')field.title='Chưa có dữ liệu số dư';
    else field.removeAttribute('title');
  }
  // Keep selectable text and the copy button in place across background reads.
  const codeText=deviceCode||'Chưa xác minh';
  if($('device-code').textContent!==codeText)$('device-code').textContent=codeText;
  $('device-code').toggleAttribute('data-verified',Boolean(deviceCode));
  window.settingsCenter?.renderSnapshot(snapshot);

}
// Bound only passive reads. A late host reply cannot update the renderer
// once the race is settled, even when the bridge has no cancellation method.
const readTimeout=Symbol('readTimeout');
const readLimitMs=20000;
async function boundedRead(request,timeout=readLimitMs){
  let timer;
  const deadline=new Promise((_,reject)=>{
    timer=setTimeout(()=>reject(readTimeout),timeout);
  });
  try{return await Promise.race([request,deadline]);}
  finally{clearTimeout(timer);}
}

function refresh(){
  // A single status read and one reconnect timer serve manual and automatic checks.
  if(!checking){
    const quotas=document.querySelector('.proxy-limits');
    quotas.setAttribute('aria-busy','true');
    checking=readSnapshot().finally(()=>{
      quotas.removeAttribute('aria-busy');
      checking=null;
    });
  }
  return checking;
}
async function readSnapshot(){
  // A read started before login settled cannot confirm the resulting account.
  const started=linkRevision;
  clearTimeout(reconnectTimer);
  try{
    const snapshot=await boundedRead(window.desktop.inspect());
    if(started!==linkRevision)return;
    renderSnapshot(snapshot);
    const proxy=snapshot?.proxy;
    if(proxy&&(proxy.state==='connecting'||(proxy.autoConnect!==false&&!proxy.daemonHealthy&&!proxy.lastError))){
      reconnectTimer=setTimeout(()=>{if(!document.hidden)void refresh();},2200);
    }
  }catch(error){
    if(started!==linkRevision)return;
    renderSnapshot(null);
    if(error===readTimeout){
      const label='Tài khoản chưa phản hồi';
      $('connection-text').textContent=label;
      $('connection-text').parentElement.title=label+'. Bấm Làm mới để thử lại.';
      $('status-dot').title=label;
    }
  }
}
// Theme changes can come from the system or the in-app controls.
new MutationObserver(()=>drawChart(false)).observe(document.documentElement,{
  attributes:true,attributeFilter:['data-theme','data-motion']
});
const retryRange=$('retry-range');
retryRange.onclick=()=>{
  if(retryRange.hidden||retryRange.disabled)return;
  document.querySelector('#modes [aria-pressed=true]')?.focus({preventScroll:true});
  void range();
};
function clearPlot(message){
  retryRange.hidden=true;
  cancelAnimationFrame(chartFrame);
  chartData=null;
  chartHover=chartAnimationStart=null;
  const canvas=$('activity-chart'),ctx=canvas.getContext('2d');
  ctx.resetTransform();
  ctx.clearRect(0,0,canvas.width,canvas.height);
  canvas.tabIndex=-1;
  canvas.setAttribute('aria-label',message);
  canvas.setAttribute('aria-describedby','chart-help');
  $('chart-tip').hidden=$('chart-scale').hidden=true;
  canvas.closest('.journal-chart-content').classList.remove('wide-scale');
  $('plot-empty').textContent=message;
  $('plot-empty').hidden=false;
}
// The moving one-hour view is a single period. Paging or polling it should
// leave the current plot readable until its replacement is ready.
let renderedPeriod=null,pendingRead=null,retryAfter=0;
function busyPeriod(busy){
  for(const el of [$('request-wave'),$('token-details').querySelector('.token-scroll')]){
    if(busy)el.setAttribute('aria-busy','true');
    else el.removeAttribute('aria-busy');
  }
}
function loadingPeriod(from,to){
  renderedPeriod=null;
  busyPeriod(true);
  // Never associate rows, filters or page counts with a different period.
  // Keep the pending read active until journal() receives its new result.
  $('usage').replaceChildren(node('p','Đang tải nhật ký…'));
  $('usage').setAttribute('aria-busy','true');
  $('journal-pages').hidden=true;
  $('journal-new').hidden=true;
  $('log-count').textContent='Đang tải…';
  $('log-count').removeAttribute('title');
  for(const badge of $('journal-filter').querySelectorAll('span')){
    badge.textContent='—';
    badge.removeAttribute('title');
  }
  clearPlot('Đang tải số liệu…');
  $('chart-help').textContent='Đang tải yêu cầu trong khoảng đã chọn.';
  renderTimeAxis(from,to);
  $('success-count').textContent=$('error-count').textContent='—';
  renderUsage({allTimeTotal:lastAllTimeTotal});
  $('token-period').textContent=$('token-latest-time').textContent='Đang tải…';
}
function unavailableRange(message,help,invalid=false){
  renderedPeriod=null;
  busyPeriod(false);
  if(!invalid)lastAllTimeTotal=null;
  for(const key of ['from','middle','until']){
    $(key).textContent='—';
    $(key).removeAttribute('title');
  }
  renderUsage({allTimeTotal:lastAllTimeTotal});
  $('success-count').textContent=$('error-count').textContent='—';
  clearPlot(message);
  retryRange.hidden=invalid;
  $('chart-help').textContent=help;
  closeRowMenu(true);
  journal({scope:null,rows:[],matched:0,filters:{},unavailable:help});
}
// A temporary cursor previews other points without moving the journal filter.
function selectedChartSlot(){
  if(activeView!=='journal'||!chosenPoint||!chartData)return null;
  const {mode,from,to,count,slot}=chosenPoint;
  if(mode!==chartData.mode||from!==chartData.from||to!==chartData.to||
     count!==chartData.series.success.length)return null;
  return slot;
}
// Both readouts use the original numeric values. Never parse the rounded table.
const tokenDialog=$('token-details'),tokenInfo=$('token-info');
const tokenColumns=[...document.querySelectorAll('.proxy-token-grid thead th')].slice(1);
const tokenReadouts=['token-used-values','token-latest-values'].map(id=>
  tokenColumns.map(column=>{
    const value=node('dd','—');
    $(id).append(node('dt',column.textContent),value);
    return value;
  })
);
tokenInfo.onclick=()=>{
  if(tokenDialog.open)return;
  tokenInfo.focus({preventScroll:true});
  tokenDialog.showModal();
  tokenDialog.querySelector('.token-scroll').scrollTop=0;
};
document.addEventListener('desk-view',()=>{
  if(activeView!=='overview'&&tokenDialog.open)tokenDialog.close();
});
// The most recent request may also be the first journal row. Avoid implicit
// date coercion of booleans, arrays and objects in either view.
function recordDate(value){
  return new Date(Number.isFinite(value)||typeof value==='string'&&value.trim()?value:NaN);
}
function tokenTimestamp(value){
  const d=recordDate(value);
  return Number.isFinite(d.getTime())?datePart.format(d)+' · '+timePart.format(d):null;
}
const effortLabels={low:'Thấp',medium:'Trung bình',high:'Cao',xhigh:'Rất cao',ultra:'Ultra'};
function renderRuntime(latest){
  const model=typeof latest?.model==='string'?latest.model.trim():'';
  const effort=typeof latest?.effort==='string'?latest.effort.trim():'';
  const key=effort.toLowerCase();
  const name=model.replace(/^gpt[-\s]+(\d+(?:\.\d+)*)(?:-|\s+)(astra|sol)$/i,
    (_,version,family)=>'GPT-'+version+' '+family[0].toUpperCase()+family.slice(1).toLowerCase());
  const level=Object.hasOwn(effortLabels,key)?effortLabels[key]:effort;
  for(const [id,label,title] of [['model',name,model],['effort',level,level]]){
    const field=$(id);
    field.textContent=label||'—';
    if(title)field.title=title;
    else field.removeAttribute('title');
  }
}
function renderUsage(data={},from=data.from,to=data.to){
  const values=[data.totals,data.latest?.usage];
  ['used-tokens','actual-tokens'].forEach((row,index)=>{
    usageFields.forEach((key,i)=>{
      const amount=tokenCount(values[index]?.[key]);
      renderTokenCell($(row).children[i+1],amount);
      const exact=tokenReadouts[index][i],text=tokenText(amount);
      if(exact.textContent!==text)exact.textContent=text;
      if(text==='—')exact.setAttribute('aria-label','Chưa có dữ liệu');
      else exact.removeAttribute('aria-label');
    });
  });
  const start=tokenTimestamp(from),end=tokenTimestamp(to),latest=tokenTimestamp(data.latest?.at);
  const shortEnd=end&&start&&datePart.format(new Date(from))===datePart.format(new Date(to))
    ?timePart.format(new Date(to)):end;
  $('token-period').textContent=start&&end?start+' – '+shortEnd+' UTC+7':'Chưa có dữ liệu thời gian';
  $('token-latest-time').textContent=latest?latest+' UTC+7':'Chưa có dữ liệu thời gian';
  renderRuntime(data.latest);
  const total=$('total-tokens'),count=tokenCount(data.allTimeTotal),text=tokenText(count);
  if(total.textContent!==text)total.textContent=text;
  total.dataset.width=text.length>=18?'wide':text.length>=14?'long':'normal';
  total.title=count!==null
    ?compactTokens(count)+' ('+text+' token)':'Chưa có dữ liệu token';
}
function renderChartData(series,from,to,trend=null){
  const success=series?.success,error=series?.error;
  function sum(values){
    let count=0;
    for(const value of values){
      if(!Number.isSafeInteger(value)||value<0)return NaN;
      count+=value;
    }
    return count;
  }
  const paired=Array.isArray(success)&&Array.isArray(error)&&success.length===error.length;
  const successCount=trend?.totals.success??(paired?sum(success):NaN);
  const errorCount=trend?.totals.error??(paired?sum(error):NaN);
  const plottedCount=successCount+errorCount;
  if(!Number.isSafeInteger(plottedCount)||to<=from){
    // Do not discard valid rows or the token summary if the plot alone is incomplete.
    $('success-count').textContent=$('error-count').textContent='—';
    clearPlot('Chưa đủ dữ liệu để vẽ biểu đồ.');
    return;
  }
  $('success-count').textContent=tokenText(successCount);
  $('error-count').textContent=tokenText(errorCount);
  if(!plottedCount){
    clearPlot('Chưa có yêu cầu đã ghi nhận kết quả trong khoảng này.');
    return;
  }
  retryRange.hidden=true;
  chartData={series,from,to,...trend};
  if(trend){
    $('chart-scale').hidden=true;
    $('chart-help').textContent+=' · Thành công '+tokenText(successCount)+' · Lỗi '+tokenText(errorCount);
  }
  if(chartHover>=success.length)chartHover=null;
  const canvas=$('activity-chart');
  canvas.tabIndex=0;
  canvas.setAttribute('aria-label','Yêu cầu theo thời gian · '+tokenText(plottedCount)+' yêu cầu trên toàn biểu đồ');
  canvas.setAttribute('aria-describedby','chart-help chart-keyboard-help');
  $('plot-empty').hidden=true;
  drawChart(chartNeedsReveal);
  chartNeedsReveal=false;
}
function drawChart(animate=false){
  if(!chartData?.series)return;
  cancelAnimationFrame(chartFrame);
  const canvas=$('activity-chart'),{success,error}=chartData.series,n=success.length;
  if(!n||n!==error.length)return;
  const theme=typeof getComputedStyle==='function'?getComputedStyle(canvas):null;
  const appearance=typeof document!=='undefined'&&document.documentElement.dataset.theme;
  const dark=appearance?appearance==='dark':matchMedia('(prefers-color-scheme: dark)').matches;
  const selection=typeof selectedChartSlot==='function'?selectedChartSlot():
    chosenPoint&&chosenPoint.from===chartData.from?chosenPoint.slot:null;
  const cursor=chartHover??selection;
  if(typeof showChartReadout==='function')showChartReadout(cursor);
  if(typeof document!=='undefined'&&document.documentElement.dataset.motion==='off'){animate=false;chartAnimationStart=null;}
  if(chartData.mode){
    requestTrends.paint(chartData,cursor,animate,dark);
    return;
  }

  // Keep independent heights for both outcomes on the same integer scale.
  const maximum=Math.max(1,...success,...error);
  canvas.closest?.('.journal-chart-content')?.classList.toggle('wide-scale',maximum>=1000);
  const {width:w,height:h}=canvas.getBoundingClientRect();
  if(!w||!h)return;
  const ratio=devicePixelRatio||1,width=Math.round(w*ratio),height=Math.round(h*ratio);
  const ctx=canvas.getContext('2d');
  if(canvas.width!==width||!ctx.setTransform)canvas.width=width;
  if(canvas.height!==height)canvas.height=height;
  if(ctx.setTransform)ctx.setTransform(width/w,0,0,height/h,0,0);
  else ctx.scale(width/w,height/h);
  const ticks=Math.min(maximum,h<110?2:4),peak=Math.ceil(maximum/ticks)*ticks;
  const scale=$('chart-scale'),gridKey=peak+'-'+ticks;
  if(scale?.dataset&&scale.dataset.grid!==gridKey){
    scale.dataset.grid=gridKey;
    scale.replaceChildren(...Array.from({length:ticks+1},(_,i)=>node('span',compactTokens(peak-i*peak/ticks))));
  }
  if(scale)scale.hidden=false;
  const top=10,base=h-3,step=w/n,x=i=>(i+.5)*step,y=v=>base-(base-top)*v/peak;
  const forced=matchMedia('(forced-colors: active)').matches;
  const color=(name,fallback)=>forced?'CanvasText':theme?.getPropertyValue(name).trim()||fallback;
  const primary=color('--chart-success','#5294ff'),secondary=color('--chart-error','#facc00');
  const surface=forced?'Canvas':theme?.getPropertyValue('--surface').trim()||(dark?'#19191b':'#fff');
  const reduce=matchMedia('(prefers-reduced-motion: reduce)');
  if(animate)chartAnimationStart=performance.now();

  function wave(values,ink,dashed){
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0,y(values[0]));
    for(let i=0;i<n;i++)ctx.lineTo(x(i),y(values[i]));
    ctx.lineTo(w,y(values[n-1]));
    ctx.strokeStyle=ink;
    ctx.lineWidth=2;
    if(dashed)ctx.setLineDash([5,4]);
    ctx.stroke();
    if(!forced&&values.some(value=>value>0)){
      ctx.lineTo(w,base);ctx.lineTo(0,base);ctx.closePath();
      ctx.fillStyle=ink;ctx.globalAlpha=.09;ctx.fill();
    }
    ctx.restore();
  }
  function paint(now){
    const progress=chartAnimationStart===null||reduce.matches?1:
      Math.min(1,Math.max(0,(now-chartAnimationStart)/840));
    ctx.clearRect(0,0,w,h);
    ctx.save();
    ctx.strokeStyle=forced?'GrayText':dark?'#ffffff24':'#1c1c1e17';
    ctx.lineWidth=h/height;
    ctx.beginPath();
    for(let i=0;i<=ticks;i++){
      const row=(Math.floor(y(i*peak/ticks)*height/h)+.5)*h/height;
      ctx.moveTo(0,row);ctx.lineTo(w,row);
    }
    ctx.stroke();
    ctx.save();
    ctx.beginPath();ctx.rect(0,0,w*(1-(1-progress)**3),h);ctx.clip();
    ctx.lineJoin='round';ctx.lineCap='round';
    wave(success,primary,false);
    wave(error,secondary,forced);
    ctx.restore();
    if(selection!=null){
      ctx.fillStyle=primary;ctx.globalAlpha=.12;ctx.fillRect(selection*step,top,step,base-top);ctx.globalAlpha=1;
    }
    if(cursor!=null&&cursor>=0&&cursor<n){
      const cx=x(cursor);
      ctx.save();
      ctx.beginPath();ctx.setLineDash([4,4]);ctx.strokeStyle=forced?'CanvasText':dark?'#ffffff85':'#1c1c1e85';ctx.lineWidth=1;
      ctx.moveTo(cx,top);ctx.lineTo(cx,base);ctx.stroke();
      ctx.restore();
      if(ctx.arc)for(const [value,ink] of [[success[cursor],primary],[error[cursor],secondary]]){
        ctx.beginPath();ctx.arc(cx,y(value),3.5,0,Math.PI*2);
        ctx.fillStyle=ink;ctx.fill();ctx.lineWidth=1.5;ctx.strokeStyle=surface;ctx.stroke();
      }
    }
    ctx.restore();
    if(progress<1)chartFrame=requestAnimationFrame(paint);
    else chartAnimationStart=null;
  }
  chartFrame=requestAnimationFrame(paint);
}
async function range(){
 if(activeView!=='overview'&&activeView!=='journal')return;
 // A manual refresh also services any pending query. Never read an IME draft.
 clearTimeout(searchTimer);
 searchTimer=null;
 if(!journalComposing)journalQuery=journalSearch.value;
 const now=Date.now();
 const day=$('chart-day'),start=$('chart-start'),end=$('chart-end');
 const trend=requestTrends.isTrend(mode);
 const calendar=trend?requestTrends.bounds(mode,now):null;
 $('date-pick').hidden=trend||mode==='now';$('day-field').hidden=mode!=='day';$('hour-field').hidden=mode!=='hour';
 const parse=v=>Date.parse(v+':00+07:00');
 const a=chosenPoint?chosenPoint.from:trend?calendar.from:mode==='hour'?parse(start.value):mode==='day'?parse(day.value+'T00:00'):now-3600000;
 const b=chosenPoint?chosenPoint.to:trend?calendar.to:mode==='hour'?parse(end.value):mode==='day'?a+86400000:now;
 const valid=Number.isFinite(a)&&Number.isFinite(b)&&b>a,id=++logSequence;
 const endPicker=$('picker-chart-end');
 if(endPicker){
   if(valid){
     endPicker.removeAttribute('aria-invalid');
     endPicker.removeAttribute('aria-describedby');
   }else{
     endPicker.setAttribute('aria-invalid','true');
     endPicker.setAttribute('aria-describedby','plot-empty');
   }
 }
 $('clear-point').hidden=$('point-selection').hidden=!chosenPoint;
 if(!chosenPoint)$('point-selection').textContent='';
 else{
   const interval=selectedInterval();
   $('point-selection').textContent=intervalLabel(interval);
 }
 if(!valid){
   unavailableRange('Chọn thời gian kết thúc sau thời gian bắt đầu.','Điều chỉnh khoảng giờ để xem nhật ký.',true);
   return;
 }
 const period=mode==='now'?mode:mode+'-'+a+'-'+b;
 if(period!==renderedPeriod)loadingPeriod(a,b);
 else if(trend&&!retryRange.hidden){
   // A plot retry does not invalidate an already usable journal.
   clearPlot('Đang tải số liệu…');
   $('request-wave').setAttribute('aria-busy','true');
 }
 pendingRead=id;
 try{
  const query={
    from:a,to:b,search:journalQuery,offset:logPage*pageSize,filter:logFilter,
    mode:trend?'hour':mode,trend:trend?mode:undefined,slot:chosenPoint?.slot,...selectedInterval()
  };
  const deadline=performance.now()+readLimitMs;
  const data=await boundedRead(window.desktop.localLogs(query));
  if(id!==logSequence)return;
  if(logPage>0&&logPage*pageSize>=data.matched){
    beginJournalChange(Math.max(0,Math.ceil(data.matched/pageSize)-1));
    return range();
  }
  renderUsage(data,data.from??a,data.to??b);
  const total=tokenCount(data.allTimeTotal);
  if(total!==null&&lastAllTimeTotal!==null&&total!==lastAllTimeTotal)void refresh();
  lastAllTimeTotal=total;
  $('chart-help').textContent=compactTokens(data.requestCount)+' yêu cầu · '+(data.scope==='local'?'Nhật ký trên máy':'Dashboard')+' · UTC+7';
  // Keep the plot and its journal selection on calendar boundaries even when
  // the host only reports data up to the current instant.
  const from=trend?a:(data.from??a),to=trend?b:(data.to??b);
  renderTimeAxis(from,to);
  // Show the rows and token amounts immediately. Only the chart may need
  // further reads, all within the original deadline.
  journal(data);
  renderedPeriod=period;
  let summary=null;
  if(trend){
    $('token-details').querySelector('.token-scroll').removeAttribute('aria-busy');
    $('request-wave').setAttribute('aria-busy','true');
    const current=()=>id===logSequence&&pendingRead===id&&performance.now()<deadline;
    try{
      if(current()){
        const request=requestTrends.collect(query,data,current);
        summary=await boundedRead(request,Math.max(0,deadline-performance.now()));
      }
    }catch{ /* Keep usable rows if the chart alone cannot be completed. */ }
    if(id!==logSequence)return;
  }
  renderChartData(trend?summary?.series:data.series,from,to,summary);
  if(trend&&!summary)retryRange.hidden=false;
  retryAfter=0;
  busyPeriod(false);
 }catch(error){
   if(id!==logSequence)return;
   retryAfter=Date.now()+15000;
   const message=error===readTimeout?'Nhật ký chưa phản hồi sau 20 giây.':'Chưa tải được dữ liệu nhật ký.';
   unavailableRange(message,'Chưa đọc được nhật ký. Bấm Làm mới để thử lại.');
 }finally{
   if(pendingRead===id)pendingRead=null;
 }
}
function showPeriodControls(){
  const trend=requestTrends.isTrend(mode);
  $('request-wave').toggleAttribute('data-trend',trend);
  for(const b of $('modes').querySelectorAll('[data-mode]')){
    b.hidden=requestTrends.isTrend(b.dataset.mode)!==trend;
    b.setAttribute('aria-pressed',String(b.dataset.mode===mode));
  }
  const toggle=$('period-switch');
  toggle.title=trend?'Chọn giờ hoặc ngày cụ thể':'Xem hằng ngày, hằng tuần hoặc lũy kế';
  toggle.setAttribute('aria-label',toggle.title);
  toggle.querySelector('path').setAttribute('d',trend?
    'M7 2v5m10-5v5M3 10h18M6 5h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3Z':
    'M3 3v18h18M6 16l5-6 4 3 6-8');
}
// Resolve a calendar default only when its control is first opened. The app
// can stay open overnight, and subsequent visits must preserve manual edits.
function setPeriod(next){
  if(next==='day'||next==='hour'){
    const now=Date.now();
    const initial=(id,time,length)=>{
      const field=$(id);
      if(field.value)return;
      field.value=new Date(time+7*3600000).toISOString().slice(0,length);
      field.dispatchEvent(new Event('input'));
    };
    if(next==='day')initial('chart-day',now,10);
    else{
      initial('chart-start',now-3600000,16);
      initial('chart-end',now,16);
    }
  }
  chosenPoint=chartHover=null;
  mode=next;
  showPeriodControls();
  chartNeedsReveal=true;
  beginJournalChange();
  void range();
}
showPeriodControls();
$('period-switch').onclick=()=>setPeriod(requestTrends.isTrend(mode)?'now':'daily');
for(const button of $('modes').querySelectorAll('[data-mode]')){
  button.onclick=()=>setPeriod(button.dataset.mode);
}
for(const id of ['chart-day','chart-start','chart-end'])$(id).onchange=()=>{
  chosenPoint=chartHover=null;
  beginJournalChange();
  void range();
};
function commitJournalSearch(){
  if(journalQuery===journalSearch.value)return;
  journalQuery=journalSearch.value;
  beginJournalChange();
  searchTimer=setTimeout(range,180);
}
journalSearch.addEventListener('compositionstart',()=>{journalComposing=true;});
journalSearch.addEventListener('compositionend',()=>{
  journalComposing=false;
  commitJournalSearch();
});
journalSearch.oninput=event=>{
  if(event.isComposing)journalComposing=true;
  if(!journalComposing)commitJournalSearch();
};
journalSearch.addEventListener('blur',()=>{
  if(!journalComposing)return;
  journalComposing=false;
  journalSearch.value=journalQuery;
});
journalSearch.addEventListener('keydown',event=>{
  if(event.defaultPrevented||journalComposing||event.isComposing||event.keyCode===229||
    event.altKey||event.metaKey||event.ctrlKey||event.shiftKey)return;
  if(event.key==='Escape'){
    event.preventDefault();
    if(event.repeat)return;
    if(!journalSearch.value){journalGrid.focus({preventScroll:true});return;}
    journalSearch.value='';
    commitJournalSearch();
    void range();
  }else if(event.key==='ArrowDown'||event.key==='ArrowUp'){
    // Never move into stale results or cycle back to the bottom on key repeat.
    if(event.repeat||changingPage||searchTimer!==null||journalSearch.value!==journalQuery)return;
    const rows=journalGrid.querySelector('tbody')?.rows;
    if(!rows?.length)return;
    event.preventDefault();
    focusJournalResult(rows[event.key==='ArrowDown'?0:rows.length-1]);
  }else if(event.key==='Enter'&&searchTimer!==null){
    event.preventDefault();
    void range();
  }
});
function changePage(step){
  const page=logPage+step;
  if(changingPage||!journalData||page<0||page*pageSize>=journalData.matched)return;
  $('usage').focus({preventScroll:true});
  beginJournalChange(page);
  void range();
}
$('log-prev').onclick=()=>changePage(-1);
$('log-next').onclick=()=>changePage(1);
// A table download uses just the current rendered page. The desktop's
// exportLog() takes no filters or IDs, so keep its separate menu action.
function updateTableExports(){
  const count=changingPage?0:journalData?.rows.length||0;
  for(const [id,n] of [['export-selected',count?selectedRows.size:0],['export-page',count]]){
    const button=$(id);
    button.querySelector('.export-count').textContent=String(n);
    button.setAttribute('aria-describedby','export-columns');
    if(!n&&button===document.activeElement)button.closest('details').querySelector('summary').focus({preventScroll:true});
    button.disabled=!n||editingLogs;
  }
}
function tableExportRow(record,columns){
  const row={};
  for(const key of columns){
    if(key==='id'){
      row.id=typeof record.id==='string'||Number.isSafeInteger(record.id)?record.id:null;
    }else if(key==='at'){
      const at=recordDate(record.at);
      row.at=Number.isFinite(at.getTime())?at.toISOString():null;
    }else if(key==='result'){
      row.result=['success','error'].includes(record.result)?record.result:'unknown';
    }else if(usageFields.includes(key)){
      const value=record.usage?.[key];
      row[key]=Number.isSafeInteger(value)?value:null;
      if(record.estimated&&row[key]!==null)row.estimated=true;
    }
  }
  return row;
}
function downloadTable(button,selectedOnly){
  const menu=button.closest('details'),trigger=menu.querySelector('summary');
  if(activeView!=='journal'||!menu.open||button.disabled||trigger.hasAttribute('aria-busy')||
    changingPage||editingLogs||!journalData?.rows.length)return;
  const rows=journalData.rows.filter(row=>!selectedOnly||selectedRows.has(row.id));
  if(!rows.length)return;
  const columns=journalColumns.map(([key])=>key).filter(key=>!hiddenColumns.has(key));
  menu.open=false;
  trigger.focus({preventScroll:true});
  try{
    const text=JSON.stringify(rows.map(row=>tableExportRow(row,columns)),null,2);
    const blob=new Blob([text],{type:'application/json;charset=utf-8'});
    const link=document.createElement('a');
    const part=selectedOnly?'da-chon':'trang-'+(logPage+1);
    link.download='nhat-ky-'+part+'-'+rows.length+'.json';
    const url=URL.createObjectURL(blob);
    try{
      link.href=url;
      document.body.append(link);
      link.click();
    }finally{
      link.remove();
      // Give WebKit time to consume the object URL before releasing it.
      setTimeout(()=>URL.revokeObjectURL(url),30000);
    }
  }catch{
    notify('Không tạo được tệp JSON. Vui lòng thử lại.','error',$('notices'));
  }
}
$('export-selected').onclick=event=>downloadTable(event.currentTarget,true);
$('export-page').onclick=event=>downloadTable(event.currentTarget,false);
// Keep each save operation tied to its own control and feedback destination.
// A rejected or cancelled save must never be presented as a completed download.
function bindJsonExport(button,save,{active,feedback,menu=null}){
  const trigger=menu?.querySelector('summary')||button;
  const label=trigger.textContent;
  let pending=false;
  if(menu){
    trigger.addEventListener('click',event=>{if(pending)event.preventDefault();});
  }
  button.onclick=async()=>{
    if(pending||!active()||(menu&&!menu.open))return;
    const revision=journalRevision;
    pending=true;
    if(menu){
      menu.open=false;
      trigger.focus({preventScroll:true});
      button.disabled=true;
    }
    // aria-disabled preserves the keyboard position on a focused detail button.
    trigger.setAttribute('aria-disabled','true');
    trigger.setAttribute('aria-busy','true');
    trigger.textContent='Đang xuất…';
    feedback('pending');
    let result;
    try{
      const response=await save();
      if(response===false||response?.canceled||response?.cancelled)result='cancelled';
      else if(response?.ok===false||response?.success===false||response?.error)result='error';
      else if(response?.saved===false)result='cancelled';
      else if(response===true||response?.ok===true||response?.success===true||response?.saved===true)result='success';
    }catch{
      result='error';
    }finally{
      pending=false;
      if(menu)button.disabled=false;
      trigger.removeAttribute('aria-busy');
      trigger.removeAttribute('aria-disabled');
      trigger.textContent=label;
    }
    if(active()&&revision===journalRevision)feedback(result);
  };
}
const exportLogButton=$('export');
bindJsonExport(exportLogButton,()=>window.desktop.exportLog(),{
  menu:exportLogButton.closest('details'),
  active:()=>activeView==='journal',
  feedback:state=>{
    if(state==='success')notify('Đã lưu nhật ký theo bộ lọc.','success',$('notices'));
    if(state==='error')notify('Không lưu được nhật ký. Vui lòng thử lại.','error',$('notices'));
  }
});

bindAction([$('open-dashboard')],()=>window.desktop.openWebDashboard(),'Không mở được tài khoản trên web.');
bindAction([$('buy-tokens'),$('buy-now')],()=>window.desktop.checkout(),'Không mở được trình duyệt.');
window.addEventListener('hashchange',()=>{closeRowMenu();if(choose()&&chartNeedsReveal){if(chartData){drawChart(true);chartNeedsReveal=false;}void range();}window.dispatchEvent(new Event('portal-view'));});
choose();
void range();
// Wait for all deferred modules, even when inspect() resolves synchronously.
document.addEventListener('DOMContentLoaded',refresh,{once:true});
// A slow read must be allowed to finish before the next automatic poll.
setInterval(()=>{
  if(!document.hidden&&pendingRead!==logSequence&&!changingPage&&Date.now()>=retryAfter)void range();
},15000);
setInterval(()=>{if(!document.hidden)refresh();},20000);
window.addEventListener('focus',()=>{if(!document.hidden)refresh();});
function tickClock(){
  const now=new Date();
  $('clock').textContent=datePart.format(now)+' · '+timePart.format(now);
}
tickClock();
setInterval(tickClock,10000);
// Resize the canvas outside the observer's layout pass, especially in WebKit.
let resizeFrame=0;
new ResizeObserver(()=>{
  if(resizeFrame)return;
  resizeFrame=requestAnimationFrame(()=>{
    resizeFrame=0;
    drawChart(false);
  });
}).observe(document.querySelector('.journal-plot'));

$('wallet-login').onclick=async()=>{
  const button=$('wallet-login');
  if(pendingLogin||button.disabled||button.hidden||activeView!=='settings')return;
  const attempt={timer:null,read:null,failures:0,paused:false,slow:false,verifying:false,obsolete:false};
  pendingLogin=attempt;
  button.disabled=true;
  button.setAttribute('aria-busy','true');
  loginStatus('Đang chờ xác nhận…','pending');
  scheduleCode(attempt);
  const slowTimer=setTimeout(()=>{
    if(pendingLogin!==attempt||attempt.verifying)return;
    attempt.slow=true;
    presentLogin(attempt);
  },readLimitMs);
  try{
    // Only the host can settle a link. No timeout or retry replays this action.
    await window.desktop.login();
    stopLoginPolling(attempt);
    attempt.verifying=true;
    linkRevision++;
    presentLogin(attempt);
    if(checking)await checking;
    await refresh();
    if(attempt.obsolete||button.hidden||attempt.confirmed)loginStatus();
    else loginStatus('Liên kết chưa được xác nhận. Bạn có thể thử lại.','error');
  }catch{
    if(attempt.obsolete||button.hidden)loginStatus();
    else loginStatus('Chưa hoàn tất liên kết. Vui lòng thử lại.','error');
  }finally{
    clearTimeout(slowTimer);
    stopLoginPolling(attempt);
    if(pendingLogin===attempt){
      pendingLogin=null;
      button.removeAttribute('aria-busy');
      button.disabled=button.hidden;
    }
  }
};

$('wallet-login-check').onclick=async()=>{
  const attempt=pendingLogin,check=$('wallet-login-check');
  if(!attempt||attempt.verifying||check.hidden||attempt.check)return;
  const ticket=attempt.check={};
  check.setAttribute('aria-busy','true');
  check.setAttribute('aria-disabled','true');
  try{
    await refresh();
    if(attempt.check!==ticket||!canPoll(attempt))return;
    if(attempt.paused){
      attempt.paused=false;
      loginStatus('Đang kiểm tra mã…','pending',true);
      await readLoginCode(attempt);
    }
  }finally{
    finishLinkCheck(attempt,ticket);
  }
};

function bindAction(buttons,action,errorMessage){
  const run=async event=>{
    if(event.currentTarget.hidden||buttons.some(button=>button.disabled))return;
    for(const button of buttons)button.disabled=true;
    try{await action();}
    catch{notify(errorMessage,'error');}
    finally{for(const button of buttons)button.disabled=false;}
  };
  for(const button of buttons)button.onclick=run;
}
$('copy-device').onclick=()=>{
  if(activeView==='settings'&&deviceCode)
    return copyCode($('copy-device'),'mã thiết bị',()=>window.desktop.copyDevice());
};

// Same bucket center, dashed cursor and click-to-journal behavior as the web Dashboard.
function chartTime(t){return timePart.format(t)+' '+chartDate.format(t);}
function renderTimeAxis(from,to){
  if(requestTrends.isTrend(mode)){requestTrends.axis(from,to);return;}
  const crossesMidnight=datePart.format(from)!==datePart.format(to);
  for(const [key,at] of [['from',from],['middle',(from+to)/2],['until',to]]){
    const label=$(key);
    label.textContent=crossesMidnight?chartTime(at):timePart.format(at);
    label.title=timePart.format(at)+' '+datePart.format(at)+' · UTC+7';
  }
}
const chartSeconds=new Intl.DateTimeFormat('vi-VN',{
  hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZone:'Asia/Ho_Chi_Minh'
});
const chartMillis=new Intl.DateTimeFormat('vi-VN',{
  hour:'2-digit',minute:'2-digit',second:'2-digit',fractionalSecondDigits:3,hourCycle:'h23',timeZone:'Asia/Ho_Chi_Minh'
});
function pointInterval(series,slot,count){
  const step=(series.to-series.from)/count;
  return {
    selectionFrom:series.mode==='cumulative'?series.from:series.from+slot*step,
    selectionTo:slot===count-1?series.to:series.from+(slot+1)*step
  };
}
function intervalLabel({selectionFrom:start,selectionTo:end},compact=false){
  if(requestTrends.isTrend(mode)){
    const first=requestTrends.label(start),last=requestTrends.label(end-1);
    if(first===last)return first;
    return compact?chartDate.format(start)+' – '+chartDate.format(end-1):first+' – '+last;
  }
  const clock=end-start<1000?chartMillis:
    (end-start<60000||start%60000>=1000||end%60000>=1000)?chartSeconds:timePart;
  const first=clock.format(start),last=clock.format(end);
  return datePart.format(start)===datePart.format(end)
    ?first+' – '+last+' · '+chartDate.format(start)
    :first+' '+chartDate.format(start)+' – '+last+' '+chartDate.format(end);
}
function selectedInterval(){
  return chosenPoint?pointInterval(chosenPoint,chosenPoint.slot,chosenPoint.count):{};
}
function showChartReadout(index){
  const tip=$('chart-tip'),canvas=$('activity-chart');
  if(index==null||!chartData||index>=chartData.series.success.length){
    if(!tip.hidden){
      tip.hidden=true;
      canvas.setAttribute('aria-describedby','chart-help chart-keyboard-help');
    }
    return;
  }
  const {success,error}=chartData.series;
  const interval=pointInterval(chartData,index,success.length);
  const compact=chartData.mode&&$('chart-summary').clientWidth<=355;
  const values=[intervalLabel(interval,compact),tokenText(success[index]),tokenText(error[index])];
  for(const [i,id] of ['tip-time','tip-success','tip-error'].entries()){
    const item=$(id);
    if(item.textContent!==values[i])item.textContent=values[i];
  }
  tip.hidden=false;
  if(!canvas.getAttribute('aria-describedby')?.includes('chart-tip')){
    canvas.setAttribute('aria-describedby','chart-tip chart-keyboard-help');
  }
}
function pointAt(e){
 const box=e.currentTarget.getBoundingClientRect(),n=chartData?.series.success.length||60;
 const position=(e.clientX-box.left)/box.width;
 const slot=chartData?.mode?Math.round(position*(n-1)):Math.floor(position*n);
 return Math.min(n-1,Math.max(0,slot));
}
// Moving the shared figure between panels detaches the focused canvas.
// Restore keyboard focus synchronously, before an asynchronous journal read.
function focusJournalChart(){
 if(activeView!=='journal')return;
 const target=chartToggle.getAttribute('aria-expanded')==='false'?chartToggle:
   chartData?plot:document.querySelector('#modes [aria-pressed=true]');
 target?.focus({preventScroll:true});
}
function selectPoint(slot,keyboard=false){
 if(!chartData||!Number.isInteger(slot)||slot<0||slot>=chartData.series.success.length)return;
 chartHover=null;
 chartAnimationStart=null;
 chosenPoint={slot,mode:chartData.mode,from:chartData.from,to:chartData.to,count:chartData.series.success.length};
 beginJournalChange();
 location.hash='journal';
 const moved=choose();
 if(keyboard)focusJournalChart();
 drawChart(moved);
 if(moved){
   chartNeedsReveal=false;
   window.dispatchEvent(new Event('portal-view'));
 }
 void range();
}
// Only Journal can fold the shared plot. Keep its time range, selected slot
// and existing rows intact. ResizeObserver repaints the canvas on expansion.
const chartToggle=$('journal-chart-toggle');
chartToggle.onclick=()=>{
  const expand=chartToggle.getAttribute('aria-expanded')!=='true';
  chartToggle.setAttribute('aria-expanded',String(expand));
  chartToggle.title=expand?'Thu gọn biểu đồ':'Mở rộng biểu đồ';
  chartToggle.setAttribute('aria-label',chartToggle.title);
  if(!expand)moveChartCursor(null,false);
};
const plot=$('activity-chart');
let lastPointerX,lastPointerY,chartKeyboard=false;
document.addEventListener('pointermove',e=>{
  lastPointerX=e.clientX;
  lastPointerY=e.clientY;
},{passive:true});
function moveChartCursor(slot,keyboard){
  chartKeyboard=keyboard;
  if(chartHover===slot&&!chartAnimationStart)return;
  chartHover=slot;
  chartAnimationStart=null;
  drawChart(false);
}
plot.onpointermove=e=>{
  if(!chartData)return;
  // A resize or keyboard scroll can generate a move without any pointer travel.
  if(e.clientX===lastPointerX&&e.clientY===lastPointerY)return;
  moveChartCursor(pointAt(e),false);
};
plot.onpointerleave=()=>{
  if(!chartKeyboard)moveChartCursor(null,false);
};
const cursorSlot=()=>chartHover??selectedChartSlot()??Math.floor((chartData.series.success.length-1)/2);
plot.onclick=e=>{
  if(!chartData)return;
  // Activation without a pointer has no meaningful client coordinates.
  const keyboard=e.detail===0;
  selectPoint(keyboard?cursorSlot():pointAt(e),keyboard);
};
plot.onfocus=()=>{
  if(chartData)moveChartCursor(cursorSlot(),true);
};
plot.onblur=()=>moveChartCursor(null,false);
plot.onkeydown=e=>{
  if(!chartData||e.isComposing||e.altKey||e.ctrlKey||e.metaKey)return;
  const last=chartData.series.success.length-1,index=cursorSlot();
  switch(e.key){
    case 'ArrowLeft':moveChartCursor(Math.max(0,index-1),true);break;
    case 'ArrowRight':moveChartCursor(Math.min(last,index+1),true);break;
    case 'Home':moveChartCursor(0,true);break;
    case 'End':moveChartCursor(last,true);break;
    case 'Enter':case ' ':
      if(!e.repeat)selectPoint(index,true);
      break;
    case 'Escape':clearPoint();break;
    default:return;
  }
  e.preventDefault();
};
// A pointer-only readout can be dismissed without moving focus or clearing filters.
document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.key!=='Escape'||e.isComposing||chartHover===null||chartKeyboard)return;
  if(e.target!==document.body&&e.target.closest('input,textarea,select,dialog,[contenteditable],details[open],[role=menu]'))return;
  moveChartCursor(null,false);
});
function clearPoint(){
  chartHover=null;
  // Dismissing a tooltip alone does not change the journal's results.
  if(!chosenPoint){drawChart(false);return;}
  chosenPoint=null;
  drawChart(false);
  beginJournalChange();
  void range();
}
$('clear-point').onclick=e=>{
  // The clear button disappears. Focus while the chosen point still exists
  // so focusing the chart cannot preview an unrelated middle slot.
  if(e.detail===0)focusJournalChart();
  clearPoint();
};

for(const b of document.querySelectorAll('button:not([data-action]):not(#modes button):not(#journal-filter button):not(#row-menu button):not(#nav-toggle)'))b.dataset.action='neutral';
$('buy-tokens').dataset.action='primary';
document.querySelector('#add-tokens button').dataset.action='primary';document.querySelector('#ban-user button').dataset.action='danger';


const columnInputs=new Map();
const resetColumns=node('button','Đặt lại cột','reset-columns');
resetColumns.type='button';
function syncColumns(){
  for(const [key,input] of columnInputs){
    input.checked=!hiddenColumns.has(key);
    input.disabled=input.checked&&hiddenColumns.size===columnInputs.size-1;
    input.parentElement.title=input.disabled?'Cần hiển thị ít nhất một cột.':'';
  }
  resetColumns.disabled=hiddenColumns.size===defaultHiddenColumns.length&&defaultHiddenColumns.every(key=>hiddenColumns.has(key));
}
function applyColumns(){
  syncColumns();
  if(journalData&&!changingPage)journal(journalData);
}
for(const [key,label] of journalColumns){
  const box=node('label',''),input=node('input','');
  input.type='checkbox';
  columnInputs.set(key,input);
  input.onchange=()=>{
    if(input.checked)hiddenColumns.delete(key);
    else if(hiddenColumns.size<journalColumns.length-1)hiddenColumns.add(key);
    applyColumns();
  };
  box.append(input,node('span',label));
  $('visible-columns').append(box);
}
resetColumns.onclick=()=>{
  hiddenColumns.clear();
  for(const key of defaultHiddenColumns)hiddenColumns.add(key);
  applyColumns();
  const menu=resetColumns.closest('details');
  menu.open=false;
  menu.querySelector('summary').focus({preventScroll:true});
};
$('visible-columns').append(resetColumns);
syncColumns();
function setResultFilter(filter){
  logFilter=filter;
  beginJournalChange();
  for(const b of $('journal-filter').children)b.setAttribute('aria-pressed',String(b.dataset.result===filter));
}
for(const button of $('journal-filter').children)button.onclick=()=>{
  setResultFilter(button.dataset.result);
  void range();
};

// A sidebar lookup covers the selected period. Typing in the table keeps its filters.
function findRequest(value){
  chosenPoint=chartHover=null;
  if(activeView==='journal')drawChart(false);
  setResultFilter('all');
  journalComposing=false;
  journalQuery=journalSearch.value=value;
  if(activeView==='journal'){
    void range();
    $('journal-search').focus();
  }else{
    window.addEventListener('hashchange',()=>$('journal-search').focus(),{once:true});
    location.hash='journal';
  }
}

// The main process requests window.confirmAppRemoval() from settings-center.js.
window.desktop.onUninstallError?.(message=>notify(message,'error'));
$('uninstall-app').onclick=async()=>{try{await window.desktop.uninstall();}catch(e){notify(e.message||'Chưa gỡ được ứng dụng.','error');}};

for(const target of ['group','developer']){
  bindAction([$('support-'+target)],()=>window.desktop.support(target),'Không mở được liên kết hỗ trợ. Vui lòng thử lại.');
}
function showRequiredUpdate(){
 // Silent background updates (Chrome / Discord Side-by-Side model): never show blocking update popups.
 const d=$('required-update');
 if(d?.open)d.close();
 $('desk').inert=false;
 delete document.body.dataset.updateRequired;
}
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
