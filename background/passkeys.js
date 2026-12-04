import { http, https, session } from './platform.js';
import { withStateLock } from '../auth/account-state.js';
import { markUsed, readSelected, stateVersion, vault } from './vault.js';
import * as bw from '../platform/bitwarden.js';
import { popupUrl } from '../platform/extension.js';

// page directly. The origin comes from Chrome (sender.origin), never from the page.

async function pendingPasskeys() {
  const slots = session.getKeys ? (await session.getKeys()).filter(k => k.startsWith('pk:')) : null;
  return Object.entries(await session.get(slots)).filter(([k]) => k.startsWith('pk:'));
}

async function clearPasskeys(matches) {
  return withStateLock(async () => {
    const keys = (await pendingPasskeys()).filter(([, r]) => matches(r)).map(([key]) => key);
    if (keys.length) await session.remove(keys);
  });
}

function passkeysEnabled(v, origin) {
  return v.enablePasskeys && v.accounts.length && !v.neverSave.includes(new URL(origin).hostname) &&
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
      if (p.discoverable !== 'true') continue;
      let id;
      try { id = bw.b64u(bw.credIdBytes(p.credentialId)); } catch { continue; }
      if (options.allowCredentials?.length && !options.allowCredentials.some(d => (d.type ?? 'public-key') === 'public-key' && d.id === id)) continue;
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
  const credential = selected?.data.passkeys?.find(p => p.credentialId === selection.credential && p.discoverable === 'true' &&
    bw.passkeyMatches(p, rpId, options));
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

async function passkey({ bwliteReq, bwliteDiscover, kind, options: o, selection, crossOrigin, topOrigin, contextId }, { origin, tab, documentId, frameId = 0 }) {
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
  if (!passkeysEnabled(v, origin)) return fallback;
  if (!(host === rpId || host.endsWith(`.${rpId}`)) && !(await relatedOrigins(rpId, origin))) return fallback;
  if (bwliteDiscover || selection) {
    const rows = await discoverPasskeys(v, rpId, o);
    if (bwliteDiscover) return rows;
    if (kind !== 'get' || !rows.some(r => r.account === selection.account && r.cipher === selection.cipher &&
        r.credential === selection.credential)) return fallback;
  }
  if (version !== stateVersion) return fallback;
  const key = crypto.randomUUID(), slot = `pk:${key}`;
  const request = { id: bwliteReq, kind, options: o, origin, rpId, tabId: tab.id, documentId, frameId, contextId,
    ...(crossOrigin && { crossOrigin, topOrigin }), ...(selection && { selection: { ...selection,
      userPresent: selection.userPresent === true && frameId === 0 && !crossOrigin && !!contextId } }),
    checkVaults: !selection && (kind === 'get' || !!o.excludeCredentials?.length),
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

// e.g. www.facebook.com signing in with rpId accounts.meta.com, allowed by https://accounts.meta.com/.well-known/webauthn
async function relatedOrigins(rpId, origin) {
  try {
    const r = await fetch(`https://${rpId}/.well-known/webauthn`, { credentials: 'omit', referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(5000) });
    return r.ok && r.headers.get('content-type')?.toLowerCase().includes('application/json') && bw.relatedOrigin(await r.json(), origin);
  } catch { return false; }
}

export { clearPasskeys, passkey, passkeysEnabled };
