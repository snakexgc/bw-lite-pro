import { accessFixture } from './auth-fixtures.mjs';
import assert from 'node:assert/strict';
import { createDecipheriv, createHmac, hkdfSync, pbkdf2Sync, randomBytes } from 'node:crypto';
import { canRemoveSendAuth, sendCreationError, sendDraftError, sendPolicyFromSync } from '../send/policy.js';
import { sealCipherBlob } from '../vault/cipher-blob.js';
import { b64, encrypt } from '../platform/bitwarden.js';
import { sdkSendResponse, sendReadbackResponse, uploadResponse } from '../send/response.js';
import { deletionPreset } from '../send/policy.js';
import { vaultResponse } from '../vault/sync-response.js';
import { createSend, copyDisabledSend, editSend, removeSendAuth, deleteSend, listSends, readCachedSend, sendLink } from '../send/operations.js';

// Check the wire format against an independent recipient implementation, including
// Azure storage, which the Vaultwarden integration fixture does not implement.
function decryptParts(key, iv, ciphertext, mac) {
  assert.deepEqual(mac, createHmac('sha256', key.subarray(32)).update(iv).update(ciphertext).digest());
  const aes = createDecipheriv('aes-256-cbc', key.subarray(0, 32), iv);
  return Buffer.concat([aes.update(ciphertext), aes.final()]);
}
function openField(value, key) {
  assert.ok(value.startsWith('2.'));
  const [iv, ciphertext, mac] = value.slice(2).split('|').map(part => Buffer.from(part, 'base64'));
  return decryptParts(key, iv, ciphertext, mac);
}
const session = { server: 'https://vault.example.test/warden', tokens: { access: accessFixture('send@example.test'), expires: Date.now() + 3600000 },
  getDeviceId: async () => 'fixture-device' };
const key = randomBytes(64);
const sendId = crypto.randomUUID(), sourceId = crypto.randomUUID(), damagedId = crypto.randomUUID();
const member = { id: 'org', type: 2, enabled: true, usePolicies: true, status: 2 };
const sendControls = { organizationId: 'org', enabled: true, type: 21, data: {
  allowedSendTypes: [0], disableHideEmail: true, whoCanAccess: 2, allowedDomains: 'EXAMPLE.TEST', deletionHours: 24 } };
const policy = sendPolicyFromSync({ profile: { premiumFromOrganization: true, organizationsNew: [member] },
  policiesNew: [], policies: [sendControls] });
assert.deepEqual(policy, { premium: true, disabled: false, types: ['text'], hideEmailDisabled: true, whoCanAccess: 2,
  domains: ['example.test'], deletionHours: 24 });
assert.equal(sendCreationError(policy, 'file'), 'sendPolicyRestricted');
assert.equal(sendDraftError(policy, { type: 'text', authType: 0, emails: ['reader@elsewhere.test'] }), 'sendEmailDomains');
assert.equal(sendDraftError(policy, { type: 'text', authType: 2 }), 'sendPolicyRestricted');
assert.equal(sendDraftError(policy, { type: 'text', authType: 0, emails: ['reader@example.test'] }), '');
assert.equal(canRemoveSendAuth(policy, { type: 'text', authType: 0 }), false);
const combined = (...restrictions) => sendPolicyFromSync({
  profile: { organizations: restrictions.map((_, i) => ({ ...member, id: String(i) })) },
  policies: restrictions.map((allowedSendTypes, i) => ({ ...sendControls, organizationId: String(i), data: { allowedSendTypes } })),
});
assert.deepEqual(combined([0, 1], [1, 2], undefined).types, ['file']);
for (const restricted of [combined([0], [1]), combined([])]) {
  assert.ok(restricted.disabled);
  assert.deepEqual(restricted.types, []);
  assert.equal(sendCreationError(restricted, 'text'), 'sendPolicyRestricted');
}
for (const profile of [{ organizations: [{ ...member, type: 0 }] }, { providerOrganizations: [member] },
  { organizationsNew: [{ ...member, usePolicies: false }] }]) {
  const free = sendPolicyFromSync({ profile, policies: [sendControls] });
  assert.equal(free.whoCanAccess, 0);
  assert.equal(sendCreationError(free, 'file'), 'sendFilePremium');
}
const base = { type: 'text', name: '测试 Send', text: 'example secret', hidden: true, notes: 'owner note',
  deletionDate: new Date(Date.now() + 7 * 86400000).toISOString(), maxAccessCount: 3 };
