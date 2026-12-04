import assert from 'node:assert/strict';
import { applyLoginCollections } from '../../vault/login-options.js';
import { storage } from './fixtures.mjs';

export async function checkCollectionRoutes(catalog, userKey) {
  const realFetch = globalThis.fetch;
  const api = { server: 'https://tenant.invalid/warden', getDeviceId: async () => 'device', tokens: { access: 'test' } };
  const disk = storage({ 'vault:loginOptions': catalog });
  const raw = { id: 'item', organizationId: 'org', collectionIds: ['one'] };
  let status = 200, requests = [];
  const assign = () => applyLoginCollections({ local: disk, accountId: 'vault', server: api, key: userKey, raw,
    assignment: { originalCollections: ['one'], collections: ['two'] }, authorize: async () => true });
  try {
    globalThis.fetch = async (url, options) => {
      const route = new URL(url).pathname.split('/').pop();
      requests.push(route);
      assert.equal(options.method, 'PUT');
      assert.equal(route, 'shared-folders_v2');
      assert.deepEqual(JSON.parse(options.body), { sharedFolderIds: ['two'] });
      return Response.json({ cipher: { ...raw, sharedFolderIds: ['two'] } }, { status });
    };
    assert.deepEqual((await assign()).raw.sharedFolderIds, ['two']);
    assert.deepEqual(requests, ['shared-folders_v2']);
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
