// Service worker: passkey requests, the toolbar badge, the autofill shortcut, the in-page login menu and the
// pending login reviews. It also stores local generator history for the popup.
import * as bw from './bw.js';
import { fillTab, findFillSites, loginsBySite } from './autofill.js';
import { readAccountsWithoutLegacyTrust, withStateLock } from './coord.js';
import { clearLegacyLists, readVaultIndex, readVaultItem, vaultItemIsCurrent, writeVaultSummary } from './vault-cache.js';
import { enqueuePendingSave, restorePendingSaves, revokePendingSaves, updatePendingDraft } from './pending-saves.js';
import { setSaveReminder } from './icons/save-reminder.js';
import { commitPendingSave, saveManualLogin } from './save-commit.js';

const local = chrome.storage.local, session = chrome.storage.session, td = new TextDecoder();
const http = (url) => /^https?:\/\//i.test(url || '');
const https = (url) => /^https:\/\//i.test(url || '');
const accountId = (id) => typeof id === 'string' && /^[\w-]{1,64}$/.test(id);
const requestId = (id) => typeof id === 'string' && id.length > 0 && id.length < 200;
const sessionKeyBytes = bw.vaultKeyBytes;
const autoFillSettings = ['autoFill', 'autoFillMatch'];
const sameAutoFillPolicy = (stored, v) => stored.autoFill !== false && bw.normalizeAutoFillMatch(stored.autoFillMatch) === v.autoFillMatch;

// Only extension pages and the worker need access to the account and vault stores.
for (const store of [local, session]) {
  store.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' })?.catch(() => {});
}

// Remove old plaintext lists even when the user never opens the toolbar after updating.
let cleaning;
function clearOldSession() {
  return cleaning ??= withStateLock(() => readAccountsWithoutLegacyTrust(local))
    .then(accounts => clearLegacyLists(session, (Array.isArray(accounts) ? accounts : []).map(a => a?.id).filter(accountId), local))
    .catch(error => { cleaning = undefined; throw error; });
}
// A vault read retries any transient storage failure.
void clearOldSession().catch(() => {});
chrome.runtime.onInstalled?.addListener(() => { void clearOldSession().catch(() => {}); });

// --- vault state, shared by badges, filling and the passkey picker -------------------

let state, building, stateVersion = 0, usedWrite = Promise.resolve();
async function vault() {
  return state || (building ??= build().finally(() => (building = null)));
}
async function build() {
  await clearOldSession();
  // All writers share this lock. In particular, a cold restore must never publish an
  // old key/summary after a lock or account removal in another extension window.
  const snapshot = await withStateLock(async () => {
    const version = stateVersion;
    const stored = await local.get(['accounts', 'used', 'neverSave', ...autoFillSettings]);
    const seen = new Set();
    const records = Array.isArray(stored.accounts) ? stored.accounts.filter(a => accountId(a?.id) && !seen.has(a.id) && seen.add(a.id)) : [];
    const accounts = records.map(({ id, label, server, protectedKey }) => ({ id, label, server, protectedKey }));
    const [s, eq] = await Promise.all([
      session.get(accounts.flatMap(a => [`${a.id}:key`, `${a.id}:summary8`])),
      local.get(accounts.map(a => `${a.id}:eq`)),
    ]);
    const items = [];
    let open = 0, retry = false;
    for (const { id, persistKey } of records) {
      const keySlot = `${id}:key`, slot = `${id}:summary8`;
      const sessionKey = sessionKeyBytes(s[keySlot]);
      const key = sessionKey || sessionKeyBytes(persistKey);
      if (!key) {
        if (s[slot] != null || s[keySlot] != null) await session.remove([slot, keySlot]);
        continue;
      }
      try {
        let list;
        if (sessionKey && typeof s[slot] === 'string') {
          try { list = JSON.parse(s[slot]); } catch { /* Restore the encrypted index below. */ }
        }
        if (!bw.isVaultList(list) || !list.every(item => item.a === id)) {
          list = await readVaultIndex(local, id, key);
          if (!list) {
            if (s[slot] != null) await session.remove(slot);
            continue;
          }
          if (!sessionKey) await session.set({ [keySlot]: bw.b64(key) });
          await writeVaultSummary(session, id, JSON.stringify(list));
        }
        open++;
        for (const item of list) items.push(item);
      } catch {
        // One damaged vault must not hide the other accounts or log their data.
        retry = true;
        if (s[slot] != null) await session.remove(slot);
      } finally { key.fill(0); }
    }
    if (version !== stateVersion) return null;
    const order = new Map(accounts.map((a, i) => [a.id, i]));
    return { accounts, items, open, retry,
      used: stored.used && typeof stored.used === 'object' ? stored.used : {},
      neverSave: Array.isArray(stored.neverSave) ? stored.neverSave.filter(h => typeof h === 'string') : [],
      autoFill: stored.autoFill !== false, autoFillMatch: bw.normalizeAutoFillMatch(stored.autoFillMatch), rank: id => order.get(id),
      equiv: new Map(accounts.map(a => [a.id, bw.equivalents(eq[`${a.id}:eq`])])),
      version,
    };
  });
  if (!snapshot || snapshot.version !== stateVersion) return build();
  if (!snapshot.retry) state = snapshot;
  return snapshot;
}

