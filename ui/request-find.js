'use strict';
// Restrict searches to the displayed, already loaded part of the open request.
const requestFind=(()=>{
 const byId=id=>document.getElementById(id);
 const drawer=byId('log-drawer'),viewport=byId('journal-details');
 const bar=byId('detail-find'),toggle=byId('detail-find-toggle');
 const input=byId('detail-query'),count=byId('detail-hits'),status=byId('detail-find-status');
 const prev=byId('detail-prev'),next=byId('detail-next');
 const canPaint=Boolean(window.CSS?.highlights&&window.Highlight);
 const fold=text=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/đ/g,'d');
 let groups=[],size=0,index=0,origin=null,term='',fallback=null,composing=false;
 let cursors=new WeakMap(),confirmed='',currentHit=null;
 // Each portal request owns its own cursor, just like each local tab.
 const scope=()=>viewport.querySelector('[role="tabpanel"]:not([hidden])')||viewport.querySelector('.request-detail')||viewport;
 // Reflow can move a match thousands of pixels when long lines wrap.
 // Follow a visible hit only. A manual scroll away belongs to the reader.
 function hitBounds(){
  const box=viewport.getBoundingClientRect(),tabs=viewport.querySelector('.detail-tabs');
  const top=box.top+(tabs?.offsetHeight||0)+8,bottom=box.bottom-8;
  const rect=currentHit.target.getBoundingClientRect();
  return {top,bottom,rect,visible:rect.bottom>top&&rect.top<bottom};
 }
 function trackHit(jump){
  const {top,bottom,rect}=hitBounds();
  if(jump&&(rect.top<top||rect.bottom>bottom)){
   viewport.scrollTop+=rect.top-top-Math.max(0,(bottom-top-rect.height)/2);
  }
  currentHit.width=viewport.clientWidth;
  currentHit.height=viewport.clientHeight;
  currentHit.visible=hitBounds().visible;
 }
 const observer=new ResizeObserver(()=>{
  if(!currentHit||bar.hidden||!drawer.open)return;
  if(currentHit.width!==viewport.clientWidth||currentHit.height!==viewport.clientHeight){
   trackHit(currentHit.visible);
  }
 });
 viewport.addEventListener('scroll',()=>{
  // A browser may adjust scrollTop before delivering the resize callback.
  if(currentHit&&drawer.open&&currentHit.width===viewport.clientWidth&&currentHit.height===viewport.clientHeight){
   currentHit.visible=hitBounds().visible;
  }
 },{passive:true});
 function clearPaint(){
  observer.disconnect();
  currentHit=null;
  if(canPaint){
   CSS.highlights.delete('request-hit');
   CSS.highlights.delete('request-current');
  }
  if(fallback){
   const parent=fallback.parentNode;
   fallback.replaceWith(fallback.textContent);
   // A subsequent page can already have replaced the marked text.
   parent?.normalize();
   fallback=null;
  }
 }
 // A decomposed vowel can occupy multiple UTF-16 positions. Map only when necessary.
 function boundaries(source){
  const offsets=[0];
  let end=0;
  for(const char of source){
   end+=char.length;
   const length=fold(char).length;
   if(!length)offsets[offsets.length-1]=end;
   for(let i=0;i<length;i++)offsets.push(end-length+i+1);
  }
  return offsets;
 }
 function collect(panel){
  const blocks=panel.querySelectorAll('h4,dt,dd,p,pre');
  for(const block of blocks){
   if(block.childElementCount||block.closest('[hidden],details:not([open]),.detail-progress'))continue;
   const raw=block.textContent,value=fold(raw),starts=[];
   for(let i=value.indexOf(term);i!==-1;i=value.indexOf(term,i+term.length))starts.push(i);
   if(!starts.length)continue;
   groups.push({block,starts,base:size,map:raw.length===value.length?null:boundaries(raw)});
   size+=starts.length;
  }
 }
 function rangeAt(group,local){
  const {block,starts,map}=group,offset=starts[local],end=offset+term.length;
  const range=document.createRange();
  range.setStart(block.firstChild,map?map[offset]:offset);
  range.setEnd(block.firstChild,map?map[end]:end);
  return range;
 }
 function paint(jump){
  const panel=scope();
  cursors.set(panel,index);
  count.textContent=!term?'':size?(index+1)+'/'+size:'0/0';
  prev.disabled=next.disabled=size===0;
  const partial=panel.querySelector('.detail-progress button:not([hidden])')||panel.hasAttribute('aria-busy');
  const message=size?'Kết quả '+(index+1)+' trên '+size:'Không tìm thấy';
  status.textContent=term?message+(partial?' trong phần đã tải.':'.'):'';
  count.title=status.textContent;
  if(!size)return;
  const group=groups.find(g=>index<g.base+g.starts.length);
  const match=rangeAt(group,index-group.base);
  if(canPaint){
   CSS.highlights.set('request-current',new Highlight(match));
  }else{
   fallback=document.createElement('mark');
   fallback.className='detail-match';
   match.surroundContents(fallback);
  }
  currentHit={target:fallback||match};
  trackHit(jump);
  observer.observe(viewport);
 }
 function refresh(changed){
  if(bar.hidden||!drawer.open)return;
  const panel=scope();
  if(changed&&!panel.contains(changed))return;
  clearPaint();
  // Background reads may complete while a Vietnamese IME owns the draft.
  const query=fold(confirmed.trim()),edited=query!==term;
  if(edited)cursors=new WeakMap();
  const previous=cursors.get(panel),hadMatches=size>0;
  term=query;groups=[];size=0;
  if(term)collect(panel);
  index=Math.max(0,Math.min(previous||0,size-1));
  // Cap painted ranges on large logs. Navigation still covers every match.
  if(canPaint&&size&&size<=200){
   const all=new Highlight();
   for(const group of groups)group.starts.forEach((_,i)=>all.add(rangeAt(group,i)));
   CSS.highlights.set('request-hit',all);
  }
  // A new request may finish loading after navigation has focused an arrow.
  // Don't move the viewport for a reader paging through the response itself.
  const navigating=document.activeElement?.closest('#request-pager');
  paint(edited||previous===undefined||(!hadMatches&&(document.activeElement===input||navigating)));
 }
 function move(step){
  if(!size)return;
  if(fallback)clearPaint();
  index=(index+size+step)%size;
  paint(true);
 }
 function show(){
  if(bar.hidden){
   origin=document.activeElement;
   bar.hidden=false;
   toggle.setAttribute('aria-expanded','true');
   refresh();
  }
  input.focus({preventScroll:true});
  input.select();
 }
 function reset(restore=false){
  if(bar.hidden)return;
  clearPaint();
  groups=[];term='';size=index=0;cursors=new WeakMap();composing=false;
  confirmed=input.value=count.textContent=count.title=status.textContent='';
  bar.hidden=true;
  toggle.setAttribute('aria-expanded','false');
  if(restore){
   const target=origin&&drawer.contains(origin)&&origin.getClientRects().length?origin:
      viewport.querySelector('[role="tab"][aria-selected="true"]')||toggle;
   const rect=target.getBoundingClientRect(),visible=viewport.getBoundingClientRect();
   (target!==toggle&&(rect.bottom<visible.top||rect.top>visible.bottom)?toggle:target).focus({preventScroll:true});
  }
  origin=null;
 }
 toggle.onclick=()=>bar.hidden?show():reset(true);
 byId('detail-find-done').onclick=()=>reset(true);
 prev.onclick=()=>move(-1);
 next.onclick=()=>move(1);
 input.addEventListener('compositionstart',()=>{composing=true;});
 function commit(){
  if(bar.hidden||!drawer.open||confirmed===input.value)return;
  confirmed=input.value;
  refresh();
 }
 input.addEventListener('compositionend',()=>{
  if(!composing)return;
  composing=false;
  commit();
 });
 input.oninput=e=>{
  if(e.isComposing)composing=true;
  if(!composing)commit();
 };
 input.onblur=()=>{
  if(!composing)return;
  composing=false;
  input.value=confirmed;
 };
 drawer.addEventListener('keydown',e=>{
  if(e.defaultPrevented||e.isComposing||composing||e.keyCode===229||e.altKey)return;
  const shortcut=e.ctrlKey||e.metaKey;
  if(shortcut&&!e.shiftKey&&e.key.toLowerCase()==='f'){
   e.preventDefault();show();
  }else if(!bar.hidden){
   if(e.key==='Escape'){e.preventDefault();reset(true);}
   else if((e.key==='Enter'&&e.target===input&&!shortcut)||e.key==='F3'||(shortcut&&e.key.toLowerCase()==='g')){
    e.preventDefault();move(e.shiftKey?-1:1);
   }
  }
 });
 return {reset,refresh};
})();

