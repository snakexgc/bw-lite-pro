import assert from 'node:assert/strict';
import { popupUrl as extensionPopupUrl } from '../platform/extension.js';
import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { decode } from '../vendor/bitwarden-blob-deps.js';
import { passkeyCreate } from '../platform/bitwarden.js';

// A local relying party issues one-use challenges, records the registration public key
// from CBOR attested credential data, then verifies the actual ES256 assertions.
async function relyingParty() {
  const pending = new Map(), registered = new Map();
  const sha = data => createHash('sha256').update(data).digest();
  const bytes = data => Buffer.from(data, 'base64url');
  const user = { id: 'AQID', name: 'passkey-fixture', displayName: 'Fixture' };
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, origin);
      if (url.pathname === '/') {
        res.setHeader('content-type', 'text/html');
        res.end('<title>Passkey test site</title><form><label>Account <input autocomplete="username webauthn" /></label></form>');
        return;
      }
      res.setHeader('content-type', 'application/json');
      if (url.pathname === '/options') {
        const kind = url.searchParams.get('kind'), challenge = randomBytes(32).toString('base64url');
        const userVerification = url.searchParams.get('uv') || 'required';
        pending.set(challenge, { kind, userVerification });
        res.end(JSON.stringify(kind === 'create' ? { challenge, rp: { id: 'localhost', name: 'Passkey fixture' }, user,
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }], extensions: { credProps: true },
          authenticatorSelection: { userVerification, residentKey: 'required' } } : { challenge, rpId: 'localhost', userVerification }));
        return;
      }
      assert.equal(url.pathname, '/finish');
      assert.equal(req.method, 'POST');
      const chunks = [];
      for await (const part of req) chunks.push(part);
      const result = JSON.parse(Buffer.concat(chunks)), response = result.response;
      const clientData = bytes(response.clientDataJSON), data = JSON.parse(clientData);
      const ceremony = pending.get(data.challenge);
      assert.ok(ceremony && pending.delete(data.challenge));
      assert.equal(data.type, 'webauthn.' + ceremony.kind);
      assert.equal(data.origin, origin);
      assert.equal(data.crossOrigin, false);
      assert.equal(result.id, result.rawId);
      assert.equal(result.type, 'public-key');
      const attestation = ceremony.kind === 'create' && decode(bytes(response.attestationObject));
      const auth = attestation ? Buffer.from(attestation.authData) : bytes(response.authenticatorData);
      assert.deepEqual(auth.subarray(0, 32), sha('localhost'));
      assert.ok(auth[32] & 1);
      assert.equal(!!(auth[32] & 4), ceremony.userVerification === 'required');
      if (attestation) {
        assert.equal(attestation.fmt, 'none');
        assert.ok(auth[32] & 64);
        const end = 55 + auth.readUInt16BE(53);
        assert.equal(auth.subarray(55, end).toString('base64url'), result.id);
        const cose = decode(auth.subarray(end), { useMaps: true });
        assert.deepEqual([cose.get(1), cose.get(3), cose.get(-1)], [2, -7, 1]);
        registered.set(result.id, createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256',
          x: Buffer.from(cose.get(-2)).toString('base64url'), y: Buffer.from(cose.get(-3)).toString('base64url') } }));
        assert.equal(result.clientExtensionResults.credProps.rk, true);
      } else {
        assert.equal(response.userHandle, user.id);
        assert.ok(registered.has(result.id));
        assert.ok(verify('sha256', Buffer.concat([auth, sha(clientData)]), registered.get(result.id), bytes(response.signature)));
      }
      res.end(JSON.stringify({ ok: true, id: result.id, counter: auth.readUInt32BE(33) }));
    } catch (e) { res.statusCode = 400; res.end(JSON.stringify({ error: e.message })); }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://localhost:' + server.address().port;
  return { origin, close: () => { server.closeAllConnections(); server.close(); } };
}

