'use strict';
// Calendar boundaries are fixed to Vietnamese civil time even when the PC is abroad.
const requestTrends=(()=>{
  const day=86400000,zone=7*3600000;
  const modes=['daily','weekly','cumulative'];
  const isTrend=m=>modes.includes(m);
  function bounds(mode,now){
    const today=Math.floor((now+zone)/day)*day-zone;
    const weekly=mode==='weekly';
    const last=weekly?today-((new Date(today+zone).getUTCDay()+6)%7)*day:today;
    const step=weekly?7*day:day;
    return {from:last-6*step,to:last+step,step};
  }
  function label(t){
    const local=new Date(t+zone);
    return local.getUTCDate()+' thg '+(local.getUTCMonth()+1);
  }
  function axis(from,to){
    for(const [i,key] of ['from','middle','until'].entries()){
      const time=from+3*i*((to-from)/7);
      $(key).textContent=label(time);
      $(key).title=datePart.format(time)+' · UTC+7';
    }
  }
  function prefix(values){
    let sum=0;
    return values.map(n=>sum+=n);
  }
  function sum(values){
    if(!Array.isArray(values)||!values.length)return NaN;
    let total=0;
    for(const n of values){
      if(!Number.isSafeInteger(n)||n<0)return NaN;
      total+=n;
    }
    return Number.isSafeInteger(total)?total:NaN;
  }
  // A true empty response may omit bins, but a one-sided series is never valid.
  function outcomeTotals(data){
    const raw=data?.series;
    if(!Array.isArray(raw?.success)||!Array.isArray(raw.error)||raw.success.length!==raw.error.length)return null;
    if(!raw.success.length){
      return data.requestCount===0&&(data.matched??0)===0?{success:0,error:0}:null;
    }
    const success=sum(raw.success),error=sum(raw.error);
    return Number.isSafeInteger(success+error)?{success,error}:null;
  }
  async function collect(query,data,valid){
    const {from,to,trend}=query,step=(to-from)/7;
    const end=data?.to??to;
    // The current day or week can end at the snapshot time. A shorter history
    // or a different starting point cannot describe all six closed periods.
    if(!valid()||(data?.from??from)!==from||!Number.isSafeInteger(end)||
       end<to-step||end>to)return null;
    const totals=outcomeTotals(data);
    if(!totals)return null;
    const series={success:[],error:[]},keys=Object.keys(series);
    const result={series,totals,mode:trend};
    if(totals.success+totals.error===0)return result;

    // Equal-sized host bins only line up with midnight for the full range.
    const size=data.series.success.length/7;
    if(end===to&&Number.isInteger(size)){
      for(const key of keys){
        const values=data.series[key];
        for(let i=0;i<7;i++)series[key].push(sum(values.slice(i*size,(i+1)*size)));
      }
    }else{
      // Use a single snapshot for both lines, even if new requests arrive.
      const remaining={...totals};
      for(let i=0;i<6;i++){
        if(!valid())return null;
        const start=from+i*step,until=start+step;
        const part=await window.desktop.localLogs({
          chartOnly:true,mode:'hour',from:start,to:until,search:'',offset:0,filter:'all'
        });
        if(!valid()||!part||part.scope!==data.scope||
           (part.from??start)!==start||(part.to??until)!==until)return null;
        const counts=outcomeTotals(part);
        if(!counts)return null;
        for(const key of keys){
          if(counts[key]>remaining[key])return null;
          remaining[key]-=counts[key];
          series[key].push(counts[key]);
        }
      }
      for(const key of keys)series[key].push(remaining[key]);
    }
    if(trend==='cumulative')for(const key of keys)series[key]=prefix(series[key]);
    return result;
  }
  function paint(data,selected,animate,dark){
    const canvas=$('activity-chart'),ctx=canvas.getContext('2d');
    const style=getComputedStyle(canvas);
    const colors=['--chart-success','--chart-error'].map(key=>style.getPropertyValue(key).trim());
    const lines=[data.series.success,data.series.error];
    const {width:w,height:h}=canvas.getBoundingClientRect();
    if(!w||!h)return;
    const ratio=window.devicePixelRatio||1;
    if(canvas.width!==Math.round(w*ratio))canvas.width=Math.round(w*ratio);
    if(canvas.height!==Math.round(h*ratio))canvas.height=Math.round(h*ratio);
    ctx.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
    const top=9,base=h-5,peak=Math.max(1,...lines.flat());
    const x=i=>i*w/6,y=n=>base-(base-top)*n/peak;
    const darkGrid=dark?'#ffffff21':'#f4f4f4';
    const forced=matchMedia('(forced-colors: active)').matches;
    const reveal=animate&&!matchMedia('(prefers-reduced-motion:reduce)').matches;
    const start=performance.now();
    function frame(now){
      const progress=reveal?Math.min(1,Math.max(0,(now-start)/400)):1;
      ctx.clearRect(0,0,w,h);
      ctx.save();
      ctx.strokeStyle=forced?'GrayText':darkGrid;ctx.lineWidth=1;
      for(let i=0;i<4;i++){
        const v=Math.round(top+i*(base-top)/3)+.5;
        ctx.beginPath();ctx.moveTo(0,v);ctx.lineTo(w,v);ctx.stroke();
      }
      ctx.beginPath();ctx.rect(0,0,w*(1-(1-progress)**3),h);ctx.clip();
      ctx.lineJoin='round';ctx.lineCap='round';
      for(const [i,line] of lines.entries()){
        ctx.strokeStyle=forced?'CanvasText':colors[i];
        if(forced)ctx.setLineDash(i?[i+1,3]:[]);
        ctx.lineWidth=2;
        ctx.beginPath();
        line.forEach((v,j)=>j?ctx.lineTo(x(j),y(v)):ctx.moveTo(x(j),y(v)));
        ctx.stroke();
      }
      ctx.restore();
      if(selected!=null&&selected<7){
        const cx=Math.max(4,Math.min(w-4,x(selected)));
        ctx.strokeStyle=dark?'#ffffff65':'#14162248';ctx.lineWidth=1;
        ctx.beginPath();ctx.moveTo(cx,top);ctx.lineTo(cx,base);ctx.stroke();
        for(const [i,line] of lines.entries()){
          ctx.beginPath();ctx.arc(cx,y(line[selected]),3.5,0,Math.PI*2);
          ctx.fillStyle=forced?'CanvasText':colors[i];ctx.fill();
          ctx.strokeStyle=dark?'#19191b':'#fff';ctx.lineWidth=1.5;ctx.stroke();
        }
      }
      if(progress<1)chartFrame=requestAnimationFrame(frame);
    }
    chartFrame=requestAnimationFrame(frame);
  }
  return {isTrend,bounds,axis,label,collect,paint};
})();
