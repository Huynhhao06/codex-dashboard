(() => {
  const main=document.getElementById('desk'),header=main.querySelector('.proxy-topbar');
  const rail = document.createElement('div');
  rail.className = 'proxy-scroll-rail';
  const thumb = document.createElement('div');
  thumb.className = 'proxy-scroll-thumb';
  rail.append(thumb);
  document.body.append(rail);
  document.documentElement.classList.add('proxy-custom-scroll');

  const scroller = document.scrollingElement;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let dragOffset = 0;
  let motionFrame = 0;
  let targetScroll = 0;
  let animatedScroll = 0;
  let velocity = 0;
  let frameTime = 0;
  let lastThumbTop = 0;
  let lastPaint = 0;
  let trailTimer = 0;

  function stopMotion() {
    cancelAnimationFrame(motionFrame);
    motionFrame = 0;
    velocity = 0;
  }

  function clearTrail() {
    clearTimeout(trailTimer);
    thumb.removeAttribute('data-moving');
  }

  function syncRail(fromScroll = false) {
    const range = scroller.scrollHeight - scroller.clientHeight;
    const height = rail.clientHeight;
    const size = Math.min(height, header.offsetHeight);
    const progress = range > 0 ? Math.min(1, Math.max(0, scroller.scrollTop / range)) : 0;
    const top = Math.round(progress * (height - size));
    rail.toggleAttribute('data-static', range <= 0);
    thumb.style.height = size + 'px';
    thumb.style.top = top + 'px';

    const now = performance.now();
    const delta = top - lastThumbTop;
    if (fromScroll && delta && !reducedMotion.matches && progress > 0 && progress < 1) {
      const elapsed = Math.max(8, Math.min(40, now - lastPaint));
      const trail = Math.max(-18, Math.min(18, -delta * 9 / elapsed));
      thumb.style.setProperty('--rail-trail', trail.toFixed(2) + 'px');
      thumb.toggleAttribute('data-moving', Math.abs(trail) >= .75);
      clearTimeout(trailTimer);
      trailTimer = setTimeout(clearTrail, 55);
    } else if (!fromScroll || progress === 0 || progress === 1) {
      clearTrail();
    }
    lastThumbTop = top;
    lastPaint = now;
  }

  function advanceScroll(now) {
    // Critically damped response. Integrate elapsed time so 60 Hz and 120 Hz feel alike.
    const dt = Math.max(0, (now - frameTime) / 1000);
    frameTime = now;
    const rate = 38;
    const distance = animatedScroll - targetScroll;
    const impulse = velocity + rate * distance;
    const decay = Math.exp(-rate * dt);
    animatedScroll = targetScroll + (distance + impulse * dt) * decay;
    velocity = (velocity - rate * impulse * dt) * decay;
    if (Math.abs(animatedScroll - targetScroll) <= .5) {
      scroller.scrollTop = targetScroll;
      stopMotion();
      return;
    }
    scroller.scrollTop = animatedScroll;
    motionFrame = requestAnimationFrame(advanceScroll);
  }

  function scrollRail(event) {
    const track = rail.getBoundingClientRect();
    const distance = track.height - thumb.offsetHeight;
    if (distance <= 0) return;
    const progress = Math.max(0, Math.min(1, (event.clientY - track.top - dragOffset) / distance));
    targetScroll = progress * (scroller.scrollHeight - scroller.clientHeight);
    if (reducedMotion.matches || progress === 0 || progress === 1) {
      stopMotion();
      scroller.scrollTop = targetScroll;
      return;
    }
    if (!motionFrame) {
      animatedScroll = scroller.scrollTop;
      frameTime = performance.now();
      motionFrame = requestAnimationFrame(advanceScroll);
    } else if ((targetScroll - animatedScroll) * velocity < 0) {
      velocity = 0;
    }
  }
  rail.addEventListener('pointerdown', event => {
    if (rail.hasAttribute('data-static') || event.button !== 0 || !event.isPrimary) return;
    stopMotion();
    dragOffset = event.target === thumb ? event.clientY - thumb.getBoundingClientRect().top : thumb.offsetHeight / 2;
    rail.setPointerCapture(event.pointerId);
    if (event.target !== thumb) scrollRail(event);
  });
  rail.addEventListener('pointermove', event => {
    if (rail.hasPointerCapture(event.pointerId)) scrollRail(event);
  });
  rail.addEventListener('pointercancel', stopMotion);
  rail.setAttribute('aria-hidden', 'true');
  addEventListener('scroll', () => syncRail(true), { passive: true });
  addEventListener('wheel', stopMotion, { passive: true });
  addEventListener('keydown', stopMotion);
  addEventListener('pointerdown', event => {
    if (!rail.contains(event.target)) stopMotion();
  }, { passive: true });
  reducedMotion.addEventListener('change', () => {
    if (motionFrame && reducedMotion.matches) scroller.scrollTop = targetScroll;
    stopMotion();
    clearTrail();
  });
  function resizeRail() {
    stopMotion();
    syncRail();
  }
  addEventListener('resize', resizeRail);
  const railObserver = new ResizeObserver(resizeRail);
  railObserver.observe(main);
  railObserver.observe(header);
  railObserver.observe(rail);

  addEventListener('portal-view',resizeRail);
  syncRail();
})();