// Hold the decryption key only while servicing this selection. Guard asynchronous
// decryption and the final delivery against a lock, sync or account removal.
async function readSelected(item, purpose, vault, automatic = false) {
  const version = vault.version;
  if (version !== stateVersion) return null;
  const account = vault.accounts.find(a => a.id === item.a);
  if (!account) return null;
  const slot = `${item.a}:key`;
  const encoded = (await session.get(slot))[slot];
  const key = sessionKeyBytes(encoded);
  if (!key || version !== stateVersion) return null;
  const settings = automatic ? ['accounts', ...autoFillSettings] : 'accounts';
  const current = async () => {
    if (version !== stateVersion) return false;
    const [stored, open, valid] = await Promise.all([local.get(settings), session.get(slot), vaultItemIsCurrent(local, item, automatic)]);
    return valid && (!automatic || sameAutoFillPolicy(stored, vault)) && version === stateVersion && open[slot] === encoded &&
      stored.accounts?.some(a => a.id === item.a && a.server === account.server && a.protectedKey === account.protectedKey);
  };
  try {
    const data = await readVaultItem(local, item, key, purpose);
    return await current() ? { data, current } : null;
  } finally { key.fill(0); }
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
let reminderRevision = 0;
async function refreshSaveReminder() {
  const revision = ++reminderRevision;
  const { saveQueue = [], seenSaveIds = [] } = await session.get(['saveQueue', 'seenSaveIds']);
  const seen = new Set(seenSaveIds);
  const unseen = saveQueue.some(id => !seen.has(id));
  if (revision === reminderRevision) await setSaveReminder(unseen);
}
// Focus and tab events can wake a suspended background context. A toolbar
// remains visible in an unfocused window, so neither event acknowledges it.
const reconcileSaveReminder = () => { void refreshSaveReminder().catch(() => {}); };
chrome.windows?.onFocusChanged?.addListener(reconcileSaveReminder);
chrome.tabs.onActivated?.addListener(reconcileSaveReminder);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && (changes.saveQueue || changes.seenSaveIds)) reconcileSaveReminder();
  // Signing out or replacing an account also revokes its outstanding reviews.
  const revoked = new Set(), blockedHosts = new Set();
  if (area === 'local' && changes.accounts) {
    const { oldValue, newValue } = changes.accounts;
    for (const a of Array.isArray(oldValue) ? oldValue : []) {
      if (a?.id && !(Array.isArray(newValue) && newValue.some(b => b?.id === a.id && b.server === a.server && b.protectedKey === a.protectedKey))) revoked.add(a.id);
    }
  } else if (area === 'session') {
    for (const [slot, change] of Object.entries(changes)) {
      if (slot.endsWith(':key') && change.oldValue && change.oldValue !== change.newValue) revoked.add(slot.slice(0, -4));
    }
  }
  if (area === 'local' && Array.isArray(changes.neverSave?.newValue)) {
    for (const host of changes.neverSave.newValue) blockedHosts.add(host);
  }
  if (revoked.size || blockedHosts.size) void revokePendingSaves(session, revoked, blockedHosts).catch(() => {});
  if (area === 'local' && Object.keys(changes).every(k => k === 'generatorPreferences' || k.endsWith(':generatorHistory'))) return;
  const relevant = area === 'local' || Object.keys(changes).some((k) => /:key$|:summary8$/.test(k));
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
void restorePendingSaves(session, local).then(refreshSaveReminder).catch(() => {});