const fileContents = Buffer.from([0, 3, 255, 128, 0, 98]);
const draftFile = { ...base, type: 'file', file: new File([fileContents], 'fixture.bin') };
let row, rawRequest, storeType = 0, failUpload = false, deleted = 0;
let staleReservation = false, cleanupFailure = false, wrongAuth = false;
let uploaded, authorized = true, changeAccessAfterReservation = false, lockDuringUpload = false;
let corruptDeleted = false;
let readBackFailed = false, readBacks = 0, rejectFirstAzurePut = false, renewals = 0;
const listedSends = () => listSends([{ type: 2 }, row, { ...row, id: damagedId, key: 'invalid' },
  { ...row, id: '../bad' }], key, session.server);
const originalFetch = globalThis.fetch;
assert.equal(deletionPreset(168, Date.parse('2026-03-01T01:02:37.698Z')), '2026-03-08T01:02:37.000Z');
assert.equal(deletionPreset(1, Date.parse('2026-11-01T01:02:37.698-04:00')), '2026-11-01T06:02:37.000Z');
assert.equal(deletionPreset(0, Date.parse('2026-10-22T01:02:37.001Z')), '2026-10-22T01:02:37.000Z');
const sas = 'https://storage.example.test/send-fixture?sv=2022-11-02&sig=fixture';
async function mockSend(input, options) {
  const url = new URL(input instanceof Request ? input.url : input);
  if (input instanceof Request) options = input;
  const headers = new Headers(options.headers);
  if (url.origin === 'https://storage.example.test') {
    assert.equal(url.href, renewals ? sas + '&renewed=1' : sas);
    assert.equal(options.method, 'PUT');
    assert.equal(headers.get('authorization'), null);
    assert.equal(headers.get('x-ms-blob-type'), 'BlockBlob');
    assert.equal(new Request(url, options).credentials, 'same-origin');
    assert.equal(headers.get('device-identifier'), 'fixture-device');
    assert.equal(new Request(url, options).redirect, 'follow');
    assert.equal(headers.get('content-type'), 'application/octet-stream');
    assert.equal(headers.get('x-ms-date'), null);
    if (rejectFirstAzurePut && !renewals) return new Response(null, { status: 403 });
    uploaded = Buffer.from(await options.body.arrayBuffer());
    if (lockDuringUpload) authorized = false;
    return new Response(null, { status: failUpload ? 403 : 201 });
  }
  assert.equal(url.origin, new URL(session.server).origin);
  assert.equal(headers.get('authorization'), 'Bearer ' + session.tokens.access);
  const path = url.pathname.replace('/warden/api', '');
  if (path === '/sends/' + row?.id && options.method === 'GET') {
    readBacks++;
    return Response.json(row, { status: readBackFailed ? 503 : 200 });
  }
  if (path === '/sends/' + sendId && options.method === 'PUT') {
    const update = JSON.parse(options.body);
    assert.equal(headers.get('content-type'), 'application/json');
    assert.equal(headers.get('accept'), null);
    rawRequest = update;
    row = { ...row, ...update, password: update.authType === 1 ? 'server-hash' : null,
      emails: update.authType === 0 ? update.emails : null, revisionDate: new Date().toISOString() };
    return Response.json(row);
  }
  if (path === '/sends/' + sendId + '/remove-password' && options.method === 'PUT') {
    assert.equal(options.body, undefined);
    row = { ...row, password: null, authType: 2, emails: null };
    return Response.json(row);
  }
  if (path === '/sends/' + sendId && options.method === 'DELETE') {
    assert.equal(headers.get('accept'), null);
    deleted++;
    return new Response(null, { status: cleanupFailure ? 503 : 204 });
  }
  if (path === '/sends/' + damagedId && options.method === 'DELETE') {
    corruptDeleted = true;
    return new Response(null, { status: 204 });
  }
  if (path === '/sends/' + sendId + '/file/f-1') {
    if (options.method === 'GET') {
      renewals++;
      return Response.json({ url: sas + '&renewed=1' });
    }
    assert.ok(input instanceof Request);
    assert.equal(headers.get('accept'), null);
    assert.match(headers.get('content-type'), /^multipart\/form-data; boundary=/);
    const part = (await input.formData()).get('data');
    assert.equal(part.name, row.file.fileName, 'server expects the encrypted filename in the form part');
    uploaded = Buffer.from(await part.arrayBuffer());
    assert.equal(uploaded.length, rawRequest.fileLength);
    if (lockDuringUpload) authorized = false;
    return new Response(null, { status: failUpload ? 403 : 204 });
  }
  assert.ok(['/sends', '/sends/file/v2'].includes(path));
  assert.equal(options.method, 'POST', 'existing shares must never receive an unconditional settings update');
  rawRequest = JSON.parse(options.body);
  const hasPassword = !!rawRequest.password || rawRequest.authType === 1;
  row = { ...rawRequest, id: sendId, accessId: 'access_1', accessCount: 0, revisionDate: new Date().toISOString(),
    authType: rawRequest.authType ?? (hasPassword ? 1 : 2), password: hasPassword ? 'server-side-hash' : null };
  if (row.type === 1) {
    if (staleReservation) row.key = await encrypt(randomBytes(16), key);
    row.file = { ...row.file, id: 'f-1', size: String(rawRequest.fileLength) };
    if (changeAccessAfterReservation) authorized = false;
    return Response.json({ sendResponse: row, fileUploadType: storeType, url: sas });
  }
  if (wrongAuth) row = { ...row, authType: 2, password: null };
  return Response.json(row);
}
globalThis.fetch = async (input, options) => {
  const response = await mockSend(input, options);
  return Object.defineProperty(response, 'url', { value: input instanceof Request ? input.url : String(input) });
};

