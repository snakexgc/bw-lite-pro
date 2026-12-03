import { http, https, session } from './platform.js';
import { withStateLock } from '../coord.js';
import { readSelected, stateVersion, vault } from './vault.js';
import * as bw from '../bw.js';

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
  const key = crypto.randomUUID();
  // One window per tab; the lock makes check-and-set atomic against a page firing many requests at once. The window
  // closes itself at `expires` (page.js uses the same clamp plus slack), so a stale record frees the tab.
  const busy = await withStateLock(async () => {
    if ((await pendingPasskeys()).some(([, r]) => r?.tabId === tab.id && r.expires > Date.now())) return true;
    await session.set({ [`pk:${key}`]: { id: bwliteReq, kind, options: o, origin, rpId, tabId: tab.id, documentId, frameId, contextId,
      ...(crossOrigin && { crossOrigin, topOrigin }), ...(selection && { selection }),
      checkVaults: !selection && (kind === 'get' || !!o.excludeCredentials?.length),
      expires: Date.now() + Math.min(Math.max(Number(o.timeout) || 300e3, 60e3), 600e3) } });
  });
  if (busy) return { bwliteRes: bwliteReq, error: { name: 'NotAllowedError', message: 'A passkey request is already pending' } };
  if (version !== stateVersion) return session.remove(`pk:${key}`).then(() => fallback);
  try {
    await chrome.windows.create({ url: `popup.html#pk=${key}`, type: 'popup', width: 410, height: 320 });
  } catch (e) {
    await session.remove(`pk:${key}`);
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
