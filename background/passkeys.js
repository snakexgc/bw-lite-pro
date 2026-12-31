import { http, https, session } from './platform.js';
import { withStateLock } from '../auth/account-state.js';
import { markUsed, readSelected, stateVersion, vault } from './vault.js';
import * as bw from '../platform/bitwarden.js';
import { relatedOrigins } from '../passkeys/related-origins.js';
import { popupUrl } from '../platform/extension.js';

// One conditional WebAuthn ceremony can refresh a menu several times before
// selection. Share only the RP check. Always reload the vault and recheck access.
const relatedChecks = new Map();

function checkRelatedOrigin(request, discovering) {
  const { ceremonyId, contextId, rpId, origin, challenge } = request;
  if (!ceremonyId || !contextId) return relatedOrigins(rpId, origin);
  const now = Date.now();
  for (const [key, saved] of relatedChecks) if (saved.expires <= now) relatedChecks.delete(key);
  const prior = relatedChecks.get(contextId);
  if (prior && prior.ceremonyId === ceremonyId && prior.challenge === challenge && prior.origin === origin &&
      prior.rpId === rpId && prior.version === request.version && prior.id === request.id &&
      prior.topOrigin === request.topOrigin && prior.tabId === request.tabId && prior.frameId === request.frameId &&
      prior.documentId === request.documentId) {
    if (!discovering) relatedChecks.delete(contextId);
    return prior.result;
  }
  const result = relatedOrigins(rpId, origin);
  if (discovering) {
    if (relatedChecks.size >= 32) relatedChecks.delete(relatedChecks.keys().next().value);
    relatedChecks.set(contextId, { ...request, result });
  }
  return result;
}

async function pendingPasskeys() {
  const slots = session.getKeys ? (await session.getKeys()).filter(k => k.startsWith('pk:')) : null;
  return Object.entries(await session.get(slots)).filter(([k]) => k.startsWith('pk:'));
}

async function clearPasskeys(matches) {
  for (const [key, request] of relatedChecks) if (matches(request)) relatedChecks.delete(key);
  return withStateLock(async () => {
    const keys = (await pendingPasskeys()).filter(([, r]) => matches(r)).map(([key]) => key);
    if (keys.length) await session.remove(keys);
  });
}

function passkeysEnabled(v, origin, kind = 'get') {
  // "Never save on this site" suppresses new registrations, not existing sign-ins.
  return v.enablePasskeys && v.accounts.length && (kind !== 'create' || !v.neverSave.includes(new URL(origin).hostname)) &&
    !v.accounts.some(a => { try { return new URL(a.server).origin === origin; } catch { return false; } });
}

async function discoverPasskeys(v, rpId, options) {
  const rows = [];
  for (const item of v.items) {
    let credentials = item.passkeys?.filter(p => p.rpId.toLowerCase() === rpId);
    if (!credentials?.length) continue;
    // Older encrypted indexes omitted discoverability. Only read this item's public fields.
    if (credentials.some(p => p.discoverable === undefined)) {
      const selected = await readSelected(item, 'passkey-list', v);
      credentials = selected?.data.passkeys?.filter(p => p.rpId.toLowerCase() === rpId) || [];
    }
    for (const p of credentials) {
      if (!bw.passkeyMatches(p, rpId, options, { conditional: true })) continue;
      rows.push({ account: item.a, cipher: item.id, credential: p.credentialId, username: p.userName || item.username, name: item.name });
    }
  }
  return v.version === stateVersion ? rows : [];
}

// A top-level field choice supplies presence. Fresh verification and imported signature-counter writes use the extension window.
async function inlineAssertion(request, slot, v) {
  const { selection, options, origin, rpId, id, tabId, documentId, frameId, contextId } = request;
  if (!selection?.userPresent || options.userVerification !== 'discouraged') return null;
  const item = v.items.find(i => i.a === selection.account && i.id === selection.cipher);
  if (!item || item.reprompt) return null;
  const cancel = { bwliteRes: id, error: { name: 'NotAllowedError', message: 'Cancelled' } };
  const selected = await readSelected(item, 'passkey', v);
  const credential = selected?.data.passkeys?.find(p => p.credentialId === selection.credential &&
    bw.passkeyMatches(p, rpId, options, { conditional: true }));
  if (!credential || selected.data.reprompt) return cancel;
  if (Number(credential.counter || 0) !== 0) return null;
  const current = async () => {
    const [handoff, active, valid] = await Promise.all([session.get(slot), chrome.tabs.sendMessage(tabId,
      { bwliteInlineActive: id, contextId }, documentId ? { documentId } : { frameId }).catch(() => false), selected.current()]);
    return valid && active === true && handoff[slot]?.id === id && Date.now() < request.expires;
  };
  if (!await current()) return cancel;
  const result = await bw.passkeyGet(credential, options, origin, false, request);
  if (!await markUsed(item, v.version) || !await current()) return cancel;
  return { bwliteRes: id, result };
}

