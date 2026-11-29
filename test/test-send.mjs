import assert from 'node:assert/strict';
import { createDecipheriv, createHmac, hkdfSync, pbkdf2Sync, randomBytes } from 'node:crypto';
import { listSends, removeSendPassword, saveSend, sendLink } from '../send.js';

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
const session = { server: 'https://vault.example.test/warden', tokens: { access: 'test-token', expires: Date.now() + 3600000 } };
const key = randomBytes(64);
const base = { type: 'text', name: '测试 Send', text: 'example secret', hidden: true, notes: 'owner note',
  deletionDate: new Date(Date.now() + 7 * 86400000).toISOString(), maxAccessCount: 3 };
const fileContents = Buffer.from([0, 3, 255, 128, 0, 98]);
const draftFile = { ...base, type: 'file', file: new File([fileContents], 'fixture.bin') };
let row, rawRequest, storeType = 0, failUpload = false, deleted = 0;
let uploaded, authorized = true, changeAccessAfterReservation = false;
const originalFetch = globalThis.fetch;
const sas = 'https://storage.example.test/send-fixture?sv=2022-11-02&sig=fixture';
globalThis.fetch = async (input, options) => {
  const url = new URL(input);
  const headers = new Headers(options.headers);
  if (url.origin === 'https://storage.example.test') {
    assert.equal(url.href, sas);
    assert.equal(options.method, 'PUT');
    assert.equal(headers.get('authorization'), null);
    assert.equal(headers.get('x-ms-blob-type'), 'BlockBlob');
    assert.equal(options.credentials, 'omit');
    uploaded = Buffer.from(await options.body.arrayBuffer());
    return new Response(null, { status: failUpload ? 403 : 201 });
  }
  assert.equal(url.origin, new URL(session.server).origin);
  assert.equal(headers.get('authorization'), 'Bearer test-token');
  const path = url.pathname.replace('/warden/api', '');
  if (path === '/sends' && options.method === 'GET') return Response.json({ data: [
    { type: 2 }, row, { ...row, id: 'corrupt', key: 'invalid' },
  ] });
  if (path === '/sends/s-1' && options.method === 'GET') return Response.json(row);
  if (path === '/sends/s-1' && options.method === 'DELETE') { deleted++; return new Response(null, { status: 204 }); }
  if (path === '/sends/s-1/remove-password') {
    row = { ...row, authType: 2, password: null };
    return Response.json(row);
  }
  if (path === '/sends/s-1/file/f-1') {
    assert.ok(options.body instanceof FormData);
    assert.equal(headers.get('content-type'), null, 'Fetch supplies the multipart boundary');
    const part = options.body.get('data');
    assert.equal(part.name, row.file.fileName, 'server expects the encrypted filename in the form part');
    uploaded = Buffer.from(await part.arrayBuffer());
    assert.equal(uploaded.length, rawRequest.fileLength);
    return new Response(null, { status: failUpload ? 403 : 204 });
  }
  assert.ok(['/sends', '/sends/s-1', '/sends/file/v2'].includes(path));
  rawRequest = JSON.parse(options.body);
  const hasPassword = !!rawRequest.password || rawRequest.authType === 1;
  row = { ...rawRequest, id: 's-1', accessId: 'access_1', revisionDate: new Date().toISOString(),
    authType: hasPassword ? 1 : 2, password: hasPassword ? 'server-side-hash' : null };
  if (row.type === 1) {
    row.file = { ...row.file, id: 'f-1', size: String(rawRequest.fileLength) };
    if (changeAccessAfterReservation) authorized = false;
    return Response.json({ sendResponse: row, fileUploadType: storeType, url: sas });
  }
  return Response.json(row);
};

try {
  let item = await saveSend(session, key, { ...base, password: 'first password' });
  const link = sendLink(session.server, item);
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
  const [readable, damaged, ...other] = await listSends(session, key);
  assert.equal(readable.name, base.name, 'corrupt and unsupported Sends do not block other rows');
  assert.deepEqual(damaged, { id: 'corrupt', type: 'text', unreadable: true, readOnly: true });
  assert.deepEqual(other, []);
  for (const [server, prefix] of [['https://vault.bitwarden.com', 'https://send.bitwarden.com/#'],
    ['https://vault.bitwarden.eu', 'https://vault.bitwarden.eu/#/send/']]) {
    assert.equal(sendLink(server, { ...item, server }), prefix + access + '/' + linkSeed);
  }
  assert.throws(() => sendLink('https://other.example.test', item), { messageId: 'sendInvalidResponse' });
  item = await saveSend(session, key, { ...base, password: '' }, item);
  assert.equal(rawRequest.authType, 1);
  assert.equal(rawRequest.password, undefined);
  assert.equal(sendLink(session.server, item), link, 'edits preserve already shared links');
  item = await saveSend(session, key, { ...base, password: 'next password' }, item);
  assert.equal(rawRequest.authType, undefined);
  assert.equal(rawRequest.password, pbkdf2Sync('next password', seed, 100000, 32, 'sha256').toString('base64'));
  item = await removeSendPassword(session, key, item);
  assert.equal(item.hasPassword, false);
  row.authType = 0;
  row.emails = 'reader@example.test';
  await assert.rejects(saveSend(session, key, base, item), { messageId: 'sendChanged' });
  const [restricted] = await listSends(session, key);
  assert.ok(restricted.readOnly);
  await assert.rejects(saveSend(session, key, base, restricted), { messageId: 'sendUnsupportedAuth' });
  await assert.rejects(removeSendPassword(session, key, restricted), { messageId: 'sendUnsupportedAuth' });
  for (storeType of [0, 1]) {
    const file = await saveSend(session, key, draftFile);
    const fileSeed = openField(rawRequest.key, key);
    const recipient = Buffer.from(hkdfSync('sha256', fileSeed, 'bitwarden-send', 'send', 64));
    assert.equal(openField(row.file.fileName, recipient).toString(), file.fileName);
    assert.equal(uploaded[0], 2);
    assert.deepEqual(decryptParts(recipient, uploaded.subarray(1, 17), uploaded.subarray(49), uploaded.subarray(17, 49)), fileContents);
    assert.equal(file.fileSize, uploaded.length);
    assert.notEqual(file.urlKey, item.urlKey);
  }
  failUpload = true;
  await assert.rejects(saveSend(session, key, draftFile), { messageId: 'sendUploadFailed' });
  assert.equal(deleted, 1, 'failed uploads roll the reservation back');
  failUpload = false;
  storeType = 0;
  changeAccessAfterReservation = true;
  await assert.rejects(saveSend(session, key, draftFile, null, () => authorized), { messageId: 'vaultClosedDuringSave' });
  assert.equal(deleted, 2, 'locking stops the upload and rolls back its reservation');
  await assert.rejects(saveSend(session, key, { ...base, deletionDate: 'invalid' }), { messageId: 'sendInvalidData' });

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
  const [official] = await listSends(session, Uint8Array.from({ length: 64 }, (_, i) => i));
  assert.equal(official.name, 'Upstream SDK fixture');
  assert.equal(official.text, 'Shared text from Bitwarden');
  assert.equal(official.notes, 'private fixture note');
  assert.equal(official.urlKey, Buffer.alloc(16, 7).toString('base64url'));
  assert.ok(official.hidden && official.hideEmail);
} finally {
  globalThis.fetch = originalFetch;
}
console.log('Send wire encryption, access settings, file transports and rollback checks passed');