// --- autofill shortcut (Ctrl/Cmd+Shift+L): the top matching login, as with Enter in the popup search ---

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'autofill' || !http(tab?.url)) return;
  const v = await vault();
  const version = v.version;
  const sites = await findFillSites(tab);
  const found = loginsBySite(v.items.filter(i => !i.reprompt), sites, i => v.equiv.get(i.a), v.rank, v.used);
  const first = found.entries().next().value;
  if (!first) return chrome.action.openPopup().catch(() => {}); // locked or nothing saved: show why
  const [item, site] = first;
  const origin = new URL(site.href).origin;
  if (!site.focused && origin !== new URL(tab.url).origin && [...found.values()].some(s => new URL(s.href).origin !== origin)) {
    return chrome.action.openPopup().catch(() => {}); // let the user choose between different providers
  }
  const selected = await readSelected(item, 'fill', v).catch(() => null);
  if (!selected) return;
  const code = selected.data.totp ? (await bw.totp(selected.data.totp).catch(() => null))?.code || null : null;
  if (await fillTab(tab.id, selected.data, v.equiv.get(item.a), code, selected.current, site) && version === stateVersion) await markUsed(item, version);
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

// Unattended fill is limited to the top HTTPS document and the selected saved URI scope.
async function autoLogin(sender, request) {
  if (sender.frameId !== 0 || !https(sender.url) || sender.url !== request.href
    || !['login', 'username'].includes(request.kind)) return null;
  const v = await vault(), version = v.version;
  if (!v.autoFill) return null;
  const page = new URL(sender.url);
  const candidates = v.items.filter(item => bw.matchesAutoFill(item, page, v.autoFillMatch));
  if (candidates.length !== 1 || candidates[0].reprompt) return null;
  const item = candidates[0];
  const tab = await chrome.tabs.get(sender.tab.id).catch(() => null);
  const key = `${item.a}:key`, slot = `pending:${sender.tab.id}`;
  const passwordStep = request.kind === 'login' && request.passwordOnly === true;
  const stored = await session.get(passwordStep ? [key, slot] : key);
  if (!stored[key] || version !== stateVersion || tab?.url !== sender.url || tab.pendingUrl) return null;
  const step = stored[slot];
  if (passwordStep && step && !step.key && step.frameId === sender.frameId && step.origin === page.origin
    && typeof step.username === 'string' && step.username && step.at <= Date.now() && Date.now() - step.at < 60e3
    && (step.registration || step.username !== item.username)) return null;
  if (request.kind === 'username') {
    if (!await vaultItemIsCurrent(local, item, true)) return null;
    const [open, preferences] = await Promise.all([session.get(key), local.get(autoFillSettings)]);
    if (open[key] !== stored[key] || !sameAutoFillPolicy(preferences, v) || version !== stateVersion) return null;
    return { username: item.username, password: '' };
  }
  const selected = await readSelected(item, 'password', v, true);
  if (!selected) return null;
  const currentTab = await chrome.tabs.get(sender.tab.id).catch(() => null);
  if (currentTab?.url !== sender.url || currentTab.pendingUrl || !await selected.current()) return null;
  return { username: item.username, password: selected.data.password };
}

