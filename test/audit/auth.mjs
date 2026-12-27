// Compare prelogin model decoding only. Never derive a key with fixture settings.
import assert from 'node:assert/strict';
import { prelogin } from '../../auth/prelogin.js';
import { createHash } from 'node:crypto';
import { binaries, loadSdk } from './sdk.mjs';
import { loadBitwardenSdk } from '../../platform/sdk.js';

const [dir, variant = 'simd'] = process.argv.slice(2);
if (!dir) throw Error('node test/audit/auth.mjs <sdk-package> [simd|mvp]');
const before = globalThis.fetch;
const server = 'https://example.test:8443/a%20b/%E5%BA%93', email = 'case@example.test';
const deviceIdentifier = '00000000-0000-4000-8000-000000000013';
const identityUrl = server + '/identity', apiUrl = server + '/api';
let body;
const calls = [];
try {
  globalThis.fetch = async (input, init) => {
    const r = new Request(input, init);
    const config = r.url === apiUrl + '/config';
    if (!config) {
      assert.equal(r.url, identityUrl + '/accounts/prelogin/password');
      assert.equal(r.method, 'POST');
      assert.equal(await r.text(), JSON.stringify({ email }));
      calls.push(JSON.stringify([[...r.headers], r.credentials, r.mode, r.cache, r.redirect, r.referrer, r.referrerPolicy]));
    }
    const result = config ? Response.json({ featureStates: { 'pm-27060-password-prelogin-from-sdk': true } })
      : Response.json(body);
    Object.defineProperty(result, 'url', { value: r.url });
    return result;
  };
  const sdk = await loadSdk(dir, variant);
  // Simulate the absent SIMD feature only for the extension's capability
  // probe. The requested binary is still compiled and run by the real engine.
  const { Module, compile } = WebAssembly;
  let compiled;
  try {
    if (variant === 'mvp') WebAssembly.Module = class extends Module {
      constructor(bytes) {
        if (bytes.byteLength < 100) throw new WebAssembly.CompileError('No SIMD in this fixture');
        super(bytes);
      }
    };
    WebAssembly.compile = async bytes => {
      compiled = createHash('sha256').update(bytes).digest('hex').toUpperCase();
      return compile(bytes);
    };
    await loadBitwardenSdk();
    assert.equal(compiled, binaries['@bitwarden/sdk-internal'][variant]);
  } finally {
    WebAssembly.Module = Module;
    WebAssembly.compile = compile;
  }
  const client = new sdk.PasswordManagerClient({ get_access_token: async () => undefined },
    { deviceType: 'ChromeExtension', deviceIdentifier, identityUrl, apiUrl,
      bitwardenClientVersion: '2026.12.0', userAgent: navigator.userAgent }, new sdk.ManagedSettingsClient());
  const settings = { kdfType: 0, iterations: 5000 };
  const cases = [
    [{ kdfSettings: settings }, true], [{ KdfSettings: { KdfType: 0, Iterations: 5000 }, Salt: null }, true],
    [{ kdfSettings: settings, salt: ' Mixed Case ' }, true],
    [{ kdfSettings: { ...settings, memory: 1024, parallelism: 16 } }, true],
    [{ kdf: 0, kdfIterations: 5000 }, false], [{ KDFSETTINGS: settings }, false],
    [{ kdfSettings: settings, KdfSettings: settings }, false],
    [{ kdfSettings: { ...settings, Iterations: 5000 } }, false],
    [{ kdfSettings: { kdfType: 0, iterations: 2147483648 } }, false],
    [{ kdfSettings: settings, kdfMemory: '16' }, false],
    [{ kdfSettings: { kdfType: 1, iterations: 2, memory: 16 } }, false],
    [{ kdfSettings: { kdfType: 1, iterations: 2, memory: 16, parallelism: 1 } }, true],
    [{ kdfSettings: { kdfType: 0, iterations: -1 } }, true, false],
  ];
  for (const [json, rustAccepts, liteAccepts = rustAccepts] of cases) {
    body = json;
    const [official, lite] = await Promise.allSettled([
      client.auth().login().get_password_prelogin(email), prelogin(server, email, deviceIdentifier),
    ]);
    assert.equal(calls.length, 2);
    assert.ok(calls[0] === calls[1], 'same headers and Fetch settings');
    calls.length = 0;
    assert.equal(official.status === 'fulfilled', rustAccepts);
    assert.equal(lite.status === 'fulfilled', liteAccepts);
    if (rustAccepts && liteAccepts) {
      assert.equal(official.value.salt.trim().toLowerCase(), lite.value.unlockSalt ?? email);
      const { pBKDF2, argon2id } = official.value.kdf;
      assert.equal(lite.value.kdf, pBKDF2 ? 0 : 1);
      assert.equal(lite.value.kdfIterations, (pBKDF2 ?? argon2id).iterations);
      assert.equal(lite.value.kdfMemory, argon2id?.memory);
      assert.equal(lite.value.kdfParallelism, argon2id?.parallelism);
    }
  }
  client.free();
  console.log('Auth prelogin models:', cases.length, 'paired cases passed, including one expected rejection difference,', variant);
} finally {
  globalThis.fetch = before;
}
