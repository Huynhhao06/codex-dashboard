'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ui = file => fs.readFileSync(path.join(__dirname, '../ui', file), 'utf8');
const desktop = ui('desktop.js');
const permissions = desktop.slice(desktop.indexOf('function accessBlocked('), desktop.indexOf('function renderSnapshot('));
const settings = new vm.Script(permissions + '\n' + ui('settings-center.js'));
const tick = () => new Promise(resolve => setImmediate(resolve));

class Element extends EventTarget {
  constructor(dataset = {}) {
    super();
    this.dataset = dataset;
    this.attrs = new Map();
    this.open = false;
    this.value = '';
    this.children = [];
  }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(name, value) { this.attrs.set(name, value); }
  removeAttribute(name) { this.attrs.delete(name); }
  click() { this.dispatchEvent(new Event('click')); }
  showModal() { this.open = true; }
  close(value = this.returnValue) {
    this.open = false;
    this.returnValue = value;
    // The browser queues the close event after the dialog disappears.
    setImmediate(() => this.dispatchEvent(new Event('close')));
  }
  reset() { this.didReset = true; }
}

function setup(hostConfirmsSensitive = false) {
  const elements = new Map();
  const $ = id => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  };
  const document = new EventTarget(), window = new EventTarget();
  const groups = ['diag', 'admin'].map(settingsGroup => new Element({settingsGroup}));
  const buttons = ['off', 'server', 'local'].map(proxyTarget => new Element({proxyTarget}));
  const reset = $('factory-reset-btn');
  reset.dataset.repairAction = 'factory_reset';
  const hub = new Element();
  hub.closest = selector => selector === '[data-repair-action]' ? reset : null;
  document.querySelector = selector => selector === '.settings-hub' ? hub :
    selector === 'dialog[open]' && [$('sensitive-confirm'), $('uninstall-confirm')].find(dialog => dialog.open);
  document.querySelectorAll = selector => ({
    '[data-settings-group]': groups,
    '[data-proxy-target]': buttons,
    '[data-repair-action], .health-card button': [reset]
  })[selector] || [];
  const calls = [], notices = [], renders = [], pending = [];
  const operation = async name => {
    calls.push(name);
    return hostConfirmsSensitive ? {cancelled:true} : {ok:true};
  };
  window.desktop = {
    hostConfirmsSensitive,
    onUiPreferences() {}, getUiPreferences: async () => null,
    onUpdateState() {}, getErrorCatalog: async () => [],
    getAlgorithmConfig: () => new Promise(resolve => pending.push(resolve)),
    setProxyTarget: operation, repairAction: operation, disconnectProxy: () => operation('stop')
  };
  settings.runInNewContext({
    $, window, document, Event, location:{protocol:'file:'}, node:() => new Element(),
    notify: (...args) => notices.push(args), renderSnapshot: s => renders.push(s)
  });
  const render = (proxy = {}, wallet = {}) => window.settingsCenter.renderSnapshot({
    proxy:{proxyTarget:'server', ...proxy}, wallet
  });
  return {$, window, document, render, groups, buttons, calls, notices, renders, pending,
    dialog:$('sensitive-confirm'), reset:() => hub.click(), stop:() => $('stop-token-supply').click()};
}

test('Dot assets and sensitive dialogs use the original branding and safe default action', () => {
  const html = ui('index.html');
  assert.match(ui('assets/dot.svg'), /<svg\b[^>]*viewBox=/);
  assert.match(html, /class="brand"[^>]*>\s*<img src="assets\/dot\.svg"/);
  assert.match(html, /rel="icon" href="assets\/dot\.svg"/);
  assert.ok(html.indexOf('src="desktop.js"') < html.indexOf('src="settings-center.js"'));
  for (const [id, value] of [['uninstall-confirm','remove'],['sensitive-confirm','confirm']]) {
    const dialog = html.split('<dialog id="' + id + '"')[1].split('</dialog>')[0];
    assert.match(dialog, /<img src="assets\/dot\.svg"/);
    assert.match(dialog, /<h2[^>]*>Bạn đồng tính chứ \?<\/h2>/);
    assert.match(dialog, /<button value="cancel"[^>]*autofocus>Huỷ<\/button>/);
    assert.match(dialog, new RegExp('<button value="' + value + '"[^>]*>Tôi đồng tính</button>'));
  }
});

