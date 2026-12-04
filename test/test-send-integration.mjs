// Called by test.mjs --integration with its disposable Vaultwarden account.
import assert from 'node:assert/strict';
import { createDecipheriv, createHmac, hkdfSync, pbkdf2Sync } from 'node:crypto';
import { api } from '../platform/bitwarden.js';
import { listSends, readCachedSend, createSend, copyTextSend, deleteSend, editSend, removeSendAuth, sendLink } from '../send/operations.js';

// The recipient has only the public link and an optional password. Use Node's
// crypto independently of the extension to verify the on-the-wire format.
function recipient(link) {
  const url = new URL(link);
  const match = /^#\/send\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)$/.exec(url.hash);
  assert.ok(match, 'the access ID and decryption key are in the self-hosted URL fragment');
  const [, accessId, encodedKey] = match;
  const secret = Buffer.from(encodedKey, 'base64url');
  assert.equal(secret.length, 16);
  const key = Buffer.from(hkdfSync('sha256', secret, 'bitwarden-send', 'send', 64));
  const base = new URL('./', url);

  function decrypt(iv, ciphertext, mac) {
    const expected = createHmac('sha256', key.subarray(32)).update(iv).update(ciphertext).digest();
    assert.deepEqual(mac, expected, 'recipient can authenticate the ciphertext using only the link key');
    const decipher = createDecipheriv('aes-256-cbc', key.subarray(0, 32), iv);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  }
  return {
    token(password) {
      const body = new URLSearchParams({ grant_type: 'send_access', send_id: accessId, client_id: 'web', scope: 'api.send.access' });
      if (password) body.set('password_hash_b64', pbkdf2Sync(password, secret, 100000, 32, 'sha256').toString('base64'));
      return fetch(new URL('identity/connect/token', base), { method: 'POST', body });
    },
    async access(token, fileId) {
      const path = fileId ? 'api/sends/access/file/' + fileId : 'api/sends/access';
      const response = await fetch(new URL(path, base), { method: 'POST', headers: { Authorization: 'Bearer ' + token } });
      assert.equal(response.status, 200, 'recipient access succeeds');
      return response.json();
    },
    text(encString) {
      assert.ok(encString.startsWith('2.'));
      const [iv, ciphertext, mac] = encString.slice(2).split('|').map(part => Buffer.from(part, 'base64'));
      return decrypt(iv, ciphertext, mac).toString('utf8');
    },
    file(bytes) {
      assert.equal(bytes[0], 2);
      return decrypt(bytes.subarray(1, 17), bytes.subarray(49), bytes.subarray(17, 49));
    },
  };
}

async function accessToken(reader, password) {
  const response = await reader.token(password);
  assert.equal(response.status, 200, 'a recipient receives a scoped Send token');
  const data = await response.json();
  assert.equal(data.scope, 'api.send.access');
  return data.access_token;
}

