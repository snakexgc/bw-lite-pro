// Service worker: passkey requests, the toolbar badge, the autofill shortcut, the in-page login menu and the
// "save this login?" offer. It also stores local generator history for the popup.
import * as bw from './bw.js';
import { fillTab, findFillSites, loginsBySite } from './autofill.js';
import { withStateLock } from './coord.js';

const local = chrome.storage.local, session = chrome.storage.session, td = new TextDecoder();
const http = (url) => /^https?:\/\//i.test(url || '');
const https = (url) => /^https:\/\//i.test(url || '');
const accountId = (id) => typeof id === 'string' && /^[\w-]{1,64}$/.test(id);
const requestId = (id) => typeof id === 'string' && id.length > 0 && id.length < 200;
const sessionKeyBytes = (encoded) => {
  if (typeof encoded !== 'string') return null;
  try {
    const key = bw.unb64(encoded);
    return key.length === 64 ? key : null;
  } catch { return null; }
};

// --- vault state, cached until anything in storage changes -------------------

let state, building, stateVersion = 0, usedWrite = Promise.resolve();
// One build shared by every caller: a storage change has every tab's badge ask at once.
async function vault() {
  return state || (building ??= build().finally(() => (building = null)));
}
async function build() {
  const version = stateVersion;
  const stored = await local.get(['accounts', 'used', 'neverSave', 'autoFill']);
  const seen = new Set();
  const accounts = Array.isArray(stored.accounts) ? stored.accounts.filter((a) => accountId(a?.id) && !seen.has(a.id) && seen.add(a.id)) : [];
  const used = stored.used && typeof stored.used === 'object' ? stored.used : {};
  const neverSave = Array.isArray(stored.neverSave) ? stored.neverSave.filter((h) => typeof h === 'string') : [];
  const s = await session.get(accounts.flatMap((a) => [`${a.id}:key`, `${a.id}:list`]));
  const items = [];
  let open = 0;
  for (const a of accounts) {
    let list = s[`${a.id}:list`];
    if (list && !sessionKeyBytes(s[`${a.id}:key`])) {
      // A list without its key is a stale half of a lock/removal. Never expose it.
      await session.remove([`${a.id}:list`, `${a.id}:key`]).catch(() => {});
      list = null;
    }
    try {
      let parsed;
      if (!list && a.persistKey) { // Never lock, browser restarted: open the encrypted list as the popup would
        list = await withStateLock(async () => {
          // A popup can lock or remove this account while decrypt is suspended.
          // Re-read the account under the same lock and publish only while its
          // current persisted key still authorizes the restore.
          const latest = (await local.get('accounts')).accounts?.find((x) => x?.id === a.id);
          if (!latest?.persistKey || latest.persistKey !== a.persistKey || stateVersion !== version) return null;
          const current = await session.get([`${a.id}:key`, `${a.id}:list`]);
          if (sessionKeyBytes(current[`${a.id}:key`]) && current[`${a.id}:list`]) return current[`${a.id}:list`];
          const { [`${a.id}:index4`]: index } = await local.get(`${a.id}:index4`);
          if (!index) return null;
          const persistKey = bw.unb64(latest.persistKey);
          if (persistKey.length !== 64) throw new Error('bad persisted vault key');
          const text = td.decode(await bw.decrypt(index, persistKey));
          parsed = JSON.parse(text);
          if (!Array.isArray(parsed)) throw new Error('cached list is not an array');
          const currentLatest = (await local.get('accounts')).accounts?.find((x) => x?.id === a.id);
          if (currentLatest?.persistKey !== latest.persistKey || stateVersion !== version) return null;
          await session.set({ [`${a.id}:list`]: text, [`${a.id}:key`]: latest.persistKey });
          return text;
        });
      }
      if (list) {
        parsed ||= JSON.parse(list);
        if (!Array.isArray(parsed)) throw new Error('cached list is not an array');
        open++, items.push(...parsed.filter((i) => i && Array.isArray(i.uris) && i.uris.every((u) => typeof u === 'string')
          && (!i.passkeys || Array.isArray(i.passkeys))).map((i) => ({ ...i, a: a.id })));
      }
    } catch (e) {
      console.warn('Skipping corrupt cached vault', a.id, e);
      await session.remove([`${a.id}:list`, `${a.id}:key`]).catch(() => {});
    }
  }
  // Recheck the session snapshot while holding the same lock as popup lock and
  // removal. A key/list can be revoked after the first read but before this
  // state is published; in that case discard the build and retry.
  const stable = await withStateLock(async () => {
    if (version !== stateVersion) return false;
    const rawLatest = (await local.get('accounts')).accounts;
    const seenLatest = new Set();
    const latestAccounts = Array.isArray(rawLatest) ? rawLatest.filter((a) => accountId(a?.id) && !seenLatest.has(a.id) && seenLatest.add(a.id)) : [];
    if (!Array.isArray(latestAccounts) || latestAccounts.length !== accounts.length
      || accounts.some((a, i) => latestAccounts[i]?.id !== a.id || latestAccounts[i]?.persistKey !== a.persistKey)) return false;
    const current = await session.get(accounts.flatMap((a) => [`${a.id}:key`, `${a.id}:list`]));
    return accounts.every((a) => current[`${a.id}:key`] === s[`${a.id}:key`] && current[`${a.id}:list`] === s[`${a.id}:list`]);
  });
  if (!stable) return build();
  const eq = await local.get(accounts.map((a) => `${a.id}:eq`));
  const rank = (id) => accounts.findIndex((a) => a.id === id);
  if (version !== stateVersion) return build();
  const equiv = new Map(accounts.map((a) => [a.id, bw.equivalents(eq[`${a.id}:eq`])]))
  return (state = { accounts, used, neverSave, autoFill: stored.autoFill !== false, items, open, equiv, rank });
}
const forSite = (v, url) => bw.forSite(v.items, url, (i) => v.equiv.get(i.a), v.rank, v.used);
const markUsed = (i, version = null) => {
  const job = usedWrite.catch(() => {}).then(async () => {
    if (version !== null && version !== stateVersion) return false;
    const { accounts = [], used = {} } = await local.get(['accounts', 'used']);
    if (!accounts.some((a) => a?.id === i.a) || (version !== null && version !== stateVersion)) return false;
    await local.set({ used: { ...(used && typeof used === 'object' ? used : {}), [`${i.a}:${i.id}`]: Date.now() } });
    return true;
  });
  usedWrite = job.catch(() => {});
  return job;
};