// Keep the username step across worker suspension and same-origin navigation.
// Messages from successive steps in one tab must see each other's completed storage writes.
const tabJobs = new Map();
function inTab(tabId, fn) {
  const job = (tabJobs.get(tabId) || Promise.resolve()).then(fn);
  const tail = job.catch(() => {});
  tabJobs.set(tabId, tail);
  tail.then(() => { if (tabJobs.get(tabId) === tail) tabJobs.delete(tabId); });
  return job;
}
// A lock may have finished in another window before its storage change event
// reaches the worker. Serialize the final check and the save handoff with it.
function storeOfferState(v, hostname, write, target) {
  return withStateLock(async () => {
    if (v.version !== stateVersion) return false;
    const accounts = target ? v.accounts.filter(a => a.id === target.a) : v.accounts;
    const cipher = target && `${target.a}:c:${target.id}`;
    const [current, open] = await Promise.all([
      local.get(cipher ? ['accounts', 'neverSave', cipher] : ['accounts', 'neverSave']), session.get(accounts.map(a => `${a.id}:key`)),
    ]);
    if (cipher && (!current[cipher] || current[cipher].edit === false || current[cipher].revisionDate !== target.rev)) return false;
    const eligible = accounts.filter(a => sessionKeyBytes(open[`${a.id}:key`]) &&
      current.accounts?.some(other => other.id === a.id && other.server === a.server && other.protectedKey === a.protectedKey));
    if (v.version !== stateVersion || !eligible.length || (Array.isArray(current.neverSave) && current.neverSave.includes(hostname))) return false;
    await write(eligible.map(a => a.id));
    return true;
  });
}
async function submitted(sender, credentials) {
  let { username, password, previousPassword } = credentials;
  const tabId = sender.tab.id, page = new URL(sender.url), origin = page.origin;
  // A JavaScript submit handler can change history before the fallback sends.
  // Only the path can come from that snapshot. The browser supplies the origin.
  if (typeof credentials.loginPath === 'string' && credentials.loginPath.startsWith('/')) page.pathname = credentials.loginPath;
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
  if (old) await session.remove(slot);
  const v = await vault();
  if (!v.open || v.neverSave.includes(page.hostname)) return;
  if (!password) return storeOfferState(v, page.hostname, () => session.set({ [slot]: { at: now, username, origin, frameId: sender.frameId, registration } }));
  if (registration && previousPassword) return;

  const logins = forSite(v, page.href);
  // Filter by site and username before comparing passwords. Without an old
  // password, multiple matches cannot yield a safe update target.
  const candidates = registration ? logins.filter(i => (i.username || '') === username && hasSavedOrigin(i, sender.url))
    : logins.filter(i => !username || i.username?.toLowerCase() === username.toLowerCase());
  if (candidates.some(item => item.viewPassword === false)) return;
  if (!registration && !previousPassword && candidates.length > 1) return;
  let target;
  for (const item of candidates) {
    const selected = await readSelected(item, 'password', v);
    if (!selected) return;
    const saved = selected.data.password;
    if (!registration && previousPassword && previousPassword !== saved) continue;
    if (password === saved) return;
    if (registration) continue;
    if (target) return;
    target = item;
  }
  if (previousPassword && !target) return;
  const offer = target ? { kind: 'update', a: target.a, id: target.id, rev: target.rev, uriStamp: target.uriStamp } : { kind: 'add' };
  const title = typeof credentials.title === 'string' ? credentials.title.trim().slice(0, 512) : '';
  // Capture the submitting document, even if the tab has already navigated.
  // Query strings and fragments may carry one-time login tokens.
  const url = origin + page.pathname;
  await storeOfferState(v, page.hostname, accountIds => enqueuePendingSave(session, { ...offer, accountIds, at: now, tabId, origin, url,
    name: title || page.hostname, username: username || target?.username || '', password }), target);
}
chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.url || info.status === 'complete') badge(tabId, tab.url);
  if (https(info.url)) chrome.tabs.sendMessage(tabId, { bwliteRecheck: true }, { frameId: 0 }).catch(() => {});
});
chrome.tabs.onRemoved.addListener(tabId => inTab(tabId, () => session.remove(`pending:${tabId}`)));

// --- messages from inpage.js / bridge.js -----------------------------------------------

