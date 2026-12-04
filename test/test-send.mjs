import assert from 'node:assert/strict';
import { createDecipheriv, createHmac, hkdfSync, pbkdf2Sync, randomBytes } from 'node:crypto';
import { canRemoveSendAuth, sendCreationError, sendDraftError, sendPolicyFromSync } from '../send/policy.js';
import { sealCipherBlob } from '../vault/cipher-blob.js';
import { b64, encrypt } from '../platform/bitwarden.js';
import { createSend, copyDisabledSend, copyTextSend, editSend, removeSendAuth, deleteSend, listSends, readCachedSend, sendLink, sendManagementUrl } from '../send/operations.js';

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
const session = { server: 'https://vault.example.test/warden', tokens: { access: 'test-token', expires: Date.now() + 3600000 },
  getDeviceId: async () => 'fixture-device' };
const key = randomBytes(64);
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
let uploaded, authorized = true, changeAccessAfterReservation = false, lockDuringUpload = false;
let corruptDeleted = false;
let readBackFailed = false, readBacks = 0, rejectFirstAzurePut = false, renewals = 0;
const listedSends = () => listSends([{ type: 2 }, row, { ...row, id: 'corrupt', key: 'invalid' },
  { ...row, id: '../bad' }], key, session.server);
const originalFetch = globalThis.fetch;
const sas = 'https://storage.example.test/send-fixture?sv=2022-11-02&sig=fixture';
globalThis.fetch = async (input, options) => {
  const url = new URL(input);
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
  assert.equal(headers.get('authorization'), 'Bearer test-token');
  const path = url.pathname.replace('/warden/api', '');
  if (path === '/sends/' + row?.id && options.method === 'GET') {
    readBacks++;
    return Response.json(row, { status: readBackFailed ? 503 : 200 });
  }
  if (path === '/sends/s-1' && options.method === 'PUT') {
    const update = JSON.parse(options.body);
    assert.equal(headers.get('content-type'), 'application/json');
    assert.equal(headers.get('accept'), null);
    rawRequest = update;
    row = { ...row, ...update, password: update.authType === 1 ? 'server-hash' : null,
      emails: update.authType === 0 ? update.emails : null, revisionDate: new Date().toISOString() };
    return Response.json(row);
  }
  if (path === '/sends/s-1/remove-password' && options.method === 'PUT') {
    assert.equal(options.body, undefined);
    row = { ...row, password: null, authType: 2, emails: null };
    return Response.json(row);
  }
  if (path === '/sends/s-1' && options.method === 'DELETE') {
    assert.equal(headers.get('accept'), null);
    deleted++;
    return new Response(null, { status: 204 });
  }
  if (path === '/sends/corrupt' && options.method === 'DELETE') {
    corruptDeleted = true;
    return new Response(null, { status: 204 });
  }
  if (path === '/sends/s-1/file/f-1') {
    if (options.method === 'GET') {
      renewals++;
      return Response.json({ url: sas + '&renewed=1' });
    }
    assert.ok(options.body instanceof FormData);
    assert.equal(headers.get('accept'), null);
    assert.equal(headers.get('content-type'), null, 'Fetch supplies the multipart boundary');
    const part = options.body.get('data');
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
  row = { ...rawRequest, id: 's-1', accessId: 'access_1', revisionDate: new Date().toISOString(),
    authType: rawRequest.authType ?? (hasPassword ? 1 : 2), password: hasPassword ? 'server-side-hash' : null };
  if (row.type === 1) {
    row.file = { ...row.file, id: 'f-1', size: String(rawRequest.fileLength) };
    if (changeAccessAfterReservation) authorized = false;
    return Response.json({ sendResponse: row, fileUploadType: storeType, url: sas });
  }
  return Response.json(row);
};

try {
  const item = await createSend(session, key, { ...base, password: 'first password' });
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
  assert.deepEqual(damaged, { id: 'corrupt', server: session.server, type: 'text', unreadable: true });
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
    assert.equal(sendManagementUrl(server), server + '/#/sends');
    assert.equal(await sendLink(server, { ...item, server }, key), server + '/#/send/' + access + '/' + linkSeed);
  }
  Object.assign(row, { disabled: true, hideEmail: true, accessCount: 1,
    expirationDate: new Date(Date.now() + 3600000).toISOString() });
  const guarded = { ...base, disabled: true, hideEmail: true, expirationDate: row.expirationDate,
    maxAccessCount: 2, password: 'new share password' };
  for (const change of [{ disabled: false }, { hidden: false }, { hideEmail: false }, { password: '' },
    { expirationDate: null }, { maxAccessCount: null }, { maxAccessCount: 3 },
    { deletionDate: new Date(Date.parse(base.deletionDate) + 86400000).toISOString() }]) {
    await assert.rejects(copyTextSend(session, key, [row], readable, { ...guarded, ...change }), { messageId: 'sendCopyRestricted' });
  }
  await assert.rejects(copyTextSend(session, key, [], readable, guarded), { messageId: 'sendInvalidResponse' });
  const newer = new Date(Date.parse(row.revisionDate) + 1000).toISOString();
  await assert.rejects(copyTextSend(session, key, [{ ...row, revisionDate: newer }], readable, guarded),
    { messageId: 'sendCopyRestricted' });
  const originalRow = row;
  const independent = await copyTextSend(session, key, [row], readable, guarded);
  assert.equal(readBacks, reads + 1, 'the only detail request is the newly created Send readback');
  assert.notEqual(await sendLink(session.server, independent, key), link);
  assert.equal(originalRow.disabled, true);
  row = originalRow;
  row.authType = 0;
  row.emails = 'reader@example.test';
  const [restricted] = await listedSends();
  assert.equal(restricted.authType, 0);
  await assert.rejects(copyTextSend(session, key, [row], readable, guarded), { messageId: 'sendCopyRestricted' });
  assert.equal(row.authType, 0);
  const replacement = await copyDisabledSend(session, key, [row], restricted, { ...base, disabled: false, hideEmail: false, authType: 2 });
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
  const removed = await removeSendAuth(session, key, emailProtected);
  assert.equal(removed.authType, 2);
  assert.equal(await sendLink(session.server, removed, key), link);
  const newEmail = await createSend(session, key, { ...base, authType: 0, emails });
  assert.equal(newEmail.authType, 0);
  const itemSeed = openField(row.key, key);
  const itemKey = Buffer.from(hkdfSync('sha256', itemSeed, 'bitwarden-send', 'send', 64));
  const sealed = await sealCipherBlob({ name: 'vault snapshot', typeData: { type: 'secureNote', secureNoteType: 0 },
    notes: 'shared note' }, itemKey, encrypt, b64);
  const data = { encryptionVersion: 1, data: sealed, metadata: { itemId: 'source', folderName: await encrypt('Folder', itemKey) } };
  row = { ...row, type: 2, text: undefined, data };
  const sharedItem = await readCachedSend([row], key, newEmail);
  assert.equal(sharedItem.sharedItem.data.notes, 'shared note');
  assert.equal(sharedItem.sharedItem.folder, 'Folder');
  const editedItem = await editSend(session, key, [row], sharedItem, { ...base, type: 'item', authType: 0, emails });
  assert.deepEqual(rawRequest.data, data);
  assert.equal(editedItem.sharedItem.raw.id, 'source');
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
  await assert.rejects(createSend(session, key, draftFile, () => authorized), { messageId: 'vaultClosedDuringSave' });
  assert.equal(deleted, 2, 'locking stops the upload and rolls back its reservation');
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
  const readsBeforeCreate = readBacks;
  const sdkDraft = { ...base, notes: '', maxAccessCount: null };
  assert.equal((await createSend(session, key, sdkDraft)).text, base.text);
  assert.equal(readBacks, readsBeforeCreate + 1);
  for (const field of ['notes', 'expirationDate', 'maxAccessCount']) assert.equal(field in rawRequest, false);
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