// The picker only needs to know which credentials request PRF. Keep input bytes out of session storage.
function handoffOptions(o) {
  const prf = o.extensions?.prf;
  if (!prf) return o;
  const markers = prf.eval !== undefined ? { eval: true } :
    { evalByCredential: Object.fromEntries(Object.keys(prf.evalByCredential ?? {}).map(id => [id, true])) };
  return { ...o, extensions: { ...o.extensions, prf: markers } };
}

async function passkey({ bwliteReq, bwliteDiscover, kind, options: o, selection, crossOrigin, topOrigin, contextId, ceremonyId }, { origin, url, tab, documentId, frameId = 0 }) {
  const fallback = bwliteDiscover ? [] : { bwliteRes: bwliteReq, fallback: true };
  let page;
  try { page = new URL(origin); } catch { return fallback; }
  const host = page.hostname.toLowerCase();
  const requested = (kind === 'create' ? o.rp?.id : o.rpId) || host;
  if (typeof requested !== 'string' || !requested || /[\s\\\/?#@:%]/.test(requested)) return fallback;
  let rpId;
  try { rpId = new URL(`https://${requested}`).hostname.toLowerCase().replace(/\.$/, ''); } catch { return fallback; }
  // rpId must be the page's host, a registrable-domain suffix or a related origin, never a public suffix.
  const localhost = host === 'localhost' && rpId === 'localhost';
  if (page.origin !== origin || (!https(origin) && !(page.protocol === 'http:' && localhost))
    || /^[\d.]+$/.test(rpId) || /^[\d.]+$/.test(host) || host.includes(':')
    || (bw.isPublicSuffix(rpId) && !(host === 'localhost' && rpId === 'localhost'))) return fallback;
  if (crossOrigin && (kind !== 'get' || !frameId || !http(topOrigin) || new URL(tab.url).origin !== topOrigin)) return fallback;
  const v = await vault(), version = v.version;
  if (!passkeysEnabled(v, origin, kind)) return fallback;
  if (!(host === rpId || host.endsWith(`.${rpId}`)) && !(await checkRelatedOrigin({
    id: bwliteReq, ceremonyId: kind === 'get' && (bwliteDiscover || selection) ? ceremonyId : undefined,
    tabId: tab.id, frameId, documentId, contextId, origin, topOrigin, rpId, challenge: o.challenge, version,
    expires: Date.now() + Math.min(Math.max(Number(o.timeout) || 300e3, 60e3), 600e3),
  }, bwliteDiscover))) return fallback;
  if (bwliteDiscover || selection) {
    const rows = await discoverPasskeys(v, rpId, o);
    if (bwliteDiscover) return rows;
    if (kind !== 'get' || !rows.some(r => r.account === selection.account && r.cipher === selection.cipher &&
        r.credential === selection.credential)) return fallback;
  }
  if (version !== stateVersion) return fallback;
  const key = crypto.randomUUID(), slot = `pk:${key}`;
  // Use only browser-supplied frame URLs. Do not persist credentials,
  // challenges or callback parameters as part of a newly saved login.
  let loginUrl = origin;
  if (kind === 'create') {
    try {
      const frame = new URL(url ?? tab.url);
      if (frame.origin === origin) loginUrl = frame.origin + frame.pathname;
    } catch { /* An opaque frame has no reusable URL. */ }
  }
  const request = { id: bwliteReq, kind, options: handoffOptions(o), origin, rpId, tabId: tab.id, documentId, frameId, contextId,
    ...(kind === 'create' && { loginUrl }),
    ...(crossOrigin && { crossOrigin, topOrigin }), ...(selection && { selection: { ...selection,
      userPresent: selection.userPresent === true && frameId === 0 && !crossOrigin && !!contextId } }),
    checkVaults: true,
    expires: Date.now() + Math.min(Math.max(Number(o.timeout) || 300e3, 60e3), 600e3) };
  // One window per tab; the lock makes check-and-set atomic against a page firing many requests at once. The window
  // closes itself at `expires` (page.js uses the same clamp plus slack), so a stale record frees the tab.
  const busy = await withStateLock(async () => {
    if ((await pendingPasskeys()).some(([, r]) => r?.tabId === tab.id && r.expires > Date.now())) return true;
    await session.set({ [slot]: request });
  });
  if (busy) return { bwliteRes: bwliteReq, error: { name: 'NotAllowedError', message: 'A passkey request is already pending' } };
  if (version !== stateVersion) return session.remove(slot).then(() => fallback);
  try {
    const assertion = await inlineAssertion(request, slot, v);
    if (assertion) {
      await session.remove(slot);
      return assertion;
    }
    await chrome.windows.create({ url: `${popupUrl()}#pk=${key}`, type: 'popup', width: 410, height: 320 });
  } catch (e) {
    await session.remove(slot);
    throw e;
  }
  return null;
}

export { clearPasskeys, passkey, passkeysEnabled };
