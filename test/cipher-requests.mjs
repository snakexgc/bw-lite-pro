import * as bw from '../platform/bitwarden.js';
import { jwt, k, oldFetch } from './transport.mjs';
import assert from 'node:assert/strict';

let savedBody;

globalThis.fetch = async (_url, options) => {
  savedBody = JSON.parse(options.body);
  return Response.json({ id: 'saved' });
};

const rawUnknown = { id: 'raw', revisionDate: '1', type: 1, data: { opaque: 'old response data' }, futureField: { opaque: 'keep' }, login: {} };

await bw.saveCipher({ server: 'https://vault.example', tokens: { access: jwt, expires: Date.now() + 60e3 } }, k,
  { id: 'raw', raw: rawUnknown, key: k, password: 'old', uris: [] },
  { name: 'Name', username: 'u', password: 'new', totp: '', notes: '', uris: [] });

const submittedBody = savedBody;

{
  const otherSecret = await bw.encrypt('unused secret', k);
  const raw = { ...rawUnknown, key: await bw.encrypt(k, k), viewPassword: false, login: { password: otherSecret, totp: otherSecret,
    fido2Credentials: [{ keyValue: 'unreadable private key' }] },
    fields: [{ type: 1, value: 'unreadable custom field' }] };
  const editable = await bw.decryptLogin(raw, {}, k, 'edit');
  for (const field of ['password', 'totp', 'passkeys', 'fields']) assert.equal(editable[field], undefined, field);
  await bw.saveCipher({ server: 'https://vault.example', tokens: { access: jwt, expires: Infinity } }, k,
    editable, { ...editable, name: 'New name', password: '', totp: '' });
  assert.equal(savedBody.login.totp, otherSecret);
  assert.equal(savedBody.login.password, otherSecret);
  assert.deepEqual(savedBody.login.fido2Credentials, raw.login.fido2Credentials);
  assert.deepEqual(savedBody.fields, raw.fields);
  const unlockedEdit = await bw.decryptLogin({ ...raw, viewPassword: true }, {}, k, 'edit');
  assert.equal(unlockedEdit.totp, 'unused secret');
  assert.equal(unlockedEdit.password, 'unused secret');
  assert.equal(unlockedEdit.fields, undefined);
  savedBody = submittedBody;
}

await assert.rejects(bw.saveCipher({ server: 'https://vault.example', tokens: { access: jwt, expires: Date.now() + 60e3 } }, k,
  { id: 'raw', raw: rawUnknown, key: k, password: 'old', uris: [] },
  { name: 'Name', username: 'u', password: 'new', totp: '', notes: '', uris: [] }, async () => false),
  e => e.messageId === 'vaultClosedDuringSave', 'a save revoked during preparation must stop before submitting the cipher');

assert.equal(savedBody, submittedBody, 'revoking the confirmation leaves the network untouched');

globalThis.fetch = oldFetch;

assert.ok(!Object.hasOwn(savedBody, 'futureField') && !Object.hasOwn(savedBody, 'id') && !Object.hasOwn(savedBody, 'revisionDate'),
  'cipher writes use the request model rather than echoing response fields');

assert.ok(!Object.hasOwn(savedBody, 'data'), 'a legacy response mirror is not emitted on edit');

assert.equal(savedBody.lastKnownRevisionDate, '1', 'edits keep the revision captured by the form for optimistic concurrency');

await assert.rejects(bw.saveCipher({ server: 'https://vault.example', tokens: { access: jwt, expires: Date.now() + 60e3 } }, k,
  { id: 'ro', raw: { edit: false }, key: k }, { name: 'x', username: '', password: '', totp: '', notes: '', uris: [] }), /read-only/i);

await assert.rejects(bw.saveCipher({ server: 'https://vault.example', tokens: { access: jwt, expires: Date.now() + 60e3 } }, k,
  { id: 'missing' }, { name: 'x', username: '', password: '', totp: '', notes: '', uris: [] }), /incomplete/i);
