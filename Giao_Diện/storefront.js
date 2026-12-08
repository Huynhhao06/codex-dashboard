'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const money = n => new Intl.NumberFormat('vi-VN').format(n) + ' ₫';
  const num = n => new Intl.NumberFormat('vi-VN').format(n);
  const DEVICE_RE = /^TB-[A-F0-9]{24}$/;

  let unitPrice = 10000;
  let blockSize = 1_000_000_000;
  let salesOpen = false;
  let activeCode = null;
  let activeExpiresAt = 0;
  let activeMemo = '';
  let pollTimer = null;
  let clockTimer = null;
  let busy = false;

  function setNotice(el, text, tone = 'info') {
    if (!el) return;
    el.textContent = text || '';
    if (text) el.dataset.notice = tone;
    else delete el.dataset.notice;
  }

  function toast(text, tone = 'info') {
    const stack = $('toast-stack');
    if (!stack || !text) return;
    const item = document.createElement('div');
    item.className = 'notice-toast';
    item.dataset.notice = tone;
    const span = document.createElement('span');
    span.textContent = text;
    item.append(span);
    stack.append(item);
    setTimeout(() => item.remove(), 4500);
  }

  async function requestJson(url, body) {
    const res = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Máy chủ chưa xử lý được yêu cầu (HTTP ${res.status}).`);
    return data;
  }

  function currentBlocks() {
    const v = Number($('token-blocks').value);
    return Number.isInteger(v) && v >= 1 && v <= 100 ? v : null;
  }

  function syncPricing() {
    const b = currentBlocks();
    const dev = $('device-code').value.trim().toUpperCase();
    $('sum-tokens').textContent = b ? num(b * blockSize) + ' token' : '—';
    $('sum-amount').textContent = b ? money(b * unitPrice) : '—';
    $('qty-minus').disabled = busy || !b || b <= 1;
    $('qty-plus').disabled = busy || !b || b >= 100;
    $('submit-order').disabled = busy || !salesOpen || !b || !DEVICE_RE.test(dev);
    for (const card of document.querySelectorAll('.sf-plan-card')) {
      card.dataset.selected = String(Number(card.dataset.blocks) === b);
    }
  }

  function renderQrCanvas(payload) {
    const box = $('qr-box');
    const canvas = $('qr-canvas');
    if (!payload || typeof qrcode !== 'function') {
      box.hidden = true;
      return;
    }
    const qr = qrcode(0, 'M');
    qr.addData(payload);
    qr.make();
    const n = qr.getModuleCount();
    const scale = 6;
    canvas.width = canvas.height = (n + 6) * scale;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#101010';
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (qr.isDark(y, x)) ctx.fillRect((x + 3) * scale, (y + 3) * scale, scale, scale);
      }
    }
    box.hidden = false;
  }

  function renderFactRows(dl, pairs) {
    dl.replaceChildren(...pairs.filter(([, v]) => v != null && v !== '').flatMap(([k, v]) => {
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.textContent = k;
      dd.textContent = String(v);
      return [dt, dd];
    }));
  }

  function updateClock() {
    if (!activeCode || !activeExpiresAt) {
      $('ticket-timer').hidden = true;
      return;
    }
    const left = Math.max(0, activeExpiresAt - Math.floor(Date.now() / 1000));
    $('ticket-timer').hidden = false;
    $('ticket-timer').textContent = `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`;
    if (left <= 0 && $('ticket-badge').dataset.state === 'pending') {
      void refreshReceipt();
    }
  }

  function stopPolling() {
    clearInterval(pollTimer);
    pollTimer = null;
    clearInterval(clockTimer);
    clockTimer = null;
  }

  function renderReceipt(r) {
    $('payment-guide').hidden = true;
    $('active-ticket').hidden = false;
    activeCode = r.code;
    activeExpiresAt = r.expiresAt || 0;
    $('ticket-title').textContent = `Đơn hàng #${r.code}`;
    const badge = $('ticket-badge');
    badge.dataset.state = r.status;

    if (r.status === 'paid') {
      stopPolling();
      $('ticket-timer').hidden = true;
      badge.textContent = 'Đã thanh toán';
      $('qr-box').hidden = true;
      activeMemo = '';
      renderFactRows($('ticket-lines'), [
        ['Thiết bị nhận', r.deviceCode || $('device-code').value.trim().toUpperCase()],
        ['Số token đã cộng', `${r.blocks}B (${num((r.blocks || 0) * blockSize)} token)`],
        ['Số tiền', money(r.amount)],
        ['Trạng thái', 'Đã kích hoạt tự động cho ứng dụng trên máy'],
      ]);
      setNotice($('ticket-notice'), 'Thanh toán thành công! Mở ứng dụng Quản lí token Codex trên máy để sử dụng ngay.', 'success');
      $('copy-memo').hidden = true;
      $('cancel-order').hidden = true;
      $('new-order').hidden = false;
      sessionStorage.removeItem('sf_active_order');
      return;
    }

    if (r.status === 'expired') {
      stopPolling();
      $('ticket-timer').hidden = true;
      badge.textContent = 'Đã hủy / Hết hạn';
      $('qr-box').hidden = true;
      activeMemo = '';
      renderFactRows($('ticket-lines'), [
        ['Mã đơn', '#' + r.code],
        ['Số tiền', r.amount ? money(r.amount) : '—'],
      ]);
      setNotice($('ticket-notice'), 'Đơn hàng đã hết thời gian chờ 5 phút hoặc đã hủy. Bạn có thể tạo đơn mới.', 'warning');
      $('copy-memo').hidden = true;
      $('cancel-order').hidden = true;
      $('new-order').hidden = false;
      sessionStorage.removeItem('sf_active_order');
      return;
    }

    // Pending state
    badge.textContent = 'Đang chờ chuyển khoản';
    renderQrCanvas(r.qr);
    activeMemo = r.transfer?.memo || ('TOKEN ' + r.code);
    renderFactRows($('ticket-lines'), [
      ['Thiết bị nhận', r.deviceCode || $('device-code').value.trim().toUpperCase()],
      ['Số lượng', `${r.blocks}B (${num((r.blocks || 0) * blockSize)} token)`],
      ['Ngân hàng', 'MB Bank'],
      ['Chủ tài khoản', r.transfer?.accountName || 'MB BANK'],
      ['Số tài khoản', r.transfer?.accountNo || '—'],
      ['Số tiền chính xác', money(r.amount)],
      ['Nội dung chuyển khoản', activeMemo],
    ]);
    setNotice($('ticket-notice'), 'Quét mã VietQR bằng ứng dụng ngân hàng. Giữ đúng nội dung chuyển khoản để cộng token tự động.', 'info');
    $('copy-memo').hidden = false;
    $('cancel-order').hidden = false;
    $('new-order').hidden = true;
    sessionStorage.setItem('sf_active_order', String(r.code));
    updateClock();
  }

  async function refreshReceipt() {
    if (!activeCode || busy) return;
    try {
      const r = await requestJson('/han-muc/orders/' + encodeURIComponent(activeCode));
      renderReceipt(r);
    } catch (err) {
      setNotice($('ticket-notice'), err.message, 'warning');
    }
  }

  function startPolling(code) {
    stopPolling();
    activeCode = code;
    pollTimer = setInterval(refreshReceipt, 4000);
    clockTimer = setInterval(updateClock, 1000);
  }

  // Prefill device code from query (?device=TB-...)
  const params = new URLSearchParams(location.search);
  const queryDevice = (params.get('device') || '').trim().toUpperCase();
  if (DEVICE_RE.test(queryDevice)) {
    $('device-code').value = queryDevice;
  }

  $('device-code').addEventListener('input', e => {
    const pos = e.target.selectionStart;
    e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '');
    try { e.target.setSelectionRange(pos, pos); } catch {}
    syncPricing();
  });
  $('token-blocks').addEventListener('input', syncPricing);
  $('qty-minus').addEventListener('click', () => {
    const b = currentBlocks() || 2;
    $('token-blocks').value = String(Math.max(1, b - 1));
    syncPricing();
  });
  $('qty-plus').addEventListener('click', () => {
    const b = currentBlocks() || 0;
    $('token-blocks').value = String(Math.min(100, b + 1));
    syncPricing();
  });

  for (const btn of document.querySelectorAll('[data-pick]')) {
    btn.addEventListener('click', () => {
      $('token-blocks').value = btn.dataset.pick;
      syncPricing();
      $('mua-ngay').scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (!DEVICE_RE.test($('device-code').value.trim())) $('device-code').focus();
      else $('submit-order').focus();
    });
  }

  $('order-form').addEventListener('submit', async e => {
    e.preventDefault();
    const blocks = currentBlocks();
    const deviceCode = $('device-code').value.trim().toUpperCase();
    if (!blocks || !DEVICE_RE.test(deviceCode)) {
      setNotice($('store-status'), 'Vui lòng nhập đúng Mã thiết bị (TB- gồm 24 ký tự hex).', 'warning');
      return;
    }
    busy = true;
    syncPricing();
    setNotice($('store-status'), 'Đang khởi tạo mã VietQR MB Bank…', 'info');
    try {
      const created = await requestJson('/han-muc/orders', {
        plan: 'tokens',
        blocks,
        expectedPrice: blocks * unitPrice,
        deviceCode,
      });
      setNotice($('store-status'), '');
      const full = await requestJson('/han-muc/orders/' + encodeURIComponent(created.code));
      renderReceipt(full);
      startPolling(created.code);
    } catch (err) {
      setNotice($('store-status'), err.message, 'error');
    } finally {
      busy = false;
      syncPricing();
    }
  });

  $('copy-memo').addEventListener('click', async () => {
    if (!activeMemo) return;
    try {
      await navigator.clipboard.writeText(activeMemo);
      toast('Đã chép nội dung chuyển khoản: ' + activeMemo, 'success');
    } catch {}
  });

  $('cancel-order').addEventListener('click', async () => {
    if (!activeCode || busy) return;
    busy = true;
    try {
      await requestJson('/han-muc/orders/' + encodeURIComponent(activeCode) + '/cancel', {});
      const r = await requestJson('/han-muc/orders/' + encodeURIComponent(activeCode));
      renderReceipt(r);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      busy = false;
    }
  });

  $('new-order').addEventListener('click', () => {
    stopPolling();
    activeCode = null;
    $('active-ticket').hidden = true;
    $('payment-guide').hidden = false;
    $('token-blocks').focus();
  });

  $('open-invoices').addEventListener('click', async () => {
    const dlg = $('invoices-dialog');
    const list = $('invoices-list');
    list.replaceChildren();
    setNotice($('invoices-status'), 'Đang tải danh sách đơn trên trình duyệt này…', 'info');
    if (!dlg.open) dlg.showModal();
    try {
      const data = await requestJson('/han-muc/invoices');
      const rows = data.orders || [];
      if (!rows.length) {
        setNotice($('invoices-status'), 'Chưa có đơn hàng nào lưu trên trình duyệt này trong 30 ngày qua.', 'info');
        return;
      }
      setNotice($('invoices-status'), '');
      for (const o of rows) {
        const row = document.createElement('div');
        row.className = 'sf-invoice-row';
        const info = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = `Đơn #${o.code} · ${money(o.amount)}`;
        const sub = document.createElement('small');
        sub.textContent = (o.paid ? 'Đã thanh toán' : o.expired ? 'Đã hết hạn / Hủy' : 'Đang chờ thanh toán') + ' · ' + new Date(o.created * 1000).toLocaleString('vi-VN');
        info.append(title, sub);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.action = 'neutral';
        btn.textContent = 'Xem đơn';
        btn.addEventListener('click', async () => {
          dlg.close();
          try {
            const full = await requestJson('/han-muc/orders/' + encodeURIComponent(o.code));
            renderReceipt(full);
            if (full.status === 'pending') startPolling(full.code);
            $('mua-ngay').scrollIntoView({ behavior: 'smooth' });
          } catch (err) {
            toast(err.message, 'error');
          }
        });
        row.append(info, btn);
        list.append(row);
      }
    } catch (err) {
      setNotice($('invoices-status'), err.message, 'error');
    }
  });

  // Boot: load release version & store config
  (async () => {
    syncPricing();
    fetch('/tai/release.json', { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(rel => {
        if (rel?.version) {
          $('release-badge').textContent = `Quản lí token Codex v${rel.version} · Tặng 500M token Dùng Thử miễn phí`;
        }
      })
      .catch(() => {});

    try {
      const cfg = await requestJson('/han-muc/config');
      if (Number.isSafeInteger(cfg.price)) unitPrice = cfg.price;
      if (Number.isSafeInteger(cfg.block)) blockSize = cfg.block;
      salesOpen = cfg.ready === true;
      setNotice(
        $('store-status'),
        salesOpen ? '' : 'Cổng thanh toán tự động đang tạm bảo trì. Bạn vẫn có thể tải ứng dụng miễn phí ở trên.',
        salesOpen ? 'info' : 'warning'
      );
      syncPricing();

      const resumeCode = params.get('order') || sessionStorage.getItem('sf_active_order');
      if (resumeCode && /^\d{1,15}$/.test(resumeCode)) {
        const full = await requestJson('/han-muc/orders/' + encodeURIComponent(resumeCode)).catch(() => null);
        if (full) {
          renderReceipt(full);
          if (full.status === 'pending') startPolling(full.code);
        }
      }
    } catch (err) {
      setNotice($('store-status'), err.message, 'error');
    }
  })();
})();