// --- badge: number of logins for the tab's page --------------------------------

async function badge(tabId, url) {
  const n = http(url) ? forSite(await vault(), url).length : 0;
  await chrome.action.setBadgeText({ tabId, text: n ? String(n) : '' }).catch(() => {});
}
let redraw;
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && Object.keys(changes).every(k => k === 'generatorPreferences' || k.endsWith(':generatorHistory'))) return;
  const relevant = area === 'local' || Object.keys(changes).some((k) => /:key$|:list$/.test(k));
  if (!relevant) return; // save/passkey hand-off records do not change the cached vault
  if (area === 'local' && Object.keys(changes).join() === 'used') { // a fill's timestamp only reorders: no rebuild, no redraw
    const used = changes.used.newValue;
    if (state) state.used = used && typeof used === 'object' ? used : {};
    return;
  }
  state = null;
  stateVersion++;
  clearTimeout(redraw);
  redraw = setTimeout(async () => (await chrome.tabs.query({})).forEach((t) => {
    badge(t.id, t.url);
    if (https(t.url)) chrome.tabs.sendMessage(t.id, { bwliteRecheck: true }, { frameId: 0 }).catch(() => {});
  }), 300);
});
chrome.action.setBadgeBackgroundColor({ color: '#555' });

// --- autofill shortcut (Ctrl/Cmd+Shift+L): the top login, as the popup's highlighted Fill -------------

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'autofill' || !http(tab?.url)) return;
  const v = await vault();
  const version = stateVersion;
  const sites = await findFillSites(tab);
  const found = loginsBySite(v.items.filter(i => !i.reprompt), sites, i => v.equiv.get(i.a), v.rank, v.used);
  const first = found.entries().next().value;
  if (!first) return chrome.action.openPopup().catch(() => {}); // locked or nothing saved: show why
  const [item, site] = first;
  const origin = new URL(site.href).origin;
  if (!site.focused && origin !== new URL(tab.url).origin && [...found.values()].some(s => new URL(s.href).origin !== origin)) {
    return chrome.action.openPopup().catch(() => {}); // let the user choose between different providers
  }
  if (version !== stateVersion) return;
  const code = item.totp ? (await bw.totp(item.totp).catch(() => null))?.code || null : null;
  if (await fillTab(tab.id, item, v.equiv.get(item.a), code, async () => version === stateVersion, site) && version === stateVersion) await markUsed(item, version);
});

