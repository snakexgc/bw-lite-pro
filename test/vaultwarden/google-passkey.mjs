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
      ? route.fulfill({ contentType: 'text/html', body: '<title>Local passkey fixture</title>' }) : route.abort());
    await site.goto(origin + '/passkey-fixture');
    await cdp.send('WebAuthn.enable', { enableUI: false });
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2',
      transport: 'usb', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    const usbCount = async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials[0].signCount;

    const create = { rp: { id: rpId, name: 'Google passkey fixture' },
      user: { id: 'c3ludGhldGlj', name: 'fixture', displayName: 'Synthetic account' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' } };
    const start = async (kind, options) => {
      const challenge = randomBytes(32).toString('base64url');
      await site.evaluate(({ kind, options }) => {
        const parse = kind === 'create' ? 'parseCreationOptionsFromJSON' : 'parseRequestOptionsFromJSON';
        window.fixtureCredential = navigator.credentials[kind]({ publicKey: PublicKeyCredential[parse](options) })
          .then(credential => credential.toJSON());
      }, { kind, options: { ...options, challenge } });
      return challenge;
    };
    const sha = bytes => createHash('sha256').update(bytes).digest();
    const checked = async (kind, challenge, registration) => {
      const result = await site.evaluate(() => window.fixtureCredential);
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

    // A missing vault credential can still be on the device. An explicitly USB-only list skips the vault entirely.
    await checked('get', await start('get', { ...get, allowCredentials: [{ id: usb.id, type: 'public-key' }] }), usb);
    assert.equal(await usbCount(), baseline + 1);
    const beforeHardware = opened.length;
    await checked('get', await start('get', { ...get, allowCredentials: [usbDescriptor] }), usb);
    assert.equal(await usbCount(), baseline + 2);
    assert.equal(opened.length, beforeHardware, 'hardware-only requests go directly to the browser');
    console.log('Simulated accounts.google.com verified a vault passkey with AppID/empty PRF, then native fallback for missing and USB-only credentials');
  } finally { context.removeListener('page', recordPopup); await site.close(); }
}
