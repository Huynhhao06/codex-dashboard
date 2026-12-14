'use strict';
function notify(text,tone='success',destination=null){
 if(!text)return;
 const modal=document.activeElement?.closest('dialog:modal') || [...document.querySelectorAll('dialog:modal')].at(-1);
 let region=destination||(modal?modal.querySelector('.notice-stack'):document.getElementById('notices'));
 if(!region){
  region=node('div',null,'notice-stack');
  region.setAttribute('aria-label','Thông báo');
  region.setAttribute('role','region');
  if(!modal)region.id='notices';
  (modal||document.body).append(region);
  if(modal)modal.addEventListener('close',()=>region.remove(),{once:true});
 }
 for(const item of region.children){
  if(!item.classList.contains('leaving') && item.dataset.notice===tone && item.querySelector('.notice-text').textContent===text)return item;
 }
 const item=node('div',null,'notice-toast');
 item.dataset.notice=tone;
 const message=node('span',null,'notice-text'),close=node('button','×','notice-close');
 message.setAttribute('role',tone==='error'?'alert':'status');
 close.type='button';close.setAttribute('aria-label','Đóng thông báo');
 item.append(message,close);
 while(region.childElementCount>=3)region.firstElementChild.remove();
 region.append(item);
 message.textContent=text;
 let timer;
 function dismiss(){
  clearTimeout(timer);
  if(item.classList.contains('leaving'))return;
  item.classList.add('leaving');
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)item.remove();
  else setTimeout(()=>item.remove(),180);
 }
 function schedule(){
  clearTimeout(timer);
  if(tone!=='warning' && tone!=='error' && !item.matches(':hover,:focus-within'))timer=setTimeout(dismiss,5500);
 }
 close.addEventListener('click',dismiss);
 item.addEventListener('pointerenter',()=>clearTimeout(timer));
 item.addEventListener('pointerleave',schedule);
 item.addEventListener('focusin',()=>clearTimeout(timer));
 item.addEventListener('focusout',()=>queueMicrotask(schedule));
 schedule();
 return item;
}