function hasSavedOrigin(item, url) {
  const origin = new URL(url).origin;
  return item.uris.some((uri, n) => {
    try {
      const saved = new URL(/^[a-z][\w+.-]*:\/\//i.test(uri) ? uri : `https://${uri}`);
      return saved.origin === origin && bw.matches({ uris: [uri], m: [item.m?.[n]] }, url);
    } catch { return false; }
  });
}

// Unattended fill is limited to the top document on an explicitly saved HTTPS origin.
// Broader Bitwarden URI/equivalent-domain matches remain available in the picker.
async function autoLogin(sender, request) {
  if (sender.frameId !== 0 || !https(sender.url) || sender.url !== request.href
    || !['login', 'username'].includes(request.kind)) return null;
  const v = await vault(), version = stateVersion;
  if (!v.autoFill) return null;
  const candidates = forSite(v, sender.url);
  if (candidates.length !== 1 || candidates[0].reprompt) return null;
  const item = candidates[0];
  if (!hasSavedOrigin(item, sender.url)) return null;
  const tab = await chrome.tabs.get(sender.tab.id).catch(() => null);
  const key = `${item.a}:key`, slot = `pending:${sender.tab.id}`;
  const passwordStep = request.kind === 'login' && request.passwordOnly === true;
  const stored = await session.get(passwordStep ? [key, slot] : key);
  if (!stored[key] || version !== stateVersion || tab?.url !== sender.url) return null;
  const step = stored[slot];
  if (passwordStep && step && !step.key && step.frameId === sender.frameId && step.origin === new URL(sender.url).origin
    && typeof step.username === 'string' && step.username && step.at <= Date.now() && Date.now() - step.at < 60e3
    && (step.registration || step.username !== item.username)) return null;
  return { username: item.username, password: request.kind === 'login' ? item.password : '' };
}

// Keep the username step and the latest save offer across worker suspension and navigation.
// Messages from successive steps in one tab must see each other's completed storage writes.
const tabJobs = new Map();
function inTab(tabId, fn) {
  const job = (tabJobs.get(tabId) || Promise.resolve()).then(fn);
  const tail = job.catch(() => {});
  tabJobs.set(tabId, tail);
  tail.then(() => { if (tabJobs.get(tabId) === tail) tabJobs.delete(tabId); });
  return job;
}
async function discardPending(tabId, pending) {
  await session.remove(pending?.key ? [`pending:${tabId}`, `save:${pending.key}`] : `pending:${tabId}`);
}
async function submitted(sender, credentials) {
  let { username, password, previousPassword } = credentials;
  const tabId = sender.tab.id, page = new URL(sender.url), origin = page.origin;
  if (typeof username !== 'string' || typeof password !== 'string' || (!password && !username)) return;
  const domain = bw.baseDomain(page.hostname);
  if (sender.frameId > 0 && (!http(sender.tab.url) || domain !== bw.baseDomain(new URL(sender.tab.url).hostname))) return;
  const slot = `pending:${tabId}`, now = Date.now();
  const { [slot]: old } = await session.get(slot);
  const previousStep = password && !username && !previousPassword && old && !old.key && old.origin === origin
    && old.frameId === sender.frameId && old.at <= now && now - old.at < 60e3 ? old : null;
  const registration = credentials.registration === true ||
    (credentials.ambiguousPasswordStep === true && previousStep?.registration === true);
  if (previousStep && !!previousStep.registration === registration) username = previousStep.username || '';
  if (old) {
    await discardPending(tabId, old);
    if (old.key) await chrome.tabs.sendMessage(tabId, { bwliteBarClosed: old.key }, { frameId: 0 }).catch(() => {});
  }
  const v = await vault(), version = stateVersion;
  if (!v.open || v.neverSave.includes(page.hostname)) return;
  if (!password) return session.set({ [slot]: { at: now, username, origin, frameId: sender.frameId, registration } });

  const logins = forSite(v, sender.url);
  const sameUser = (i) => !username || i.username?.toLowerCase() === username.toLowerCase();
  if (registration && logins.some(i => (i.username || '') === username && i.password === password && hasSavedOrigin(i, sender.url))) return;
  const same = registration ? [] : logins.filter(sameUser).filter((i) => !previousPassword || previousPassword === i.password);
  // Several matching accounts, or an unrecognized old password, cannot identify a change target.
  if (same.some((i) => i.password === password) || same.length > 1 || (previousPassword && same.length !== 1)) return;
  const target = same[0];
  const offer = target ? { kind: 'update', a: target.a, id: target.id, rev: target.rev, username: target.username } : { kind: 'add', username };
  const key = crypto.randomUUID();
  const pending = { at: now, domain, key };
  await withStateLock(async () => {
    if (version !== stateVersion) return;
    await session.set({ [slot]: pending, [`save:${key}`]: { ...offer, password, origin, domain, tabId, expires: now + 60e3 } });
  });
  if (version !== stateVersion) return;
  const current = await chrome.tabs.get(tabId).catch(() => null);
  if (http(current?.url) && bw.baseDomain(new URL(current.url).hostname) === domain) {
    await chrome.tabs.sendMessage(tabId, { bwliteBar: key }, { frameId: 0 }).catch(() => {});
  }
}

// A newly loaded document asks for its bar as soon as its listener is installed, including
// after a redirect. A same-document app receives the same token directly at submission.
async function pendingBar(sender, dismissed) {
  const tabId = sender.tab.id, slot = `pending:${tabId}`;
  const { [slot]: pending } = await session.get(slot);
  if (!pending?.key) return null;
  const { [`save:${pending.key}`]: offer } = await session.get(`save:${pending.key}`);
  if (!offer || offer.expires <= Date.now() || dismissed === pending.key
    || (!dismissed && pending.domain !== bw.baseDomain(new URL(sender.url).hostname))) {
    await discardPending(tabId, pending);
    return null;
  }
  if (dismissed || offer.opened) return null;
  return pending.key;
}
chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.url || info.status === 'complete') badge(tabId, tab.url);
  if (https(info.url)) chrome.tabs.sendMessage(tabId, { bwliteRecheck: true }, { frameId: 0 }).catch(() => {});
});
chrome.tabs.onRemoved.addListener((tabId) => inTab(tabId, async () => {
  const slot = `pending:${tabId}`;
  await discardPending(tabId, (await session.get(slot))[slot]);
}));

