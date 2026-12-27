import assert from 'node:assert/strict';
import { identityFixture, kdfFixture } from './auth-fixtures.mjs';
import { popupUrl as extensionPopupUrl } from '../platform/extension.js';
import { createHash, generateKeyPairSync, verify } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { encrypt, makeMasterKey, stretch } from '../platform/bitwarden.js';
import './environment.mjs';

const extension = process.argv[2] || fileURLToPath(new URL('../', import.meta.url));
const server = 'https://verification.example.test/vault';
const email = 'verification@example.test', password = 'fixture master password';
const pbkdf2 = { kdf: 0, kdfIterations: 5000 };
const argon2 = { kdf: 1, kdfIterations: 2, kdfMemory: 16, kdfParallelism: 1 };
const challenge = 'Y2hhbGxlbmdl';
const webauthn = { challenge, rpId: 'verification.example.test', allowCredentials: [{ type: 'public-key', id: 'aWQ' }] };
const credential = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const duo = { AuthUrl: 'https://api-synthetic.duosecurity.com/oauth/v1/authorize?state=testing' };

function waitForConnector(context, url, scenario) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(), 15000);
    function finish(page) {
      clearTimeout(timer);
      context.off('page', check);
      context.off('framenavigated', check);
      if (page) resolve(page);
      else reject(new Error(`Verification connector did not open for ${scenario}: ${url}`));
    }
    function check() {
      const page = context.pages().find(page => page.url().startsWith(url + '?'));
      if (page) finish(page);
    }
    context.on('page', check);
    context.on('framenavigated', check);
    check();
  });
}

const context = await chromium.launchPersistentContext('', { channel: 'chromium', headless: true, locale: 'en-US',
  env: { ...process.env, LANGUAGE: 'en_US' },
  args: ['--lang=en-US', '--disable-extensions-except=' + extension, '--load-extension=' + extension] });
