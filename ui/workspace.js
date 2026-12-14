'use strict';
(() => {
  const icons={
    info:'M21.25 12a9.25 9.25 0 1 1-18.5 0 9.25 9.25 0 0 1 18.5 0ZM12 16.5V11h-1.2m.2 5.5h2.2M12 7.45v.2',
    sidebar:'M5 4h14a2.5 2.5 0 0 1 2.5 2.5v11A2.5 2.5 0 0 1 19 20H5a2.5 2.5 0 0 1-2.5-2.5v-11A2.5 2.5 0 0 1 5 4ZM9 4v16M5 8h1.2M5 11h1.2M5 14h1.2',
    search:'M17 10.5a6.9 6.9 0 1 1-13.8 0 6.9 6.9 0 1 1 13.8 0Zm-2 5 5.8 5.8',
    overview:'m2 10 9-7.4a1.6 1.6 0 0 1 2 0l9 7.4M4.5 8.6V20a1 1 0 0 0 1 1h4v-7h5v7h4a1 1 0 0 0 1-1V8.6',
    journal:'M4 6h16M4 12h4m8 0h4M4 18h16M10 12h.5l1.2-3 1.5 6 1.3-3H15',
    users:'M12 7.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM1.8 19.6c-.7-3.3 2.4-6 6.7-6s7.4 2.7 6.7 6zM15.5 4.7a3.4 3.4 0 0 1 0 6.5m2 2.8c3 .5 5 2.6 4.7 5.6h-4',
    settings:'m10 2-.8 2.4-2 .9-2.4-.9-2 3.5 1.9 1.8-.2 2.1-2 1.5 1.4 3.9 2.6-.1 1.5 1.7.2 2.3 4 .9 1.1-2.2 2.2-.6 2.1 1.2 3-3.1-1.2-2.2.7-2.1 2.2-1.1-.9-4-2.5-.2-1.5-1.6.1-2.3-3.8-1.5-1.5 2-2.2-.2ZM15.6 12a3.6 3.6 0 1 1-7.2 0 3.6 3.6 0 0 1 7.2 0Z',
    support:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM9.2 9a2.9 2.9 0 1 1 4.8 2.2c-1.5 1.3-2 1.3-2 3m0 2.9v.12',
    user:'M15.8 8.1a3.8 3.8 0 1 1-7.6 0 3.8 3.8 0 0 1 7.6 0ZM4.3 20c0-3.6 3.4-5.8 7.7-5.8s7.7 2.2 7.7 5.8',
    right:'m9.3 5.2 6.8 6.8-6.8 6.8', plus:'M4.5 12h15M12 4.5v15',
    clock:'M21.3 12a9.3 9.3 0 1 1-18.6 0 9.3 9.3 0 1 1 18.6 0ZM12 6.6V12l3.8 2.5',
    calendar:'M5.5 5h13a2.5 2.5 0 0 1 2.5 2.5v11a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18.5v-11A2.5 2.5 0 0 1 5.5 5ZM3 10h18M8 2.6v5M16 2.6v5M7.8 14h.2m3.8 0h.2m3.8 0h.2m-8.2 3.5H8m3.8 0h.2',
    refresh:'M19 7a8.5 8.5 0 1 0 .7 9m-.4-13.5.1 5.5h-5.5',
    sliders:'M3 7h4m5 0h9M3 17h9m5 0h4M12 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
    bubble:'M3 11a9 8 0 1 1 5.4 7.33L3.8 20l1-4.2A7.4 7.4 0 0 1 3 11ZM8 11h.2m3.7 0h.2m3.7 0h.2',
    copy:'M10 8h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2ZM5 16H4a1 1 0 0 1-1-1V5a2 2 0 0 1 2-2h9a1 1 0 0 1 1 1v1'
  };
  icons.people=icons.users;
  const links=[...$('tabs').querySelectorAll('a')];
  for (const a of links) a.dataset.symbol=a.hash.slice(1);
  const personal=node('span','Ứng dụng','section-label');
  $('tabs').querySelector('[href="#settings"]').before(personal);
  $('tabs').prepend(node('span','Hoạt động','section-label'));
  for (const el of document.querySelectorAll('[data-symbol]')){
    const ns='http://www.w3.org/2000/svg';
    const svg=document.createElementNS(ns,'svg'), path=document.createElementNS(ns,'path');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('class','symbol');
    svg.setAttribute('aria-hidden','true');
    path.setAttribute('d',icons[el.dataset.symbol]);
    svg.append(path); el.prepend(svg);
  }

  $('search-key').textContent=desktopMac?'⌘K':'Ctrl K';
  $('admin-key').textContent=$('journal-key').textContent=desktopMac?'⌘F':'Ctrl F';
  const desk=$('desk'), side=$('sidebar'), shell=document.querySelector('.workspace');
  const narrow=matchMedia('(max-width: 800px)');
  const trigger=$('nav-toggle'), search=$('nav-search');
  let collapsed=false,overlay=false;
  function showSide(open,focus=false){
    if(!open&&search.value)clearSearch();
    if(narrow.matches)overlay=open;
    else collapsed=!open;
    const floating=open&&narrow.matches;
    side.inert=!open;
    shell.inert=floating;
    desk.toggleAttribute('data-open',open);
    trigger.setAttribute('aria-expanded',String(open));
    $('scrim').hidden=!floating;
    if(focus) (open?search:trigger).focus({preventScroll:true});
  }
  const lookup=$('lookup-log'),summary=$('nav-matches');
  const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
    .replace(/đ/g,'d').trim().replace(/\s+/g,' ');
  const available=()=>links.filter(a=>!a.hidden&&!a.classList.contains('filtered'));
  let composing=false;
  const inComposition=e=>composing||e.isComposing||e.keyCode===229;
  function syncLayout(){
    // Remember which control had focus when the sidebar changes layout.
    const focused=document.activeElement;
    // Expanding a search overlay should not discard a query just because the
    // docked sidebar was collapsed before the window became narrow.
    if(!narrow.matches&&overlay&&side.contains(focused))collapsed=false;
    const open=!narrow.matches&&!collapsed;
    overlay=false;
    showSide(open);
    if(open&&focused===trigger)search.focus({preventScroll:true});
    if(!open&&side.contains(focused))trigger.focus({preventScroll:true});
  }
  side.addEventListener('focusout',e=>{
    if(!overlay && e.relatedTarget && !side.contains(e.relatedTarget))clearSearch();
  });
  trigger.onclick=()=>showSide(true,true);
  $('hide-side').onclick=$('scrim').onclick=()=>showSide(false,true);
  function filterSide(){
    const q=normalize(search.value);
    for(const a of links)a.classList.toggle('filtered',!!q&&!normalize(a.textContent).includes(q));
    for(const title of $('tabs').querySelectorAll('.section-label'))title.hidden=!!q;
    lookup.hidden=!q;
    const matches=available();
    const description=matches.length?matches.length+' mục phù hợp':'Không có mục phù hợp';
    summary.textContent=q?description:'';
    side.querySelector('[data-default-result]')?.removeAttribute('data-default-result');
    if(q)(matches[0]||lookup).setAttribute('data-default-result','');
  }
  function clearSearch(){
    composing=false;
    search.value='';
    filterSide();
  }
  syncLayout();
  narrow.addEventListener('change',syncLayout);
  function afterChoice(){
    clearSearch();
    if(overlay)showSide(false,true);
    else trigger.setAttribute('aria-expanded',String(!collapsed&&!narrow.matches));
  }
  function searchJournal(){
    const value=search.value.trim();
    if(!value)return;
    afterChoice();
    findRequest(value);
  }
  search.addEventListener('compositionstart',()=>{composing=true});
  search.addEventListener('compositionend',()=>{composing=false;filterSide()});
  search.addEventListener('blur',()=>{composing=false});
  search.oninput=e=>{if(!inComposition(e))filterSide()};
  document.addEventListener('desk-permissions',()=>{if(!composing&&search.value)filterSide()});
  lookup.onclick=searchJournal;
  side.addEventListener('keydown',e=>{
    if(e.defaultPrevented||inComposition(e)||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
    const field=e.target===search;
    if(!field&&!e.target.matches('#tabs a,#lookup-log'))return;
    if(field&&e.key==='Enter'){
      e.preventDefault();
      if(!normalize(search.value))return;
      (available()[0]||lookup).click();
      return;
    }
    if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
    if(field&&(e.key==='Home'||e.key==='End'))return;
    const items=available();
    if(!lookup.hidden)items.push(lookup);
    if(!items.length)return;
    const index=items.indexOf(e.target);
    let target;
    if(e.key==='Home'||(field&&e.key==='ArrowDown'))target=items[0];
    else if(e.key==='End'||(field&&e.key==='ArrowUp'))target=items.at(-1);
    else target=items[index+(e.key==='ArrowDown'?1:-1)]||search;
    e.preventDefault();
    target.focus();
  });
  document.addEventListener('desk-view',afterChoice);
  side.addEventListener('click',e=>{if(e.target.closest('a'))afterChoice()});
  document.addEventListener('keydown',e=>{
    if(e.defaultPrevented||inComposition(e)||journalComposing||document.querySelector('dialog[open]'))return;
    if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey){
      if(e.key.toLowerCase()==='k'){e.preventDefault();showSide(true,true);search.select()}
      else if(e.key.toLowerCase()==='f'&&!overlay&&['journal','users'].includes(activeView)&&
        !document.querySelector('.field-popup,#row-menu:not([hidden])')){
        const target=activeView==='users'?$('admin-query'):journalSearch;
        if(!target.getClientRects().length)return;
        e.preventDefault();
        target.focus();
        target.select();
      }
      else if([',','1','2'].includes(e.key)){
        e.preventDefault();
        const target={',':'settings','1':'overview','2':'journal'}[e.key];
        if(activeView===target)afterChoice();
        else location.hash=target;
      }
    }
    if(e.key==='Escape'){
      if(search.value&&side.contains(e.target)){
        e.preventDefault();
        search.focus({preventScroll:true});
        clearSearch();
      }
      else if(overlay)showSide(false,true);
    }
    if(e.key==='Tab'&&overlay){
      const items=[...side.querySelectorAll('a,button,input')].filter(x=>x.getClientRects().length);
      const edge=e.shiftKey?items[0]:items.at(-1);
      if(document.activeElement===edge){e.preventDefault();(e.shiftKey?items.at(-1):items[0]).focus()}
    }
  });
  const menus=[...document.querySelectorAll('.journal-table-tools details')];
  function fitMenu(menu){
    const summary=menu.querySelector('summary').getBoundingClientRect();
    const panel=menu.lastElementChild;
    const below=innerHeight-summary.bottom-14;
    const above=summary.top-14;
    // Prefer opening below. On short windows, use the roomier side and
    // keep a small margin even if the options need their own scroll area.
    const up=panel.scrollHeight+2>below&&above>below;
    liveStyle(panel).maxHeight=Math.max(44,up?above:below)+'px';
    liveStyle(panel).top=up?'auto':'calc(100% + 6px)';
    liveStyle(panel).bottom=up?'calc(100% + 6px)':'auto';
    liveStyle(panel).right='0px';
    const rect=panel.getBoundingClientRect();
    if(rect.left<8)liveStyle(panel).right=(rect.left-8)+'px';
    else if(rect.right>innerWidth-8)liveStyle(panel).right=(rect.right-innerWidth+8)+'px';
  }
  for(const menu of menus){
    menu.addEventListener('toggle',()=>{
      if(!menu.open)return;
      for(const other of menus)if(other!==menu)other.open=false;
      fitMenu(menu);
    });
  }
  const fitOpenMenus=()=>{for(const menu of menus)if(menu.open)fitMenu(menu)};
  window.addEventListener('resize',fitOpenMenus);
  document.querySelector('.proxy-content').addEventListener('scroll',fitOpenMenus,{passive:true});
  function closeMenus(e){
    for(const menu of menus)if(menu.open&&!menu.contains(e.target))menu.open=false;
  }
  document.addEventListener('pointerdown',closeMenus);
  document.addEventListener('focusin',closeMenus);
  document.addEventListener('desk-view',closeMenus);
  document.addEventListener('desk-identity',event=>{
    if(composing)search.blur();
    if(document.activeElement===lookup)search.focus({preventScroll:true});
    clearSearch();
    for(const menu of menus){
      if(menu.open&&menu.contains(document.activeElement))menu.querySelector('summary').focus({preventScroll:true});
    }
    closeMenus(event);
  });
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape')return;
    for(const menu of menus)if(menu.open){
      menu.open=false;menu.querySelector('summary').focus();
    }
  });
  const refreshButton=$('refresh-data');
  const syncRefresh=()=>{refreshButton.hidden=!['overview','journal','settings'].includes(activeView)};
  syncRefresh();document.addEventListener('desk-view',syncRefresh);
  refreshButton.onclick=async()=>{
    refreshButton.disabled=true;
    try{await Promise.all([refresh(),range()])}
    finally{refreshButton.disabled=false}
  };
  const toolbar=document.querySelector('.proxy-topbar'),content=document.querySelector('.proxy-content');
  content.addEventListener('scroll',()=>toolbar.toggleAttribute('data-scrolled',content.scrollTop>3),{passive:true});
  const limited=matchMedia('(prefers-reduced-motion:reduce), (prefers-reduced-transparency:reduce), (prefers-contrast:more)');
  // Move only the background, never the amount or checkout target.
  const card=document.querySelector('.balance');
  function resetLight(){
    for(const name of ['--spot-x','--spot-y','--lean-x','--lean-y'])liveStyle(card).removeProperty(name);
  }
  card.addEventListener('pointermove',e=>{
    if(limited.matches||document.documentElement.dataset.motion==='off'||e.pointerType!=='mouse')return;
    const rect=card.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top;
    liveStyle(card).setProperty('--spot-x',Math.round(x)+'px');
    liveStyle(card).setProperty('--spot-y',Math.round(y)+'px');
    liveStyle(card).setProperty('--lean-x',Math.round((.5-x/rect.width)*14)+'px');
    liveStyle(card).setProperty('--lean-y',Math.round((.5-y/rect.height)*9)+'px');
  },{passive:true});
  card.addEventListener('pointerleave',resetLight);
  card.addEventListener('pointercancel',resetLight);
  limited.addEventListener('change',resetLight);
  new MutationObserver(resetLight).observe(document.documentElement,{attributes:true,attributeFilter:['data-motion']});
  document.querySelector('.profile').addEventListener('click',()=>{
    window.settingsCenter.showGroup('account');
  });
  for(const item of document.querySelectorAll('.glass')){
    item.addEventListener('pointermove',e=>{
      if(limited.matches||document.documentElement.dataset.motion==='off'||e.pointerType!=='mouse')return;
      const r=item.getBoundingClientRect();
      liveStyle(item).setProperty('--hx',Math.round(e.clientX-r.left)+'px');
      liveStyle(item).setProperty('--hy',Math.round(e.clientY-r.top)+'px');
    },{passive:true});
  }
})();