// The page bar only asks for review. The offer itself stays in session storage
// and is opened in an extension window after Chrome authenticates the sender's
// tab and origin. This keeps the password out of a web-accessible iframe.
async function openSave(key, sender) {
  if (!requestId(key) || !sender?.tab || !Number.isInteger(sender.tab.id) || sender.frameId !== 0
    || typeof sender.url !== 'string' || !http(sender.url)) {
    return { fallback: true };
  }
  let page;
  try { page = new URL(sender.url); } catch { return { fallback: true }; }
  if (typeof sender.origin === 'string' && sender.origin !== page.origin) return { fallback: true };
  let current;
  try { current = await chrome.tabs.get(sender.tab.id); } catch { return { fallback: true }; }
  let currentOrigin;
  try { currentOrigin = new URL(current?.url || '').origin; } catch { return { fallback: true }; }
  if (current?.id !== sender.tab.id || currentOrigin !== page.origin) return { fallback: true };
  return withStateLock(async () => {
    const keyName = `save:${key}`;
    const stored = await session.get(keyName);
    const offer = stored[keyName];
    if (!offer || offer.opened || offer.tabId !== sender.tab.id || offer.domain !== bw.baseDomain(page.hostname)
      || !Number.isFinite(offer.expires) || offer.expires <= Date.now()) return { fallback: true };
    const opened = { ...offer, opened: true };
    await session.set({ [keyName]: opened });
    try {
      await chrome.windows.create({ url: `popup.html#save=${key}`, type: 'popup', width: 410, height: 240 });
      return { opened: true };
    } catch {
      await session.set({ [keyName]: offer });
      return { fallback: true };
    }
  });
}

