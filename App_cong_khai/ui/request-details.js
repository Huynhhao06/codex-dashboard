'use strict';
// All content remains local; textContent renders untrusted log data without HTML.
(()=>{
 const el=id=>document.getElementById(id),create=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
 const number=v=>Number.isSafeInteger(v)?v.toLocaleString('vi-VN'):'—';
 const labels={input:'Dữ liệu đầu vào',response:'Phản hồi',context:'Cấu hình lượt',usage:'Số liệu token','tool-call':'Gọi công cụ','tool-result':'Kết quả công cụ',reasoning:'Suy luận',error:'Lỗi',event:'Sự kiện'};
 let sequence=0;
 function fields(parent,title,rows){
  if(!rows.length)return;
  const group=create('section',null,'field-section'),dl=create('dl',null,'report-fields');
  group.append(create('h4',title));
  for(const [name,value] of rows){
   const dd=create('dd'),content=typeof value==='object'?JSON.stringify(value,null,2):String(value??'—');
   if(content.includes('\n'))dd.append(create('pre',content));else dd.textContent=content;
   dl.append(create('dt',name),dd);
  }
  group.append(dl);parent.append(group);
 }
 function open(record,scope){
  const current=++sequence,drawer=el('log-drawer'),dest=el('journal-details');dest.replaceChildren();
  const section=create('section',null,'request-detail'),hero=create('div',null,'request-hero'),top=create('div',null,'request-hero-top');
  top.append(create('span','Mã yêu cầu'));hero.append(top,create('h3',record.id),create('time',new Date(record.at).toLocaleString('vi-VN')));
  const stats=create('dl',null,'request-metrics');stats.setAttribute('aria-label','Số liệu token');
  for(const [name,key] of [['Tổng token','total_tokens'],['Đầu vào','input_tokens'],['Lưu đệm','cached_input_tokens'],['Đầu ra','output_tokens']]){const item=create('div');item.append(create('dt',name),create('dd',number(record.usage[key])));stats.append(item);}
  section.append(hero,stats);
  if(record.source==='portal'||record.source==='local-event'){
   const result={success:'Thành công',error:'Lỗi'};
   fields(section,'Thông tin xử lý',[
    ['Kết quả',result[record.result]||'—'],['HTTP',record.http],['Thời gian xử lý',record.duration==null?'—':record.duration+' ms'],
    ['Mô hình',record.model],['Token suy luận',number(record.usage.reasoning_output_tokens)]
   ]);
   if(record.hasPreview){
    const response=create('details'),label=create('summary','Phản hồi'),content=create('pre','');
    response.append(label,content);section.append(response);
    response.ontoggle=async()=>{
     if(!response.open||content.textContent)return;
     content.textContent='Đang tải…';
     try{
      const text=await window.desktop.journalResponse({id:record.id,scope});
      if(current===sequence)content.textContent=text||'Phản hồi đã hết hạn.';
     }catch{if(current===sequence)content.textContent='Chưa tải được phản hồi.';}
    };
   }
   const exportButton=create('button','Xuất JSON','request-export');
   exportButton.type='button';exportButton.dataset.action='neutral';
   exportButton.onclick=async()=>{try{await window.desktop.exportPageRow({id:record.id,scope});}catch(e){notify(e.message,'error');}};
   section.append(exportButton);dest.append(section);if(!drawer.open)drawer.showModal();dest.scrollTop=0;
   return;
  }

  const tablist=create('div',null,'detail-tabs'),panels=[],buttons=[],loaded=new Set();tablist.setAttribute('role','tablist');tablist.setAttribute('aria-label','Nội dung yêu cầu');
  function select(i){buttons.forEach((b,j)=>{b.setAttribute('aria-selected',String(i===j));b.tabIndex=i===j?0:-1;panels[j].hidden=i!==j;});if(i&&!loaded.has(i)){loaded.add(i);void load(i);}}
  for(const [i,name] of ['Tóm tắt','Dữ liệu','Phản hồi','JSON'].entries()){
   const b=create('button',name),p=create('div',null,'detail-tab-panel');b.type='button';b.id=`local-detail-${current}-tab-${i}`;p.id=`local-detail-${current}-panel-${i}`;
   b.setAttribute('role','tab');b.setAttribute('aria-controls',p.id);p.setAttribute('role','tabpanel');p.setAttribute('aria-labelledby',b.id);p.tabIndex=0;
   b.onclick=()=>select(i);b.onkeydown=e=>{const keys={ArrowLeft:(i+3)%4,ArrowRight:(i+1)%4,Home:0,End:3};if(Object.hasOwn(keys,e.key)){e.preventDefault();select(keys[e.key]);buttons[keys[e.key]].focus();}};
   buttons.push(b);panels.push(p);tablist.append(b);
  }
  section.append(tablist,...panels);dest.append(section);
  fields(panels[0],'Thông tin xử lý',[
   ['Mô hình',record.model],['Mức suy luận',record.effort],['Mã lượt',record.turn],['Token suy luận',number(record.usage.reasoning_output_tokens)],
   ['Nguồn số liệu',record.source==='token_usage_record'?'Bản ghi token Codex':'Chênh lệch bộ đếm Codex']]);
  const summary=create('div');panels[0].append(summary);
  const exportButton=create('button','Xuất đầy đủ JSON','request-export');exportButton.type='button';exportButton.dataset.action='neutral';
  exportButton.onclick=async()=>{exportButton.disabled=true;try{await window.desktop.exportRequest(record.id);}catch{notify('Không xuất được chi tiết yêu cầu.','error');}finally{exportButton.disabled=false;}};
  section.append(exportButton);
  function applySummary(result){
   if(current!==sequence)return;
   summary.replaceChildren(create('p',result.scope,'report-status'));
   fields(summary,'Nội dung đã ghi',Object.entries(result.counts).map(([key,value])=>[labels[key]||key,number(value)]));
   for(const warning of result.warnings)summary.append(create('p',warning,'notice-inline'));
  }
  async function load(index){
   const panel=panels[index],view=['','data','response','json'][index];let offset=0,content='';
   const status=create('p','Đang đọc nhật ký trên máy…','notice-inline'),body=create('div'),more=create('button','Xem tiếp'),retry=create('button','Thử lại');
   more.type=retry.type='button';more.dataset.action=retry.dataset.action='neutral';more.hidden=retry.hidden=true;panel.replaceChildren(status,body,more,retry);
   async function page(){
    more.disabled=true;retry.hidden=true;panel.setAttribute('aria-busy','true');
    try{
     const result=await window.desktop.requestDetail({id:record.id,view,offset});if(current!==sequence||!drawer.open)return;
     applySummary(result);content+=result.text;body.replaceChildren();
     if(index===1&&result.nextOffset===null){
      for(const event of JSON.parse(content)){fields(body,`${labels[event.category]||event.type}${event.at?' · '+new Date(event.at).toLocaleTimeString('vi-VN'):''}`,Object.entries(event.payload));}
     }else body.append(create('pre',content,index===2?'report-response':'request-json'));
     status.textContent=result.totalCharacters?`${content.length.toLocaleString('vi-VN')} / ${result.totalCharacters.toLocaleString('vi-VN')} ký tự`:'Không có nội dung tương ứng được ghi trong nhật ký này.';
     offset=result.nextOffset;more.hidden=offset===null;
    }catch(e){if(current===sequence){status.textContent=e.message||'Không đọc được nội dung.';retry.hidden=false;}}
    finally{more.disabled=false;panel.removeAttribute('aria-busy');}
   }
   more.onclick=retry.onclick=page;await page();
  }
  select(0);if(!drawer.open)drawer.showModal();dest.scrollTop=0;
  void window.desktop.requestDetail({id:record.id,view:'json',offset:0}).then(applySummary).catch(e=>{if(current===sequence)summary.replaceChildren(create('p',e.message||'Không đọc được chi tiết.','notice-inline'));});
 }
 const drawer=el('log-drawer');let backdropDown=false;
 const outside=e=>{const r=drawer.getBoundingClientRect();return e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom;};
 drawer.addEventListener('pointerdown',e=>{backdropDown=e.target===drawer&&outside(e);});
 drawer.addEventListener('click',e=>{if(backdropDown&&e.target===drawer&&outside(e))drawer.close();backdropDown=false;});
 drawer.addEventListener('close',()=>{sequence++;});
 window.requestDetails=Object.freeze({open});
})();
