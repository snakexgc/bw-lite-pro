// Runs in the page itself (MAIN world) so it can wrap navigator.credentials. Passkey requests go to bw lite+ via
// bridge.js; the answer is a credential, an error, or "fallback" to hand the call to the browser's own passkey UI.
(() => {
  const c = navigator.credentials;
  if (!c || !window.PublicKeyCredential || globalThis.origin === 'null') return;
  const inherited = globalThis.location?.protocol === 'about:';
  if (inherited && window === window.top) return;
  const native = { create: c.create.bind(c), get: c.get.bind(c) };
  const bytes = (b) => (ArrayBuffer.isView(b) ? new Uint8Array(b.buffer, b.byteOffset, b.byteLength) : new Uint8Array(b));
  const b64u = (b) => btoa(String.fromCharCode(...bytes(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const buf = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0)).buffer;
  // Options can be built in a same-origin frame with a different ArrayBuffer constructor.
  const bufferLength = Object.getOwnPropertyDescriptor(ArrayBuffer.prototype, 'byteLength').get;
  function isBufferSource(v) {
    if (ArrayBuffer.isView(v) || v instanceof ArrayBuffer) return true;
    if (!v || typeof v !== 'object' || typeof v.byteLength !== 'number') return false;
    try { bufferLength.call(v); return true; } catch { return false; }
  }
  const toJSON = (v) => (isBufferSource(v) ? b64u(v)
    : Array.isArray(v) ? v.map(toJSON)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toJSON(x)])) : v);
  // writable: @github/webauthn-json assigns its own credential.toJSON, which throws on a read-only property
  const props = (o) => Object.fromEntries(Object.entries(o).map(([k, value]) => [k, { value, enumerable: true, writable: true, configurable: true }]));

  // Objects with the real prototypes, so `instanceof PublicKeyCredential` holds; own values shadow the native getters.
  function credential(j) {
    const r = j.response;
    const response = r.attestationObject
      ? Object.create(AuthenticatorAttestationResponse.prototype, props({
        clientDataJSON: buf(r.clientDataJSON), attestationObject: buf(r.attestationObject), getTransports: () => r.transports,
        getAuthenticatorData: () => buf(r.authenticatorData), getPublicKey: () => buf(r.publicKey), getPublicKeyAlgorithm: () => r.publicKeyAlgorithm,
      }))
      : Object.create(AuthenticatorAssertionResponse.prototype, props({
        clientDataJSON: buf(r.clientDataJSON), authenticatorData: buf(r.authenticatorData), signature: buf(r.signature),
        userHandle: r.userHandle ? buf(r.userHandle) : null,
      }));
    return Object.create(PublicKeyCredential.prototype, props({
      id: j.id, rawId: buf(j.rawId), type: j.type, authenticatorAttachment: j.authenticatorAttachment, response,
      getClientExtensionResults: () => j.clientExtensionResults, toJSON: () => j,
    }));
  }

  const ask = (kind, publicKey, signal, conditional) => new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const id = crypto.randomUUID();
    const clean = () => {
      removeEventListener('message', on);
      signal?.removeEventListener('abort', abort);
      clearTimeout(t);
    };
    const done = r => { clean(); resolve(r); };
    const abort = () => {
      clean();
      postMessage({ bwliteAbort: id }, '*');
      reject(signal.reason);
    };
    const on = (e) => e.source === window && e.data?.bwliteRes === id && done(e.data);
    // background.js gives the window the same clamped deadline; the 5 s slack lets the window's answer arrive first
    const t = !conditional && setTimeout(() => {
      postMessage({ bwliteAbort: id }, '*');
      done({ error: { name: 'NotAllowedError', message: 'Timed out' } });
    },
      Math.min(Math.max(Number(publicKey.timeout) || 300e3, 60e3), 600e3) + 5e3);
    addEventListener('message', on);
    signal?.addEventListener('abort', abort, { once: true });
    postMessage({ bwliteReq: id, kind, options: toJSON(publicKey), conditional }, '*');
  });

  // Conditional discovery must not open a window until a person chooses a suggestion.
  // Both providers can offer suggestions. An unavailable provider leaves the other running.
  async function conditionalGet(o) {
    const controller = new AbortController();
    const abort = () => controller.abort(o.signal.reason);
    if (o.signal?.aborted) throw o.signal.reason;
    o.signal?.addEventListener('abort', abort, { once: true });
    try {
      const browser = native.get({ ...o, signal: controller.signal }).then(value => {
        if (value) return value;
        throw new DOMException('No credential', 'NotAllowedError');
      });
      const provider = ask('get', o.publicKey, controller.signal, true).then(r => {
        if (r.result) return credential(r.result);
        if (r.error) controller.abort(new DOMException(r.error.message, r.error.name));
        throw controller.signal.reason || new DOMException('No credential', 'NotAllowedError');
      });
      try { return await Promise.any([browser, provider]); }
      catch (e) { throw controller.signal.reason || e.errors[0]; }
    } finally {
      controller.abort();
      o.signal?.removeEventListener('abort', abort);
    }
  }
  const wrap = (kind) => async function (o) {
    if (!o?.publicKey || (o.mediation === 'conditional' && kind === 'create') ||
        o.mediation === 'silent' || o.mediation === 'immediate' || (kind === 'get' && o.uiMode === 'immediate')) return native[kind](o);
    // Blank frames have no field menu. A conditional provider there could never be selected.
    if (o.mediation === 'conditional') return inherited ? native.get(o) : conditionalGet(o);
    const r = await ask(kind, o.publicKey, o.signal, false);
    if (r.fallback) return native[kind](o);
    if (r.error) throw new DOMException(r.error.message, r.error.name);
    return credential(r.result);
  };
  if (!inherited) c.create = wrap('create');
  // Some callers invoke CredentialsContainer.prototype.get.call(navigator.credentials, ...).
  // Only handle this document's container. Preserve the original receiver check for other calls.
  const proto = window.CredentialsContainer?.prototype;
  const originalGet = c.get, get = wrap('get');
  if (proto && proto.get === originalGet && !Object.hasOwn(c, 'get')) {
    proto.get = function (options) {
      return this === c ? get(options) : originalGet.call(this, options);
    };
  }
  if (c.get === originalGet) c.get = get;
  const enabled = () => new Promise(resolve => {
    const id = crypto.randomUUID();
    const finish = value => { clearTimeout(timer); removeEventListener('message', receive); resolve(value); };
    const receive = e => { if (e.source === window && e.data?.bwliteAvailable === id) finish(e.data.enabled === true); };
    const timer = setTimeout(() => finish(false), 1500);
    addEventListener('message', receive);
    postMessage({ bwliteCheckAvailability: id }, '*');
  });
  const platform = PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable?.bind(PublicKeyCredential);
  PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable = async () => !!await platform?.() || await enabled();
  const conditional = PublicKeyCredential.isConditionalMediationAvailable?.bind(PublicKeyCredential);
  PublicKeyCredential.isConditionalMediationAvailable = async () => !!await conditional?.() || await enabled();
  const caps = PublicKeyCredential.getClientCapabilities?.bind(PublicKeyCredential);
  if (caps) PublicKeyCredential.getClientCapabilities = async () => {
    const native = await caps();
    return await enabled() ? { ...native, conditionalGet: true, userVerifyingPlatformAuthenticator: true } : native;
  };
})();