// --- messages from inpage.js / bridge.js -----------------------------------------------

// WebAuthn says to ignore unknown transports and descriptors of an unknown type (popup.js ids() skips those).
const validDescriptor = (d) => d && typeof d === 'object' && typeof d.id === 'string' && d.id.length > 0 && d.id.length < 1000
  && (d.transports === undefined || Array.isArray(d.transports) && d.transports.every((t) => typeof t === 'string'));
const supportedPasskeyOptions = (kind, o) => {
  // Every passkey here is a user-verified platform discoverable key, so timeout, userVerification and residentKey
  // are always satisfiable and unknown extensions are ignored, as WebAuthn allows. Only a request that insists on a
  // security key or enterprise attestation goes to the browser.
  if (o.authenticatorSelection?.authenticatorAttachment === 'cross-platform' || o.attestation === 'enterprise') return false;
  return kind === 'get' || kind === 'create';
};
const validPasskeyOptions = (kind, o) => {
  if (!o || typeof o !== 'object' || typeof o.challenge !== 'string' || !o.challenge.length || o.challenge.length > 16384) return false; // Google sends ~1.7k chars
  if (!supportedPasskeyOptions(kind, o)) return false;
  if (kind === 'create') return o.rp && typeof o.rp === 'object' && typeof o.rp.name === 'string' && o.rp.name.length < 1000
    && (o.rp.id === undefined || (typeof o.rp.id === 'string' && o.rp.id.length > 0))
    && o.user && typeof o.user === 'object' && typeof o.user.id === 'string' && o.user.id.length > 0 && typeof o.user.name === 'string'
    // an empty list means ES256 and RS256; params of an unknown type are ignored
    && Array.isArray(o.pubKeyCredParams) && o.pubKeyCredParams.every((p) => p && typeof p === 'object' && Number.isInteger(p.alg))
    && (!o.pubKeyCredParams.length || o.pubKeyCredParams.some((p) => p.alg === -7 && (p.type ?? 'public-key') === 'public-key'))
    && (!o.excludeCredentials || (Array.isArray(o.excludeCredentials) && o.excludeCredentials.every(validDescriptor)));
  return kind === 'get' && (o.rpId === undefined || (typeof o.rpId === 'string' && o.rpId.length > 0))
    && (!o.allowCredentials || (Array.isArray(o.allowCredentials) && o.allowCredentials.every(validDescriptor)));
};