export async function sendIntegrationChecks({ session, userKey }) {
  const deletionDate = new Date(Date.now() + 86400000).toISOString();
  const syncedRows = async () => (await api(session, '/sync')).sends;
  const items = async () => listSends(await syncedRows(), userKey, session.server);
  const textDraft = { type: 'text', name: 'Send 文本', text: 'initial text', notes: 'sender-only note',
    deletionDate, maxAccessCount: 2, hidden: true, hideEmail: true };
  const password = 'temporary recipient password';
  const text = await createSend(session, userKey, { ...textDraft, password });
  const reader = recipient(await sendLink(session.server, text, userKey));
  const saved = await readCachedSend(await syncedRows(), userKey, text);
  assert.equal(saved.text, textDraft.text);
  assert.equal(saved.notes, textDraft.notes);
  assert.equal(saved.hasPassword, true);
  assert.equal(saved.hidden, true);
  assert.equal((await (await reader.token()).json()).send_access_error_type, 'password_hash_b64_required');
  assert.equal((await (await reader.token('wrong')).json()).send_access_error_type, 'password_hash_b64_invalid');
  const firstRead = await reader.access(await accessToken(reader, password));
  assert.equal(reader.text(firstRead.name), textDraft.name);
  assert.equal(reader.text(firstRead.text.text), textDraft.text);
  assert.equal(firstRead.text.hidden, true);
  assert.equal(firstRead.creatorIdentifier, null);
  assert.equal(firstRead.notes, undefined);
  assert.equal(firstRead.key, undefined);

  const rows = await syncedRows();
  const latest = await readCachedSend(rows, userKey, text);
  const replacement = 'replacement recipient password';
  const editedDraft = { ...textDraft, text: 'edited text', name: 'edited name', maxAccessCount: 1, password: replacement };
  await assert.rejects(copyTextSend(session, userKey, rows, latest, { ...editedDraft, password: '' }), { messageId: 'sendCopyRestricted' });
  const copy = await copyTextSend(session, userKey, rows, latest, editedDraft);
  const copyReader = recipient(await sendLink(session.server, copy, userKey));
  assert.notEqual(copy.id, text.id);
  assert.equal((await (await copyReader.token(password)).json()).send_access_error_type, 'password_hash_b64_invalid');
  const copyRead = await copyReader.access(await accessToken(copyReader, replacement));
  assert.equal(copyReader.text(copyRead.text.text), editedDraft.text);
  await deleteSend(session, copy.id);
  const lastRead = await reader.access(await accessToken(reader, password));
  assert.equal(reader.text(lastRead.text.text), textDraft.text, 'the original link keeps its content and password');
  assert.equal((await reader.token(password)).status, 404, 'the access limit is enforced server-side');
  assert.equal((await items()).find(item => item.id === text.id).accessCount, 2);
  const oldLink = await sendLink(session.server, text, userKey);
  const editRows = await syncedRows();
  const edited = await editSend(session, userKey, editRows, await readCachedSend(editRows, userKey, text),
    { ...textDraft, maxAccessCount: 5, authType: 1, text: 'Updated on the same link' });
  assert.equal(await sendLink(session.server, edited, userKey), oldLink);
  assert.equal(reader.text((await reader.access(await accessToken(reader, password))).text.text), 'Updated on the same link');
  await removeSendAuth(session, userKey, edited);
  assert.equal((await reader.token()).status, 200);
  await deleteSend(session, text.id);
  assert.ok(!(await items()).some(item => item.id === text.id));

  const bytes = Buffer.from(Array.from({ length: 1025 }, (_, i) => i % 256));
  const file = new File([bytes], '示例.bin', { type: 'application/octet-stream' });
  const fileDraft = { type: 'file', name: 'binary file', deletionDate };
  const uploaded = await createSend(session, userKey, { ...fileDraft, file });
  const renamed = await editSend(session, userKey, await syncedRows(), uploaded, { ...fileDraft, name: 'renamed file Send' });
  assert.equal(renamed.fileId, uploaded.fileId);
  assert.equal((await items()).find(item => item.id === uploaded.id).fileName, file.name);
  const fileReader = recipient(await sendLink(session.server, uploaded, userKey));
  const token = await accessToken(fileReader);
  const metadata = await fileReader.access(token);
  assert.equal(fileReader.text(metadata.name), renamed.name);
  assert.equal(fileReader.text(metadata.file.fileName), file.name);
  const download = await fileReader.access(token, metadata.file.id);
  const response = await fetch(download.url);
  assert.equal(response.status, 200);
  assert.deepEqual(fileReader.file(Buffer.from(await response.arrayBuffer())), bytes);
  assert.equal((await items()).find(item => item.id === uploaded.id).accessCount, 1);
  await deleteSend(session, uploaded.id);
  assert.equal((await fileReader.token()).status, 404, 'deletion invalidates the share link');
  assert.ok(!(await items()).some(item => item.id === uploaded.id));
  console.log('Send creation, new-link copies, access controls, recipient decryption and deletion ok');
}
