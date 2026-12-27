import { accessFixture } from '../auth-fixtures.mjs';
// A fresh extension profile, two ephemeral loopback ports, no production endpoint.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { once } from 'node:events';

const extension = fileURLToPath(new URL('../../', import.meta.url));
const records = [];
async function listen() {
  const http = createServer(async (req, res) => {
    let length = 0;
    for await (const chunk of req) length += chunk.length;
    const headers = req.headers;
    records.push({ method: req.method, body: length > 0, path: req.url, cookie: !!headers.cookie,
      auth: !!headers.authorization, origin: !!headers.origin, referer: !!headers.referer,
      cache: headers['cache-control'], pragma: headers.pragma, ua: !!headers['user-agent'],
      accept: headers.accept, id: !!headers['device-identifier'], mode: headers['sec-fetch-mode'] });
    const redirect = req.url.match(/^\/(301|302|303|307|308)\/(same|other)/);
    if (redirect) res.writeHead(Number(redirect[1]), { location: (redirect[2] === 'same' ? first.url : second.url) + '/target' });
    else res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{}');
  });
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  return { http, url: 'http://127.0.0.1:' + http.address().port };
}
const first = await listen(), second = await listen();
let context;
try {
  context = await chromium.launchPersistentContext('', { channel: 'chromium', headless: true,
    args: ['--disable-background-networking', '--disable-extensions-except=' + extension, '--load-extension=' + extension] });
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  await context.addCookies([{ name: 'probe', value: 'yes', url: first.url }]);
  const page = await context.newPage();
  await page.goto(new URL('/popup/index.html', worker.url()).href);
  await page.evaluate(async url => {
    const { vaultFetch, sdkFetch } = await import('/platform/transport.js');
    await vaultFetch(url + '/ts', { method: 'GET', headers: { Authorization: 'Bearer synthetic', Accept: 'application/json' } });
    await sdkFetch('fixture', url + '/sdk', { method: 'PUT', headers: { Authorization: 'Bearer synthetic' } });
    await fetch(new Request(url + '/request', { method: 'PUT', headers: { 'Device-Type': '2' } }));
    await fetch(url + '/omit', { credentials: 'omit', referrerPolicy: 'no-referrer' });
    for (const code of [301,302,303,307,308]) {
      for (const end of ['same','other']) {
        await vaultFetch(url + '/' + code + '/' + end, { method: 'POST',
          headers: { Authorization: 'Bearer synthetic', 'Content-Type': 'application/json' }, body: '{}' });
      }
    }
  }, first.url);
  // Also exercise the vendor Fetch bridge without Playwright routing.
  await page.evaluate(async ({ url, access }) => {
    const { api } = await import('/auth/session.js');
    const session = { server: url, getDeviceId: async () => crypto.randomUUID(), tokens: { access } };
    await api(session, '/ciphers/' + crypto.randomUUID() + '/delete', 'PUT', null, undefined,
      { sdk: true, expectJson: false });
  }, { url: first.url, access: accessFixture('probe@example.invalid') });
  assert.equal(records.length, 25);
  const wire = records.pop();
  assert.match(wire.path, /^\/api\/ciphers\/[0-9a-f-]{36}\/delete$/);
  assert.deepEqual({ ...wire, path: '/sdk' }, records[1]);
  const [ts, sdk, request, omit] = records;
  assert.equal(ts.cache, 'no-store');
  assert.equal(ts.pragma, 'no-cache');
  assert.equal(ts.accept, 'application/json');
  console.log(context.browser()?.version(), 'TS GET, SDK PUT and controls (presence only)', ts, sdk, request, omit);
  assert.equal(request.cookie, sdk.cookie);
  assert.equal(omit.cookie, false);
  assert.ok(ts.auth && sdk.auth && sdk.id && !ts.id);
  for (let i = 4; i < records.length; i += 2) {
    const [from, to] = records.slice(i, i + 2);
    const keep = /^\/30[78]/.test(from.path);
    assert.equal(to.path, '/target');
    assert.equal(to.method, keep ? 'POST' : 'GET');
    assert.equal(to.body, keep);
    assert.equal(to.auth, from.path.endsWith('same'));
  }
  console.log('10 redirects and native WASM PUT parity passed');
} finally {
  await context?.close();
  first.http.close();
  second.http.close();
}