// WebAuthn says to ignore unknown transports and descriptors of an unknown type (popup.js ids() skips those).
const validDescriptor = (d) => d && typeof d === 'object' && typeof d.id === 'string' && d.id.length > 0 && d.id.length < 1000
  && (d.transports === undefined || Array.isArray(d.transports) && d.transports.every((t) => typeof t === 'string'));
const supportedPasskeyOptions = (kind, o) => {
  // The platform authenticator supports discoverable credentials and master-password verification.
  const preference = kind === 'get' ? o.userVerification : o.authenticatorSelection?.userVerification;
  if (preference !== undefined && !['required', 'preferred', 'discouraged'].includes(preference)) return false;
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
const toolbarSender = sender => sender.id === chrome.runtime.id && sender.url === chrome.runtime.getURL('popup.html')
  && (sender.frameId === undefined || sender.frameId === 0);
async function acknowledgeSaveReminder(sender) {
  if (!toolbarSender(sender) || sender.tab?.id >= 0) return null;
  if (chrome.runtime.getContexts && sender.documentId) {
    const views = await chrome.runtime.getContexts({ contextTypes: ['POPUP'], documentIds: [sender.documentId] });
    if (!views.length) return null;
  }
  // Snapshot under the queue's lock; a subsequent submission gets a fresh ID
  // and can start its own alert without removing anything the user is reviewing.
  await withStateLock(async () => {
    const { saveQueue = [], seenSaveIds = [] } = await session.get(['saveQueue', 'seenSaveIds']);
    const seen = new Set(seenSaveIds);
    if (saveQueue.some(id => !seen.has(id))) await session.set({ seenSaveIds: saveQueue });
  });
  return { ok: true };
}
async function generatorHistory(request, sender) {
  if (!toolbarSender(sender)) return null;
  const { accountId: id, protectedKey, op, entry, id: entryId, status, source } = request;
  if (source != null && (op !== 'add' || !requestId(source.id))) return null;
  if (!accountId(id) || !['add', 'list', 'mark', 'clear'].includes(op)) return null;
  if (op === 'add' && (!requestId(entry?.id) || !['password', 'passphrase', 'username'].includes(entry.mode)
    || typeof entry.value !== 'string' || !entry.value.length || entry.value.length > 1024
    || !Number.isSafeInteger(entry.createdAt) || !Number.isFinite(new Date(entry.createdAt).getTime()))) return null;
  if (op === 'mark' && (!requestId(entryId) || (status !== true && status !== null))) return null;

  return withStateLock(async () => {
    const slot = `${id}:generatorHistory`, keySlot = `${id}:key`;
    const localKeys = op === 'clear' ? ['accounts'] : ['accounts', slot];
    const sourceSlot = source && id + ':c:' + source.id;
    if (sourceSlot) localKeys.push(sourceSlot);
    const [stored, open] = await Promise.all([local.get(localKeys), session.get(keySlot)]);
    const account = stored.accounts?.find(a => a?.id === id);
    const key = sessionKeyBytes(open[keySlot]);
    if (!account || account.protectedKey !== protectedKey || !key) return null;
    if (sourceSlot) {
      const raw = stored[sourceSlot];
      if (!raw || raw.type !== 1 || raw.id !== source.id || raw.deletedDate || raw.reprompt === 1 ||
          raw.viewPassword === false || raw.edit === false || raw.revisionDate !== source.rev) return null;
    }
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
    : m?.bwliteReviewOpened === true ? acknowledgeSaveReminder(sender)
    : m?.bwliteSaveLogin && toolbarSender(sender) ? saveManualLogin(local, session, m.bwliteSaveLogin)
    : m?.bwliteCommitPending && toolbarSender(sender) ? commitPendingSave(local, session, m.bwliteCommitPending)
    : m?.bwlitePendingDraft && toolbarSender(sender) ? updatePendingDraft(session, m.bwlitePendingDraft.id, m.bwlitePendingDraft.draft).then(ok => ({ ok }))
    : m?.bwliteAuto && webSender ? inTab(sender.tab.id, () => autoLogin(sender, m.bwliteAuto))
    : m?.bwliteMenu === true && webSender ? menu(sender, m.username)
    : typeof m?.bwliteFillKey === 'string' && m.bwliteFillKey.length < 200 && webSender ? fillFromMenu(m.bwliteFillKey, sender)
    : m?.bwliteSubmit && webSender ? inTab(sender.tab.id, () => submitted(sender, m.bwliteSubmit)).then(() => null)
    : m?.bwliteUsed && typeof m.bwliteUsed.a === 'string' && m.bwliteUsed.a.length < 65
      && typeof m.bwliteUsed.id === 'string' && m.bwliteUsed.id.length < 200 ? markUsed(m.bwliteUsed)
    : null;
  if (!job) return;
  job.then(reply, () => reply(null));
  return true;
});

// The field menu receives display metadata. A click requests credentials for the matching frame.
async function menu(sender, username) {
  if (!http(sender.url)) return [];
  const v = await vault();
  const page = new URL(sender.url);
  const multi = v.accounts.length > 1;
  const typed = typeof username === 'string' && username.length <= 512 ? username.trim() : '';
  const query = typed.toLowerCase();
  const usernameStrength = saved => {
    if (!query || !saved) return 0;
    const normalized = saved.toLowerCase();
    return saved === typed ? 3 : normalized === query ? 2 : normalized.startsWith(query) ? 1 : 0;
  };
  return forSite(v, sender.url).filter(i => !i.reprompt && bw.allowsFillTransport(i, sender.url, v.equiv.get(i.a)))
    .map(item => ({ item, user: usernameStrength(item.username), match: bw.bestMatchingUri(item, page, v.equiv.get(item.a)) }))
    .sort((a, b) => b.user - a.user || (b.match?.strength ?? 0) - (a.match?.strength ?? 0)).slice(0, 8).map(({ item: i, match }) => ({
      k: `${i.a}:${i.id}`, username: i.username, uri: match?.uri, name: multi ? `${i.name} · ${v.accounts.find(a => a.id === i.a)?.label}` : i.name,
    }));
}

async function fillFromMenu(k, sender) {
  const v = await vault();
  const version = v.version;
  const item = v.items.find((i) => `${i.a}:${i.id}` === k);
  if (!item || item.reprompt || version !== stateVersion || !http(sender.url) || !bw.matches(item, sender.url, v.equiv.get(item.a))
    || !bw.allowsFillTransport(item, sender.url, v.equiv.get(item.a))) return null;
  const selected = await readSelected(item, 'fill', v);
  if (!selected) return null;
  const { username, password, totp, fields } = selected.data;
  const code = totp ? (await bw.totp(totp).catch(() => null))?.code || null : null;
  if (!await markUsed(item, version) || !await selected.current()) return null;
  return { username, password, code, fields };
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
  const v = await vault(), version = v.version;
  if (!mayAnswer(v, kind, rpId)) return fallback;
  if (version !== stateVersion) return fallback;
  const key = crypto.randomUUID();
  // One window per tab; the lock makes check-and-set atomic against a page firing many requests at once. The window
  // closes itself at `expires` (page.js uses the same clamp plus slack), so a stale record frees the tab.
  const busy = await withStateLock(async () => {
    const requests = session.getKeys ? (await session.getKeys()).filter(k => k.startsWith('pk:')) : null;
    if (Object.entries(await session.get(requests)).some(([k, r]) => k.startsWith('pk:') && r?.tabId === tab.id && r.expires > Date.now())) return true;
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
    const r = await fetch(`https://${rpId}/.well-known/webauthn`, { credentials: 'omit', referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(5000) });
    return r.ok && r.headers.get('content-type')?.toLowerCase().includes('application/json') && bw.relatedOrigin(await r.json(), origin);
  } catch { return false; }
}

// No vaults: leave passkeys to the browser. Sign-in: skip the window when every vault is open and none has a
// passkey for the site (e.g. it wants a security key).
function mayAnswer(v, kind, rpId) {
  if (kind === 'create' || !v.accounts.length) return v.accounts.length > 0;
  return v.open < v.accounts.length || v.items.some((i) => i.passkeys?.some((p) => typeof p.rpId === 'string' && p.rpId.toLowerCase() === rpId));
}
