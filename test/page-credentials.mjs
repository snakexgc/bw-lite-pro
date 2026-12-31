import vm from 'node:vm';
import { readSource } from './environment.mjs';
import assert from 'node:assert/strict';

// page.js: the credential it hands the page takes the toJSON that @github/webauthn-json assigns (in strict mode).
{
  const listeners = [];
  const nativeRequests = [];
  const requests = [];
  class CredentialsContainer {
    async create() { return null; }
    async get(options) { nativeRequests.push(options); return null; }
  }
  const ctx = {
    btoa, atob, crypto, setTimeout, clearTimeout, DOMException,
    PublicKeyCredential: class { static async getClientCapabilities() { return { conditionalGet: true }; } },
    AuthenticatorAssertionResponse: class {}, AuthenticatorAttestationResponse: class {},
    CredentialsContainer, navigator: { credentials: new CredentialsContainer() },
    addEventListener: (_, f) => listeners.push(f), removeEventListener: () => {},
    postMessage: m => {
      if (m.bwliteReq) requests.push(m);
      const data = m.bwliteCheckAvailability ? { bwliteAvailable: m.bwliteCheckAvailability, enabled: true } : {
        bwliteRes: m.bwliteReq, result: { id: 'aWQ', rawId: 'aWQ', type: 'public-key', clientExtensionResults: {},
          response: { clientDataJSON: 'e30', authenticatorData: 'AA', signature: 'AA', userHandle: null } },
      };
      queueMicrotask(() => listeners.forEach(f => f({ source: vm.runInContext('window', ctx), data })));
    },
  };
  ctx.window = ctx;
  vm.runInNewContext(await readSource('passkeys/page.js'), ctx);
  const cred = await ctx.navigator.credentials.get({ publicKey: { challenge: new Uint8Array([1]) } });
  assert.doesNotThrow(() => { 'use strict'; cred.toJSON = () => 'mine'; }, 'credential.toJSON is assignable');
  assert.equal(cred.toJSON(), 'mine');
  // The test's ArrayBuffer belongs to a different realm, as with a same-origin iframe.
  const publicKey = { challenge: new Uint8Array([1, 2, 3]).buffer,
    allowCredentials: [{ type: 'public-key', id: new Uint8Array([4, 5, 6]).buffer }] };
  await ctx.navigator.credentials.get({ publicKey });
  assert.equal(requests.at(-1).options.challenge, 'AQID');
  assert.equal(requests.at(-1).options.allowCredentials[0].id, 'BAUG');
  const viaPrototype = await CredentialsContainer.prototype.get.call(ctx.navigator.credentials, { publicKey });
  assert.equal(viaPrototype?.id, 'aWQ', 'a direct call through the prototype reaches the same picker');
  assert.equal(requests.length, 3);
  const immediate = { uiMode: 'immediate', password: true, publicKey: { challenge: new Uint8Array([2]) } };
  assert.equal(await ctx.navigator.credentials.get(immediate), null, 'immediate UI can finish without opening an extension picker');
  assert.deepEqual(nativeRequests, [immediate], 'the browser receives its combined password and passkey request intact');
  assert.equal(await ctx.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(), true, 'sites see a platform authenticator');
  assert.equal(JSON.stringify(await ctx.PublicKeyCredential.getClientCapabilities()), '{"conditionalGet":true,"userVerifyingPlatformAuthenticator":true}',
    'client capabilities keep the native fields and add the platform authenticator');

  const frame = {
    window: { top: {}, PublicKeyCredential: class {} }, origin: 'https://example.com', location: { protocol: 'about:' },
    navigator: { credentials: { create() {}, get: async options => { nativeRequests.push(options); return null; } } },
  };
  frame.PublicKeyCredential = frame.window.PublicKeyCredential;
  vm.runInNewContext(await readSource('passkeys/page.js'), frame);
  const autofill = { publicKey, mediation: 'conditional' };
  assert.equal(await frame.navigator.credentials.get(autofill), null);
  assert.equal(nativeRequests.at(-1), autofill, 'blank frames have no extension field menu for conditional selection');
  console.log('page credential checks ok');
}

const menuSource = await readSource('autofill/content/field-menu.js');
const inpageSource = (await readSource('autofill/content/inpage.js')) + menuSource;

assert.doesNotMatch(inpageSource, /bwliteBar|bwliteSaveOpen|bwlite-save/, 'save reviews stay inside the extension');

assert.equal(menuSource.includes('attachShadow({ mode: \'closed\' })'), true, 'the login menu keeps account names inside its closed shadow root');
