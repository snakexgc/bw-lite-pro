import assert from 'node:assert/strict';
import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto';

// Only the local fixture serves this origin. An independent virtual USB key can satisfy the
// same assertion, which makes an unexpected fallback visible even without an OS dialog.
export async function checkGooglePasskeyOptions(context, masterPassword) {
  const origin = 'https://accounts.google.com', rpId = 'google.com';
  const site = await context.newPage();
  const cdp = await context.newCDPSession(site);
  const opened = [];
  const recordPopup = page => opened.push(page);
  context.on('page', recordPopup);
  try {
    await site.route('**/*', route => route.request().url() === origin + '/passkey-fixture'
      ? route.fulfill({ contentType: 'text/html', body: `<title>Local passkey fixture</title>
        <iframe name="blank" src="about:blank"></iframe>
        <iframe name="srcdoc" srcdoc="<!doctype html><title>Inherited origin</title>"></iframe>
        <iframe name="blocked" allow="publickey-credentials-get 'none'" srcdoc="<!doctype html>"></iframe>` }) : route.abort());
    await site.goto(origin + '/passkey-fixture');
    await cdp.send('WebAuthn.enable', { enableUI: false });
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2',
      transport: 'usb', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    const usbCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials[0].signCount;

    const create = { rp: { id: rpId, name: 'Google passkey fixture' },
      user: { id: 'c3ludGhldGlj', name: 'fixture', displayName: 'Synthetic account' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' } };
    const start = async (kind, options, { fromFrame = false, target = site } = {}) => {
      const challenge = randomBytes(32).toString('base64url');
      await target.evaluate(({ kind, options, fromFrame }) => {
        const parse = kind === 'create' ? 'parseCreationOptionsFromJSON' : 'parseRequestOptionsFromJSON';
        const source = fromFrame ? document.body.appendChild(document.createElement('iframe')).contentWindow : window;
        const publicKey = source.PublicKeyCredential[parse](options);
        if (fromFrame && publicKey.challenge instanceof ArrayBuffer) throw Error('Expected a cross-realm challenge');
        const pending = fromFrame ? CredentialsContainer.prototype.get.call(navigator.credentials, { publicKey })
          : navigator.credentials[kind]({ publicKey });
        window.fixtureCredential = pending.then(credential => credential.toJSON());
      }, { kind, options: { ...options, challenge }, fromFrame });
      return challenge;
    };
    const sha = bytes => createHash('sha256').update(bytes).digest();
    const checked = async (kind, challenge, registration, target = site) => {
      const result = await target.evaluate(() => window.fixtureCredential);
      const response = result.response, cd = Buffer.from(response.clientDataJSON, 'base64url');
      const data = JSON.parse(cd), auth = Buffer.from(response.authenticatorData, 'base64url');
      assert.deepEqual([data.type, data.origin, data.challenge, data.crossOrigin], ['webauthn.' + kind, origin, challenge, false]);
      assert.deepEqual(auth.subarray(0, 32), sha(rpId));
      assert.equal(auth[32] & 5, 5, 'user presence and verification are both required');
      if (registration) {
        assert.equal(result.id, registration.id);
        const key = createPublicKey({ key: Buffer.from(registration.response.publicKey, 'base64url'), format: 'der', type: 'spki' });
        assert.ok(verify('sha256', Buffer.concat([auth, sha(cd)]), key, Buffer.from(response.signature, 'base64url')));
      }
      return result;
    };
    const approve = async (picker, label) => {
      await picker.getByRole('button', { name: label, exact: true }).click();
      await picker.locator('input[type=password]').fill(masterPassword);
      await picker.getByRole('button', { name: 'Continue', exact: true }).click();
    };

    const usb = await checked('create', await start('create', { ...create,
      authenticatorSelection: { ...create.authenticatorSelection, authenticatorAttachment: 'cross-platform' } }));
    const baseline = await usbCount();
    const saving = context.waitForEvent('page');
    const registrationChallenge = await start('create', create);
    await approve(await saving, 'Save as new login');
    const vault = await checked('create', registrationChallenge);
    assert.notEqual(vault.id, usb.id);

    const usbDescriptor = { id: usb.id, type: 'public-key', transports: ['usb'] };
    const get = { rpId, userVerification: 'required', allowCredentials: [usbDescriptor,
      { id: vault.id, type: 'public-key', transports: ['internal', 'hybrid'] }] };
    const choosing = context.waitForEvent('page');
    const assertionChallenge = await start('get', { ...get,
      extensions: { appid: 'https://www.gstatic.com/securitykey/origins.json', prf: {} } });
    const picker = await Promise.race([choosing, site.evaluate(() => window.fixtureCredential).then(() => null)]);
    assert.equal(await usbCount(), baseline, 'native WebAuthn used the USB key before offering the matching vault passkey');
    assert.ok(picker, 'the site must wait for the vault account to be confirmed');
    await approve(picker, 'Use');
    const signed = await checked('get', assertionChallenge, vault);
    assert.deepEqual(signed.clientExtensionResults, {});
    assert.equal(await usbCount(), baseline, 'a matching vault credential completes the request before native WebAuthn');

    // Only the other credential needs a PRF. A same-origin frame built this request.
    const framed = context.waitForEvent('page');
    const framedChallenge = await start('get', { ...get, allowCredentials: [usbDescriptor,
      { id: vault.id, type: 'public-key', transports: ['hybrid'] }],
      extensions: { prf: { evalByCredential: { [usb.id]: { first: 'c2FsdA' } } } } }, { fromFrame: true });
    await approve(await framed, 'Use');
    await checked('get', framedChallenge, vault);
    assert.equal(await usbCount(), baseline, 'the other credential must not divert this request to native WebAuthn');

    // These frames call their own navigator.credentials.get, not the top document's wrapper.
    for (const name of ['blank', 'srcdoc']) {
      const frame = site.frame({ name });
      assert.equal(frame.url(), 'about:' + name);
      const choosing = context.waitForEvent('page');
      const challenge = await start('get', get, { target: frame });
      await approve(await choosing, 'Use');
      await checked('get', challenge, vault, frame);
      assert.equal(await usbCount(), baseline, `about:${name} uses the vault credential`);
    }

    const beforeBlocked = opened.length;
    const blocked = site.frame({ name: 'blocked' });
    const blockedError = await blocked.evaluate(async options => {
      const publicKey = PublicKeyCredential.parseRequestOptionsFromJSON(options);
      try { await navigator.credentials.get({ publicKey, signal: AbortSignal.timeout(3000) }); }
      catch (error) { return error.name; }
    }, { ...get, challenge: randomBytes(32).toString('base64url') });
    assert.equal(blockedError, 'NotAllowedError');
    assert.equal(opened.length, beforeBlocked, 'a policy-blocked iframe cannot open the extension');
    assert.equal(await usbCount(), baseline);

    const signing = context.waitForEvent('page');
    const prfChallenge = await start('get', { ...get, extensions: {
      prf: { eval: { first: randomBytes(32).toString('base64url') } },
    } });
    const signingPicker = await signing;
    await signingPicker.getByText(/can sign in but cannot provide a PRF result/).waitFor();
    await approve(signingPicker, 'Use');
    const signatureOnly = await checked('get', prfChallenge, vault);
    assert.deepEqual(signatureOnly.clientExtensionResults, { prf: {} }, 'no PRF secret is returned');
    assert.equal(await usbCount(), baseline, 'PRF evaluation must not silently select native WebAuthn');

    // Missing credentials require a choice. Only the user can hand a regular sign-in back to the browser.
    const missing = context.waitForEvent('page');
    const nativeChallenge = await start('get', { ...get, allowCredentials: [{ id: usb.id, type: 'public-key' }] });
    const emptyPicker = await missing;
    await emptyPicker.getByText(/No passkey matches this sign-in request from google\.com/).waitFor();
    assert.equal(await emptyPicker.getByRole('button', { name: 'Use', exact: true }).count(), 0);
    assert.equal(await usbCount(), baseline, 'a missing vault passkey does not silently invoke native WebAuthn');
    await emptyPicker.getByRole('button', { name: 'Use device or security key', exact: true }).click();
    await checked('get', nativeChallenge, usb);
    assert.equal(await usbCount(), baseline + 1);
    const beforeHardware = opened.length;
    await checked('get', await start('get', { ...get, allowCredentials: [usbDescriptor] }), usb);
    assert.equal(await usbCount(), baseline + 2);
    assert.equal(opened.length, beforeHardware, 'hardware-only requests go directly to the browser');
    console.log('Simulated accounts.google.com verified vault assertions, explicit device choice and USB-only delegation');
  } finally { context.removeListener('page', recordPopup); await site.close(); }
}