async function checkImportedAndNative(context, rp, site, start, result) {
  const options = await (await fetch(rp.origin + '/options?kind=create&uv=required')).json();
  const imported = await passkeyCreate(options, rp.origin, 'localhost', true);
  const registration = await fetch(rp.origin + '/finish', { method: 'POST', body: JSON.stringify(imported.result) });
  assert.equal((await registration.json()).ok, true);
  const id = imported.result.id, name = 'Imported nonresident passkey';
  const item = { type: 1, name, login: { username: 'import-fixture', uris: [{ uri: rp.origin }],
    fido2Credentials: [{ ...imported.passkey, credentialId: 'b64.' + id, discoverable: 'false', counter: '7' }] } };
  const settings = await context.newPage();
  const worker = context.serviceWorkers()[0];
  await settings.goto(await worker.evaluate(extensionPopupUrl));
  await settings.locator('.nav-settings').click();
  await settings.getByRole('button', { name: 'Vault options', exact: true }).click();
  await settings.locator('#import-vault').click();
  const account = settings.getByLabel('Import into personal vault', { exact: true });
  if (await account.count() && !await account.inputValue()) {
    await account.selectOption(await account.locator('option[value]:not([value=""])').first().getAttribute('value'));
  }
  await settings.getByLabel('Import file', { exact: true }).setInputFiles({ name: 'passkey.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ encrypted: false, folders: [], items: [item] })) });
  await settings.getByRole('button', { name: 'Review import', exact: true }).click();
  await settings.getByRole('button', { name: 'Import vault', exact: true }).click();
  await settings.getByText('Imported 1 item(s) and 0 folder(s).', { exact: true }).waitFor();
  try {
    // Import confirms the server write before the background sync publishes the new credential.
    await settings.waitForFunction(async credentialId => Object.entries(await chrome.storage.session.get(null))
      .some(([slot, value]) => slot.endsWith(':summary8') && JSON.parse(value).some(item =>
        item.passkeys?.some(key => key.credentialId === credentialId && key.discoverable === 'false'))), 'b64.' + id);
    await site.bringToFront();
    for (const counter of [8, 9]) {
      const opened = context.waitForEvent('page');
      await start('get', 'discouraged', false, id);
      const picker = await opened;
      await picker.getByRole('button', { name: 'Use', exact: true }).click();
      const verified = await result();
      assert.equal(verified.ok, true, JSON.stringify(verified));
      assert.deepEqual([verified.id, verified.counter], [id, counter]);
    }
    const devtools = await context.newCDPSession(site);
    await devtools.send('WebAuthn.enable');
    await devtools.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal',
      hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    await site.bringToFront();
    const offered = context.waitForEvent('page');
    await start('create', 'required');
    const picker = await offered;
    await picker.getByRole('button', { name: 'Use device or security key', exact: true }).click();
    const native = await result();
    assert.equal(native.ok, true, JSON.stringify(native));
    await settings.reload();
    await settings.locator('.nav-settings').click();
    await settings.locator('#autofill-settings').click();
    const enabled = settings.locator('#setting-enablePasskeys');
    await enabled.uncheck();
    try {
      await site.bringToFront();
      await start('get', 'required', false, native.id);
      const assertion = await result();
      assert.equal(assertion.ok, true, JSON.stringify(assertion));
      assert.equal(assertion.id, native.id);
    } finally { await enabled.check(); await devtools.detach(); }
  } finally { await settings.close(); }
}

export async function checkPasskeyEditor(context, origin, username) {
  const popup = await context.newPage();
  const password = crypto.randomUUID(), notes = 'Preserve these notes when removing the passkey';
  const openEditor = async () => {
    await popup.locator('#search').fill(username);
    const row = popup.locator('.login-card').filter({ has: popup.getByText(username, { exact: true }) });
    await row.first().getByTitle('Edit', { exact: true }).click();
  };
  const save = async () => {
    await popup.getByRole('button', { name: 'Save', exact: true }).click();
    await popup.locator('#search').waitFor();
  };
  try {
    await popup.goto(await context.serviceWorkers()[0].evaluate(extensionPopupUrl));
    await openEditor();
    const name = await popup.locator('#save-name').inputValue();
    assert.equal(await popup.getByLabel('Passkey website', { exact: true }).inputValue(), new URL(origin).hostname);
    assert.equal(await popup.getByLabel('Passkey username', { exact: true }).inputValue(), username);
    assert.ok(await popup.getByLabel('Passkey created', { exact: true }).inputValue());
    await popup.locator('#save-password').fill(password);
    await popup.locator('#save-notes').fill(notes);
    await save();

    await openEditor();
    await popup.getByLabel('Remove the saved passkey when updating').check();
    await save();
    const [synced] = await Promise.all([
      popup.waitForResponse(r => r.request().method() === 'GET' && new URL(r.url()).pathname.endsWith('/api/sync') && r.ok()),
      popup.locator('#sync').click(),
    ]);
    await synced.finished();
    await popup.waitForFunction(() => document.querySelector('#sync')?.disabled === false);
    await popup.reload();
    await openEditor();
    assert.equal(await popup.getByLabel('Remove the saved passkey when updating').count(), 0);
    assert.equal(await popup.getByLabel('Passkey website', { exact: true }).count(), 0);
    assert.equal(await popup.getByLabel('Passkey username', { exact: true }).count(), 0);
    assert.equal(await popup.getByLabel('Passkey created', { exact: true }).count(), 0);
    assert.equal(await popup.locator('#save-name').inputValue(), name);
    assert.equal(await popup.locator('#save-url').inputValue(), new URL(origin).href,
      'a login created on the root page retains its "/" path');
    assert.equal(await popup.locator('#save-username').inputValue(), username);
    assert.equal(await popup.locator('#save-password').inputValue(), password);
    assert.equal(await popup.locator('#save-notes').inputValue(), notes);
    return { name, password, notes };
  } finally { await popup.close(); }
}

export async function checkWebsitePasskey(context, masterPassword) {
  const rp = await relyingParty(), site = await context.newPage();
  const start = async (kind, uv, conditional = false, allowId) => {
    await site.evaluate(async ({ kind, uv, conditional, allowId }) => {
      const options = await (await fetch('/options?kind=' + kind + '&uv=' + uv)).json();
      if (allowId) options.allowCredentials = [{ id: allowId, type: 'public-key' }];
      const parse = kind === 'create' ? 'parseCreationOptionsFromJSON' : 'parseRequestOptionsFromJSON';
      window.fixtureAbort = new AbortController();
      window.fixtureResult = navigator.credentials[kind]({ publicKey: PublicKeyCredential[parse](options), signal: fixtureAbort.signal,
        ...(conditional && { mediation: 'conditional' }) }).then(async credential =>
        (await fetch('/finish', { method: 'POST', body: JSON.stringify(credential) })).json()).catch(error => ({ error: error.name }));
    }, { kind, uv, conditional, allowId });
  };
  const result = () => site.evaluate(() => window.fixtureResult);
  const approve = async (picker, label, password) => {
    await picker.getByRole('button', { name: label, exact: true }).click();
    if (password) {
      await picker.locator('input[type=password]').fill(masterPassword);
      await picker.getByRole('button', { name: 'Continue', exact: true }).click();
    }
    const checked = await result();
    assert.equal(checked.ok, true, JSON.stringify(checked));
    return checked.id;
  };
  try {
    await site.goto(rp.origin);
    const opened = context.waitForEvent('page');
    await start('create', 'required');
    const id = await approve(await opened, 'Save as new login', true);
    const explicit = context.waitForEvent('page');
    await start('get', 'required');
    assert.equal(await approve(await explicit, 'Use', true), id);

    const account = site.getByLabel('Account'), menu = site.locator('[data-bwlite-menu]');
    const openedWindows = [];
    const recordWindow = page => openedWindows.push(page);
    context.on('page', recordWindow);
    try {
      // The RP can start conditional mediation after a plain username field already has focus.
      await account.evaluate(el => el.autocomplete = 'username');
      await account.click();
      await start('get', 'discouraged', true, id);
      await site.locator('[data-bwlite-menu]:popover-open').waitFor();
      await menu.evaluate(el => el.click());
      await account.dispatchEvent('keydown', { key: 'ArrowDown' });
      await account.dispatchEvent('keydown', { key: 'Enter' });
      const settled = await site.evaluate(() => Promise.race([window.fixtureResult.then(() => true),
        new Promise(resolve => setTimeout(() => resolve(false), 100))]));
      assert.equal(settled, false, 'page-generated events cannot choose a passkey');
      await menu.click({ position: { x: 20, y: 14 } });
      const direct = await result();
      assert.equal(direct.ok, true, JSON.stringify(direct));
      assert.equal(direct.id, id);
      assert.equal(openedWindows.length, 0, 'selecting the inline passkey completes the assertion on the website');
    } finally { context.removeListener('page', recordWindow); }

    // A site requesting verification still requires the master password, without a second credential choice.
    await account.evaluate(el => el.autocomplete = 'username webauthn');
    await start('get', 'required', true, id);
    await account.click();
    await site.locator('[data-bwlite-menu]:popover-open').waitFor();
    const verifying = context.waitForEvent('page');
    await account.press('ArrowDown');
    await account.press('Enter');
    const verification = await verifying;
    await verification.locator('input[type=password]').fill(masterPassword);
    assert.equal(await verification.getByRole('button', { name: 'Use', exact: true }).count(), 0);
    await verification.getByRole('button', { name: 'Continue', exact: true }).click();
    const verified = await result();
    assert.equal(verified.ok, true, JSON.stringify(verified));
    assert.equal(verified.id, id);
    // Abort an existing picker, then start another request immediately on the same tab.
    const pending = context.waitForEvent('page');
    await start('get', 'required');
    const abandoned = await pending;
    await abandoned.getByRole('button', { name: 'Use', exact: true }).waitFor();
    const closed = abandoned.waitForEvent('close');
    await site.evaluate(() => fixtureAbort.abort());
    assert.equal((await result()).error, 'AbortError');
    await closed;
    const replace = context.waitForEvent('page');
    await start('create', 'discouraged');
    const replacePicker = await replace;
    await replacePicker.getByRole('button', { name: 'Replace passkey', exact: true }).click();
    const replacement = await approve(replacePicker, 'Replace passkey', false);
    assert.notEqual(replacement, id);
    const again = context.waitForEvent('page');
    await start('get', 'discouraged');
    assert.equal(await approve(await again, 'Use', false), replacement);
    await checkPasskeyEditor(context, rp.origin, 'passkey-fixture');
    await checkImportedAndNative(context, rp, site, start, result);
    console.log('Local WebAuthn RP verified Chromium registration, assertion signatures, conditional selection, cancel, replacement, imported counters and native fallback');
  } finally { await site.close(); rp.close(); }
}
