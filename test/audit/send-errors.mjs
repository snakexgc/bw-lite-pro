// Exercise the actual bundled browser WASM. Never include requests or server
// response bodies in assertion output, even though all data is generated here.
import { strict as assert } from 'node:assert';
import { accessFixture } from '../auth-fixtures.mjs';
import { prelogin } from '../../auth/prelogin.js';
import { api } from '../../auth/session.js';
import { sdkPreloginFlag } from '../../platform/config-cache.js';
import { deleteSend } from '../../send/operations.js';
import { uploadFile } from '../../send/upload.js';

const server = 'https://tenant.example.test:8443/路径/warden';
const base = new URL(server).href;
const id = crypto.randomUUID(), device = crypto.randomUUID(), access = accessFixture('send@example.test', id);
const marker = crypto.randomUUID(), email = marker + '@example.test';
const storage = 'https://store.example.test/file?sig=' + crypto.randomUUID();
const session = { server, tokens: { access }, getDeviceId: async () => device };
const fileId = '小 文/件-ä?(*~+!';
const filePath = '/api/sends/' + id + '/file/' + new URLSearchParams([['', fileId]]).toString().slice(1);
const fileName = crypto.randomUUID(), payload = new Blob([Uint8Array.of(1, 3, 5)]);
const upload = fileUploadType => uploadFile(session, {
  fileUploadType, url: storage, sendResponse: { id, file: { id: fileId, fileName } },
}, payload);
const originalFetch = globalThis.fetch;
const scenarios = [
  ['POST', filePath, () => upload(0)],
  ['GET', filePath, () => upload(1)],
  ['DELETE', '/api/sends/' + id, () => deleteSend(session, id)],
  ['PUT', '/api/ciphers/' + id + '/delete', () =>
    api(session, '/ciphers/' + id + '/delete', 'PUT', undefined, undefined, { sdk: true, expectJson: false })],
  ['POST', '/identity/accounts/prelogin/password', () => prelogin(server, email, device)],
];
const statuses = [400, 401, 403, 404, 409, 412, 413, 415, 422, 429, 500, 502, 503, 504, 0];
function sanitized(error) {
  const raw = JSON.stringify([error.message, error.stack, error, error.cause]);
  return ![marker, email, access, fileName, 'sig=', storage].some(value => raw.includes(value));
}
let outcome, requests, azure;
try {
  globalThis.fetch = async (input, options) => {
    const request = new Request(input, options);
    if (request.url === base + '/api/config') return Response.json({ featureStates: { [sdkPreloginFlag]: true } });
    if (request.url === storage) {
      azure++;
      if (request.headers.has('authorization')) azure = -100;
      if (azure === 2) throw new TypeError('Failed to fetch ' + storage);
      return new Response(null, { status: 403 });
    }
    requests.push(request);
    if (!outcome) throw new TypeError('Simulated outage ' + marker + storage);
    const response = outcome === 200 ? Response.json({ Url: storage })
      : Response.json({ message: marker, errorModel: { message: marker }, url: storage }, { status: outcome });
    Object.defineProperty(response, 'url', { value: request.url });
    return response;
  };
  for (const [method, path, run] of scenarios) {
    const identity = path.startsWith('/identity/');
    for (outcome of statuses) {
      requests = [];
      azure = 0;
      const error = await run().then(() => null, e => e);
      assert.ok(error && sanitized(error), 'HTTP or transport error must be sanitized');
      assert.equal(requests.length, 1, [method, identity ? 'identity' : 'api', outcome, error?.messageId].join(' '));
      assert.ok(requests[0].url === base + path && requests[0].method === method);
      assert.ok(requests[0].headers.get('authorization') === (identity ? null : 'Bearer ' + access));
      assert.equal(azure, Number(method === 'GET'));
      assert.ok(error.messageId === (identity ? 'preloginFailed' : 'apiFailed'));
      if (!identity) assert.ok(error.messageArgs.at(-1) === outcome, 'wrong SDK status');
    }
  }
  outcome = 202;
  requests = [];
  await upload(0);
  assert.equal(requests.length, 1);
  assert.ok(requests[0].url === base + filePath);
  const multipart = await requests[0].formData(), part = multipart.get('data');
  assert.ok([...multipart.keys()].join() === 'data' && part.name === fileName);
  assert.equal(part.type, 'application/octet-stream');
  assert.equal(part.size, payload.size);
  outcome = 200;
  azure = 0;
  requests = [];
  const error = await upload(1).then(() => null, e => e);
  assert.equal(azure, 2);
  assert.equal(requests.length, 1);
  assert.ok(error && sanitized(error) && error.messageId === 'sendUploadFailed', 'external retry must redact the SAS URL');
} finally {
  globalThis.fetch = originalFetch;
}
console.log('SDK status mapping and redaction passed for five operations, plus subpath multipart and storage retry');