// A toolbar popup goes away as soon as it loses focus. Its messages enter the
// shared account lock here so an accepted write can finish after the popup closes.
async function generatorHistory(request, sender) {
  if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL('popup.html')
    || (sender.frameId !== undefined && sender.frameId !== 0)) return null;
  const { accountId: id, protectedKey, op, entry, id: entryId, status } = request;
  if (!accountId(id) || !['add', 'list', 'mark', 'clear'].includes(op)) return null;
  if (op === 'add' && (!requestId(entry?.id) || !['password', 'passphrase', 'username'].includes(entry.mode)
    || typeof entry.value !== 'string' || !entry.value.length || entry.value.length > 1024
    || !Number.isSafeInteger(entry.createdAt) || !Number.isFinite(new Date(entry.createdAt).getTime()))) return null;
  if (op === 'mark' && (!requestId(entryId) || (status !== true && status !== null))) return null;

  return withStateLock(async () => {
    const slot = `${id}:generatorHistory`, keySlot = `${id}:key`;
    const localKeys = op === 'clear' ? ['accounts'] : ['accounts', slot];
    const [stored, open] = await Promise.all([local.get(localKeys), session.get(keySlot)]);
    const account = stored.accounts?.find(a => a?.id === id);
    const key = sessionKeyBytes(open[keySlot]);
    if (!account || account.protectedKey !== protectedKey || !key) return null;
    if (op === 'clear') {
      await local.remove(slot);
      return { ok: true };
    }
    const rows = stored[slot] ? JSON.parse(td.decode(await bw.decrypt(stored[slot], key))) : [];
    let changed = false;
    for (const [index, row] of rows.entries()) {
      // The earlier migration appended id and copied to the original three fields.
      // Native generation records have always written id first.
      const oldOrder = JSON.stringify(Object.keys(row)) === '["value","mode","createdAt","id","copied"]';
      if (row.id && row.copied !== undefined && !oldOrder) continue;
      const { id: rowId, copied, ...fields } = row;
      rows[index] = { id: rowId || crypto.randomUUID(), ...fields, copied: oldOrder && copied === true ? null : copied ?? null };
      changed = true;
    }
    if (op === 'add' && !rows.some(row => row.id === entry.id)) {
      rows.unshift({ id: entry.id, value: entry.value, mode: entry.mode, createdAt: entry.createdAt, copied: false });
      if (rows.length > 50) rows.length = 50;
      changed = true;
    } else if (op === 'mark') {
      const row = rows.find(row => row.id === entryId);
      if (row && row.copied !== status) { row.copied = status; changed = true; }
    }
    if (changed) await local.set({ [slot]: await bw.encrypt(JSON.stringify(rows), key) });
    return op === 'list' ? { ok: true, rows } : { ok: true };
  });
}

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  const senderOrigin = (() => {
    if (!sender?.tab || !Number.isInteger(sender.tab.id) || typeof sender.origin !== 'string' || typeof sender.url !== 'string') return false;
    try { return new URL(sender.url).origin === sender.origin; } catch { return false; }
  })();
  const webSender = Number.isInteger(sender?.tab?.id) && http(sender.url) && (sender.origin === undefined || senderOrigin);
  const job = m?.bwliteReq
    ? requestId(m.bwliteReq) && (m.kind === 'create' || m.kind === 'get') && validPasskeyOptions(m.kind, m.options)
      && senderOrigin
      ? passkey(m, sender).catch(() => ({ bwliteRes: m.bwliteReq, fallback: true }))
      : Promise.resolve({ bwliteRes: m.bwliteReq, fallback: true })
    : m?.bwliteGeneratorHistory ? generatorHistory(m.bwliteGeneratorHistory, sender)
    : m?.bwliteAuto && webSender ? inTab(sender.tab.id, () => autoLogin(sender, m.bwliteAuto))
    : m?.bwliteMenu === true && webSender ? menu(sender)
    : typeof m?.bwliteFillKey === 'string' && m.bwliteFillKey.length < 200 && webSender ? fillFromMenu(m.bwliteFillKey, sender)
    : m?.bwliteSubmit && webSender ? inTab(sender.tab.id, () => submitted(sender, m.bwliteSubmit)).then(() => null)
    : (m?.bwliteBarReady || typeof m?.bwliteBarDismiss === 'string') && webSender && sender.frameId === 0
      ? inTab(sender.tab.id, () => pendingBar(sender, m.bwliteBarDismiss))
    : typeof m?.bwliteSaveOpen === 'string' ? openSave(m.bwliteSaveOpen, sender)
    : m?.bwliteUsed && typeof m.bwliteUsed.a === 'string' && m.bwliteUsed.a.length < 65
      && typeof m.bwliteUsed.id === 'string' && m.bwliteUsed.id.length < 200 ? markUsed(m.bwliteUsed)
    : null;
  if (!job) return;
  job.then(reply, () => reply(null));
  return true;
});

