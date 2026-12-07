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
    popup.style.maxHeight = Math.min(400, h - 20) + 'px';
    const below = h - r.bottom - 10, above = r.top - 10;
    const upwards = below < popup.offsetHeight + 5 && above > below;
    popup.style.maxHeight = Math.max(80, Math.min(400, (upwards ? above : below) - 5)) + 'px';
    popup.style.left = Math.max(8, Math.min(r.left, w - popup.offsetWidth - 8)) + 'px';
    popup.style.top = Math.max(6, upwards ? r.top - popup.offsetHeight - 5 : r.bottom + 5) + 'px';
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
    popup.style.minWidth = Math.min(trigger.offsetWidth, document.documentElement.clientWidth - 20) + 'px';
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
    const lower = field.min.slice(0,10), upper = field.max.slice(0,10) ||
      (field.id === 'chart-end' ? new Date(Date.now() + 8 * 3600000).toISOString().slice(0,10) : today());
    const clamp = s => lower && s < lower ? lower : upper && s > upper ? upper : s;
    let selected = parse(clamp(field.value.slice(0,10) || today()));
    let focusDate = selected;
    const popup = show(trigger, 'dialog');
    popup.classList.add('field-calendar');
    const head = element('div', 'calendar-head'), title = element('strong'), week = element('div', 'calendar-week'), days = element('div', 'calendar-dates');
    title.setAttribute('aria-live','polite');
    function button(text, name) {
      const b = element('button','',text); b.type='button'; if (name) b.setAttribute('aria-label', name); return b;
    }
    const previous=button('‹','Tháng trước'), next=button('›','Tháng sau');
    head.append(previous,title,next);popup.append(head,week,days);
    for (const name of ['T2','T3','T4','T5','T6','T7','CN']) week.append(element('span','',name));
    week.setAttribute('aria-hidden','true');
    function shiftMonth(date, delta) {
      const end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth()+delta+1, 0));
      return new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), Math.min(end.getUTCDate(), date.getUTCDate())));
    }
    function move(d, focus) { focusDate = parse(clamp(iso(d))); draw(focus); }
    function draw(focus) {
      title.textContent=monthLabel.format(focusDate);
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
        b.dataset.date=value;b.tabIndex=value===iso(focusDate)?0:-1;
        b.disabled=value!==clamp(value);
        b.toggleAttribute('data-outside',d.getUTCMonth()!==month);
        if(value===today())b.setAttribute('aria-current','date');
        b.setAttribute('aria-pressed',String(value===iso(selected)));
        b.onclick=()=>{selected=d;if(datetime)move(d,true);else commit(field,value);};
        days.append(b);
      }
      position();
      if(focus)days.querySelector('[tabindex="0"]')?.focus({preventScroll:true});
    }
    previous.onclick=()=>move(shiftMonth(focusDate,-1),false);
    next.onclick=()=>move(shiftMonth(focusDate,1),false);
    days.onkeydown=e=>{
      const d=parse(e.target.dataset.date), weekday=(d.getUTCDay()+6)%7;
      const offsets={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7,Home:-weekday,End:6-weekday};
      let target;
      if(Object.hasOwn(offsets,e.key))target=new Date(+d+offsets[e.key]*dayMs);
      else if(e.key==='PageUp'||e.key==='PageDown')target=shiftMonth(d,(e.shiftKey?12:1)*(e.key==='PageUp'?-1:1));
      else return;
      e.preventDefault();move(target,true);
    };
    if(datetime){
      const controls=element('div','calendar-time'), time=(field.value.slice(11,16)||'00:00').split(':');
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
          input.value=String(input.valueAsNumber).padStart(2,'0');syncLimits();
        }
        less.onclick=()=>step(-1);more.onclick=()=>step(1);
        input.addEventListener('input',syncLimits);
        input.addEventListener('blur',()=>{if(input.validity.valid)input.value=String(input.valueAsNumber).padStart(2,'0');});
        group.append(less,input,more);unit.append(label,group);controls.append(unit);syncLimits();
        return input;
      });
      const apply=button('Áp dụng');apply.className='calendar-apply';apply.dataset.action='primary';
      apply.onclick=()=>{
        for(const input of inputs)if(!input.reportValidity())return;
        commit(field,iso(selected)+'T'+inputs.map(input=>String(input.valueAsNumber).padStart(2,'0')).join(':'));
      };
      controls.addEventListener('keydown',e=>{
        if(e.key==='Enter' && inputs.includes(e.target)){e.preventDefault();apply.click();}
      });
      controls.append(apply);popup.append(controls);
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
    trigger.onclick=()=>{if(opened?.trigger===trigger)close();else if(select)list(field,trigger);else calendar(field,trigger);};
    trigger.onkeydown=e=>{
      if(select && !e.ctrlKey && !e.metaKey && !e.altKey && (['ArrowDown','ArrowUp','Home','End'].includes(e.key)||(e.key.length===1 && e.key!==' '))){
        e.preventDefault();list(field,trigger,e.key);
      }
    };
    field.addEventListener('change',sync);
  }
  document.addEventListener('pointerdown',e=>{if(opened&&!opened.popup.contains(e.target)&&!opened.trigger.contains(e.target))close(false);});
  document.addEventListener('focusin',e=>{if(opened&&!opened.popup.contains(e.target)&&e.target!==opened.trigger)close(false);});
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
  window.addEventListener('portal-view',()=>{if(opened&&!opened.trigger.getClientRects().length)close(false);refresh.forEach(sync=>sync());});
  window.addEventListener('pageshow',()=>refresh.forEach(sync=>sync()));
})();