test('only verified, unblocked admins can open algorithm and routing controls', async () => {
  const h = setup();
  for (const [proxy, wallet] of [
    [{}, {}], [{developerVerified:'true'}, {admin:1}],
    [{developerVerified:true}, {state:'blocked'}],
    ...['revoked','suspended','blocked','banned'].map(accountState => [{accountState, developerVerified:true}, {admin:true}])
  ]) {
    h.render(proxy, wallet);
    h.window.settingsCenter.showGroup('admin');
    assert.equal(h.$('settings-tab-admin').hidden, true);
    assert.equal(h.$('topbar-proxy-switch').hidden, true);
    assert.equal(h.groups[1].hidden, true);
    assert.ok(h.buttons.every(button => button.disabled));
    h.buttons[2].click();
  }
  await tick();
  assert.deepEqual(h.calls, []);
  assert.equal(h.pending.length, 0);
  h.render({}, {admin:true});
  assert.equal(h.$('settings-tab-admin').hidden, false);
  h.render({developerVerified:true});
  assert.equal(h.$('topbar-proxy-switch').hidden, false);
  h.buttons[2].click();
  await tick();
  assert.deepEqual(h.calls, ['local']);
  assert.deepEqual(h.notices, []);
});

test('role loss closes pending dialogs, clears settings and ignores replies from an earlier session', async () => {
  const h = setup();
  h.render({developerVerified:true});
  h.window.settingsCenter.showGroup('admin');
  h.buttons[0].click();
  assert.equal(h.dialog.open, true);
  h.render({developerVerified:true, accountState:'suspended'});
  assert.equal(h.groups[0].hidden, false);
  assert.equal(h.groups[1].hidden, true);
  assert.equal(h.dialog.open, false);
  assert.equal(h.$('algo-form').didReset, true);
  h.render({}, {admin:true});
  h.window.settingsCenter.showGroup('admin');
  h.pending[1]({values:{maxConcurrency:4}});
  await tick();
  h.pending[0]({values:{maxConcurrency:12}});
  await tick();
  assert.equal(h.$('algo-concurrency').value, 4);
  assert.deepEqual(h.calls, []);
  assert.deepEqual(h.notices, []);
});

test('preview requires explicit acceptance for stop, off, reset and uninstall, including after Escape', async () => {
  const h = setup();
  h.render({developerVerified:true});
  for (const [trigger, action] of [[h.stop, 'stop'], [() => h.buttons[0].click(), 'off'], [h.reset, 'factory_reset']]) {
    trigger();
    assert.equal(h.dialog.open, true);
    assert.equal(h.dialog.returnValue, 'cancel');
    assert.equal(await h.window.confirmAppRemoval(), false);
    h.dialog.close();
    assert.equal(await h.window.confirmAppRemoval(), false);
    await tick();
    assert.deepEqual(h.calls, []);
    trigger();
    h.dialog.close('confirm');
    await tick();
    assert.deepEqual(h.calls.splice(0), [action]);
  }
  const ask = h.window.confirmAppRemoval;
  const accepted = ask();
  h.$('uninstall-confirm').close('remove');
  assert.equal(await accepted, true);
  const changed = ask();
  h.document.dispatchEvent(new Event('desk-identity'));
  assert.equal(await changed, false);
  assert.equal(h.notices.length, 1);
  assert.equal(h.notices[0][1], 'success');
});

test('host-owned cancellation releases controls and causes no second prompt, toast or snapshot', async () => {
  const h = setup(true);
  h.render({developerVerified:true});
  for (const trigger of [h.stop, () => h.buttons[0].click(), h.reset, h.reset]) {
    trigger();
    await tick();
    assert.equal(h.dialog.open, false);
    assert.equal(h.$('stop-token-supply').disabled, false);
    assert.ok(h.buttons.every(button => !button.disabled));
  }
  assert.equal(h.$('factory-reset-btn').disabled, false);
  assert.deepEqual(h.calls, ['stop', 'off', 'factory_reset', 'factory_reset']);
  assert.deepEqual(h.renders, []);
  assert.deepEqual(h.notices, []);
});

test('changing identity between acceptance and the queued close event cancels the old request', async () => {
  const h = setup();
  h.render({developerVerified:true});
  for (const trigger of [h.stop, h.reset]) {
    trigger();
    h.dialog.close('confirm');
    h.document.dispatchEvent(new Event('desk-identity'));
    await tick();
  }
  const removal = h.window.confirmAppRemoval();
  h.$('uninstall-confirm').close('remove');
  h.document.dispatchEvent(new Event('desk-identity'));
  assert.equal(await removal, false);
  assert.deepEqual(h.calls, []);
  assert.deepEqual(h.notices, []);
});
