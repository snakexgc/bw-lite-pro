// Two fresh profiles. Reject any endpoint outside the isolated mock origin.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { resolve } from 'node:path';
import { accessFixture } from './auth-fixtures.mjs';

const extension = resolve(process.argv[2] || '.');
for (const fallback of [false, true]) {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true,
    args: ['--disable-background-networking', '--disable-extensions-except=' + extension, '--load-extension=' + extension],
  });
  try {
    const background = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    const server = 'https://sdk.invalid:8443/sub/%E4%BF%9D', device = crypto.randomUUID(), id = crypto.randomUUID();
    const calls = [], errors = [];
    page.on('pageerror', e => errors.push(e.name));
    await page.route(/^https?:/, async route => {
      const r = route.request();
      if (!r.url().startsWith(server + '/')) {
        errors.push('off-origin');
        return route.abort();
      }
      const headers = r.headers();
      calls.push([r.method(), r.url().slice(server.length), headers['device-identifier'] === device,
        !!headers.authorization, headers['bitwarden-client-version'], !!headers['bitwarden-package-type']]);
      if (r.url().endsWith('/config')) return route.fulfill({ json: { featureStates: { 'pm-27060-password-prelogin-from-sdk': true } } });
      if (r.url().endsWith('/password')) {
        assert.deepEqual(r.postDataJSON(), { email: 'user@example.test' });
        return route.fulfill({ json: { kdfSettings: { kdfType: 0, iterations: 5000 }, salt: ' User@Example.Test ' } });
      }
      return route.fulfill({ status: calls.length === 3 ? 204 : 403, body: calls.length === 3 ? '' : 'sensitive-error-placeholder' });
    });
    await page.goto(new URL('/popup/index.html', background.url()).href);
    const result = await page.evaluate(async ({ server, device, id, access, fallback }) => {
      const captured = [];
      const original = globalThis.fetch;
      globalThis.fetch = (...args) => {
        if (args[0] instanceof URL && args[0].pathname.endsWith('.wasm')) captured.push(args[0].pathname.split('/').at(-1));
        return original(...args);
      };
      if (fallback) {
        const Original = WebAssembly.Module;
        WebAssembly.Module = new Proxy(Original, { construct(target, args) {
          if (args[0].byteLength < 64) throw new Error('no SIMD');
          return Reflect.construct(target, args);
        } });
      }
      const { prelogin, api } = await import('/platform/bitwarden.js');
      const { withSdkClient } = await import('/platform/sdk.js');
      const [kdf, version] = await Promise.all([prelogin(server, ' User@Example.Test ', device),
        withSdkClient(server, device, async () => undefined, c => c.version())]);
      const remove = () => api({ server, tokens: { access }, getDeviceId: async () => device },
        '/ciphers/' + id + '/delete', 'PUT', null, undefined, { sdk: true, expectJson: false });
      await remove();
      let status;
      try { await remove(); } catch (e) {
        status = e.message.includes('sensitive-error-placeholder') ? 'unsafe' : e.messageArgs?.[2];
      }
      return { version, kdf, status, captured };
    }, { server, device, id, access: accessFixture('user@example.test'), fallback });
    assert.match(result.version, /e5d44db/);
    assert.equal(result.status, 403);
    assert.equal(result.kdf.kdfIterations, 5000);
    assert.deepEqual(result.captured, ['bitwarden_wasm_internal_bg' + (fallback ? '.mvp' : '') + '.wasm']);
    assert.deepEqual(calls, [
      ['GET', '/api/config', true, false, '2026.12.0', true],
      ['POST', '/identity/accounts/prelogin/password', true, false, '2026.12.0', false],
      ...Array(2).fill(['PUT', '/api/ciphers/' + id + '/delete', true, true, '2026.12.0', false]),
    ]);
    assert.deepEqual(errors, []);
    console.log('Chromium SDK prelogin, 204, 403, redaction and single load passed', fallback ? 'MVP' : 'SIMD');
  } finally { await context.close(); }
}
