// Real MV3 worker, popup realm, Web Locks and chrome.storage. Only synthetic
// requests are permitted, and both realms have their own Fetch stub.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { resolve } from 'node:path';
import { accessFixture } from '../auth-fixtures.mjs';

const extension = resolve(process.argv[2] || '.');
const context = await chromium.launchPersistentContext('', {
  channel: 'chromium', headless: true,
  args: ['--disable-background-networking', '--disable-extensions-except=' + extension, '--load-extension=' + extension],
});
try {
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  const page = await context.newPage();
  await context.route(/^https?:/, route => route.abort());
  await page.goto(new URL('/popup/index.html', worker.url()).href);
  const id = 'overlap', server = 'https://overlap.invalid', generation = crypto.randomUUID();
  const access = accessFixture('example@example.test', id);
  await worker.evaluate(async ({ id, access, server, generation }) => {
    const alarm = 'bwlite:vault-sync';
    const deadline = Date.now() + 8000;
    while (!await chrome.alarms.get(alarm)) {
      if (Date.now() > deadline) throw Error('Worker did not start');
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    const fixture = globalThis.fixture = { calls: [], hold: Promise.withResolvers() };
    globalThis.fetch = async input => {
      const target = new URL(input instanceof Request ? input.url : input);
      if (target.origin !== server) throw Error('Unexpected origin');
      fixture.calls.push(target.pathname);
      if (target.pathname === '/api/accounts/revision-date') return Response.json(Date.now());
      if (target.pathname === '/identity/connect/token') return Response.json({ access_token: access, token_type: 'Bearer' });
      if (target.pathname !== '/api/sync') throw Error('Unexpected endpoint');
      await fixture.hold.promise;
      return new Response('private-server-message', { status: 503 });
    };
    const account = { id, server, lastSync: 1, protectedKey: 'fixture', tokens: { access, refresh: 'fixture' } };
    await chrome.storage.session.set({ [id + ':key']: btoa('x'.repeat(64)) });
    await chrome.storage.local.set({ accounts: [account], activeAccountId: id, [id + ':generation']: generation });
    await chrome.alarms.create(alarm, { when: Date.now() + 25 });
    while (!fixture.calls.includes('/api/sync')) {
      if (Date.now() > deadline) throw Error('Timed out waiting for scheduled sync');
      await new Promise(resolve => setTimeout(resolve, 20));
    }
  }, { id, access, server, generation });
  await page.evaluate(async ({ access, server }) => {
    const { syncVaultAccount } = await import('/vault/sync.js');
    const { local, session } = chrome.storage;
    const [account] = (await local.get('accounts')).accounts;
    const key = new Uint8Array(64).fill(120);
    const calls = globalThis.popupCalls = [];
    globalThis.fetch = async input => {
      const target = new URL(input instanceof Request ? input.url : input);
      if (target.origin !== server) throw Error('Unexpected origin');
      calls.push(target.pathname);
      if (target.pathname === '/identity/connect/token') return Response.json({ access_token: access, token_type: 'Bearer' });
      if (target.pathname === '/api/sync') return new Response(null, { status: 503 });
      throw Error('Unexpected endpoint');
    };
    const run = () => syncVaultAccount(local, session, account, { key }).then(() => 'unexpected success', e => e.messageId);
    globalThis.outcomes = Promise.all([run(), run()]);
  }, { access, server });
  await page.waitForFunction(async id => {
    const { pending } = await navigator.locks.query();
    return pending.some(lock => lock.name === 'bwlite:sync:' + id) &&
      pending.some(lock => lock.name === 'bwlite:foreground-sync:' + id);
  }, id, { timeout: 5000 });
  const workerCalls = await worker.evaluate(() => {
    globalThis.fixture.hold.resolve();
    return globalThis.fixture.calls;
  });
  assert.deepEqual(workerCalls, ['/api/accounts/revision-date', '/identity/connect/token', '/api/sync']);
  assert.deepEqual(await page.evaluate(() => globalThis.outcomes), ['syncFailed', 'apiFailed']);
  assert.deepEqual(await page.evaluate(() => globalThis.popupCalls), ['/identity/connect/token', '/api/sync']);
  console.log('Chromium worker 503 shared by one overlapping popup request. The next explicit retry ran separately.');
} finally {
  await context.close();
}
