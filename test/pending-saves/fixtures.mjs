import * as bw from '../../platform/bitwarden.js';
import { commitPendingSave } from '../../vault/pending-login-save.js';

function storage(initial = {}) {
  const data = structuredClone(initial);
  return {
    getKeys: async () => Object.keys(data),
    async get(keys) {
      if (keys === null) return structuredClone(data);
      const wanted = Array.isArray(keys) ? keys : [keys];
      return structuredClone(Object.fromEntries(wanted.filter(key => key in data).map(key => [key, data[key]])));
    },
    async set(values) { Object.assign(data, structuredClone(values)); },
    async remove(keys) { for (const key of Array.isArray(keys) ? keys : [keys]) delete data[key]; },
  };
}

// Exercise the actual worker write, encryption, URI checks and shared cache
// with an isolated server response. No DOM or live popup is involved.
const userKey = crypto.getRandomValues(new Uint8Array(64)), wrapping = crypto.getRandomValues(new Uint8Array(64));
const account = { id: 'work', server: 'https://vault.example', email: 'user@example', protectedKey: await bw.encrypt(userKey, wrapping),
  tokens: { access: 'h.' + btoa(JSON.stringify({ sub: 'user' })) + '.s' } };
const site = 'https://login.example/login';
const review = { name: 'Edited title', username: 'new user', password: 'new pass', url: site + '/edited', accountId: account.id };
const request = { id: 'review', draft: review, protectedKey: account.protectedKey, server: account.server };
const profile = { requireUriChecksums: false };
const original = { id: 'original', type: 1, revisionDate: 'old-revision', reprompt: 1, name: await bw.encrypt('Original', userKey),
  notes: await bw.encrypt('keep note', userKey), fields: [{ name: await bw.encrypt('Extra', userKey) }],
  login: { username: await bw.encrypt('old user', userKey), password: await bw.encrypt('old pass', userKey),
    uris: await Promise.all([site, 'https://mail.example'].map(async uri => ({ uri: await bw.encrypt(uri, userKey) }))) } };
const stamp = await bw.uriSourceStamp(original, profile);

function commitFixture(update = false) {
  const slot = 'save:review', origin = new URL(site).origin;
  const offer = { kind: update ? 'update' : 'add', username: 'user', password: 'pw', accountIds: ['work'], origin, url: site,
    ...(update && { a: account.id, id: original.id, uriStamp: stamp, rev: original.revisionDate }) };
  const disk = storage({ accounts: [account], 'work:profile': profile, 'work:ids': update ? [original.id] : [],
    ...(update && { 'work:c:original': original }) });
  const memory = storage({ 'work:key': bw.b64(userKey), 'work:summary8': '[]', saveQueue: ['review'], [slot]: offer });
  return { disk, memory, save: (args = request) => commitPendingSave(disk, memory, args) };
}

const extraFields = [
  { type: 0, name: 'label', value: 'normal', linkedId: null }, { type: 1, name: 'pin', value: 'hidden', linkedId: null },
  { type: 2, name: 'remember', value: 'false', linkedId: null }, { type: 3, name: 'alias', value: null, linkedId: 100 },
];
const advanced = { ...review, notes: 'note', totp: 'JBSWY3DPEHPK3PXP', fields: extraFields, favorite: true, reprompt: true,
  organizationId: 'org', collectionIds: ['one'], folderId: 'folder', uris: [{ uri: 'https://member.example', match: 1 },
    { uri: '^https://app[0-9]+', match: 4 }, { uri: 'custom-app://manual', match: 5 }], autofillOnPageLoad: false, httpAuthenticationEnabled: true };

export { account, advanced, commitFixture, original, profile, request, review, site, stamp, storage, userKey, wrapping };
