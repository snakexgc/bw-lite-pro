import { accessFixture } from './auth-fixtures.mjs';
// Optional offline differential. Pass the extracted, lock-verified @bitwarden/sdk-internal package directory.
// Loads the browser WASM binary, never the Node build. All HTTP traffic ends at a synthetic Fetch stub.
import { loadSdk } from './audit/sdk.mjs';
import { browserSendService } from './audit/send-browser.mjs';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { b64, decrypt, encrypt } from '../platform/crypto.js';
import { protocolVersion } from '../platform/environment.js';
import { createSend, deleteSend, editSend, removeSendAuth } from '../send/operations.js';
import { passwordProof, readSend } from '../send/model.js';
import { uploadFile } from '../send/upload.js';

const sdkDir = process.argv[2];
if (!sdkDir) throw new Error('Pass the extracted browser SDK package directory as the first argument.');
const check = (ok, label) => { if (!ok) throw new Error('Mismatch: ' + label); };
const sdk = await loadSdk(sdkDir);

const id = crypto.randomUUID(), deviceId = crypto.randomUUID(), key = randomBytes(64), access = accessFixture('send@example.test', id);
const session = { server: 'https://vault.example.test:8443/path', tokens: { access }, getDeviceId: async () => deviceId };
const api = session.server + '/api';
const store = new Map();
const clientArgs = () => [{ get_access_token: async () => access }, {
    apiUrl: api, identityUrl: session.server + '/identity', deviceType: 'ChromeExtension', deviceIdentifier: deviceId,
    bitwardenClientVersion: protocolVersion, userAgent: navigator.userAgent,
  }, new sdk.ManagedSettingsClient()];