try {
  const item = await createSend(session, key, { ...base, password: 'first password' });
  assert.match(rawRequest.deletionDate, /\+00:00$/);
  assert.equal(Date.parse(rawRequest.deletionDate), Date.parse(base.deletionDate));
  const pascal = { ...row, AccessCount: row.accessCount, 'R#type': row.type };
  delete pascal.type;
  delete pascal.accessCount;
  assert.equal(sdkSendResponse(pascal).type, 0);
  assert.equal(sdkSendResponse(pascal).accessCount, 0);
  const detail = sendReadbackResponse({ ...row, AccessId: null, AccessCount: 3, emAils: 'ignored',
    Text: { Hidden: false, hidden: true, TEXT: row.text.text }, File: { FileName: 'ignored' } });
  assert.equal(detail.accessId, null);
  assert.equal(detail.accessCount, 3);
  assert.equal(detail.emails, undefined);
  assert.equal(detail.file, undefined);
  assert.deepEqual(detail.text, { hidden: false, text: row.text.text });
  for (const change of [{ accessCount: undefined }, { accessCount: '0' }, { revisionDate: null }, { type: 99 },
    { authType: 9 }, { Id: row.id }, { id: 'not-a-uuid' }, { name: null }, { Object: 1 }]) {
    assert.throws(() => sdkSendResponse({ ...row, ...change }), { messageId: 'sendInvalidResponse' });
  }
  assert.throws(() => uploadResponse({ fileUploadType: 0, sendResponse: row }), { messageId: 'sendInvalidResponse' });
  const link = await sendLink(session.server, item, key);
  const url = new URL(link);
  assert.equal(url.pathname, '/warden/');
  assert.equal(url.search, '');
  const [access, linkSeed] = url.hash.slice('#/send/'.length).split('/');
  assert.equal(access, item.accessId);
  const seed = openField(rawRequest.key, key);
  assert.equal(seed.length, 16);
  assert.equal(linkSeed, seed.toString('base64url'));
  const recipientKey = Buffer.from(hkdfSync('sha256', seed, 'bitwarden-send', 'send', 64));
  for (const [field, plaintext] of [[rawRequest.name, base.name], [rawRequest.notes, base.notes], [rawRequest.text.text, base.text]]) {
    assert.equal(openField(field, recipientKey).toString(), plaintext);
  }
  assert.equal(rawRequest.password, pbkdf2Sync('first password', seed, 100000, 32, 'sha256').toString('base64'));
  assert.equal(rawRequest.authType, 1);
  assert.equal(item.hasPassword, true);
  assert.equal(item.hidden, true);
  const [readable, damaged, ...other] = await listedSends();
  const reads = readBacks;
  assert.equal((await readCachedSend([row], key, readable)).text, base.text);
  assert.equal(readBacks, reads, 'opening a synced Send does not fetch its detail');
  assert.equal(readable.name, base.name, 'corrupt and unsupported Sends do not block other rows');
  assert.deepEqual(damaged, { id: damagedId, server: session.server, type: 'text', unreadable: true });
  for (const field of ['text', 'notes', 'urlKey']) assert.equal(field in readable, false);
  const validNote = row.notes;
  row.notes = 'unreadable note';
  assert.equal((await listedSends())[0].name, base.name);
  await assert.rejects(readCachedSend([row], key, readable));
  row.notes = validNote;
  await deleteSend(session, damaged.id);
  assert.ok(corruptDeleted);
  assert.deepEqual(other, []);
  for (const [server, prefix] of [['https://vault.bitwarden.com', 'https://send.bitwarden.com/#'],
    ['https://vault.bitwarden.eu', 'https://vault.bitwarden.eu/#/send/']]) {
    assert.equal(await sendLink(server, { ...item, server }, key), prefix + access + '/' + linkSeed);
  }
  await assert.rejects(sendLink('https://other.example.test', item, key), { messageId: 'sendInvalidResponse' });
  for (const server of ['http://example.test', 'http://127.0.0.1.example.test', 'http://localhost.example.test']) {
    const insecure = { ...session, server };
    await assert.rejects(createSend(insecure, key, base), { messageId: 'sendRequiresHttps' });
    await assert.rejects(listSends([], key, server), { messageId: 'sendRequiresHttps' });
    await assert.rejects(deleteSend(insecure, damaged.id), { messageId: 'sendRequiresHttps' });
    await assert.rejects(sendLink(server, { ...item, server }, key), { messageId: 'sendRequiresHttps' });
  }
  for (const host of ['localhost', '127.0.0.9', '[::1]']) {
    const server = 'http://' + host + ':8099/warden';
    assert.equal(await sendLink(server, { ...item, server }, key), server + '/#/send/' + access + '/' + linkSeed);
  }
  Object.assign(row, { disabled: true, hideEmail: true, accessCount: 1,
    expirationDate: new Date(Date.now() + 3600000).toISOString() });
  const originalRow = row;
  const newer = new Date(Date.parse(row.revisionDate) + 1000).toISOString();
  await assert.rejects(copyDisabledSend(session, key, [{ ...row, revisionDate: newer }], readable, base),
    { messageId: 'sendCopyRestricted' });
  assert.equal(readBacks, reads, 'a stale recovery must not create a new Send');
  row.authType = 0;
  row.emails = 'reader@example.test';
  const [restricted] = await listedSends();
  assert.equal(restricted.authType, 0);
  const replacement = await copyDisabledSend(session, key, [row], restricted, { ...base, disabled: false, hideEmail: false, authType: 2 });
  assert.equal(readBacks, reads + 1);
  assert.notEqual(await sendLink(session.server, replacement, key), link);
  assert.equal(replacement.disabled, false);
  assert.equal(replacement.authType, 2);
  row = { ...originalRow, authType: 1, password: 'hash', emails: null, disabled: false };
  await assert.rejects(copyDisabledSend(session, key, [row], readable, base), { messageId: 'sendCopyRestricted' });
  const source = await readCachedSend([row], key, item);
  const edited = await editSend(session, key, [row], source, { ...base, text: 'edited in place', authType: 1 });
  assert.equal(edited.text, 'edited in place');
  assert.equal(rawRequest.password, undefined);
  assert.equal(await sendLink(session.server, edited, key), link);
  const emails = ['first@example.test', 'second@example.test'];
  const emailProtected = await editSend(session, key, [row], edited, { ...base, authType: 0, emails });
  assert.equal(rawRequest.emails, emails.join(','));
  assert.deepEqual(emailProtected.emails, emails);
  const writes = [];
  assert.equal(await removeSendAuth(session, key, emailProtected, undefined, saved => writes.push(saved)), undefined);
  assert.equal(writes.length, 2);
  const removed = await readCachedSend([writes.at(-1)], key, emailProtected);
  assert.equal(removed.authType, 2);
  assert.equal(await sendLink(session.server, removed, key), link);
  const newEmail = await createSend(session, key, { ...base, authType: 0, emails });
  assert.equal(newEmail.authType, 0);
  const itemSeed = openField(row.key, key);
  const itemKey = Buffer.from(hkdfSync('sha256', itemSeed, 'bitwarden-send', 'send', 64));
  const sealed = await sealCipherBlob({ name: 'vault snapshot', typeData: { type: 'secureNote', secureNoteType: 0 },
    notes: 'shared note' }, itemKey, encrypt, b64);
  const data = { encryptionVersion: 1, data: sealed, metadata: { itemId: sourceId, folderName: await encrypt('Folder', itemKey) } };
  const wireItem = { Data: { EncryptionVersion: 1, Data: sealed, Metadata: { ItemId: sourceId, FolderName: data.metadata.folderName } } };
  assert.deepEqual(sendReadbackResponse({ TYPE: 2, ...wireItem }).data, data);
  assert.deepEqual(vaultResponse({ Sends: [wireItem] }).sends[0].data, data);
  assert.deepEqual(vaultResponse(wireItem, 'sends').data, data);
  assert.deepEqual(vaultResponse({ Policies: [wireItem] }).policies[0].data, wireItem.Data);
  row = { ...row, type: 2, text: undefined, data };
  const sharedItem = await readCachedSend([row], key, newEmail);
  assert.equal(sharedItem.sharedItem.data.notes, 'shared note');
  assert.equal(sharedItem.sharedItem.folder, 'Folder');
  const editedItem = await editSend(session, key, [row], sharedItem, { ...base, type: 'item', authType: 0, emails });
  assert.notEqual(rawRequest.data.data, sealed, 'item edits re-seal the saved snapshot');
  assert.equal(editedItem.sharedItem.data.notes, 'shared note');
  assert.equal(editedItem.sharedItem.folder, 'Folder');
  assert.equal(editedItem.sharedItem.raw.id, sourceId);
  await assert.rejects(createSend(session, key, { ...base, authType: 0, emails: [] }), { messageId: 'sendInvalidEmails' });
  for (storeType of [0, 1]) {
    const file = await createSend(session, key, draftFile);
    const fileSeed = openField(rawRequest.key, key);
    const recipient = Buffer.from(hkdfSync('sha256', fileSeed, 'bitwarden-send', 'send', 64));
    assert.equal(openField(row.file.fileName, recipient).toString(), file.fileName);
    assert.equal(uploaded[0], 2);
    assert.deepEqual(decryptParts(recipient, uploaded.subarray(1, 17), uploaded.subarray(49), uploaded.subarray(17, 49)), fileContents);
    assert.equal(file.fileSize, uploaded.length);
    assert.notDeepEqual(fileSeed, seed);
    const changedFile = await editSend(session, key, [row], file, { ...draftFile, file: undefined, name: 'renamed' });
    assert.equal(changedFile.fileName, file.fileName);
    assert.equal(rawRequest.file.id, 'f-1');
    assert.equal(rawRequest.fileLength, undefined);
  }
  failUpload = true;
  await assert.rejects(createSend(session, key, draftFile), { messageId: 'sendUploadFailed' });
  assert.equal(deleted, 1, 'failed uploads roll the reservation back');
  failUpload = false;
  renewals = 0;
  storeType = 0;
  changeAccessAfterReservation = true;
  uploaded = null;
  await assert.rejects(createSend(session, key, draftFile, () => authorized), { messageId: 'vaultClosedDuringSave' });
  assert.ok(uploaded, 'an already reserved encrypted file is uploaded before cancelling');
  assert.equal(deleted, 2, 'cancellation after reservation rolls it back after upload');
  changeAccessAfterReservation = false;
  lockDuringUpload = true;
  for (storeType of [0, 1]) {
    authorized = true;
    const count = deleted;
    await assert.rejects(createSend(session, key, draftFile, () => authorized), { messageId: 'vaultClosedDuringSave' });
    assert.equal(deleted, count + 1, 'locking during the final upload rolls back its reservation');
  }
  await assert.rejects(createSend(session, key, { ...base, deletionDate: 'invalid' }), { messageId: 'sendInvalidData' });

  lockDuringUpload = false;
  storeType = 0;
  const priorDeletes = deleted;
  staleReservation = true;
  await assert.rejects(createSend(session, key, draftFile), { messageId: 'sendInvalidResponse' });
  assert.equal(deleted, priorDeletes, 'mismatched reservation must never trigger a delete');
  staleReservation = false;
  wrongAuth = true;
  const beforeAuthFailure = readBacks;
  await assert.rejects(createSend(session, key, { ...base, password: 'synthetic' }), { messageId: 'sendAuthNotApplied' });
  assert.equal(readBacks, beforeAuthFailure + 1);
  assert.equal(deleted, priorDeletes, 'an access mismatch must never generate an automatic delete');
  wrongAuth = false;
  failUpload = cleanupFailure = true;
  await assert.rejects(createSend(session, key, draftFile), { messageId: 'apiFailed', sendCleanupFailed: true });
  assert.equal(deleted, priorDeletes + 1, 'no immediate retry on failed cleanup');
  let tokenReads = 0;
  const replaced = { ...session, currentTokens: async () => {
    if (++tokenReads <= 2) return session.tokens; // reservation and upload
    throw new Error('account removed');
  } };
  await assert.rejects(createSend(replaced, key, draftFile), { messageId: 'apiFailed', sendCleanupFailed: true });
  assert.equal(tokenReads, 3);
  assert.equal(deleted, priorDeletes + 1, 'do not delete when the account was removed');
  failUpload = cleanupFailure = false;
  const readsBeforeCreate = readBacks;
  const sdkDraft = { ...base, notes: null, maxAccessCount: null };
  assert.equal((await createSend(session, key, sdkDraft)).text, base.text);
  assert.equal(readBacks, readsBeforeCreate + 1);
  for (const field of ['notes', 'expirationDate', 'maxAccessCount']) assert.equal(field in rawRequest, false);
  const emptyNotes = await createSend(session, key, { ...sdkDraft, notes: '', deletionDate: base.deletionDate.replace(/\.\d+Z$/, '.000Z') });
  assert.equal(emptyNotes.hasNotes, true);
  assert.equal(emptyNotes.notes, '');
  assert.equal(typeof rawRequest.notes, 'string', 'explicit empty notes are encrypted');
  assert.match(rawRequest.deletionDate, /:\d\d\+00:00$/);
  readBackFailed = true;
  const deletesBeforeReadFailure = deleted;
  assert.equal((await createSend(session, key, sdkDraft)).text, base.text);
  assert.equal(deleted, deletesBeforeReadFailure, 'a failed readback does not undo a confirmed Send');
  readBackFailed = false;
  const rowBeforeText = row;
  let confirmedText;
  await assert.rejects(createSend(session, key, sdkDraft, () => row === rowBeforeText, saved => { confirmedText = saved; }),
    { messageId: 'vaultClosedDuringSave' });
  assert.equal(deleted, deletesBeforeReadFailure, 'locking after a successful text creation does not delete the Send');
  assert.deepEqual(confirmedText, row, 'the accepted encrypted response still updates the account cache');
  storeType = 1;
  renewals = 0;
  rejectFirstAzurePut = true;
  const sdkFile = await createSend(session, key, draftFile);
  assert.equal(sdkFile.fileName, draftFile.file.name);
  assert.equal(renewals, 1, 'the SDK upload renews a rejected SAS URL once');

  const { uploadFile } = await import('../send/upload.js');
  const requests = globalThis.fetch;
  let forbiddenDispatches = 0;
  try {
    globalThis.fetch = async () => { forbiddenDispatches++; throw new Error('unexpected request'); };
    for (const id of ['.', '..', '']) {
      const reservation = { fileUploadType: 0, url: sas, sendResponse: { id: sendId, file: { id, fileName: 'fixture' } } };
      await assert.rejects(uploadFile(session, reservation, new Blob()), { messageId: 'sendInvalidResponse' });
    }
    assert.equal(forbiddenDispatches, 0);
    let storageAttempts = 0;
    globalThis.fetch = async (input, options) => {
      if (new URL(input).href !== sas || options.method !== 'PUT') throw new Error('unexpected route');
      storageAttempts++;
      return new Response(null, { status: 201 });
    };
    for (const id of ['.', '..', '']) {
      await uploadFile(session, { fileUploadType: 1, url: sas, sendResponse: { id: sendId, file: { id } } }, new Blob());
    }
    assert.equal(storageAttempts, 3, 'only a renewal requires a file id in a URL');
    for (const url of ['http://storage.example.test/', 'https://user@storage.example.test/']) {
      const reservation = { fileUploadType: 1, url, sendResponse: { id: sendId, file: { id: 'safe', fileName: 'fixture' } } };
      let renewals = 0;
      globalThis.fetch = async (input, options) => {
        const req = new Request(input, options);
        if (req.url === session.server + '/api/sends/' + sendId + '/file/safe' && req.method === 'GET') {
          renewals++;
          return Object.defineProperty(Response.json({ url }), 'url', { value: req.url });
        }
        forbiddenDispatches++;
        throw new Error('unsafe storage dispatch');
      };
      await assert.rejects(uploadFile(session, reservation, new Blob()), { messageId: 'sendInvalidResponse' });
      assert.equal(renewals, 1);
      assert.equal(forbiddenDispatches, 0);
    }
    const retry = [];
    globalThis.fetch = async (input, options) => {
      const req = new Request(input, options);
      retry.push(req.method);
      if (req.url === session.server + '/api/sends/' + sendId + '/file/safe' && req.method === 'GET')
        return Object.defineProperty(Response.json({ Url: sas }), 'url', { value: req.url });
      if (req.url === sas && !req.headers.has('authorization')) return new Response(null, { status: 201 });
      throw new Error('unexpected storage dispatch');
    };
    await uploadFile(session, { fileUploadType: 1, url: 'http://storage.example.test/',
      sendResponse: { id: sendId, file: { id: 'safe' } } }, new Blob());
    assert.deepEqual(retry, ['GET', 'PUT']);
  } finally { globalThis.fetch = requests; }

  // Encrypted by the published Bitwarden 2026.11.0 WASM SDK using synthetic
  // inputs (user key 0..63, Send seed sixteen 0x07 bytes).
  row = {
    type: 0, id: '1be0e931-ab09-4e17-8102-2b47149d02db', accessId: 'G-DpMasJTheBAitHFJ0C2w',
    name: '2.59Fj5+e7atkqg2+fCZ7OxA==|6UwwcnHWD3bEkN/zIgW2VfyaQ3kaaxomIby4YSexub8=|L8NvrRt6hhwGM633dcNpbFXj2FrZLiuDeosM4WJpxzE=',
    notes: '2.DPP7x3pH7dF5yNLGJ2Gh8w==|ApJgDL3PKysNxcyqpWVEMOsV5RZ7PTG66SNm+AN3Hfc=|3GP1Qmuorqtwz6xqwKwo8GbJXyaIQdpmgW/H2Xy64vA=',
    key: '2.R51xjjyoDGdddqZHDtSgsA==|IDLpdGaG+00VrtcWmjEeC88Sjr8Ut8Y9sQOFg/nfEEE=|xJztCZs1tPVMDcqU2R8h1hDbjtq0DCUucx1XwelCH0o=',
    text: { text: '2.9uk4cJcf/fwQnTGMTPmE3w==|cr0iHYnXM1GKJfyVlCvOVQzCK9+CaVIUH4jVTvOPlt0=|ACEByJfSaOTiYb7qbTmOKjwbaeXzn1KPFfr21xY0+70=', hidden: true },
    hideEmail: true, deletionDate: '2026-12-01T01:02:03Z', authType: 2,
  };
  const officialKey = Uint8Array.from({ length: 64 }, (_, i) => i);
  const [summary] = await listSends([row], officialKey, session.server);
  const official = await readCachedSend([row], officialKey, summary);
  assert.equal(official.name, 'Upstream SDK fixture');
  assert.equal(official.text, 'Shared text from Bitwarden');
  assert.equal(official.notes, 'private fixture note');
  assert.ok((await sendLink(session.server, summary, officialKey)).endsWith('/' + Buffer.alloc(16, 7).toString('base64url')));
  assert.ok(official.hidden && official.hideEmail);
} finally {
  globalThis.fetch = originalFetch;
}
console.log('Send wire encryption, access settings, file transports and rollback checks passed');
await import('./audit/send-errors.mjs');

