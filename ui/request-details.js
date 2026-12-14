'use strict';
// All content remains local; textContent renders untrusted log data without HTML.
(()=>{
 const el=id=>document.getElementById(id),create=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
 const number=v=>Number.isSafeInteger(v)?v.toLocaleString('vi-VN'):'—';
 const labels={input:'Dữ liệu đầu vào',response:'Phản hồi',context:'Cấu hình lượt',usage:'Số liệu token','tool-call':'Gọi công cụ','tool-result':'Kết quả công cụ',reasoning:'Suy luận',error:'Lỗi',event:'Sự kiện'};
 const zone={timeZone:'Asia/Ho_Chi_Minh'};
 function timestamp(value,timeOnly=false){
  const date=new Date(value);
  if(value==null||!Number.isFinite(date.getTime()))return '—';
  return timeOnly?date.toLocaleTimeString('vi-VN',zone):date.toLocaleString('vi-VN',zone);
 }
 let sequence=0;
 function fields(parent,title,rows){
  if(!rows.length)return;
  const group=create('section',null,'field-section'),dl=create('dl',null,'report-fields');
  group.append(create('h4',title));
  for(const [name,value] of rows){
   const dd=create('dd'),content=value!=null&&typeof value==='object'?JSON.stringify(value,null,2):String(value??'—');
   if(content.includes('\n'))dd.append(create('pre',content));else dd.textContent=content;
   dl.append(create('dt',name),dd);
  }
  group.append(dl);parent.append(group);
 }
 function feedback(parent,withMore=false){
  const row=create('div',null,'detail-progress');
  const status=create('output',null,'notice-inline');
  status.setAttribute('aria-live','polite');
  status.setAttribute('aria-atomic','true');
  row.append(status);
  function control(label){
   const b=create('button',label);
   b.type='button';b.dataset.action='neutral';b.hidden=true;
   row.append(b);return b;
  }
  const more=withMore?control('Xem tiếp'):null,retry=control('Thử lại');
  parent.append(row);
  function update(state,message,nextFocus=parent){
   const pending=state==='busy';
   const focused=row.contains(document.activeElement);
   row.hidden=!message;
   row.dataset.state=state;
   status.textContent=message;
   for(const b of [more,retry]){
    if(!b)continue;
    if(pending)b.setAttribute('aria-disabled','true');
    else{
     b.removeAttribute('aria-disabled');
     b.hidden=b===more?state!=='more':state!=='error';
    }
   }
   if(!pending&&focused){
    const target=state==='error'?retry:state==='more'?more:nextFocus;
    // A large append can move the next page button far beyond the viewport.
    // Keep the reader at the join and avoid activating an invisible control.
    const viewport=el('journal-details').getBoundingClientRect();
    const box=target.getBoundingClientRect();
    const offscreen=state==='more'&&(box.bottom>viewport.bottom||box.top<viewport.top);
    (offscreen?parent:target).focus({preventScroll:true});
    if(state==='error')row.scrollIntoView({block:'nearest'});
   }
  }
  return {update,more,retry};
 }
 function failure(error,fallback){
  if(error===readTimeout)return 'Chưa nhận được dữ liệu sau 20 giây.';
  if(error instanceof SyntaxError)return 'Dữ liệu nhật ký không hợp lệ.';
  return fallback;
 }
 function open(record,scope,continueReading=false){
  const current=++sequence,dest=el('journal-details');
  const active=()=>current===sequence&&drawer.open;
  const adjacent=continueReading&&drawer.open;
  const previous=adjacent?[...dest.querySelectorAll('[role=tab]')].findIndex(b=>b.getAttribute('aria-selected')==='true'):0;
  if(!adjacent)requestFind.reset();
  dest.replaceChildren();
  const section=create('section',null,'request-detail'),hero=create('div',null,'request-hero'),top=create('div',null,'request-hero-top');
  top.append(create('span','Mã yêu cầu'));hero.append(top,create('h3',record.id),create('time',timestamp(record.at)));
  const stats=create('dl',null,'request-metrics');stats.setAttribute('aria-label','Số liệu token');
  for(const [name,key] of [['Tổng token','total_tokens'],['Đầu vào','input_tokens'],['Lưu đệm','cached_input_tokens'],['Đầu ra','output_tokens']]){const item=create('div');item.append(create('dt',name),create('dd',number(record.usage?.[key])));stats.append(item);}
  section.append(hero,stats);
  function appendExport(label,save){
   const controls=create('div',null,'detail-save');
   const button=create('button',label,'request-export');
   button.type='button';
   button.dataset.action='neutral';
   const status=create('output',null,'detail-save-status');
   status.setAttribute('aria-live','polite');
   status.setAttribute('aria-atomic','true');
   const messages={success:'Đã lưu tệp JSON.',error:'Chưa lưu được tệp. Vui lòng thử lại.'};
   bindJsonExport(button,save,{
    active,
    feedback:state=>{
     status.dataset.state=state||'';
     status.textContent=messages[state]||'';
     if(!status.textContent)return;
     // Reveal wrapped feedback only while the user is still at the export control.
     const viewport=dest.getBoundingClientRect(),target=button.getBoundingClientRect();
     if(target.bottom<=viewport.top||target.top>=viewport.bottom)return;
     const overflow=status.getBoundingClientRect().bottom-viewport.bottom;
     if(overflow>0)dest.scrollTop+=Math.ceil(overflow)+3;
    }
   });
   controls.append(button,status);
   section.append(controls);
  }
  if(record.source==='portal'||record.source==='local-event'){
   const result={success:'Thành công',error:'Lỗi'};
   fields(section,'Thông tin xử lý',[
    ['Kết quả',result[record.result]||'—'],['HTTP',record.http],['Thời gian xử lý',record.duration==null?'—':record.duration+' ms'],
    ['Mô hình',record.model],['Token suy luận',number(record.usage?.reasoning_output_tokens)]
   ]);
   if(record.hasPreview){
    const response=create('details'),label=create('summary','Phản hồi'),content=create('pre','','report-response');
    response.append(label,content);section.append(response);
    const info=feedback(response);
    let requested=false;
    async function preview(){
     if(!active()||!response.open||requested)return;
     requested=true;
     info.update('busy','Đang tải phản hồi…');
     content.hidden=true;
     try{
      const text=await boundedRead(window.desktop.journalResponse({id:record.id,scope}));
      if(!active())return;
      content.textContent=text||'Phản hồi đã hết hạn.';
      content.hidden=false;
      info.update('done','',label);
      requestFind.refresh(response);
     }catch(error){
      requested=false;
      if(active())info.update('error',failure(error,'Chưa tải được phản hồi.'));
     }
    }
    response.ontoggle=()=>{requestFind.refresh(response);void preview();};
    info.retry.onclick=preview;
   }
   appendExport('Xuất JSON',()=>window.desktop.exportPageRow({id:record.id,scope}));
   dest.append(section);if(!drawer.open)drawer.showModal();dest.scrollTop=0;
   requestFind.refresh();
   return;
  }

  const tablist=create('div',null,'detail-tabs'),panels=[],buttons=[],loaded=new Set();tablist.setAttribute('role','tablist');tablist.setAttribute('aria-label','Nội dung yêu cầu');
  const positions=[];
  let selected=0;
  function select(i){
   const changed=selected!==i;
   if(changed)positions[selected]=dest.scrollTop;
   selected=i;
   buttons.forEach((b,j)=>{
    b.setAttribute('aria-selected',String(i===j));
    b.tabIndex=i===j?0:-1;panels[j].hidden=i!==j;
   });
   if(i&&!loaded.has(i)){loaded.add(i);load(i);}
   if(changed){
    dest.scrollTop=positions[i]??0;
    requestFind.refresh(panels[i]);
   }
  }
  for(const [i,name] of ['Tóm tắt','Dữ liệu','Phản hồi','JSON'].entries()){
   const b=create('button',name),p=create('div',null,'detail-tab-panel');b.type='button';b.id=`local-detail-${current}-tab-${i}`;p.id=`local-detail-${current}-panel-${i}`;
   b.setAttribute('role','tab');b.setAttribute('aria-controls',p.id);p.setAttribute('role','tabpanel');p.setAttribute('aria-labelledby',b.id);p.tabIndex=0;
   b.onclick=()=>select(i);b.onkeydown=e=>{const keys={ArrowLeft:(i+3)%4,ArrowRight:(i+1)%4,Home:0,End:3};if(Object.hasOwn(keys,e.key)){e.preventDefault();select(keys[e.key]);buttons[keys[e.key]].focus();}};
   buttons.push(b);panels.push(p);tablist.append(b);
  }
  section.append(tablist,...panels);dest.append(section);
  fields(panels[0],'Thông tin xử lý',[
   ['Mô hình',record.model],['Mức suy luận',record.effort],['Mã lượt',record.turn],['Token suy luận',number(record.usage?.reasoning_output_tokens)],
   ['Nguồn số liệu',record.source==='token_usage_record'?'Bản ghi token Codex':'Chênh lệch bộ đếm Codex']]);
  const summary=create('div');panels[0].append(summary);
  appendExport('Xuất đầy đủ JSON',()=>window.desktop.exportRequest(record.id));
  const summaryInfo=feedback(panels[0]);
  let readOrder=0,lastSummary=0;
  function applySummary(result,order){
   if(!active()||!result||order<lastSummary)return;
   const {scope,counts,warnings}=result;
   if(!scope&&!counts&&!warnings?.length)return;
   lastSummary=order;
   summaryInfo.update('done','');
   summary.replaceChildren();
   if(scope)summary.append(create('p',scope,'report-status'));
   fields(summary,'Nội dung đã ghi',Object.entries(counts??{}).map(([key,value])=>[labels[key]||key,number(value)]));
   if(Array.isArray(warnings))for(const warning of warnings)summary.append(create('p',warning,'notice-inline'));
   requestFind.refresh(summary);
  }
  function load(index){
   const panel=panels[index],view=['','data','response','json'][index];
   let offset=0,content='',busy=false;
   const body=create('div');
   panel.append(body);
   const info=feedback(panel,true);
   async function page(){
    if(!active()||busy||offset===null)return;
    // The first JSON page supplies both tabs. Only one cursor owns that read.
    const first=index===3&&offset===0,order=++readOrder;
    busy=true;
    panel.setAttribute('aria-busy','true');
    info.update('busy','Đang đọc nhật ký trên máy…');
    if(first&&!lastSummary)summaryInfo.update('busy','Đang tải tóm tắt…');
    try{
     const result=await boundedRead(window.desktop.requestDetail({id:record.id,view,offset}));
     if(!active())return;
     if(!result||typeof result!=='object')throw new Error();
     const next=result.nextOffset??null;
     if(next!==null&&(!Number.isSafeInteger(next)||next<=offset))throw new Error();
     const candidate=content+(result.text??'');
     // Commit the offset only after the complete payload can be rendered.
     const fragment=document.createDocumentFragment();
     const structured=index===1&&next===null;
     if(structured){
      const events=candidate.trim()?JSON.parse(candidate):[];
      if(!Array.isArray(events))throw new SyntaxError();
      for(const event of events){
       if(!event)continue;
       const title=labels[event.category]||event.type||labels.event;
       const time=event.at==null?'':' · '+timestamp(event.at,true);
       fields(fragment,title+time,Object.entries(event.payload??{}));
      }
     }else if(!body.firstChild){
      fragment.append(create('pre',candidate,index===2?'report-response':'request-json'));
     }
     applySummary(result,order);
     if(first)summaryInfo.update('done','');
     if(structured||!body.firstChild)body.replaceChildren(fragment);
     else body.firstChild.textContent=candidate;
     content=candidate;offset=next;
     const total=Number.isSafeInteger(result.totalCharacters)?' / '+number(result.totalCharacters):'';
     info.update(next===null?'done':'more',content.length?number(content.length)+total+' ký tự':'Không có nội dung tương ứng được ghi trong nhật ký này.');
    }catch(error){
     if(!active())return;
     info.update('error',failure(error,offset?'Chưa tải được phần tiếp theo.':'Chưa tải được nội dung.'));
     if(first&&!lastSummary)summaryInfo.update('error',failure(error,'Chưa tải được tóm tắt.'));
    }finally{
     busy=false;
     panel.removeAttribute('aria-busy');
     if(active())requestFind.refresh(panel);
    }
   }
   info.more.onclick=info.retry.onclick=page;
   if(index===3)summaryInfo.retry.onclick=page;
   void page();
  }
  select(0);if(!drawer.open)drawer.showModal();dest.scrollTop=0;
  loaded.add(3);load(3);
  if(previous>0)select(previous);
  else requestFind.refresh();
 }
 const drawer=el('log-drawer');let backdropDown=false;
 const outside=e=>{const r=drawer.getBoundingClientRect();return e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom;};
 drawer.addEventListener('pointerdown',e=>{backdropDown=e.target===drawer&&outside(e);});
 drawer.addEventListener('click',e=>{if(backdropDown&&e.target===drawer&&outside(e))drawer.close();backdropDown=false;});
 // A queued close event may belong to a previously opened request.
 drawer.addEventListener('close',()=>{
  if(drawer.open)return;
  sequence++;
  requestFind.reset();
  el('journal-details').replaceChildren();
 });
 window.requestDetails=Object.freeze({open});
})();
