import * as bw from '../platform/bitwarden.js';
import { jwt, k, oldFetch } from './transport.mjs';
import assert from 'node:assert/strict';
import { cipherWriteResponse } from '../vault/cipher-response.js';

let savedBody;
const rawId = crypto.randomUUID(), date = '2026-12-01T01:15:00Z';

{
  const item = { Id: rawId, 'R#type': 1, CreationDate: date, RevisionDate: date, Edit: null, Favorite: null,
    ViewPassword: null, OrganizationUseTotp: null, Login: { Uris: [{ 'R#match': 4 }] } };
  const ordinary = cipherWriteResponse(item);
  assert.deepEqual([ordinary.edit, ordinary.favorite, ordinary.viewPassword, ordinary.organizationUseTotp, ordinary.reprompt],
    [false, false, true, false, 0]);
  assert.equal(ordinary.login.uris[0].match, 4);
  const details = cipherWriteResponse(item, { details: true });
  assert.deepEqual([details.edit, details.viewPassword, details.organizationUseTotp], [true, true, true]);
  for (const options of [{}, { mini: true }, { details: true }, { mini: true, details: true }]) {
    for (const invalid of [{ CreationDate: undefined }, { RevisionDate: 'bad' }, { RevisionDate: '2026-02-30T15:00:00Z' },
      { revisionDate: date }, { type: 1 }, { Reprompt: 9 }, { Id: '' }, { Fields: [{ type: 3, linkedId: -1 }] },
      { PasswordHistory: [{}] }, { Login: { Fido2Credentials: [{}] } }]) {
      assert.throws(() => cipherWriteResponse({ ...item, ...invalid }, options), { messageId: 'loginSaveUnconfirmed' });
    }
  }
}

globalThis.fetch = async (_url, options) => {
  savedBody = JSON.parse(options.body);
  return Response.json({ id: rawId, type: 1, key: savedBody.key, creationDate: date, revisionDate: date });
};

const rawUnknown = { id: rawId, revisionDate: date, type: 1, data: { opaque: 'old response data' }, futureField: { opaque: 'keep' }, login: {} };

await bw.saveCipher({ server: 'https://vault.example', tokens: { access: jwt, expires: Date.now() + 60e3 } }, k,
  { id: rawId, raw: rawUnknown, key: k, password: 'old', uris: [] },
  { name: 'Name', username: 'u', password: 'new', totp: '', notes: '', uris: [] });

const submittedBody = savedBody;

{
  const session = { server: 'https://vault.example', tokens: { access: jwt } };
  for (const id of ['not a uuid', rawId.replaceAll('-', ''), 'a/b', '测 + 试']) {
    await assert.rejects(bw.deleteCipher(session, id), { messageId: 'loginIncomplete' });
  }
  for (const revisionDate of [undefined, 'not a date', '1']) {
    await assert.rejects(bw.saveCipher(session, k, { id: rawId, raw: { ...rawUnknown, revisionDate }, key: k, uris: [] },
      { name: 'x', uris: [] }), { messageId: 'loginIncomplete' });
  }
  assert.equal(savedBody, submittedBody);
}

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
  { id: rawId, raw: rawUnknown, key: k, password: 'old', uris: [] },
  { name: 'Name', username: 'u', password: 'new', totp: '', notes: '', uris: [] }, async () => false),
  e => e.messageId === 'vaultClosedDuringSave', 'a save revoked during preparation must stop before submitting the cipher');

assert.equal(savedBody, submittedBody, 'revoking the confirmation leaves the network untouched');

globalThis.fetch = oldFetch;

assert.ok(!Object.hasOwn(savedBody, 'futureField') && !Object.hasOwn(savedBody, 'id') && !Object.hasOwn(savedBody, 'revisionDate'),
  'cipher writes use the request model rather than echoing response fields');

assert.ok(!Object.hasOwn(savedBody, 'data'), 'a legacy response mirror is not emitted on edit');

assert.equal(savedBody.lastKnownRevisionDate, date, 'edits keep the revision captured by the form for optimistic concurrency');

await assert.rejects(bw.saveCipher({ server: 'https://vault.example', tokens: { access: jwt, expires: Date.now() + 60e3 } }, k,
  { id: 'ro', raw: { edit: false }, key: k }, { name: 'x', username: '', password: '', totp: '', notes: '', uris: [] }), /read-only/i);

await assert.rejects(bw.saveCipher({ server: 'https://vault.example', tokens: { access: jwt, expires: Date.now() + 60e3 } }, k,
  { id: 'missing' }, { name: 'x', username: '', password: '', totp: '', notes: '', uris: [] }), /incomplete/i);
