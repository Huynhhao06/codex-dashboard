import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createSite } from '../site.mjs';

test('public catalog & checkout site serves assets with strict CSP, fails closed without API origin, and proxies mock v2 API cleanly', async () => {
  // 1. Fail-closed when no WALLET_API_ORIGIN / apiHandler is configured
  const unconfigured = createSite({ apiOrigin: '' });
  const u1 = await unconfigured.start({ port: 0, host: '127.0.0.1' });
  try {
    const catRes = await fetch(`${u1.baseUrl}/`);
    assert.equal(catRes.status, 200);
    assert.ok((catRes.headers.get('content-security-policy') || '').includes("default-src 'none'"));
    const catHtml = await catRes.text();
    assert.ok(catHtml.includes('/mua-token'));

    const buyRes = await fetch(`${u1.baseUrl}/mua-token`);
    assert.equal(buyRes.status, 200);
    const buyHtml = await buyRes.text();
    assert.ok(buyHtml.includes('10.000 ₫'));
    assert.ok(buyHtml.includes('TB-[A-F0-9]{24}'));

    // Fonts referenced by style.css must resolve 200 (no first-load 404)
    for (const assetPath of ['/assets/style.css', '/assets/dashboard-style.css', '/assets/Manrope-Vietnamese.ttf', '/assets/DM-Sans.ttf']) {
      const aRes = await fetch(`${u1.baseUrl}${assetPath}`, { method: 'HEAD' });
      assert.equal(aRes.status, 200, `Expected 200 for ${assetPath}`);
    }

    const failClosedApi = await fetch(`${u1.baseUrl}/api/v2/store`);
    assert.equal(failClosedApi.status, 503);
    const fcJson = await failClosedApi.json();
    assert.equal(fcJson.error, 'wallet_api_unconfigured');
  } finally {
    await unconfigured.stop();
  }

  // 2. Proxies /api/v2/store and /api/v2/orders to a mock server over WALLET_API_ORIGIN
  const mockApi = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (req.url === '/api/v2/store') {
      res.writeHead(200);
      res.end(JSON.stringify({ pricePerB: 10000, currency: 'VND', paymentReady: true }));
      return;
    }
    if (req.url === '/api/v2/orders' && req.method === 'POST') {
      res.setHeader('Set-Cookie', 'v2_receipt=mock_receipt; HttpOnly; SameSite=Lax; Path=/api/v2/orders');
      res.writeHead(201);
      res.end(JSON.stringify({
        id: 'ord_mock_001',
        amount: 20000,
        blocks: 2,
        status: 'pending',
        deviceCode: 'TB-0123456789ABCDEF01234567',
        expiresAt: new Date(Date.now() + 300_000).toISOString(),
        transferNote: 'TBV2MOCK001',
      }));
      return;
    }
    res.writeHead(404);
    res.end(JSON.stringify({ error: 'not_found' }));
  });
  await new Promise((r) => mockApi.listen(0, '127.0.0.1', r));
  const mockOrigin = `http://127.0.0.1:${mockApi.address().port}`;
  const configured = createSite({ apiOrigin: mockOrigin });
  const u2 = await configured.start({ port: 0, host: '127.0.0.1' });
  try {
    const storeRes = await fetch(`${u2.baseUrl}/api/v2/store`);
    assert.equal(storeRes.status, 200);
    assert.deepEqual(await storeRes.json(), { pricePerB: 10000, currency: 'VND', paymentReady: true });

    const orderRes = await fetch(`${u2.baseUrl}/api/v2/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceCode: 'TB-0123456789ABCDEF01234567', blocks: 2, requestId: 'req-mock-1' }),
    });
    assert.equal(orderRes.status, 201);
    assert.ok((orderRes.headers.get('set-cookie') || '').includes('HttpOnly'));
    const orderJson = await orderRes.json();
    assert.equal(orderJson.amount, 20000);
    assert.equal(orderJson.blocks, 2);
  } finally {
    await configured.stop();
    await new Promise((r) => mockApi.close(r));
  }
});
