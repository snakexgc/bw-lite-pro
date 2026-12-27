import { accessFixture } from '../auth-fixtures.mjs';
import assert from 'node:assert/strict';
import { applyLoginCollections } from '../../vault/login-options.js';
import { storage } from './fixtures.mjs';

export async function checkCollectionRoutes(catalog, userKey, org, one, two) {
  const realFetch = globalThis.fetch;
  const api = { server: 'https://tenant.invalid/warden', getDeviceId: async () => 'device', tokens: { access: accessFixture('test@example.test') } };
  const disk = storage({ 'vault:loginOptions': catalog });
  const item = { id: crypto.randomUUID(), type: 1, organizationId: org, creationDate: '2026-01-01T00:00:00Z', revisionDate: '2026-02-01T00:00:00Z' };
  const raw = { ...item, collectionIds: [one] };
  let status = 200, requests = [];
  const assign = () => applyLoginCollections({ local: disk, accountId: 'vault', server: api, key: userKey, raw,
    assignment: { originalCollections: [one], collections: [two] }, authorize: async () => true });
  try {
    globalThis.fetch = async (url, options) => {
      const route = new URL(url).pathname.split('/').pop();
      requests.push(route);
      assert.equal(options.method, 'PUT');
      assert.equal(route, 'shared-folders_v2');
      assert.deepEqual(JSON.parse(options.body), { sharedFolderIds: [two] });
      return Response.json({ cipher: { ...item, sharedFolderIds: [two] } }, { status });
    };
    assert.deepEqual((await assign()).raw.sharedFolderIds, [two]);
    assert.deepEqual(requests, ['shared-folders_v2']);
    for (const reply of [{}, { cipher: null }, { unavailable: true }]) {
      globalThis.fetch = async () => Response.json(reply);
      assert.equal((await assign()).inaccessible, true);
    }
    globalThis.fetch = async () => Response.json({ Cipher: { Id: item.id, PartialData: '{}' } });
    const restricted = await assign();
    assert.equal(restricted.inaccessible, true);
    assert.equal(restricted.raw.id, raw.id);
    assert.equal(restricted.raw.login, undefined);
    for (const organizationId of [null, crypto.randomUUID()]) {
      globalThis.fetch = async () => Response.json({ cipher: { ...raw, organizationId, sharedFolderIds: [two] } });
      await assert.rejects(assign(), { messageId: 'loginChanged' }, 'server filing cannot change the owner');
    }
    globalThis.fetch = async () => Response.json({ cipher: { ...raw, sharedFolderIds: [two] } });
    assert.deepEqual((await assign()).raw.collectionIds, raw.collectionIds, 'collectionIds takes precedence over the alias');
    globalThis.fetch = async (url, options) => {
      const route = new URL(url).pathname.split('/').pop();
      requests.push(route);
      assert.equal(options.method, 'PUT');
      assert.deepEqual(JSON.parse(options.body), { sharedFolderIds: [two] });
      return Response.json({}, { status });
    };
    for (status of [400, 401, 403, 404, 405, 409, 500]) {
      requests = [];
      await assert.rejects(assign(), error => error.messageId === 'apiFailed' && error.messageArgs[2] === status);
      assert.deepEqual(requests, ['shared-folders_v2']);
    }
    requests = [];
    globalThis.fetch = async () => { requests.push('timeout'); throw new TypeError('fetch failed'); };
    await assert.rejects(assign(), /fetch failed/);
    assert.deepEqual(requests, ['timeout']);
  } finally { globalThis.fetch = realFetch; }
}