// A positive sync entitlement does not guarantee the server accepts a reservation.
// The response can contain sensitive details. Only return a localized hint.
{
  const marker = crypto.randomUUID(), hint = 'File Sends require Premium. ' + marker;
  const allowed = sendPolicyFromSync({ profile: { premium: true } });
  assert.equal(sendDraftError(allowed, draftFile), '');
  const cases = [
    [400, { message: hint }, true],
    [400, { ValidationErrors: { 'Files[0]': [hint] } }, true],
    [400, { validationErrors: { name: [marker] }, message: hint }, false],
    [400, { errorModel: { message: hint } }, false],
    [400, { message: 'Invalid file length. ' + marker }, false],
    [400, { message: 'Premium is missing. ' + marker }, false],
    [400, { message: hint + 'x'.repeat(256 * 1024) }, false],
    [400, { message: hint }, false, 'text/plain'],
    [403, { message: hint }, false],
  ];
  try {
    for (const [status, body, premium, mime = 'application/json'] of cases) {
      let attempts = 0;
      globalThis.fetch = async (input, init) => {
        const req = new Request(input, init);
        attempts++;
        assert.equal(req.method, 'POST');
        assert.equal(req.url, session.server + '/api/sends/file/v2');
        return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': mime } });
      };
      const error = await createSend(session, key, draftFile).then(() => null, e => e);
      assert.ok(error?.messageId === (premium ? 'sendFilePremiumRejected' : 'apiFailed'));
      assert.ok(!JSON.stringify([error, error.message, error.stack]).includes(marker));
      if (!premium) assert.deepEqual(error.messageArgs, ['POST', '/sends/file/v2', status]);
      assert.equal(attempts, 1);
    }
  } finally { globalThis.fetch = originalFetch; }
  console.log('File Send reservation rejection, redaction and no retry passed: %d cases.', cases.length);
}