// The menu sees usernames and names only; the password goes out on a click, to the frame whose URL matches.
async function menu(sender) {
  if (!http(sender.url)) return [];
  const v = await vault();
  const multi = v.accounts.length > 1;
  return forSite(v, sender.url).filter((i) => !i.reprompt).slice(0, 8).map((i) => ({
    k: `${i.a}:${i.id}`, username: i.username, name: multi ? `${i.name} · ${v.accounts.find((a) => a.id === i.a)?.label}` : i.name,
  }));
}

async function fillFromMenu(k, sender) {
  const v = await vault();
  const version = stateVersion;
  const item = v.items.find((i) => `${i.a}:${i.id}` === k);
  if (!item || item.reprompt || version !== stateVersion || !http(sender.url) || !bw.matches(item, sender.url, v.equiv.get(item.a))) return null;
  if (!await markUsed(item, version)) return null;
  const beforeCode = await session.get(`${item.a}:key`);
  if (!beforeCode[`${item.a}:key`]) return null;
  const code = item.totp ? (await bw.totp(item.totp).catch(() => null))?.code || null : null;
  const afterCode = await session.get(`${item.a}:key`);
  if (version !== stateVersion || afterCode[`${item.a}:key`] !== beforeCode[`${item.a}:key`]) return null;
  return { username: item.username, password: item.password, code, fields: item.fields };
}

// --- passkeys: check the request and open a bw lite+ window for it; that window (popup.js passkeyView) answers the
// page directly. The origin comes from Chrome (sender.origin), never from the page.

async function passkey({ bwliteReq, kind, options: o }, { origin, tab, documentId }) {
  const fallback = { bwliteRes: bwliteReq, fallback: true };
  let page;
  try { page = new URL(origin); } catch { return fallback; }
  const host = page.hostname.toLowerCase();
  const requested = (kind === 'create' ? o.rp?.id : o.rpId) || host;
  if (typeof requested !== 'string' || !requested || /[\s\/?#@:]/.test(requested)) return fallback;
  let rpId;
  try { rpId = new URL(`https://${requested}`).hostname.toLowerCase().replace(/\.$/, ''); } catch { return fallback; }
  // rpId must be the page's host, a registrable-domain suffix or a related origin, never a public suffix.
  if (page.origin !== origin || !https(origin)
    || (bw.isPublicSuffix(rpId) && !(host === 'localhost' && rpId === 'localhost'))) return fallback;
  if (!(host === rpId || host.endsWith(`.${rpId}`)) && !(await relatedOrigins(rpId, origin))) return fallback;
  const version = stateVersion;
  if (!(await mayAnswer(kind, rpId))) return fallback;
  if (version !== stateVersion) return fallback;
  const key = crypto.randomUUID();
  // One window per tab; the lock makes check-and-set atomic against a page firing many requests at once. The window
  // closes itself at `expires` (page.js uses the same clamp plus slack), so a stale record frees the tab.
  const busy = await withStateLock(async () => {
    if (Object.entries(await session.get(null)).some(([k, r]) => k.startsWith('pk:') && r?.tabId === tab.id && r.expires > Date.now())) return true;
    await session.set({ [`pk:${key}`]: { id: bwliteReq, kind, options: o, origin, rpId, tabId: tab.id, documentId,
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
    const r = await fetch(`https://${rpId}/.well-known/webauthn`, { credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' });
    return r.ok && bw.relatedOrigin(await r.json(), origin);
  } catch { return false; }
}

// No vaults: leave passkeys to the browser. Sign-in: skip the window when every vault is open and none has a
// passkey for the site (e.g. it wants a security key).
async function mayAnswer(kind, rpId) {
  const v = await vault();
  if (kind === 'create' || !v.accounts.length) return v.accounts.length > 0;
  return v.open < v.accounts.length || v.items.some((i) => i.passkeys?.some((p) => typeof p.rpId === 'string' && p.rpId.toLowerCase() === rpId));
}
