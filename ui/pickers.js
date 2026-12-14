// Keep the original form elements as the source of truth for submission and changes.
(() => {
  const fields = document.querySelectorAll('select:not([multiple]), #chart-day, #chart-start, #chart-end');
  const refresh = [];
  let opened = null;

  function element(tag, className, text) {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (text != null) item.textContent = text;
    return item;
  }

  function close(restoreFocus = true) {
    if (!opened) return;
    const { trigger, popup } = opened;
    opened = null;
    popup.remove();
    trigger.setAttribute('aria-expanded', 'false');
    trigger.removeAttribute('aria-controls');
    if (restoreFocus) trigger.focus({ preventScroll: true });
  }

  function position() {
    if (!opened) return;
    const { trigger, popup } = opened;
    if (!trigger.getClientRects().length) return close(false);
    const r = trigger.getBoundingClientRect();
    const w = document.documentElement.clientWidth, h = window.innerHeight;
    if (r.bottom <= 0 || r.top >= h || r.right <= 0 || r.left >= w) return close(false);
    const edge = 8, gap = 6;
    const zoom = previewZoom();
    const height = popup.offsetHeight * zoom, width = popup.offsetWidth * zoom;
    let left = r.left, top = r.bottom + gap;
    if (top + height > h - edge) {
      if (r.top - height - gap >= edge) {
        top = r.top - height - gap;
      } else {
        // In a short window, use the space beside the trigger before covering it.
        if (r.left - width - gap >= edge) left = r.left - width - gap;
        else if (r.right + gap + width <= w - edge) left = r.right + gap;
        top = r.top + (r.height - height) / 2;
      }
    }
    liveStyle(popup).setProperty('--picker-left', left / zoom + 'px');
    liveStyle(popup).setProperty('--picker-top', top / zoom + 'px');
  }

  function show(trigger, role) {
    close(false);
    const popup = element('div', 'field-popup');
    popup.id = trigger.id + '-popup';
    popup.setAttribute('role', role);
    popup.setAttribute('aria-label', trigger.dataset.label);
    trigger.setAttribute('aria-expanded', 'true');
    trigger.setAttribute('aria-controls', popup.id);
    document.body.append(popup);
    opened = { trigger, popup };
    return popup;
  }

  function commit(field, value) {
    close();
    if (field.value === value) return;
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    field.dispatchEvent(new Event('change', { bubbles: true }));
    refresh.forEach(sync => sync());
  }

  function list(field, trigger, firstKey) {
    const options = [...field.options];
    const popup = show(trigger, 'listbox');
    liveStyle(popup).minWidth = Math.min(trigger.offsetWidth, document.documentElement.clientWidth - 20) + 'px';
    let active = field.selectedIndex;
    let prefix = '', lastTyped = 0;
    const enabled = i => i >= 0 && i < options.length && !options[i].disabled && !options[i].parentElement.disabled;
    const setActive = i => {
      if (!enabled(i)) return;
      active = i;
      for (const [index, item] of [...popup.children].entries()) item.toggleAttribute('data-current', active === index);
      popup.setAttribute('aria-activedescendant', popup.children[i].id);
      popup.children[i].scrollIntoView({ block: 'nearest' });
    };
    const step = (start, direction) => {
      for (let i = start; i >= 0 && i < options.length; i += direction) {
        if (enabled(i)) { setActive(i); return; }
      }
    };
    options.forEach((option, i) => {
      const item = element('div', '', option.label);
      item.id = popup.id + '-' + i;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(option.selected));
      if (!enabled(i)) item.setAttribute('aria-disabled', 'true');
      item.onpointermove = () => { if (active !== i) setActive(i); };
      item.onclick = () => { if (enabled(i)) commit(field, option.value); };
      popup.append(item);
    });
    position();
    popup.tabIndex = -1;
    popup.focus({ preventScroll: true });
    if (enabled(active)) setActive(active); else step(0, 1);
    const navigate = key => {
      if (key === 'ArrowDown') step(active + 1, 1);
      else if (key === 'ArrowUp') step(active - 1, -1);
      else if (key === 'Home') step(0, 1);
      else if (key === 'End') step(options.length - 1, -1);
      else if (key === 'Enter' || key === ' ') { if (enabled(active)) commit(field, options[active].value); }
      else if (key.length === 1) {
        prefix = (performance.now() - lastTyped > 650 ? '' : prefix) + key.toLocaleLowerCase('vi');
        lastTyped = performance.now();
        const i = options.findIndex((o, n) => enabled(n) && o.label.toLocaleLowerCase('vi').startsWith(prefix));
        if (i >= 0) setActive(i);
      } else return false;
      return true;
    };
    popup.onkeydown = e => { if (!e.ctrlKey && !e.metaKey && navigate(e.key)) e.preventDefault(); };
    if (firstKey && (firstKey.length === 1 || firstKey === 'Home' || firstKey === 'End')) navigate(firstKey);
  }

  const iso = d => d.toISOString().slice(0, 10);
  const today = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
  const parse = s => new Date(s + 'T00:00:00Z');
  const dayMs = 86400000;
  const dayLabel = new Intl.DateTimeFormat('vi-VN', { weekday:'long', day:'numeric', month:'long', year:'numeric', timeZone:'UTC' });
  const monthLabel = new Intl.DateTimeFormat('vi-VN', { month:'long', year:'numeric', timeZone:'UTC' });
  function calendar(field, trigger) {
    const datetime = field.type === 'datetime-local';
    const limit = input => input.max.slice(0,10) ||
      (input.id === 'chart-end' ? new Date(Date.now() + 8 * 3600000).toISOString().slice(0,10) : today());
    let lower=field.min.slice(0,10), upper=limit(field);
    const clamp = s => lower && s < lower ? lower : upper && s > upper ? upper : s;
    let selected = parse(clamp(field.value.slice(0,10) || today()));
    let focusDate = selected, preferredDay = selected.getUTCDate();
    const popup = show(trigger, 'dialog');
    popup.classList.add('field-calendar');
    let updateInterval, opposite;
    const head = element('div', 'calendar-head'), title = element('strong'), week = element('div', 'calendar-week'), days = element('div', 'calendar-dates');
    title.setAttribute('aria-live','polite');
    function button(text, name) {
      const b = element('button','',text); b.type='button'; if (name) b.setAttribute('aria-label', name); return b;
    }
    const previous=button('‹','Tháng trước'), next=button('›','Tháng sau');
    const jumpToday=button('Hôm nay','Chọn hôm nay');
    jumpToday.className='calendar-today';
    head.append(title,previous,jumpToday,next);popup.append(head,week,days);
    for (const name of ['T2','T3','T4','T5','T6','T7','CN']) week.append(element('span','',name));
    week.setAttribute('aria-hidden','true');
    function shiftMonth(date, delta) {
      const end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth()+delta+1, 0));
      return new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), Math.min(end.getUTCDate(), preferredDay)));
    }
    function move(d, focus, byMonth=false) {
      focusDate=parse(clamp(iso(d)));
      // In the time editor, the highlighted day is also the day to apply.
      // The day-only picker still waits for a click or Enter.
      if(datetime){selected=focusDate;updateInterval();}
      // Clamp February without losing the intended day on the next month jump.
      if(!byMonth)preferredDay=focusDate.getUTCDate();
      draw(focus);
    }
    function selectDate(d) {
      if(datetime)move(d,true);
      else commit(field,iso(d));
    }
    function draw(focus) {
      const focused=document.activeElement, currentDay=today();
      title.textContent=monthLabel.format(focusDate);
      jumpToday.disabled=currentDay!==clamp(currentDay);
      const year=focusDate.getUTCFullYear(), month=focusDate.getUTCMonth();
      const first=new Date(Date.UTC(year,month,1)), offset=(first.getUTCDay()+6)%7;
      previous.disabled=Boolean(lower && iso(new Date(first-dayMs)) < lower);
      next.disabled=Boolean(upper && iso(new Date(Date.UTC(year,month+1,1))) > upper);
      days.replaceChildren();
      const monthLength=new Date(Date.UTC(year,month+1,0)).getUTCDate();
      const cells=Math.ceil((offset+monthLength)/7)*7;
      for (let i=0;i<cells;i++) {
        const d=new Date(+first+(i-offset)*dayMs), value=iso(d);
        const b=button(d.getUTCDate(),dayLabel.format(d));
        b.dataset.date=value;
        if(datetime && value===opposite.day && value!==iso(selected)){
          b.dataset.endpoint='';
          b.setAttribute('aria-label',dayLabel.format(d)+', '+opposite.label);
        }
        b.tabIndex=value===iso(focusDate)?0:-1;
        b.disabled=value!==clamp(value);
        b.toggleAttribute('data-outside',d.getUTCMonth()!==month);
        if(value===currentDay)b.setAttribute('aria-current','date');
        b.setAttribute('aria-pressed',String(value===iso(selected)));
        b.onclick=()=>selectDate(d);
        days.append(b);
      }
      position();
      if(focus||(head.contains(focused)&&focused.disabled)){
        const cell=days.querySelector('[tabindex="0"]');
        cell?.focus({preventScroll:true});
        if(cell&&popup.scrollHeight>popup.clientHeight)cell.scrollIntoView({block:'nearest'});
      }
    }
    previous.onclick=()=>move(shiftMonth(focusDate,-1),false,true);
    next.onclick=()=>move(shiftMonth(focusDate,1),false,true);
    jumpToday.onclick=()=>selectDate(parse(clamp(today())));
    days.onkeydown=e=>{
      const d=parse(e.target.dataset.date), weekday=(d.getUTCDay()+6)%7;
      const offsets={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7,Home:-weekday,End:6-weekday};
      let target;
      if(Object.hasOwn(offsets,e.key))target=new Date(+d+offsets[e.key]*dayMs);
      else if(e.key==='PageUp'||e.key==='PageDown')target=shiftMonth(d,(e.shiftKey?12:1)*(e.key==='PageUp'?-1:1));
      else return;
      e.preventDefault();
      move(target,true,e.key==='PageUp'||e.key==='PageDown');
    };
    if(datetime){
      // Keep both local wall times in the popup. A partial edit must never
      // dispatch a range read, reset selection or clear the previous chart.
      const drafts=['chart-start','chart-end'].map((id,i)=>{
        const input=document.getElementById(id);
        return {field:input,label:i?'Đến':'Từ',day:input.value.slice(0,10)||today(),
          time:(input.value.slice(11,16)||'00:00').split(':')};
      });
      let active=drafts.findIndex(item=>item.field===field);
      const editor=element('div','interval-points');
      editor.setAttribute('role','group');
      editor.setAttribute('aria-label','Chọn mốc cần chỉnh');
      popup.classList.add('interval-calendar');
      popup.setAttribute('aria-label','Khoảng thời gian, UTC+7');
      const month=element('div','interval-month');
      month.append(head,week,days);
      popup.append(editor,month);
      const summary=element('output','interval-summary');
      summary.id=popup.id+'-interval';
      summary.setAttribute('role','status');
      summary.setAttribute('aria-atomic','true');
      const controls=element('div','calendar-time'), time=drafts[active].time;
      const syncSteppers=[];
      const validTime=input=>input.validity.valid && /^[0-9]{1,2}$/.test(input.value);
      const inputs=['Giờ','Phút'].map((name,i)=>{
        const label=element('label','',name), input=element('input');
        input.type='number';input.required=true;input.min=0;input.max=i?59:23;input.step=1;input.value=time[i];
        const unit=element('div','calendar-unit'), group=element('div','calendar-stepper');
        input.id=popup.id+'-time-'+i;input.inputMode='numeric';label.htmlFor=input.id;
        const less=button('−','Giảm '+name.toLocaleLowerCase('vi')), more=button('+','Tăng '+name.toLocaleLowerCase('vi'));
        function syncLimits(){
          less.disabled=input.value!=='' && input.valueAsNumber<=Number(input.min);
          more.disabled=input.value!=='' && input.valueAsNumber>=Number(input.max);
        }
        function step(direction){
          if(direction>0)input.stepUp();else input.stepDown();
          input.value=String(input.valueAsNumber).padStart(2,'0');
          syncLimits();
          updateInterval();
          // A clicked button need not have focus in WebKit. Give keyboard users
          // a valid next target when the stepper reaches either boundary.
          if((direction>0?more:less).disabled)input.focus();
        }
        less.onclick=()=>step(-1);more.onclick=()=>step(1);
        input.addEventListener('input',()=>{syncLimits();updateInterval();});
        syncSteppers.push(syncLimits);
        input.addEventListener('blur',()=>{if(validTime(input))input.value=String(input.valueAsNumber).padStart(2,'0');});
        group.append(less,input,more);unit.append(label,group);controls.append(unit);syncLimits();
        return input;
      });
      const apply=button('Áp dụng');
      apply.className='calendar-apply';
      apply.dataset.action='primary';
      apply.setAttribute('aria-describedby',summary.id);
      const values=()=>drafts.map(item=>item.day+'T'+item.time.join(':'));
      function duration(minutes){
        const days=Math.floor(minutes/1440), hours=Math.floor(minutes/60)%24, rest=minutes%60;
        return [days&&days+' ngày',hours&&hours+' giờ',rest&&rest+' phút'].filter(Boolean).join(' ');
      }
      function edit(index){
        active=index;
        const item=drafts[index];
        lower=item.field.min.slice(0,10);
        upper=limit(item.field);
        inputs.forEach((input,i)=>{
          input.value=item.time[i];
          syncSteppers[i]();
        });
        move(parse(item.day),true);
      }
      for(const [index,item] of drafts.entries()){
        const point=button('');
        point.className='interval-point';
        const stamp=element('span','interval-stamp');
        point.append(element('span','interval-label',item.label),stamp);
        item.point=point;
        item.stamp=stamp;
        point.onclick=()=>edit(index);
        editor.append(point);
      }
      updateInterval=()=>{
        drafts[active].day=iso(selected);
        opposite=drafts[1-active];
        drafts[active].time=inputs.map(input=>validTime(input)?
          String(input.valueAsNumber).padStart(2,'0'):input.value);
        let error='';
        for(const [i,item] of drafts.entries()){
          const [h,m]=item.time.map((v,j)=>/^\d{2}$/.test(v)&&Number(v)<(j?60:24)?v:'––');
          const invalid=h==='––'||m==='––';
          if(invalid&&!error)error=item.label+' · '+(h==='––'?'Giờ từ 0 đến 23.':'Phút từ 0 đến 59.');
          item.point.setAttribute('aria-pressed',String(i===active));
          item.point.setAttribute('aria-invalid',String(invalid));
          item.stamp.textContent=item.day.split('-').reverse().join('/')+' · '+h+':'+m;
        }
        const [start,end]=values().map(v=>Date.parse(v+':00+07:00'));
        if(!error&&!(end>start)){
          error='Mốc Đến phải sau mốc Từ.';
          drafts[1].point.setAttribute('aria-invalid','true');
        }
        summary.toggleAttribute('data-error',Boolean(error));
        const text=error||duration((end-start)/60000)+' · UTC+7';
        if(summary.textContent!==text){
          summary.textContent=text;
          position();
        }
        apply.toggleAttribute('data-invalid',Boolean(error));
        apply.textContent=error?'Sửa mốc':'Áp dụng';
        inputs.forEach(input=>input.setAttribute('aria-invalid',String(!validTime(input))));
      };
      apply.onclick=()=>{
        updateInterval();
        if(apply.hasAttribute('data-invalid')){
          // Bring the invalid time back into view, even on the other endpoint.
          if(!inputs.some(input=>!validTime(input))){
            const index=drafts.findIndex(item=>item.point.getAttribute('aria-invalid')==='true');
            if(index!==-1 && index!==active)edit(index);
          }
          const bad=inputs.find(input=>!validTime(input));
          (bad||drafts[active].point).focus();
          return;
        }
        const next=values();
        const changed=drafts.filter((item,i)=>item.field.value!==next[i]);
        close();
        if(!changed.length)return;
        // The shared change handler reads both fields. Publish one complete
        // interval even if the user edited both ends in this popup.
        drafts.forEach((item,i)=>{item.field.value=next[i];});
        refresh.forEach(sync=>sync());
        for(const item of changed)item.field.dispatchEvent(new Event('input',{bubbles:true}));
        changed[0].field.dispatchEvent(new Event('change',{bubbles:true}));
      };
      controls.addEventListener('keydown',e=>{
        if(e.key==='Enter'&&!e.isComposing&&inputs.includes(e.target)){e.preventDefault();apply.click();}
      });
      controls.append(apply);
      popup.append(summary,controls);
      opened.switchEndpoint=(other,anchor)=>{
        const index=drafts.findIndex(item=>item.field===other);
        if(index===-1)return;
        if(opened.trigger===anchor && active===index)return close();
        // An explicit click outside the dialog moves its anchor and Escape target.
        if(opened.trigger!==anchor){
          opened.trigger.setAttribute('aria-expanded','false');
          opened.trigger.removeAttribute('aria-controls');
          opened.trigger=anchor;
          anchor.setAttribute('aria-expanded','true');
          anchor.setAttribute('aria-controls',popup.id);
        }
        edit(index);
      };
      updateInterval();
    }
    draw(true);
  }

  for (const [i, field] of [...fields].entries()) {
    const select=field.tagName==='SELECT';
    if(select && field.size>1)continue;
    const label=field.labels?.[0];
    const name=label ? [...label.childNodes].filter(n=>n.nodeType===Node.TEXT_NODE).map(n=>n.textContent).join(' ').trim() : field.name;
    const trigger=element('button','field-trigger');
    trigger.dataset.action='neutral';trigger.id='picker-'+(field.id||i);trigger.type='button';trigger.dataset.label=name;
    trigger.dataset.kind=select?'list':'date';trigger.setAttribute('aria-haspopup',select?'listbox':'dialog');trigger.setAttribute('aria-expanded','false');
    if(label)label.htmlFor=trigger.id;
    field.after(trigger);field.hidden=true;
    const sync=()=>{
      const [date,time]=(field.value||'').split('T');
      const text=select?field.selectedOptions[0]?.label : date ? date.split('-').reverse().join('/')+(time?' · '+time:'') : 'Chọn ngày';
      trigger.textContent=text||'Chọn';trigger.disabled=field.disabled || (select && !field.options.length);
      trigger.setAttribute('aria-label',name+' · '+trigger.textContent);
    };
    sync();refresh.push(sync);
    if(select)new MutationObserver(sync).observe(field,{subtree:true,childList:true,characterData:true,attributes:true});
    trigger.onclick=()=>{
      if(opened?.switchEndpoint&&field.type==='datetime-local')opened.switchEndpoint(field,trigger);
      else if(opened?.trigger===trigger)close();
      else if(select)list(field,trigger);
      else calendar(field,trigger);
    };
    trigger.onkeydown=e=>{
      if(select && !e.ctrlKey && !e.metaKey && !e.altKey && (['ArrowDown','ArrowUp','Home','End'].includes(e.key)||(e.key.length===1 && e.key!==' '))){
        e.preventDefault();list(field,trigger,e.key);
      }
    };
    if(!select)field.addEventListener('input',sync);
    field.addEventListener('change',sync);
  }
  function dismissOutside(e){
    if(!opened||opened.popup.contains(e.target)||opened.trigger.contains(e.target))return;
    if(opened.switchEndpoint&&e.target.closest('#hour-field .field-trigger'))return;
    close(false);
  }
  document.addEventListener('pointerdown',dismissOutside);
  document.addEventListener('focusin',dismissOutside);
  document.addEventListener('keydown',e=>{
    if(!opened)return;
    if(e.key==='Escape'){e.preventDefault();close();}
    else if(e.key==='Tab'){
      const last=opened.popup.querySelector('.calendar-apply');
      if(opened.popup.getAttribute('role')==='listbox'||(!e.shiftKey&&e.target===(last||opened.popup.querySelector('[tabindex="0"]')))||(e.shiftKey&&e.target===opened.popup.querySelector('button:not(:disabled)')))close();
    }
  });
  document.addEventListener('scroll',e=>{if(opened && !opened.popup.contains(e.target))position();},true);
  window.addEventListener('resize',position);
  document.addEventListener('desk-view',()=>close(false));
  document.addEventListener('desk-identity',()=>close(false));
  window.addEventListener('portal-view',()=>{if(opened&&!opened.trigger.getClientRects().length)close(false);refresh.forEach(sync=>sync());});
  window.addEventListener('pageshow',()=>refresh.forEach(sync=>sync()));
})();
