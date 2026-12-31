// Content script: carries page.js's passkey requests to background.js and the answers back into the page.
// This is only a transport boundary. background.js owns the authoritative
// WebAuthn validation; bridge.js copies a fixed passkey allowlist and never
// forwards arbitrary page message fields.
const idOf = (id) => typeof id === 'string' && id.length > 0 && id.length < 200;
const createFields = ['challenge', 'timeout', 'rp', 'user', 'pubKeyCredParams', 'excludeCredentials', 'extensions',
  'authenticatorSelection', 'attestation'];
const getFields = ['challenge', 'timeout', 'rpId', 'allowCredentials', 'extensions', 'userVerification'];
const options = (kind, source) => {
  if (!source || typeof source !== 'object' || !['create', 'get'].includes(kind)) return null;
  const fields = kind === 'create' ? createFields : getFields;
  const out = {};
  for (const key of fields) if (Object.prototype.hasOwnProperty.call(source, key)) out[key] = source[key];
  // This cheap check lets malformed requests fall back immediately. The
  // background validator checks all nested descriptors and protocol rules.
  return typeof out.challenge === 'string' && out.challenge.length > 0 && out.challenge.length <= 16384 ? out : null;
};
const response = (m, id) => {
  if (!m || m.bwliteRes !== id) return null;
  const out = { bwliteRes: id };
  if (m.fallback === true) out.fallback = true;
  if (m.error && typeof m.error.name === 'string' && typeof m.error.message === 'string')
    out.error = { name: m.error.name, message: m.error.message };
  if (m.result && typeof m.result === 'object') {
    const r = m.result, rr = r.response;
    if (typeof r.id === 'string' && typeof r.rawId === 'string' && r.type === 'public-key' && rr && typeof rr === 'object') {
      const names = rr.attestationObject
        ? ['clientDataJSON', 'attestationObject', 'authenticatorData', 'publicKey', 'publicKeyAlgorithm', 'transports']
        : ['clientDataJSON', 'authenticatorData', 'signature', 'userHandle'];
      const clean = Object.fromEntries(names.filter((k) => rr[k] !== undefined).map((k) => [k, rr[k]]));
      const extensions = r.clientExtensionResults?.credProps && typeof r.clientExtensionResults.credProps === 'object'
        ? { credProps: { rk: r.clientExtensionResults.credProps.rk === true } } : {};
      if (!rr.attestationObject && r.clientExtensionResults?.prf) extensions.prf = {};
      out.result = { id: r.id, rawId: r.rawId, type: r.type, authenticatorAttachment: r.authenticatorAttachment,
        clientExtensionResults: extensions, response: clean };
    }
  }
  return out;
};
const activePasskeys = new Set();
const contextId = crypto.randomUUID();
// about:blank and srcdoc have a null URL origin even when they inherit the parent's HTTPS origin.
const passkeyOrigin = globalThis.origin ?? location.origin;
const effectivePolicy = globalThis.document?.permissionsPolicy ?? globalThis.document?.featurePolicy;
const needsHeaderPolicy = !!globalThis.document && !effectivePolicy && window === window.top;
async function readHeaderPolicy() {
  // Firefox dispatches the nonblocking headers event and document_start in different
  // processes. Permit a short rendezvous on busy navigations before using the native client.
  for (const delay of [0, 20, 80, 200, 500]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    const policy = await chrome.runtime.sendMessage({ bwlitePolicyForNavigation: performance.timeOrigin });
    if (policy) return policy;
  }
  return null;
}
const initialHeaderPolicy = needsHeaderPolicy && !performance.getEntriesByType('navigation')[0]?.workerStart
  ? readHeaderPolicy().catch(() => null) : null;
let headerPolicy;
if (initialHeaderPolicy) initialHeaderPolicy.then(value => { headerPolicy = value; });
let conditionalPasskey;
function clearRequest(id) {
  activePasskeys.delete(id);
  if (conditionalPasskey?.id === id) {
    conditionalPasskey = null;
    globalThis.bwliteRefreshPasskeys?.();
  }
}
const send = (m, id) => {
  const r = response(m, id);
  if (r) { clearRequest(id); postMessage(r, passkeyOrigin); }
};

