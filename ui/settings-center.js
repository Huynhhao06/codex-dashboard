'use strict';
(() => {
  const bridge = window.desktop;
  const all = selector => document.querySelectorAll(selector);
  const defaults = {theme:'system', scale:100, gridMotion:true, compactTable:false};
  const groups = all('[data-settings-group]');
  const tabs = all('#settings-subnav [data-settings-tab]');
  // The native host prompts before a sensitive IPC. The preview and older bridges
  // rely on the renderer instead, so every operation has one confirmation.
  const hostConfirms = bridge.hostConfirmsSensitive === true;
  const pressed = (button, value) => button.setAttribute('aria-pressed', String(value));
  const refreshPickers = () => window.dispatchEvent(new Event('portal-view'));
  const showError = err => notify(err?.message || 'Chưa hoàn tất thao tác. Hãy thử lại.', 'error');
  let snapshot, activeGroup = 'diag';
  let adminRevision = 0, loadingAlgorithm = false, algorithmReady = false;
  let proxyBusy = false, agentBusy = false, updateBusy = false, repairBusy = false;

  // The host asks for this confirmation itself before starting the uninstaller.
  let confirming = false;
  function confirmDialog(id, accept) {
    const dialog = $(id);
    if (confirming || !dialog || document.querySelector('dialog[open]')) return Promise.resolve(false);
    const revision = adminRevision;
    dialog.returnValue = 'cancel';
    dialog.showModal();
    confirming = true;
    return new Promise(resolve => {
      dialog.addEventListener('close', () => {
        confirming = false;
        resolve(revision === adminRevision && dialog.returnValue === accept);
      }, {once:true});
    });
  }
  function confirmSensitiveAction(message) {
    if ($('sensitive-confirm').open) return Promise.resolve(false);
    $('sensitive-confirm-detail').textContent = message;
    return confirmDialog('sensitive-confirm', 'confirm');
  }
  window.confirmSensitiveAction = confirmSensitiveAction;
  window.confirmAppRemoval = () => confirmDialog('uninstall-confirm', 'remove');

  function showGroup(group) {
    activeGroup = group === 'admin' && !canManage(snapshot) ? 'diag' : group;
    if (activeGroup !== 'account') clearService();
    for (const btn of tabs) pressed(btn, btn.dataset.settingsTab === activeGroup);
    for (const panel of groups) panel.hidden = panel.dataset.settingsGroup !== activeGroup;
    if (activeGroup === 'admin' && !algorithmReady) void changeAlgorithm('read');
    refreshPickers();
  }
  for (const btn of tabs) btn.addEventListener('click', () => showGroup(btn.dataset.settingsTab));

  function applyPreferences(prefs) {
    if (!prefs) return;
    const root = document.documentElement;
    const theme = prefs.theme || 'system';
    root.dataset.theme = theme === 'system'
      ? prefs.effectiveTheme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
      : theme;
    root.dataset.motion = prefs.gridMotion === false ? 'off' : 'on';
    root.dataset.density = prefs.compactTable ? 'compact' : 'comfortable';
    for (const btn of all('[data-ui-theme]')) pressed(btn, btn.dataset.uiTheme === theme);
    for (const btn of all('[data-ui-scale]')) pressed(btn, Number(btn.dataset.uiScale) === (prefs.scale || 100));
    for (const btn of all('[data-ui-motion]')) pressed(btn, btn.dataset.uiMotion === root.dataset.motion);
    for (const btn of all('[data-ui-density]')) pressed(btn, btn.dataset.uiDensity === root.dataset.density);
  }
  async function setPreferences(patch) {
    const controls = all('#appearance-section button');
    for (const ctrl of controls) ctrl.disabled = true;
    try {
      applyPreferences(await bridge.setUiPreferences(patch));
      if (patch === defaults) notify('Đã khôi phục giao diện mặc định.', 'success');
    } catch (err) { showError(err); }
    finally { for (const ctrl of controls) ctrl.disabled = false; }
  }
  $('appearance-section').addEventListener('click', event => {
    const btn = event.target.closest('button');
    if (!btn || btn.getAttribute('aria-pressed') === 'true') return;
    const {uiTheme, uiScale, uiMotion, uiDensity} = btn.dataset;
    if (uiTheme) void setPreferences({theme:uiTheme});
    if (uiScale) void setPreferences({scale:Number(uiScale)});
    if (uiMotion) void setPreferences({gridMotion:uiMotion === 'on'});
    if (uiDensity) void setPreferences({compactTable:uiDensity === 'compact'});
    if (btn.id === 'reset-ui-prefs') void setPreferences(defaults);
  });
  bridge.onUiPreferences(applyPreferences);
  bridge.getUiPreferences().then(applyPreferences).catch(showError);

  const statusLabels = {ok:'Ổn định', auto_fixed:'Đã sửa', action_needed:'Cần xử lý', warning:'Cảnh báo', info:'Lưu ý'};
  function diagnosticStatus(message, state) {
    $('diag-badge').textContent = message;
    $('diag-badge').dataset.state = state;
  }
  function renderReport(report, sent = false) {
    const {issueCount, fixedCount, uploaded, reportCode} = report;
    diagnosticStatus(issueCount ? issueCount + ' mục cần chú ý' : fixedCount ? 'Đã sửa ' + fixedCount + ' lỗi' : 'Không có lỗi',
      issueCount ? 'warn' : 'ok');
    $('diag-result-box').hidden = false;
    $('diag-summary-text').textContent = report.summaryText || 'Đã kiểm tra xong.';
    const code = $('diag-report-code');
    code.hidden = !reportCode;
    const prefix = uploaded ? 'Đã gửi cho Hỗ trợ · ' : sent ? 'Chưa gửi được · ' : 'Mã kiểm tra · ';
    code.replaceChildren(prefix, node('code', reportCode || ''));
    const list = $('diag-check-list');
    list.replaceChildren();
    for (const item of report.checks || []) {
      const li = node('li', '');
      li.dataset.status = item.status;
      const head = node('div', '', 'check-line');
      head.append(node('strong', item.title), node('span', statusLabels[item.status] || 'Kiểm tra'));
      li.append(head);
      if (item.code) {
        const link = node('button', item.code, 'check-code');
        link.type = 'button';
        link.addEventListener('click', () => {
          $('error-catalog-search').value = item.code;
          showGroup('errors');
          filterCatalog('all');
          const match = $('error-catalog-list').querySelector('details');
          if (match) match.open = true;
          $('error-catalog-search').focus();
        });
        li.append(link);
      }
      li.append(node('p', item.detail || ''));
      list.append(li);
    }
    $('diag-details').hidden = !list.children.length;
    $('diag-details').open = issueCount > 0;
  }
  function setRepairBusy(busy) {
    repairBusy = busy;
    for (const btn of all('[data-repair-action], .health-card button')) btn.disabled = busy;
  }
  async function diagnose(options) {
    if (repairBusy) return;
    setRepairBusy(true);
    $('diag-result-box').hidden = true;
    diagnosticStatus(options.uploadReport ? 'Đang gửi…' : options.autoFix ? 'Đang quét và sửa…' : 'Đang kiểm tra…', 'running');
    try {
      const report = await bridge.diagnoseAndFix(options);
      if (report.snapshot) renderSnapshot(report.snapshot);
      renderReport(report, options.uploadReport);
      if (options.uploadReport && !report.uploaded) notify('Chưa gửi được báo cáo. Vui lòng thử lại.', 'warning');
    } catch (err) {
      diagnosticStatus('Kiểm tra thất bại', 'warn');
      showError(err);
    } finally { setRepairBusy(false); }
  }
  $('run-auto-diagnose').addEventListener('click', () => diagnose({autoFix:true}));
  $('run-check-only').addEventListener('click', () => diagnose({autoFix:false}));
  $('send-diag-report').addEventListener('click', () => diagnose({autoFix:false, uploadReport:true}));

  async function repair(action, btn) {
    if (repairBusy) return;
    if (action === 'factory_reset' && !hostConfirms && !await confirmSensitiveAction(
      'Đặt lại giao diện, đa tác nhân, kênh cập nhật và kết nối Codex về mặc định. Số dư token của bạn vẫn được giữ nguyên.'
    )) return;
    setRepairBusy(true);
    btn.setAttribute('aria-busy', 'true');
    try {
      const result = await bridge.repairAction(action);
      if (result?.cancelled) return;
      if (result.snapshot) renderSnapshot(result.snapshot);
      if (result.report) renderReport(result.report);
      notify(result.message || 'Đã hoàn tất.', result.ok === false ? 'warning' : 'success');
    } catch (err) { showError(err); }
    finally {
      setRepairBusy(false);
      btn.removeAttribute('aria-busy');
    }
  }
  document.querySelector('.settings-hub').addEventListener('click', event => {
    const btn = event.target.closest('[data-repair-action]');
    if (btn) void repair(btn.dataset.repairAction, btn);
  });

  let errors = [], errorGroup = 'all';
  const normalize = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  function filterCatalog(group) {
    errorGroup = group;
    const query = normalize($('error-catalog-search').value.trim());
    for (const btn of all('[data-err-group]')) pressed(btn, btn.dataset.errGroup === group);
    const matches = errors.filter(({item, text}) => (group === 'all' || item.group === group) && text.includes(query));
    $('error-catalog-count').textContent = matches.length + ' / ' + errors.length + ' mã lỗi';
    const list = $('error-catalog-list');
    list.replaceChildren();
    if (!matches.length) {
      list.append(node('p', 'Không có kết quả. Hãy thử từ khóa khác hoặc chọn Tất cả.'));
      return;
    }
    for (const {item} of matches) {
      const detail = node('details', '');
      detail.name = 'catalog';
      const head = node('summary', '');
      head.append(node('code', item.code), node('span', item.title));
      const body = node('dl', '');
      for (const [name, value] of [['Biểu hiện', item.symptom], ['Nguyên nhân', item.cause], ['Cách khắc phục', item.fixSummary]]) {
        body.append(node('dt', name), node('dd', value));
      }
      detail.append(head, body);
      if (item.autoFixable && item.fixAction) {
        const fix = node('button', 'Tự sửa lỗi này');
        fix.type = 'button';
        fix.dataset.action = 'primary';
        fix.dataset.repairAction = item.fixAction;
        fix.disabled = repairBusy;
        detail.append(fix);
      }
      list.append(detail);
    }
  }
  async function loadCatalog() {
    $('catalog-retry').hidden = true;
    $('error-catalog-count').textContent = 'Đang tải…';
    try {
      const catalog = await bridge.getErrorCatalog();
      errors = catalog.map(item => ({
        item, text:normalize([item.code, item.groupLabel, item.title, item.symptom, item.cause, item.fixSummary].join(' '))
      }));
      filterCatalog(errorGroup);
    } catch (err) {
      $('catalog-retry').hidden = false;
      $('error-catalog-count').textContent = 'Chưa tải được mã lỗi';
      showError(err);
    }
  }
  $('error-catalog-search').addEventListener('input', () => filterCatalog(errorGroup));
  for (const btn of all('[data-err-group]')) btn.addEventListener('click', () => filterCatalog(btn.dataset.errGroup));
  $('catalog-retry').addEventListener('click', loadCatalog);
  void loadCatalog();

  const service = $('service-link'), code = $('service-code'), activate = $('service-activate');
  const serviceStatus = $('service-status');
  const demoCode = location.protocol !== 'file:';
  if (demoCode) {
    code.readOnly = true;
    $('service-help').textContent = 'Bản xem thử chỉ dùng mã mẫu. Không nhập mã thật.';
  }
  function clearService() {
    service.open = false;
    code.value = '';
    serviceStatus.textContent = '';
  }
  service.addEventListener('toggle', () => {
    if (!service.open) clearService();
    else if (demoCode) code.value = 'demo-only';
  });
  document.addEventListener('desk-view', () => {
    if (activeView !== 'settings') clearService();
  });
  document.addEventListener('desk-identity', clearService);
  $('service-link-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (proxyBusy || service.hidden || !service.open || activeGroup !== 'account') return;
    if (!code.value.trim()) {
      serviceStatus.textContent = 'Vui lòng nhập mã dịch vụ.';
      return;
    }
    proxyBusy = true;
    serviceStatus.textContent = 'Đang liên kết…';
    renderProxy();
    try {
      const pending = bridge.activateProxyKey(code.value.trim());
      code.value = '';
      const next = await pending;
      renderSnapshot(next);
      if (next.proxy?.linked) {
        clearService();
        notify(demoCode ? 'Đã liên kết trong bản xem thử.' : 'Đã liên kết dịch vụ trên máy này.', 'success');
      } else {
        serviceStatus.textContent = 'Chưa xác minh được liên kết. Hãy làm mới để kiểm tra.';
      }
    } catch {
      // Neither the entered code nor a server error containing it should be echoed.
      serviceStatus.textContent = 'Chưa kích hoạt được. Kiểm tra mã dịch vụ và kết nối rồi thử lại.';
    } finally {
      code.value = '';
      proxyBusy = false;
      renderProxy();
    }
  });

  function renderProxy() {
    const proxy = snapshot?.proxy || {};
    const target = proxy.proxyTarget || 'off';
    service.hidden = !snapshot?.proxy || proxy.linked !== false || accessBlocked(snapshot);
    if (service.hidden && service.open) clearService();
    code.disabled = activate.disabled = proxyBusy;
    $('open-dashboard').textContent = proxy.linked === false ? 'Liên kết trên web ↗' : 'Mở tài khoản trên web ↗';
    const connecting = proxy.state === 'connecting' && proxy.autoConnect !== false;
    const on = target === 'server' || target === 'local' || connecting;
    $('token-supply-title').textContent = !snapshot?.proxy ? 'Chưa đọc được kết nối' : connecting ? 'Đang kết nối…' : on ? 'Đang bật' : 'Đã tạm ngừng';
    $('token-supply-desc').textContent = !snapshot?.proxy ? 'Bấm Làm mới để thử lại.' : on ? 'Khi tắt, Codex sẽ dùng hạn mức ChatGPT của bạn.' : 'Codex đang kết nối trực tiếp với OpenAI.';
    $('stop-token-supply').hidden = !on;
    $('resume-token-supply').hidden = !snapshot?.proxy || on;
    $('stop-token-supply').disabled = $('resume-token-supply').disabled = proxyBusy;
    const admin = canManage(snapshot);
    $('topbar-proxy-switch').hidden = !admin;
    for (const btn of all('[data-proxy-target]')) {
      const value = btn.dataset.proxyTarget;
      pressed(btn, admin && value === target);
      btn.disabled = !admin || proxyBusy || (value === 'local' && proxy.localProxyAvailable === false && target !== 'local');
    }
    $('proxy-target-status').textContent = !admin ? '' : proxyBusy || connecting ? 'Đang kết nối…'
      : target === 'local' ? 'Máy này · 127.0.0.1:8787'
      : target === 'server' ? 'Máy chủ · huynhhao.site'
      : proxy.lastError || 'Kết nối trực tiếp với OpenAI';
  }
  async function changeProxy(target) {
    const routing = target !== 'stop' && target !== 'resume';
    if (proxyBusy || !snapshot || (routing && !canManage(snapshot))) return;
    const revision = adminRevision;
    if (!hostConfirms && (target === 'off' || target === 'stop')) {
      if (!await confirmSensitiveAction('Ngừng cung cấp token sẽ tắt Proxy trên máy. Codex sẽ dùng trực tiếp hạn mức ChatGPT của bạn.')) return;
      if (routing && (!canManage(snapshot) || revision !== adminRevision)) return;
    }
    proxyBusy = true;
    renderProxy();
    try {
      const result = target === 'stop' ? await bridge.disconnectProxy()
        : target === 'resume' ? await bridge.connectProxy() : await bridge.setProxyTarget(target);
      if (result?.cancelled || revision !== adminRevision) return;
      renderSnapshot(result);
    } catch (err) { showError(err); }
    finally { proxyBusy = false; renderProxy(); }
  }
  $('stop-token-supply').addEventListener('click', () => changeProxy('stop'));
  $('resume-token-supply').addEventListener('click', () => changeProxy('resume'));
  for (const btn of all('[data-proxy-target]')) btn.addEventListener('click', () => changeProxy(btn.dataset.proxyTarget));

  function renderAgents() {
    const ma = snapshot?.proxy?.multiAgent;
    const select = $('multi-agent-select');
    select.disabled = $('ma-toggle-on').disabled = $('ma-toggle-off').disabled = !ma || agentBusy;
    if (!ma) {
      $('multi-agent-specs').textContent = 'Chưa đọc được cấu hình máy.';
      $('multi-agent-status').textContent = '';
      return;
    }
    const enabled = ma.enabled !== false && ma.mode !== 'off';
    pressed($('ma-toggle-on'), enabled);
    pressed($('ma-toggle-off'), !enabled);
    $('multi-agent-specs').textContent = (ma.cpuCores || '—') + ' nhân CPU · ' + (ma.ramGb || '—') + ' GB RAM';
    $('multi-agent-status').textContent = 'Khuyên dùng ' + (ma.recommended || '—') + ' tác nhân';
    const value = !enabled ? 'off' : ma.mode === 'custom' ? String(ma.maxThreads) : 'auto';
    if (![...select.options].some(opt => opt.value === value)) select.add(new Option(value + ' tác nhân', value));
    if (select.value !== value) {
      select.value = value;
      refreshPickers();
    }
  }
  async function setAgents(value) {
    if (agentBusy) return;
    agentBusy = true;
    const config = value === 'off' || value === 'auto' ? {mode:value} : {mode:'custom', maxThreads:Number(value)};
    $('multi-agent-select').disabled = $('ma-toggle-on').disabled = $('ma-toggle-off').disabled = true;
    try { renderSnapshot(await bridge.setMultiAgent(config)); }
    catch (err) { showError(err); }
    finally { agentBusy = false; renderAgents(); }
  }
  $('ma-toggle-on').addEventListener('click', () => {
    if ($('ma-toggle-on').getAttribute('aria-pressed') !== 'true') void setAgents('auto');
  });
  $('ma-toggle-off').addEventListener('click', () => setAgents('off'));
  $('multi-agent-select').addEventListener('change', e => setAgents(e.target.value));

  function renderUpdates(update) {
    if (!update) {
      $('update-channel-status').textContent = 'Chưa đọc được thông tin cập nhật.';
      $('apply-update-now').hidden = true;
      return;
    }
    pressed($('channel-beta'), update.channel === 'beta');
    pressed($('channel-stable'), update.channel !== 'beta');
    $('apply-update-now').hidden = !update.ready;
    $('apply-update-now').textContent = 'Cập nhật ngay' + (update.version ? ' · ' + update.version : '');
    $('update-channel-status').textContent = update.error || update.status || 'Tự động kiểm tra bản cập nhật';
  }
  async function updateApplication(action) {
    if (updateBusy) return;
    updateBusy = true;
    const buttons = all('#check-updates, #apply-update-now, #update-channel-group button');
    for (const btn of buttons) btn.disabled = true;
    try {
      if (action === 'check') {
        $('update-channel-status').textContent = 'Đang kiểm tra…';
        await bridge.updates();
        renderSnapshot(await bridge.inspect());
      } else if (action === 'install') await bridge.installUpdate();
      else renderSnapshot(await bridge.setUpdateChannel(action));
    } catch (err) {
      renderUpdates(snapshot?.update);
      showError(err);
    } finally {
      updateBusy = false;
      for (const btn of buttons) btn.disabled = false;
    }
  }
  bridge.onUpdateState(renderUpdates);
  $('check-updates').addEventListener('click', () => updateApplication('check'));
  $('apply-update-now').addEventListener('click', () => updateApplication('install'));
  for (const btn of all('#update-channel-group button')) btn.addEventListener('click', () => updateApplication(btn.dataset.channel));

  const params = {
    autopilot:'algo-autopilot', streamProfile:'algo-stream-profile', statelessMode:'algo-stateless-mode',
    autopilotMaxLoops:'algo-max-loops', settleLevel:'algo-settle-level',
    bufferLevel:'algo-buffer-level', maxConcurrency:'algo-concurrency'
  };
  async function changeAlgorithm(action) {
    if (!canManage(snapshot) || loadingAlgorithm || (!algorithmReady && action !== 'read')) return;
    const revision = adminRevision;
    loadingAlgorithm = true;
    const status = $('algo-save-status');
    $('algo-retry').hidden = true;
    $('algo-controls').disabled = true;
    status.textContent = action === 'read' ? 'Đang đọc cấu hình…' : 'Đang áp dụng…';
    try {
      let config;
      if (action === 'read') config = await bridge.getAlgorithmConfig();
      if (action === 'reset') config = await bridge.resetAlgorithmConfig();
      if (action === 'save') {
        const patch = {};
        for (const [key, id] of Object.entries(params)) {
          const input = $(id);
          patch[key] = input.type === 'checkbox' ? input.checked : input.valueAsNumber;
        }
        config = await bridge.setAlgorithmConfig(patch);
      }
      if (!canManage(snapshot) || revision !== adminRevision) return;
      for (const [key, id] of Object.entries(params)) {
        const input = $(id);
        if (input.type === 'checkbox') input.checked = config.values[key];
        else input.value = config.values[key];
      }
      algorithmReady = true;
      status.textContent = config.liveLocalProxy ? 'Cấu hình đang áp dụng trên máy.' : 'Cấu hình có hiệu lực khi bật Proxy Local.';
      if (action !== 'read') notify(action === 'save' ? 'Đã lưu thuật toán.' : 'Đã khôi phục thuật toán.', 'success');
    } catch (err) {
      if (!canManage(snapshot) || revision !== adminRevision) return;
      status.textContent = err.message || 'Chưa cập nhật được cấu hình.';
      $('algo-retry').hidden = algorithmReady;
    } finally {
      if (revision === adminRevision) {
        loadingAlgorithm = false;
        $('algo-controls').disabled = !algorithmReady;
      }
    }
  }
  $('algo-form').addEventListener('submit', e => { e.preventDefault(); void changeAlgorithm('save'); });
  $('reset-algo-btn').addEventListener('click', () => changeAlgorithm('reset'));
  $('algo-retry').addEventListener('click', () => changeAlgorithm('read'));

  function invalidateSession() {
    adminRevision++;
    for (const id of ['sensitive-confirm','uninstall-confirm']) {
      if ($(id).open) $(id).close('cancel');
    }
    loadingAlgorithm = algorithmReady = false;
    $('algo-controls').disabled = true;
    $('algo-form').reset();
    $('algo-save-status').textContent = '';
    if (activeGroup === 'admin') showGroup('diag');
  }
  document.addEventListener('desk-identity', invalidateSession);

  function syncSettings(s) {
    const wasAdmin = canManage(snapshot);
    snapshot = s;
    const admin = canManage(s);
    $('settings-tab-admin').hidden = !admin;
    if (wasAdmin && !admin) invalidateSession();
    renderProxy();
    renderAgents();
    renderUpdates(s?.update);
    applyPreferences(s?.uiPrefs);
  }
  window.settingsCenter = {renderSnapshot:syncSettings, confirmSensitiveAction, showGroup};
})();
