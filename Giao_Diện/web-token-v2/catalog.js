'use strict';

if(document.documentElement.hasAttribute('data-catalog')){
 document.addEventListener('DOMContentLoaded',()=>{
  const demo=document.querySelector('.quota-demo');
  if(!demo)return;
  const groups=Array.from(demo.querySelectorAll('.quota-group'),group=>{
   const [short,weekly]=Array.from(group.querySelectorAll('.quota-row'),row=>({
    bar:row.querySelector('progress'), number:row.querySelector('b')
   }));
   return {short,weekly,end:Number(group.dataset.remaining)};
  });
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const windows=5, lead=900, descent=3200, hold=620, finalHold=1100;
  const windowTime=lead+descent+hold, cycle=windows*windowTime+finalHold;
  const started=performance.now();
  let timer;
  function show(row,value){
   if(row.bar.value===value)return;
   row.bar.value=value;
   row.number.textContent=value+'%';
  }
  function paint(shortUsed,weekUsed){
   for(const {short,weekly,end} of groups){
    const range=100-end;
    // Round remaining quota up so 0% is shown only when the window is exhausted.
    show(short,100-Math.floor(range*shortUsed));
    show(weekly,100-Math.floor(range*weekUsed));
   }
  }
  function tick(){
   const phase=(performance.now()-started)%cycle;
   const completed=Math.min(windows-1,Math.floor(phase/windowTime));
   const windowPhase=phase-completed*windowTime;
   const shortUsed=Math.max(0,Math.min(1,(windowPhase-lead)/descent));
   paint(shortUsed,(completed+shortUsed)/windows);
  }
  function refresh(){
   clearInterval(timer);
   if(motion.matches){paint(1,1);return;}
   if(document.hidden)return;
   tick();
   timer=setInterval(tick,80);
  }
  document.addEventListener('visibilitychange',refresh);
  motion.addEventListener('change',refresh);
  refresh();
 },{once:true});
}