try {
  context.setDefaultTimeout(15000);
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const popup = await worker.evaluate(extensionPopupUrl);
  let provider, grants, prelogins, enforcePolicy, kdf, wrapped;
  await context.route(server + '/api/config', route => route.fulfill({ json: {
    featureStates: { 'pm-27060-password-prelogin-from-sdk': provider === '3' },
  } }));
  await context.route(server + '/identity/accounts/prelogin/password', route => {
    prelogins++;
    return route.fulfill({ json: { kdfSettings: kdfFixture(kdf) } });
  });
  await context.route(server + '/identity/connect/token', route => {
    const body = new URLSearchParams(route.request().postData());
    grants.push(body);
    if (!body.has('twoFactorProvider')) return route.fulfill({ status: 400, json: {
      TwoFactorProviders2: { [provider]: provider === '7' ? webauthn : provider === '3' ? {} : duo },
      ...(enforcePolicy && { MasterPasswordPolicy: { EnforceOnLogin: true, MinComplexity: 2 } }) } });
    return route.fulfill({ json: { ...identityFixture(email, wrapped, kdf), TwoFactorToken: 'trusted' } });
  });
  const ownerPolicyOrg = { id: 'policy-org', type: 0, status: 2, enabled: true, usePolicies: true };
  await context.route(server + '/api/sync', route => route.fulfill({ json: {
    profile: { id: 'fixture-account', securityStamp: 'initial', organizations: [ownerPolicyOrg] }, ciphers: [],
    policiesNew: provider === '3' ? [{ type: 1, enabled: true, organizationId: 'policy-org', data: { enforceOnLogin: true, minLength: 45 } }] : [],
  } }));
  await context.route('**/*-connector.html*', route => route.fulfill({ contentType: 'text/html', body: '<title>Verification fixture</title>' }));
  for (const scenario of ['3', '6', '2', '7', 'weak-password-duo']) {
    enforcePolicy = scenario === 'weak-password-duo';
    provider = enforcePolicy ? '2' : scenario;
    // Exercise the lazy Argon2 script load from the built popup as well as PBKDF2.
    kdf = provider === '3' ? argon2 : pbkdf2;
    wrapped = await encrypt(new Uint8Array(64).fill(71), await stretch(await makeMasterKey(password, email, kdf)));
    const handedOff = provider === '7' || enforcePolicy;
    grants = [];
    prelogins = 0;
    await worker.evaluate(async () => { await chrome.storage.local.clear(); await chrome.storage.session.clear(); });
    const page = await context.newPage();
    await page.goto(popup);
    await page.locator('#login-form').waitFor({ timeout: 5000 }).catch(async error => {
      throw new Error('Login form unavailable for provider ' + provider + ': ' + await page.locator('main').textContent(), { cause: error });
    });
    await page.getByLabel('Server', { exact: true }).fill(server);
    await page.getByLabel('Email', { exact: true }).fill(email);
    if (provider === '3') {
      const lookup = page.waitForRequest(server + '/identity/accounts/prelogin/password');
      await page.getByLabel('Email', { exact: true }).press('Enter');
      const request = await lookup;
      assert.equal(request.headers()['content-type'], 'application/json');
      assert.equal(request.headers()['bitwarden-package-type'], undefined);
      assert.equal(grants.length, 0, 'prefetch does not submit credentials');
    }
    await page.getByLabel('Master password', { exact: true }).fill(enforcePolicy ? 'verification' : password);
    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    if (provider === '3') {
      await page.getByLabel('YubiKey OTP').fill('samplemodhexotp');
      await page.locator('#remember-two-factor').check();
      await page.getByRole('button', { name: 'Log in', exact: true }).click();
    } else {
      // Exercise the toolbar-to-tab path in a real extension renderer, including its private port.
      if (handedOff) await page.evaluate(() => { chrome.extension.getViews = () => [window]; });
      if (provider !== '7') await page.locator('#remember-two-factor').check();
      await page.getByRole('button', { name: provider === '7' ? 'Use security key' : provider === '2' ? 'Verify with Duo' : 'Verify with organization Duo' }).click();
      // Chromium can report the new page after its connector navigation has committed.
      const path = provider === '7' ? '/webauthn-fallback-connector.html' : '/duo-redirect-connector.html';
      const connector = await waitForConnector(context, server + path, scenario);
      const connectorUrl = connector.url();
      await connector.waitForURL(connectorUrl, { waitUntil: 'domcontentloaded' });
      if (provider === '7') {
        const site = new URL(connectorUrl);
        assert.equal(site.searchParams.get('locale'), 'en');
        assert.deepEqual(JSON.parse(Buffer.from(site.searchParams.get('data'), 'base64').toString()), webauthn);
        assert.equal(decodeURIComponent(site.searchParams.get('parent')), popup);
        const cdp = await context.newCDPSession(connector);
        await cdp.send('WebAuthn.enable');
        const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: {
          protocol: 'ctap2', transport: 'usb', hasResidentKey: false, hasUserVerification: false,
          automaticPresenceSimulation: true } });
        await cdp.send('WebAuthn.addCredential', { authenticatorId, credential: {
          credentialId: 'aWQ=', isResidentCredential: false, rpId: webauthn.rpId, signCount: 0,
          privateKey: credential.privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64') } });
        const assertion = await connector.evaluate(async options => {
          const bytes = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
          const encode = buffer => btoa(String.fromCharCode(...new Uint8Array(buffer)))
            .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
          const result = await navigator.credentials.get({ publicKey: { ...options, challenge: bytes(options.challenge),
            allowCredentials: options.allowCredentials.map(item => ({ ...item, id: bytes(item.id) })) } });
          const { authenticatorData, clientDataJSON, signature } = result.response;
          return { id: result.id, type: result.type, rawId: encode(result.rawId), extensions: result.getClientExtensionResults(),
            response: { authenticatorData: encode(authenticatorData), clientDataJson: encode(clientDataJSON), signature: encode(signature) } };
        }, webauthn);
        const signed = Buffer.concat([Buffer.from(assertion.response.authenticatorData, 'base64url'),
          createHash('sha256').update(Buffer.from(assertion.response.clientDataJson, 'base64url')).digest()]);
        assert.ok(verify('sha256', signed, credential.publicKey, Buffer.from(assertion.response.signature, 'base64url')));
        // Another tab displaying the same connector must never complete this login.
        const unrelated = await context.newPage();
        await unrelated.goto(connectorUrl);
        const sendAssertion = p => p.evaluate(assertion => window.postMessage({
          command: 'webAuthnResult', data: JSON.stringify(assertion), remember: true }, location.origin), assertion);
        await sendAssertion(unrelated);
        await unrelated.close();
        assert.equal(grants.length, 1);
        await sendAssertion(connector);
      } else {
        assert.equal(new URL(connectorUrl).searchParams.get('duoFramelessUrl'), duo.AuthUrl);
        await connector.goto(server + '/duo-redirect-connector.html?client=browser&code=verified&state=testing');
        await connector.evaluate(() => window.postMessage({ command: 'duoResult', code: 'verified', state: 'testing' }, location.origin));
      }
    }
    const owner = handedOff ? context.pages().find(p => p !== page && p.url() === popup) : page;
    if (enforcePolicy) {
      await owner.getByRole('link', { name: 'Open web vault', exact: true }).waitFor({ timeout: 5000 });
      assert.equal(await owner.locator('#search').count(), 0);
      assert.equal(await worker.evaluate(async () => (await chrome.storage.local.get('accounts')).accounts?.length ?? 0), 0);
    } else {
      await owner.locator('#search').waitFor();
      assert.equal(await worker.evaluate(async () => (await chrome.storage.local.get('accounts')).accounts[0].rememberedTwoFactorToken), 'trusted');
    }
    assert.equal(prelogins, 1);
    assert.equal(grants.length, 2);
    assert.equal(grants[1].get('twoFactorProvider'), provider);
    assert.equal(grants[1].get('twoFactorRemember'), '1');
    if (provider === '3') assert.equal(grants[1].get('twoFactorToken'), 'samplemodhexotp');
    if (provider === '2' || provider === '6') assert.equal(grants[1].get('twoFactorToken'), 'verified|testing');
    if (provider === '7') assert.equal(JSON.parse(grants[1].get('twoFactorToken')).id, 'aWQ');
    if (provider === '3') {
      await worker.evaluate(async () => {
        const { accounts: [account] } = await chrome.storage.local.get('accounts');
        if (!account.masterPasswordPolicy?.enforceOnLogin) throw new Error('Synced organization policy missing');
        await chrome.storage.session.remove(account.id + ':key');
      });
      await owner.reload();
      await owner.locator('#unlock-form input[type=password]').fill(password);
      await owner.getByRole('button', { name: 'Unlock', exact: true }).click();
      await owner.getByRole('link', { name: /Open web vault/ }).waitFor();
      assert.equal(await owner.locator('#search').count(), 0);
      assert.equal(await worker.evaluate(async () => (await chrome.storage.session.getKeys()).some(k => k.endsWith(':key'))), false);
      assert.equal(grants.length, 2, 'a local password unlock does not send a new identity grant');
    }
    if (owner !== page) await owner.close();
    await page.close();
  }
  console.log('Chromium YubiKey OTP, Duo, organization Duo and WebAuthn connector login fixtures passed');
} finally { await context.close(); }