// Frames without an inspectable effective policy delegate to the native client.
// All context and activation data comes from the isolated world.
function frameContext(kind) {
  const policy = effectivePolicy;
  const inherited = location.protocol === 'about:';
  if (inherited && (kind !== 'get' || window === window.top || !passkeyOrigin.startsWith('https://'))) return null;
  if (policy && !policy.allowsFeature('publickey-credentials-' + kind)) return null;
  if (!policy && globalThis.document && !headerPolicy?.[kind]) return null;
  if (!globalThis.document || window === window.top) return {};
  if (!policy || globalThis.origin === 'null') return null;
  const ancestors = location.ancestorOrigins;
  if (!ancestors?.length) return null;
  const crossOrigin = Array.from(ancestors).some(origin => origin !== passkeyOrigin);
  if (crossOrigin && (kind === 'create' || inherited)) return null;
  return { crossOrigin, ...(crossOrigin && { topOrigin: ancestors[ancestors.length - 1] }) };
}

function dispatchPasskey(request, selection) {
  const { id, kind, options, frame } = request;
  const fallback = () => activePasskeys.has(id) && send({ bwliteRes: id, fallback: true }, id);
  try {
    chrome.runtime.sendMessage({ bwliteReq: id, kind, options, contextId, ...frame, ...(selection && { selection, ceremonyId: request.ceremonyId }) })
      .then(r => r && activePasskeys.has(id) && send(r, id), fallback);
  } catch { fallback(); }
}

// Only the isolated-world menu can supply a selection. Page messages contain request options only.
globalThis.bwliteHasPendingPasskey = () => !!conditionalPasskey && !conditionalPasskey.selected;
globalThis.bwlitePasskeyChoices = async () => {
  const request = conditionalPasskey;
  if (!request || request.selected) return [];
  const rows = await chrome.runtime.sendMessage({ bwliteDiscover: true, bwliteReq: request.id, contextId,
    ceremonyId: request.ceremonyId, options: request.options, ...request.frame }).catch(() => []);
  return request === conditionalPasskey && Array.isArray(rows) ? rows.map(row => ({ ...row, requestId: request.id })) : [];
};
globalThis.bwliteChoosePasskey = row => {
  const request = conditionalPasskey;
  if (!request || request.id !== row.requestId || request.selected) return;
  request.selected = true;
  dispatchPasskey(request, { account: row.account, cipher: row.cipher, credential: row.credential, userPresent: true });
};

function abortRequest(id) {
  if (!activePasskeys.has(id)) return;
  clearRequest(id);
  try { chrome.runtime.sendMessage({ bwliteAbort: id }).catch(() => {}); } catch {}
}
addEventListener('pagehide', () => { for (const id of activePasskeys) abortRequest(id); });
addEventListener('message', async (e) => {
  if (passkeyOrigin === 'null' || e.source !== window || !e.data) return;
  if (idOf(e.data.bwliteCheckAvailability)) {
    const id = e.data.bwliteCheckAvailability;
    const publish = enabled => postMessage({ bwliteAvailable: id, enabled: enabled === true }, passkeyOrigin);
    try { chrome.runtime.sendMessage({ bwlitePasskeysEnabled: true }).then(publish, () => publish(false)); }
    catch { publish(false); }
    return;
  }
  if (idOf(e.data.bwliteAbort)) return abortRequest(e.data.bwliteAbort);
  const { bwliteReq: id, kind } = e.data;
  if (!idOf(id) || activePasskeys.has(id)) return;
  activePasskeys.add(id);
  const o = options(kind, e.data.options);
  if (initialHeaderPolicy && !headerPolicy) await initialHeaderPolicy;
  if (!activePasskeys.has(id)) return;
  const frame = frameContext(kind);
  if (!o || !frame) return send({ bwliteRes: id, fallback: true }, id);
  const request = { id, kind, options: o, frame };
  if (kind === 'get' && e.data.conditional === true) {
    if (conditionalPasskey) {
      const previous = conditionalPasskey.id;
      abortRequest(previous);
      send({ bwliteRes: previous, fallback: true }, previous);
    }
    // Page-provided request IDs can repeat. Only this isolated world mints ceremony IDs.
    request.ceremonyId = crypto.randomUUID();
    conditionalPasskey = request;
    globalThis.bwliteRefreshPasskeys?.();
    chrome.runtime.sendMessage({ bwlitePasskeysEnabled: true }).catch(() => false).then(enabled => {
      if (!enabled && conditionalPasskey === request) send({ bwliteRes: id, fallback: true }, id);
    });
  } else dispatchPasskey(request);
});
chrome.runtime.onMessage.addListener((m, _sender, reply) => {
  if (m?.contextId !== contextId) return;
  if (m?.bwlitePasskeyActive) reply(activePasskeys.has(m.bwlitePasskeyActive));
  if (m?.bwliteInlineActive) reply(conditionalPasskey?.id === m.bwliteInlineActive && conditionalPasskey.selected === true &&
    !document.hidden && document.hasFocus());
  if (m?.bwliteRes && activePasskeys.has(m.bwliteRes)) send(m, m.bwliteRes);
});
