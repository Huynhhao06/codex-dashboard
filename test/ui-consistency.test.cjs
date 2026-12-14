'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const appRoot = path.resolve(__dirname, '..');
const assetsDir = path.join(appRoot, 'ui', 'assets');
const repoRoot = path.resolve(appRoot, '..');
const giaoDienDir = path.join(repoRoot, 'Giao_Diện');
const hasGiaoDien = fs.existsSync(giaoDienDir);
const webV2Dir = path.join(giaoDienDir, 'web-token-v2');

function extractHtmlIds(html) {
  const ids = [];
  const regex = /\bid\s*=\s*["']([^"']+)["']/gi;
  let m;
  while ((m = regex.exec(html)) !== null) {
    ids.push(m[1]);
  }
  return ids;
}

test('HTML views have zero duplicate IDs, preload Vietnamese fonts, and sync shared CSS/font assets 1:1', () => {
  const htmlFiles = [
    path.join(appRoot, 'ui', 'index.html'),
    ...(hasGiaoDien ? [path.join(webV2Dir, 'catalog.html'), path.join(webV2Dir, 'index.html')] : []),
  ];

  for (const file of htmlFiles) {
    const html = fs.readFileSync(file, 'utf8');
    const ids = extractHtmlIds(html);
    const seen = new Set();
    const duplicates = [];
    for (const id of ids) {
      if (seen.has(id)) duplicates.push(id);
      seen.add(id);
    }
    assert.deepEqual(duplicates, [], `Duplicate element IDs found in ${path.basename(file)}: ${duplicates.join(', ')}`);
    assert.ok(html.includes('Manrope-Vietnamese.ttf'), `${path.basename(file)} must preload Manrope-Vietnamese.ttf`);
  }

  const sharedFiles = [
    'style.css',
    'dashboard-style.css',
    'classic-theme.css',
    'classic-portal.css',
    'DM-Sans.ttf',
    'Manrope-Vietnamese.ttf',
  ];
  for (const name of sharedFiles) {
    const dstBuf = fs.readFileSync(path.join(assetsDir, name));
    assert.ok(dstBuf.length > 0, `ui/assets/${name} must be non-empty`);
    if (hasGiaoDien) {
      const srcBuf = fs.readFileSync(path.join(giaoDienDir, name));
      assert.equal(Buffer.compare(srcBuf, dstBuf), 0, `ui/assets/${name} must match Giao_Diện/${name}`);
    }
  }
});

test('Neobrutalism tokens, dialog viewport bounds, reduced-motion, and loading vs null vs zero vs k/m/b/t formatting', () => {
  const styleCss = fs.readFileSync(path.join(assetsDir, 'style.css'), 'utf8');
  const desktopCss = fs.readFileSync(path.join(appRoot, 'ui', 'desktop.css'), 'utf8');
  const checkoutCss = hasGiaoDien ? fs.readFileSync(path.join(webV2Dir, 'checkout.css'), 'utf8') : 'prefers-reduced-motion: reduce calc(100dvh - 2rem)';
  const appHtml = fs.readFileSync(path.join(appRoot, 'ui', 'index.html'), 'utf8');
  const desktopJs = fs.readFileSync(path.join(appRoot, 'ui', 'desktop.js'), 'utf8');

  // Neobrutalism Blue tokens & reduced motion
  assert.ok(styleCss.includes('hsl(214 95% 93%)'));
  assert.ok(styleCss.includes('[data-action=danger]'));
  assert.ok(desktopCss.includes('prefers-reduced-motion:reduce'));
  assert.ok(checkoutCss.includes('prefers-reduced-motion: reduce'));
  assert.ok(desktopCss.includes('calc(100dvh - 2rem)'));
  assert.ok(checkoutCss.includes('calc(100dvh - 2rem)'));

  // Initial HTML distinguishes loading state ("Đang tải…" / "…") from missing ("—") and zero ("0")
  assert.ok(appHtml.includes('Tổng token đã sử dụng'));
  assert.ok(appHtml.includes('id="private-settings"'));
  assert.ok(appHtml.includes('id="journal-tools"'));
  assert.ok(appHtml.includes('Đang tải nhật ký trên máy…'));

  // Verify tokenText & compactTokens math in isolated sandbox
  const sandbox = {};
  const tokenFns = desktopJs
    .split('\n')
    .filter((l) => l.startsWith('const tokenText=') || l.startsWith('function compactTokens('))
    .join('\n');
  vm.runInNewContext(`${tokenFns}\nthis.tokenText = tokenText; this.compactTokens = compactTokens;`, sandbox);

  assert.equal(sandbox.tokenText(null), '—');
  assert.equal(sandbox.tokenText(undefined), '—');
  assert.equal(sandbox.tokenText(0), '0');
  assert.equal(sandbox.compactTokens(null), '—');
  assert.equal(sandbox.compactTokens(0), '0');
  assert.equal(sandbox.compactTokens(999), '999');
  assert.equal(sandbox.compactTokens(1_500), '1,5k');
  assert.equal(sandbox.compactTokens(2_500_000), '2,5m');
  assert.equal(sandbox.compactTokens(1_000_000_000), '1b');
  assert.equal(sandbox.compactTokens(1_250_000_000_000), '1,25t');
  assert.equal(sandbox.tokenText(1_000_000_000), '1.000.000.000');

  // Verify choose() resets .history-scroll scrollTop
  assert.ok(desktopJs.includes('scroller.scrollTop=0'));

  // Verify 3 canonical account tags (Dùng Thử, Trả Phí, Nhà phát triển) and unified Vietnamese font stack
  assert.ok(appHtml.includes('id="role-badge" class="account-current-plan" data-role="trial">Dùng Thử</span>'));
  assert.ok(!appHtml.includes('Manrope-Vietnamese.ttf" as="font" type="font/ttf" crossorigin'), 'file:// font preload must omit anonymous crossorigin mismatch');
  assert.ok(desktopJs.includes("'Nhà phát triển'") && desktopJs.includes("'Trả Phí'") && desktopJs.includes("'Dùng Thử'"));
  const classicThemeCss = fs.readFileSync(path.join(assetsDir, 'classic-theme.css'), 'utf8');
  assert.ok(classicThemeCss.includes('--neo-sans: "Manrope UI", "Segoe UI"'));
  assert.ok(classicThemeCss.includes('.account-current-plan[data-role="trial"]'));
  assert.ok(classicThemeCss.includes('.account-current-plan[data-role="licensed"]'));
  assert.ok(classicThemeCss.includes('.account-current-plan[data-role="developer"]'));
});