function client(c = new sdk.PasswordManagerClient(...clientArgs())) {
  c.platform().state().register_client_managed_repositories({
    cipher: null, folder: null, local_user_data_key_state: null, organization_shared_key: null, policy: null, organization: null,
    send: { get: async k => store.get(k) ?? null, set: async (k, v) => { store.set(k, v); }, remove: async k => { store.delete(k); } },
  });
  return c;
}
const date = new Date(Date.now() + 86400000).toISOString().replace(/\.\d+Z$/, '.000Z');
const common = { name: '测试 ü', deletionDate: date, expirationDate: date, disabled: false, hideEmail: false };
const text = { ...common, type: 'text', text: 'hello', hidden: true };
const sdkText = { ...common, viewType: { Text: { text: text.text, hidden: true } } };
const fileId = '小 文/件-ä?(*~+!', file = new File([new Uint8Array([1, 3, 5])], '样本.txt');
const blob = 'https://storage.example.test/example?sv=2024-01-01';
const originalFetch = globalThis.fetch;
let calls = [], last, outcome, uploadType, azureAttempts;
const start = (response = {}, upload = 0) => { calls = []; outcome = response; uploadType = upload; azureAttempts = 0; };
function response(body, status, mime = 'application/json') {
  return new Response(status === 204 || status === 304 ? null : body, { status, headers: { 'Content-Type': mime } });
}
async function mock(req) {
  const { method, url, headers } = req;
  const h = Object.fromEntries(headers);
  const call = { method, url, h, credentials: req.credentials, cache: req.cache, mode: req.mode, redirect: req.redirect,
    referrer: req.referrer, referrerPolicy: req.referrerPolicy };
  calls.push(call);
  if (url === blob || url === blob + '&renew=1' || url === blob.split('?')[0] || url === outcome.syntheticTarget) {
    check(!headers.has('authorization'), 'external authorization');
    call.size = (await req.arrayBuffer()).byteLength;
    azureAttempts++;
    if (outcome.uploadOffline && azureAttempts === 1) throw new TypeError('simulated offline');
    return response(null, azureAttempts === 1 ? outcome.azureStatus ?? 201 : 201);
  }
  check(url.startsWith(api + '/sends'), 'unexpected server');
  if (method === 'DELETE') return response(null, outcome.cleanupStatus ?? outcome.status ?? 204);
  if (method === 'GET') {
    if (url.includes('/file/')) return Response.json({ Url: blob + '&renew=1' });
    if (outcome.getOffline) throw new TypeError('offline');
    const row = outcome.getRow ? outcome.getRow(last) : last;
    return response(outcome.getRaw ?? JSON.stringify(row), outcome.getStatus ?? 200, outcome.getMime);
  }
  if (headers.get('content-type')?.startsWith('multipart/')) {
    h['content-type'] = 'multipart/form-data';
    const raw = new TextDecoder().decode(await req.clone().arrayBuffer());
    const filename = outcome.mutate ? outcome.mutate(last).file.fileName : last.file.fileName;
    check(raw.includes('filename="' + filename + '"'), 'multipart filename');
    const parts = await req.formData();
    check([...parts.keys()].join() === 'data', 'multipart data');
    const part = parts.get('data');
    call.size = part.size;
    call.mime = part.type;
    outcome.onUpload?.();
    return response(null, outcome.uploadStatus ?? 202);
  }
  if (url.endsWith('/remove-password')) {
    check(req.body == null, 'remove password body');
    last = { ...last, authType: 2, password: null, emails: null };
    return Response.json(outcome.mutate ? outcome.mutate(last) : last);
  }
  const data = await req.json();
  last = { ...data, id, accessId: 'test_id', accessCount: 0, revisionDate: new Date().toISOString() };
  if (data.file && method === 'POST') last.file = { ...data.file, id: fileId, size: String(data.fileLength) };
  const decoded = await readSend(last, key, session.server);
  const { wrappedKey, ...content } = decoded;
  call.content = content;
  call.fields = Object.keys(data).sort();
  if (data.file) call.fileFields = Object.keys(data.file).sort();
  if (data.text) call.textFields = Object.keys(data.text).sort();
  if (data.data) {
    call.itemFields = Object.keys(data.data).sort();
    call.metadataFields = Object.keys(data.data.metadata).sort();
    const seed = await decrypt(data.key, key);
    const decoded = sdk.SendClient.decrypt_send_access(Buffer.from(seed).toString('base64url'), {
      id: last.accessId, name: last.name, data: last.data, type: last.type, expirationDate: last.expirationDate,
    });
    check(decoded.data.data.name === 'Note' && decoded.data.metadata.folderName === 'Folder', 'SDK reads sealed item');
  }
  if (data.password) check(data.password === await passwordProof(outcome.password, await decrypt(data.key, key)), 'proof');
  if (outcome.omit) delete last[outcome.omit];
  if (outcome.offline) throw new TypeError('simulated offline');
  if (data.file && method === 'POST') outcome.onReserve?.();
  const returned = outcome.mutate ? outcome.mutate(last) : last;
  const result = data.file && method === 'POST' ? { fileUploadType: uploadType, url: outcome.noSv ? blob.split('?')[0] : blob,
    sendResponse: returned } : returned;
  return response(outcome.raw ?? JSON.stringify(result), outcome.status ?? 200, outcome.mime);
}
globalThis.fetch = async (input, options) => {
  const req = input instanceof Request ? input : new Request(input, options);
  const result = await mock(req);
  return Object.defineProperty(result, 'url', { value: req.url });
};
const accepted = async fn => { try { await fn(); return true; } catch { return false; } };
function compare(official, lite, label, includeReadback = false) {
  const strip = rows => rows.filter(r => includeReadback || !(r.method === 'GET' && r.url === api + '/sends/' + id)).map(row => {
    if (row.content) delete row.content.revisionDate;
    return row;
  });
  check(isDeepStrictEqual(strip(official), strip(lite)), label);
}
try {
  const c = client(), s = c.sends();
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const wrapped = await encrypt(privateKey.export({ format: 'der', type: 'pkcs8' }), key);
  c.crypto().disable_local_unlock_migrations();
  await c.crypto().initialize_user_crypto({ userId: crypto.randomUUID(), email: 'reader@example.test',
    kdfParams: { pBKDF2: { iterations: 600000 } }, method: { decryptedKey: { decrypted_user_key: b64(key) } },
    accountCryptographicState: { V1: { private_key: wrapped } } });

  const statuses = [200, 201, 202, 204, 301, 302, 303, 307, 308, 400, 401, 403, 404, 409, 412, 413, 415, 422, 429, 500, 502, 503, 504];
  const cases = [...statuses.map(status => ({ status })), { mime: 'application/problem+json' },
    { mime: 'text/plain' }, { mime: 'application/vendor+json' }, { raw: '' }, { raw: '{' },
    { omit: 'revisionDate' }, { omit: 'accessCount' }, { offline: true }];
  for (const fixture of cases) {
    start(fixture);
    const ok = await accepted(() => s.create({ ...sdkText, auth: { type: 'none' } }));
    const original = calls;
    start(fixture);
    const lite = await accepted(() => createSend(session, key, text));
    check(ok === lite && original.length === 1 && calls.length === (ok ? 2 : 1), 'create response ' + cases.indexOf(fixture));
    compare(original, calls, 'create wire ' + cases.indexOf(fixture));
  }
  for (const auth of [{ type: 'password', password: crypto.randomUUID() }, { type: 'emails', emails: ['User@example.test'] }]) {
    start(auth);
    await s.create({ ...sdkText, notes: '', auth });
    const official = calls;
    start(auth);
    const draft = { ...text, notes: '', authType: auth.emails ? 0 : 1, emails: auth.emails, password: auth.password };
    const saved = await createSend(session, key, draft);
    const stored = last;
    compare(official, calls, 'auth');
    start();
    await s.edit(id, { ...sdkText, auth: auth.emails ? { type: 'set', auth } : { type: 'preserve' } });
    const edited = calls;
    start();
    const result = await editSend(session, key, [stored], saved, { ...draft, notes: undefined, password: undefined });
    compare(edited, calls, 'edit');
    start();
    await s.remove_password(id);
    const removed = calls;
    start();
    await removeSendAuth(session, key, result);
    compare(removed, calls, 'remove');
  }
  const itemId = crypto.randomUUID(), metadata = { itemId, folderName: 'Folder', organizationName: 'Org', collectionNames: ['One'],
    creationDate: date, revisionDate: date };
  const content = { id: itemId, name: 'Note', notes: 'Entry', type: 2, secureNote: { type: 0 }, fields: [], passwordHistory: [],
    favorite: false, reprompt: 0, organizationUseTotp: false, edit: true, viewPassword: true, collectionIds: [],
    creationDate: date, revisionDate: date };
  const auth = { type: 'emails', emails: ['test@example.test'] };
  const itemView = { ...common, viewType: { Item: { data: content, metadata } }, auth, maxAccessCount: 1 };
  const itemDraft = { ...common, type: 'item', authType: 0, emails: auth.emails, maxAccessCount: 1,
    sharedItem: { raw: content, data: content, folder: 'Folder', organization: 'Org', collections: ['One'] } };
  start();
  await s.create(itemView);
  const createdItem = calls;
  start();
  const savedItem = await createSend(session, key, itemDraft);
  compare(createdItem, calls, 'item share');
  const storedItem = last;
  start();
  await s.edit(id, { ...itemView, auth: { type: 'set', auth } });
  const changedItem = calls;
  start();
  await editSend(session, key, [storedItem], savedItem, { ...itemDraft, sharedItem: undefined });
  compare(changedItem, calls, 'item edit');

  for (const names of [[], undefined]) {
    metadata.collectionNames = names;
    itemDraft.sharedItem.collections = names;
    start();
    await s.create(itemView);
    const official = calls;
    start();
    await createSend(session, key, itemDraft);
    compare(official, calls, 'empty vs omitted collection names');
  }
  for (const fixture of [{ direct: true }, {}, { noSv: true }, { azureStatus: 302 }, { azureStatus: 403 }, { uploadOffline: true }]) {
    const upload = fixture.direct ? 0 : 1;
    start(fixture, upload);
    const created = await s.create_file_send({ ...common, viewType: { File: { fileName: file.name } },
      auth: { type: 'none' } }, new Uint8Array(await file.arrayBuffer()));
    await s.upload_send_file(id, created.fileId, created.encryptedFileName, created.fileUploadType, created.url, created.encryptedFileBuffer);
    const original = calls;
    start(fixture, upload);
    await createSend(session, key, { ...common, type: 'file', file });
    compare(original, calls, 'upload ' + (fixture.azureStatus ?? upload));
    check(azureAttempts === (fixture.direct ? 0 : fixture.uploadOffline || fixture.azureStatus === 403 ? 2 : 1), 'azure attempts');
  }
  if (process.env.CLIENTS_ROOT) {
    let invalidations = 0;
    const onLogout = async () => { invalidations++; };
    const { service, state, contexts } = browserSendService({ sdk, client: c, api, access, version: protocolVersion, store, onLogout });
    const timed = { ...common, deletionDate: new Date(date), expirationDate: new Date(date) };
    const textView = { ...timed, type: 0, authType: 2, text: sdkText.viewType.Text };
    const fileView = { ...timed, type: 1, authType: 2 };
    const fileDraft = { ...common, type: 'file', file };
    const shareView = { ...timed, type: 2, authType: 0, emails: auth.emails, maxAccessCount: 1, data: {
      data: { id: itemId, creationDate: new Date(date), revisionDate: new Date(date), toSdkCipherView: () => content },
      metadata,
    } };
    const liteSession = { ...session, invalidate: onLogout };
    const fixtures = [...statuses.map(getStatus => ({ getStatus })), { getRaw: '' }, { getRaw: '{' }, { getOffline: true },
      ...['text/plain', 'application/problem+json', 'application/vendor+json', 'text/csv', 'application/octet-stream'].map(getMime => ({ getMime })),
      { getRow: value => ({ ...value, AccessCount: 3, Text: { Text: value.text.text, Hidden: false } }) },
      { getRow: value => ({ ...value, accessId: 'other' }) }];
    for (const [i, fixture] of fixtures.entries()) {
      invalidations = 0;
      start(fixture);
      const result = await service.saveView(textView, null);
      const tsCalls = calls, logouts = invalidations;
      invalidations = 0;
      start(fixture);
      const decrypted = await accepted(() => c.sends().decrypt_send(result.toSdkSend()));
      let lite;
      const liteOk = await accepted(async () => { lite = await createSend(liteSession, key, text); });
      check(decrypted === liteOk, 'TS final decrypt ' + i);
      compare(tsCalls, calls, 'browser readback ' + i, true);
      check(logouts === invalidations && logouts === Number([401, 403].includes(fixture.getStatus)), 'session ' + i);
      check(calls.length === (fixture.getStatus === 401 ? 3 : 2), 'GET attempts ' + i);
      if (fixture.getStatus === 204 || fixture.getMime) {
        check(result.id == null && !liteOk, 'invalid empty TS readback ' + i);
      } else if (fixture.getRow && result.accessId === 'other') {
        check(lite.accessId === result.accessId, 'readback id with matching wrapped key');
      } else {
        check(result.id === lite.id && result.accessCount === lite.accessCount && !!result.text.hidden === lite.hidden,
          'readback result ' + i);
      }
    }
    const missing = { mutate: row => ({ ...row, accessId: undefined }) };
    for (const [view, draft] of [[textView, text], [fileView, fileDraft], [shareView, itemDraft]]) {
      for (const fixture of [{}, missing]) {
        start(fixture);
        await service.saveView(view, draft.file ?? null);
        const created = calls;
        start(fixture);
        const saved = await createSend(session, key, draft);
        compare(created, calls, 'TS create ' + view.type, true);
        check(saved.accessId === 'test_id' && state.write[id].accessId === saved.accessId, 'TS state ' + view.type);
        const prior = last;
        const edit = { ...view, id };
        if (draft.file) edit.file = { fileName: file.name, id: fileId, size: prior.file.size };
        start(fixture);
        await service.saveView(edit, null);
        const edited = calls;
        start(fixture);
        await editSend(session, key, [prior], saved, draft);
        compare(edited, calls, 'TS edit ' + view.type, true);
      }
    }
    // Execute through the form's final SDK decryption, except new item
    // sharing, whose link is built from the initial mutation view.
    for (const [view, draft] of [[textView, text], [fileView, fileDraft], [shareView, itemDraft]]) {
      for (const fixture of [{ getStatus: 204 }, { getStatus: 503 }, { getMime: 'application/problem+json' },
        { getRaw: '{' }, { getOffline: true }]) {
        const cache = { row: null, put(value) { this.row = value; }, get() { return this.row; } };
        start(fixture);
        const createdOk = await accepted(async () => {
          if (view.type === 2) {
            const created = await service.mutateSend(view, crypto.randomUUID());
            await service.refreshAfterMutation(created.id);
            check(created.accessId === 'test_id', 'item mutation access');
          } else {
            const result = await service.saveView(view, draft.file ?? null);
            c.sends().decrypt_send(result.toSdkSend());
          }
        });
        const original = calls;
        start(fixture);
        const liteOk = await accepted(() => createSend(session, key, draft, undefined, cache));
        compare(original, calls, 'create readback failure ' + view.type, true);
        check(createdOk === liteOk && cache.row?.id === id, 'create fallback ' + view.type);
        const prior = last, saved = await readSend(prior, key, session.server);
        const edit = { ...view, id };
        if (draft.file) edit.file = { fileName: file.name, id: fileId, size: prior.file.size };
        start(fixture);
        const editedOk = await accepted(async () => {
          const result = await service.saveView(edit, null);
          c.sends().decrypt_send(result.toSdkSend());
        });
        const changed = calls;
        start(fixture);
        const updatedOk = await accepted(() => editSend(session, key, [prior], saved, draft, undefined, cache));
        compare(changed, calls, 'edit readback failure ' + view.type, true);
        check(editedOk === updatedOk, 'edit fallback ' + view.type);
      }
    }
    // A missing link id plus failed readback must neither publish an
    // unconfirmed link nor revoke a Send just because of a network outage.
    start({ ...missing, getOffline: true });
    check(!await accepted(() => createSend(session, key, itemDraft)) &&
      calls.map(r => r.method).join() === 'POST,GET', 'unconfirmed item readback');
    const brokenReservation = { mutate: row => ({ ...row, file: { ...row.file, fileName: 'invalid' } }) };
    start(brokenReservation);
    await service.saveView(fileView, file);
    const recovered = calls;
    start(brokenReservation);
    check((await createSend(session, key, fileDraft)).fileName === file.name, 'file name supplied by GET');
    compare(recovered, calls, 'malformed optional file name recovered by GET', true);
    for (const authType of [0, 1]) {
      const protectedDraft = { ...text, authType, emails: authType ? undefined : auth.emails,
        password: authType ? crypto.randomUUID() : undefined };
      start(protectedDraft);
      const item = await createSend(session, key, protectedDraft);
      const previous = last;
      for (const fixture of [{}, missing, { mutate: row => ({ ...row, id: crypto.randomUUID(), accessId: 'other' }) },
        { getStatus: 404 }, { getStatus: 401 }, { getOffline: true },
        { getStatus: 204 }, { getRow: row => ({ ...row, authType }) }]) {
        start(fixture);
        last = previous;
        const ok = await accepted(() => service.removeAuth(id));
        const removed = calls;
        start(fixture);
        last = previous;
        const success = await accepted(() => removeSendAuth(session, key, item));
        compare(removed, calls, 'TS remove ' + authType, true);
        check(ok === success, 'remove result ' + authType);
      }
    }
    for (const fixture of [{ uploadStatus: 503 }, { uploadStatus: 503, cleanupStatus: 500 }, { cancel: true },
      { before: true }, { afterReserve: true }]) {
      const controller = new AbortController();
      if (fixture.before) controller.abort();
      const schedule = controller => ({ ...fixture, onUpload: () => { if (fixture.cancel) controller.abort(); },
        onReserve: () => { if (fixture.afterReserve) controller.abort(); } });
      start(schedule(controller));
      check(!await accepted(() => service.saveView(fileView, file, undefined, controller.signal)), 'TS cancel');
      const rolledBack = calls;
      const liteController = new AbortController();
      if (fixture.before) liteController.abort();
      start(schedule(liteController));
      check(!await accepted(() => createSend(session, key, fileDraft, undefined, undefined, liteController.signal)), 'Lite cancel');
      compare(rolledBack, calls, 'TS rollback', true);
      check(fixture.before ? !calls.length : calls.length === 3 && calls.at(-1).method === 'DELETE', 'cancel calls');
    }
    const { popup, backgroundRetry, sameClientRetry } = await contexts(clientArgs, client);
    start({ status: 503 });
    check(!await accepted(() => popup.delete(id)) && calls.length === 1, 'popup failed deletion');
    start({ status: 404 });
    await backgroundRetry();
    check(calls.length === 0, 'background factory does not share popup queue');
    await sameClientRetry();
    await sameClientRetry();
    check(calls.length === 1 && calls[0].method === 'DELETE', 'same client queue positive control');
    console.log('Send browser TS + SDK passed: %d readbacks, 6 standard and 15 failed-readback create/edit pairs, 16 removals, 5 cancellations/rollbacks and separate browser factories.', fixtures.length);
  }
  // All URLs are intercepted in this process. No real storage or API is used.
  for (const unsafe of ['.', '..', '']) {
    start();
    last = { file: { fileName: 'fixture' } };
    const original = await accepted(() => s.upload_send_file(id, unsafe, 'fixture', 0, blob, Uint8Array.of(1)));
    const reached = calls.length;
    const normalized = calls[0]?.url?.endsWith('/file/') ? 'file' : calls[0]?.url?.endsWith('/' + id + '/') ? 'send' : 'other';
    check(original && reached === 1 && normalized === (unsafe === '..' ? 'send' : 'file'), 'SDK normalized path');
    start();
    const lite = await accepted(() => uploadFile(session, { fileUploadType: 0, url: blob,
      sendResponse: { id, file: { id: unsafe, fileName: 'fixture' } } }, new Blob([Uint8Array.of(1)])));
    check(!lite && !calls.length, 'unsafe file id');
    console.log('Synthetic direct path length %d: SDK success=%s requests=%d route=%s.', unsafe.length, original, reached, normalized);
  }
  for (const syntheticTarget of ['http://storage.example.test/example', 'https://user@storage.example.test/']) {
    start({ syntheticTarget });
    const original = await accepted(() => s.upload_send_file(id, fileId, 'fixture', 1, syntheticTarget, Uint8Array.of(1)));
    const initial = calls;
    check(original && initial.map(r => r.method).join(',') === (syntheticTarget.startsWith('http:') ? 'PUT' : 'GET,PUT'),
      'SDK invalid storage target');
    start({ syntheticTarget });
    await uploadFile(session, { fileUploadType: 1, url: syntheticTarget,
      sendResponse: { id, file: { id: fileId, fileName: 'fixture' } } }, new Blob([Uint8Array.of(1)]));
    check(calls.length === 2 && calls[0].method === 'GET' && calls[1].method === 'PUT' &&
      !calls.some(call => call.url === syntheticTarget), 'untrusted storage URL');
    if (syntheticTarget.startsWith('https:')) compare(initial, calls, 'blocked user info URL', true);
    console.log('Synthetic storage case: SDK success=%s sequence=%s.', original, initial.map(r => r.method).join(','));
  }
  for (const status of statuses) {
    start({ status });
    const ok = await accepted(() => s.delete(id));
    const original = calls;
    start({ status });
    check(ok === await accepted(() => deleteSend(session, id)) && calls.length === 1, 'delete ' + status);
    compare(original, calls, 'delete wire ' + status);
  }
  start({ status: 404 });
  await client().sends().retry_pending_deletions();
  check(calls.length === 0, 'different WASM instance');
  await s.retry_pending_deletions();
  await s.retry_pending_deletions();
  check(calls.length === 1, 'same WASM instance retry and 404');
  if (process.env.CLIENTS_ROOT) {
    const { service } = browserSendService({ sdk, client: c, api, access, version: protocolVersion, store, onLogout: async () => {} });
    const upload = new File(['Synthetic test ✓'], '合成 + file.txt', { type: 'text/plain' });
    const values = { ...common, notes: '测试 1', maxAccessCount: 1 };
    const view = { ...values, deletionDate: new Date(date), expirationDate: new Date(date), type: 1, authType: 2 };
    const draft = { ...values, type: 'file', file: upload };
    const denied = { status: 400, raw: JSON.stringify({ message: 'File Sends require Premium.' }) };
    start(denied);
    check(!await accepted(() => service.saveView(view, upload)), 'browser rejected file reservation');
    const original = calls;
    start(denied);
    const error = await createSend(session, key, draft).then(() => null, e => e);
    check(error?.messageId === 'sendFilePremiumRejected', 'file reservation error');
    compare(original, calls, 'file reservation rejection', true);
    check(calls.length === 1 && calls[0].method === 'POST' && calls[0].url === api + '/sends/file/v2' &&
      calls[0].content.fileSize > upload.size, 'no readback, upload or cleanup on reservation denial');
    console.log('Browser TS + SDK and Lite rejected the same 400 reservation with a single POST.');
  }
  console.log('Send SDK comparison passed: %d create cases, 2 auth/edit/remove flows, item share/edit, 6 uploads, %d delete statuses and queue isolation.', cases.length, statuses.length);
} finally {
  globalThis.fetch = originalFetch;
  key.fill(0);
}
