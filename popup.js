import * as bw from './bw.js';
import { cacheSavedCipher, cipherPlacement, clearLegacyLists, readVaultIndex, readVaultItem, vaultItemIsCurrent, writeVaultList, writeVaultSummary } from './vault-cache.js';
import { fillTab, findFillSites, loginsBySite, prepareManualFill, fillManualSelection } from './autofill.js';
import { withStateLock, mutateAccounts, readAccountsWithoutLegacyTrust, vaultApiSession } from './coord.js';
import { removePendingSave } from './pending-saves.js';
import { encryptedLoginOptions, readLoginOptions } from './login-options.js';
import { loginReviewFields, normalizeLoginReviewDraft } from './login-review-fields.js';
import { t, errorText } from './i18n/messages.js';

document.documentElement.lang = t('interfaceLanguage');
const app = document.getElementById('app');
const local = chrome.storage.local, session = chrome.storage.session; // session = memory only, gone when the browser quits
const collator = new Intl.Collator();

// accounts: ordered list (the order is the autofill priority) of
//   { id, server, email, label, kdf, protectedKey, tokens, lastSync, persistKey? }
// Per account in local storage: `${id}:index8` (encrypted search metadata), `${id}:ids`,
// `${id}:profile`, `${id}:eq` (equivalent domain groups), `${id}:c:${cipherId}` (raw).
// Session storage holds the unlock key and searchable summaries. Read secrets from the selected cipher.
let st, accounts = [], keys = Object.create(null), lists = Object.create(null), vault = [], equiv = new Map(), tab, host, pageUrl, query = '';
// Passkey requests open a dedicated window. Pending logins are reviewed in the ordinary toolbar popup.
const [mode, modeKey] = location.hash.slice(1).split('=');
let fileSendRequest = !mode && location.search && new URLSearchParams(location.search).get('sendFile');
let pk, sv, tabSites = [];
let reviewRead = 0, pendingBarRead = 0;
let generatorState;
let editingItem;
let sendAccountId;
const replacingSessionKeys = new Map();
const signingOut = new Set();

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v != null && v !== false) el[k] = v;
  }
  el.append(...kids.flat().filter((k) => k != null && k !== false && k !== '' && k !== 0)); // `n && node` children
  return el;
}
const field = (label, el) => h('label', {}, label, el);
const brand = () => h('span', { className: 'brand' }, 'bw lite+');
const title = (text) => h('h1', {}, text, themeButton());
const newId = () => crypto.randomUUID().slice(0, 8);
const keyBytes = bw.vaultKeyBytes;
function dropAccountKey(id) {
  if (keys[id]) bw.clearKey(keys[id]);
  delete keys[id];
  delete lists[id];
}
const validAccount = (a) => {
  // An older HTTP vault remains available offline. The network boundary enforces current TLS rules.
  if (!a || !/^[\w-]{1,64}$/.test(a.id) || typeof a.server !== 'string' || typeof a.email !== 'string') return false;
  try { return /^https?:$/i.test(new URL(a.server).protocol); } catch { return false; }
};
const normalizedAccounts = (list) => {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).filter((a) => validAccount(a) && !seen.has(a.id) && seen.add(a.id));
};
// Keep object identity for buttons/forms while adopting a current storage snapshot.
const adoptAccounts = (next) => {
  const old = new Map(accounts.map((a) => [a.id, a]));
  accounts = normalizedAccounts(next).map((raw) => {
    const a = old.get(raw.id);
    if (!a) return raw;
    // A storage snapshot is authoritative. Remove fields omitted by it so a
    // stale persisted key cannot survive a lock or removal in another window.
    for (const key of Object.keys(a)) if (!Object.prototype.hasOwnProperty.call(raw, key)) delete a[key];
    return Object.assign(a, raw);
  });
  if (st) st.accounts = accounts;
  return accounts;
};
const acct = (id) => accounts.find((a) => a.id === id);
const unlocked = () => accounts.filter((a) => keys[a.id]);
const locked = () => accounts.filter((a) => !keys[a.id]);
const rank = (id) => accounts.findIndex((a) => a.id === id);

// Account changes are patches against the latest storage value. No popup writes
// its old complete array back after another popup has changed it.
const updateAccounts = (mutate) => mutateAccounts(local, async (current) => normalizedAccounts(await mutate(normalizedAccounts(current))))
  .then((next) => adoptAccounts(next));
const update = (a, patch) => updateAccounts((list) => list.map((x) => x.id === a.id ? { ...x, ...patch } : x));
const sess = a => vaultApiSession(a, local, updateAccounts, adoptAccounts);
const accountTask = (a, fn) => withStateLock(async () => {
  const latest = normalizedAccounts((await local.get('accounts')).accounts);
  if (!latest.some((x) => x.id === a.id)) return;
  adoptAccounts(latest);
  const current = acct(a.id);
  const cached = await session.get(`${a.id}:key`);
  if (!keys[a.id] || bw.b64(keys[a.id]) !== cached[`${a.id}:key`]) return;
  return fn(current);
});
// One color per vault, by its place in the vault order.
const COLORS = ['#4f9dff', '#f0a03c', '#3fbf7f', '#c678dd', '#e5605a'];
const vaultTag = (id) => h('span', { className: 'vault', title: t('vault') }, h('i', { style: `background: ${COLORS[rank(id) % COLORS.length]}` }), h('span', {}, acct(id)?.label));
// used: { 'account:cipher': time of last fill or passkey sign-in }, kept on this computer only, like Bitwarden's last used.
const markUsed = (i) => {
  if (mode === 'pk' && !pk) return Promise.resolve();
  st.used = { ...(st.used && typeof st.used === 'object' ? st.used : {}), [`${i.a}:${i.id}`]: Date.now() };
  return chrome.runtime.sendMessage({ bwliteUsed: { a: i.a, id: i.id } }).catch(() => {});
};
const byName = (a, b) => collator.compare(a.name, b.name) || collator.compare(a.username, b.username);

// Night (default) / day toggle; the choice is a per-browser convenience, so localStorage is enough.
const currentTheme = () => document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
function setTheme(theme) {
  const root = document.documentElement;
  if (theme === 'light') root.dataset.theme = 'light';
  else delete root.dataset.theme;
  try { localStorage.theme = theme; } catch {}
}

function themeButton() {
  const label = () => t(currentTheme() === 'light' ? 'night' : 'day');
  const b = h('button', {
    type: 'button', className: 'link', title: t('toggleTheme'),
    onclick: () => {
      setTheme(currentTheme() === 'light' ? 'dark' : 'light');
      b.textContent = label();
    },
  }, label());
  return b;
}

// Disables the button while fn runs and shows any error under the form.
async function run(btn, err, fn) {
  btn.disabled = true;
  err.textContent = '';
  try {
    await fn();
  } catch (e) {
    err.textContent = errorText(e);
  } finally {
    btn.disabled = false;
  }
}

async function start() {
  if (window !== top || (mode && mode !== 'pk')) return window.close();
  if (!mode && !location.search && chrome.extension?.getViews?.({ type: 'popup' })?.includes(window)) {
    void chrome.runtime.sendMessage({ bwliteReviewOpened: true }).catch(() => {});
  }
  let s;
  [st, s, [tab]] = await Promise.all([
    local.get(['accounts', 'used', 'deviceId', 'neverLock', 'autoFill', 'autoFillMatch', 'generatorPreferences',
      'server', 'email', 'kdf', 'protectedKey', 'tokens', 'persistKey']),
    mode === 'pk' ? session.get(`pk:${modeKey}`) : {}, chrome.tabs.query({ active: true, currentWindow: true })]);
  await clearLegacyLists(session, normalizedAccounts(st.accounts).map(a => a.id), local);
  if (mode === 'pk') {
    if (!(pk = s[`pk:${modeKey}`])) return window.close();
    if (!['create', 'get'].includes(pk.kind) || typeof pk.id !== 'string' || !Number.isInteger(pk.tabId)
      || typeof pk.origin !== 'string' || !pk.options || typeof pk.options !== 'object') {
      session.remove(`pk:${modeKey}`);
      return window.close();
    }
    tab = { id: pk.tabId, url: pk.origin };
    addEventListener('pagehide', () => answer(CANCEL)); // closing the window cancels
    pkTimer = setTimeout(() => answer(TIMEOUT), pk.expires - Date.now()); // a missing expires times out at once
  }
  pageUrl = /^https?:\/\//i.test(tab?.url) ? tab.url : null;
  host = pageUrl && new URL(pageUrl).hostname;
  if (!mode && pageUrl) tabSites = await findFillSites(tab);
  if (!st.accounts && st.protectedKey) await migrate();
  const rawAccounts = st.accounts;
  accounts = normalizedAccounts(rawAccounts);
  // Persisted keys are restored under the same state lock as lock/removal.
  // Re-read each account before publishing a key so a suspended decrypt cannot
  // resurrect an account that another popup just removed.
  await withStateLock(async () => {
    const latest = normalizedAccounts(await readAccountsWithoutLegacyTrust(local));
    adoptAccounts(latest);
    const currentSession = await session.get(accounts.map(a => `${a.id}:key`));
    for (const a of accounts) {
      const sessionKey = keyBytes(currentSession[`${a.id}:key`]);
      const key = sessionKey || keyBytes(a.persistKey);
      if (!key) continue;
      keys[a.id] = key;
      if (!sessionKey) await session.set({ [`${a.id}:key`]: bw.b64(key) });
    }
    if (!Array.isArray(rawAccounts) || accounts.length !== rawAccounts.length) {
      const clean = normalizedAccounts(accounts);
      await local.set({ accounts: clean });
      adoptAccounts(clean);
    }
  });
  if (fileSendRequest) history.replaceState(null, '', chrome.runtime.getURL('popup.html'));
  if (!accounts.length) return loginView();
  if (!unlocked().length) return unlockView();
  const problems = await loadVaults();
  await loadEquiv();
  await openUnlockedView();
  if (problems) status(problems);
  if (!mode) refreshStale();
}

// 0.1/0.2 stored one account in flat keys. Move it into the accounts list; its cached vault is re-synced.
async function migrate() {
  return withStateLock(async () => {
    const latest = await local.get(['accounts', 'server', 'email', 'kdf', 'protectedKey', 'tokens', 'persistKey',
      'deviceId', 'neverLock', 'autoFill', 'autoFillMatch', 'generatorPreferences']);
    if (Array.isArray(latest.accounts)) return;
    const a = { id: newId(), server: latest.server, email: latest.email, label: latest.email, kdf: latest.kdf,
      protectedKey: latest.protectedKey, tokens: latest.tokens };
    if (latest.neverLock && latest.persistKey) a.persistKey = latest.persistKey;
    const migrated = { deviceId: latest.deviceId, neverLock: latest.neverLock, accounts: [a] };
    if (latest.autoFill !== undefined) migrated.autoFill = latest.autoFill;
    if (latest.autoFillMatch !== undefined) migrated.autoFillMatch = latest.autoFillMatch;
    if (latest.generatorPreferences !== undefined) migrated.generatorPreferences = latest.generatorPreferences;
    await local.clear();
    await local.set(migrated);
    st = migrated;
    await session.clear();
  });
}

// "Never lock" (like Bitwarden's Never timeout) also keeps the key in local storage so it survives a browser restart.
async function setKey(a, key, fields, expectedWrapper = a.protectedKey, matchesNewVault) {
  return withStateLock(async () => {
    const latest = normalizedAccounts((await local.get('accounts')).accounts);
    const existing = latest.find(x => x.id === a.id && x.server === a.server && x.email === a.email && x.protectedKey === expectedWrapper);
    if (matchesNewVault && latest.some(row => row.id === a.id || matchesNewVault(row))) throw new Error(t('loginChanged'));
    if (!matchesNewVault && !existing) {
      throw new Error(t('vaultLockedForFill'));
    }
    adoptAccounts(latest);
    const k = bw.b64(key);
    const upgraded = !!existing && fields?.requireUriChecksums === true && !existing.requireUriChecksums;
    const { neverLock } = await local.get('neverLock');
    const row = { ...(existing || a), ...fields };
    if (existing && row.protectedKey !== existing.protectedKey) delete row.generatorPolicies;
    if (neverLock) row.persistKey = k;
    else delete row.persistKey;
    const next = matchesNewVault ? [...latest, row] : latest.map(x => x.id === a.id ? row : x);
    const keySlot = `${a.id}:key`;
    if (matchesNewVault) {
      // Startup and background readers must never see a first sign-in as a locked account.
      await session.set({ [keySlot]: k });
      try { await local.set({ accounts: next }); }
      catch (error) {
        await session.remove(keySlot).catch(() => {});
        throw error;
      }
      keys[a.id] = key;
      adoptAccounts(next);
      return acct(a.id);
    }
    const oldKey = (await session.get(keySlot))[keySlot];
    if (oldKey !== k || upgraded) {
      // Other windows must revoke the old session. This window is installing its replacement.
      if (oldKey !== undefined) replacingSessionKeys.set(keySlot, oldKey);
      try { await session.remove([keySlot, `${a.id}:summary8`, `${a.id}:summary`, `${a.id}:list`]); }
      catch (error) {
        replacingSessionKeys.delete(keySlot);
        throw error;
      }
    }
    if (keys[a.id] && keys[a.id] !== key) dropAccountKey(a.id);
    const changes = { accounts: next };
    if (upgraded) {
      const slot = a.id + ':profile';
      const stored = (await local.get(slot))[slot];
      changes[a.id + ':index8'] = null;
      if (stored) changes[slot] = { ...stored, requireUriChecksums: true };
      delete lists[a.id];
    }
    await local.set(changes);
    adoptAccounts(next);
    await session.set({ [keySlot]: k });
    keys[a.id] = key;
    return acct(a.id);
  }).catch(error => {
    if (keys[a.id] !== key) bw.clearKey(key);
    throw error;
  });
}

async function setList(a, items, changes, obsolete = []) {
  if (acct(a.id) !== a || !keys[a.id]) return;
  await writeVaultList(local, session, a.id, keys[a.id], items, changes, obsolete);
  lists[a.id] = items;
}

function merge() {
  const parts = unlocked().map((a) => Array.isArray(lists[a.id]) ? lists[a.id] : []);
  vault = parts.length === 1 ? parts[0] : parts.flat().sort(byName);
}

// Loads every unlocked account that isn't loaded yet; one failing account doesn't block the others.
async function loadVaults() {
  const todo = unlocked().filter((a) => !lists[a.id]);
  const res = await Promise.allSettled(todo.map((a) => accountTask(a, () => loadAccount(a)).then((r) => r === 'sync' && syncAccount(a))));
  merge();
  return failures(todo, res);
}

async function loadAccount(a) {
  if (acct(a.id) !== a || !keys[a.id]) return;
  const cached = await latestList(a, true);
  if (!cached) return 'sync'; // loadVaults syncs it after the lock is released
  lists[a.id] = cached;
}

const loadEquiv = async () => {
  const stored = await local.get(accounts.map((a) => `${a.id}:eq`));
  equiv = new Map(accounts.map((a) => [a.id, bw.equivalents(stored[`${a.id}:eq`])]));
  return equiv;
};

const failures = (todo, res) =>
  res.map((r, i) => r.status === 'rejected' && `${todo[i].label}: ${errorText(r.reason)}`).filter(Boolean).join('\n');

// Sync button / Ctrl+S, refreshStale() on open, and an account with no local data yet. Unchanged items aren't decrypted again.
// The download runs outside the state lock so background.js (autofill, badge) isn't blocked while it waits on the network.
const syncAccount = (a, { force = true, skipTokenRefresh = false } = {}) => withStateLock(async () => {
  if (acct(a.id) !== a || !keys[a.id]) return;
  const key = keys[a.id], protectedKey = a.protectedKey, server = a.server, slot = a.id + ':generation';
  let refreshBefore = !skipTokenRefresh;
  // A save or deletion may commit during the download. Retry from that complete
  // generation rather than publishing the older response over the mutation.
  for (let attempt = 0; attempt < 2; attempt++) {
    const generation = (await local.get(slot))[slot];
    if (keys[a.id] !== key || a.protectedKey !== protectedKey || a.server !== server) return;
    const session = sess(a), started = Date.now();
    let unchanged = false;
    if (!force && a.lastSync > 0 && a.lastSync <= started && Array.isArray((await local.get(a.id + ':ids'))[a.id + ':ids'])) {
      const revision = await bw.api(session, '/accounts/revision-date');
      if (Number.isFinite(revision) && revision < 0) throw new Error(t('sessionExpired'));
      unchanged = Number.isFinite(revision) && revision <= a.lastSync;
    }
    const sync = unchanged ? null : await bw.api(session, '/sync', 'GET', undefined, undefined, { refreshBefore });
    if (!unchanged) refreshBefore = false;
    if (sync) await bw.checkSyncKey(sync, key);
    const conflicted = await accountTask(a, async () => {
      if (keys[a.id] !== key || a.protectedKey !== protectedKey || a.server !== server) return false;
      if (a.tokens?.access !== session.tokens?.access || a.tokens?.refresh !== session.tokens?.refresh
        || (await local.get(slot))[slot] !== generation) return true;
      if (sync) await syncAccountNow(a, sync, started);
      else {
        const next = normalizedAccounts((await local.get('accounts')).accounts)
          .map(row => row.id === a.id ? { ...row, lastSync: started } : row);
        await local.set({ accounts: next });
        adoptAccounts(next);
      }
      return false;
    });
    if (!conflicted) return;
  }
  throw new Error(t('loginChanged'));
}, 'bwlite:sync:' + a.id);
async function syncAccountNow(a, sync, started) {
  const p = `${a.id}:`;
  if (acct(a.id) !== a || !keys[a.id]) return;
  const prev = new Map((Array.isArray(lists[a.id]) ? lists[a.id] : []).map((i) => [i.id, i]));
  const stored = await local.get([`${p}ids`, `${p}profile`]);
  const securityVersion = keys[a.id].length === 64 ? 1 : await bw.syncSecurityVersion(sync.profile, keys[a.id]);
  if (securityVersion < (stored[`${p}profile`]?.securityVersion ?? 1)) throw new Error(t('vaultKeyChanged'));
  const profile = { privateKey: sync.profile.privateKey ?? sync.profile.accountKeys?.publicKeyEncryptionKeyPair?.wrappedPrivateKey,
    organizations: (sync.profile.organizations || []).map(({ id, key }) => ({ id, key })), securityVersion,
    requireUriChecksums: !!a.requireUriChecksums || bw.requiresUriChecksums(sync.profile) || bw.requiresUriChecksums(stored[`${p}profile`]) };
  const items = (await bw.listVault({ ...sync, profile }, keys[a.id], prev)).map((i) => ({ ...i, a: a.id }));
  if (acct(a.id) !== a || !keys[a.id]) return;
  const ids = sync.ciphers.map((c) => c.id), keep = new Set(ids);
  const old = Array.isArray(stored[`${p}ids`]) ? stored[`${p}ids`] : [];
  // raw ciphers stored one key per item so editing reads just the one it needs
  const obsolete = old.filter(id => !keep.has(id)).map(id => `${p}c:${id}`);
  const d = sync.domains || {};
  const eq = [...(d.equivalentDomains || []), ...(d.globalEquivalentDomains || []).filter((g) => !g.excluded).map((g) => g.domains)];
  // only what decrypting needs; the rest of the profile (hint, names, security stamp) stays off disk
  const policies = sync.policiesNew ?? sync.policies;
  const loginOptions = await encryptedLoginOptions(sync, keys[a.id]);
  const generatorPolicies = Array.isArray(policies) ? policies.filter(p => p?.type === 2 && p.enabled === true) : null;
  const next = normalizedAccounts((await local.get('accounts')).accounts)
    .map(row => row.id === a.id ? { ...row, lastSync: started, generatorPolicies, requireUriChecksums: profile.requireUriChecksums } : row);
  await setList(a, items, { accounts: next, [`${p}profile`]: profile, [`${p}loginOptions`]: loginOptions, [`${p}ids`]: ids, [`${p}eq`]: eq,
    [`${p}sends`]: sync.sends ?? [],
    ...Object.fromEntries(sync.ciphers.map(c => [`${p}c:${c.id}`, c])) }, obsolete);
  adoptAccounts(next);
  await loadEquiv();
}

// Opening or unlocking the popup syncs vaults last synced over 5 minutes ago, in the background, so a change made in another
// client (a new TOTP secret, a changed password) shows up without pressing sync.
async function refreshStale() {
  const stale = unlocked().filter((a) => Date.now() - (a.lastSync || 0) > 5 * 60e3);
  if (!stale.length) return;
  const res = await Promise.allSettled(stale.map(a => syncAccount(a, { force: false })));
  merge();
  const q = document.getElementById('search');
  if (!q) return; // an edit form or another view is open; it picks up the new data when it returns to the list
  const focused = document.activeElement === q, at = q.selectionStart;
  vaultView();
  const fresh = document.getElementById('search');
  if (focused) (fresh.focus(), fresh.setSelectionRange?.(at, at));
  const problems = failures(stale, res);
  if (problems) status(problems);
}

async function syncAll() {
  const todo = unlocked();
  const res = await Promise.allSettled(todo.map(a => syncAccount(a)));
  merge();
  const problems = failures(todo, res);
  if (document.getElementById('search')) {
    vaultView();
    if (problems) status(problems);
  } else if (problems) throw new Error(problems);
}

function vaultSyncTitle() {
  const last = Math.min(...unlocked().map(a => a.lastSync || 0));
  if (!last) return t('syncNow');
  const ago = Math.round((Date.now() - last) / 60e3);
  const lastSynced = ago < 1 ? t('justNow') : ago < 120 ? t('minutesAgo', ago) : t('hoursAgo', Math.round(ago / 60));
  return t('syncNowWithTime', lastSynced);
}

function vaultSyncButton(err, compact = false) {
  const label = t(compact ? 'sync' : 'syncAction');
  const button = h('button', {
    id: 'sync', type: 'button', className: compact ? 'quiet' : '', title: vaultSyncTitle(),
    onclick: () => {
      button.textContent = t('syncing');
      return run(button, err, syncAll).finally(() => {
        button.textContent = label;
        button.title = vaultSyncTitle();
      });
    },
  }, label);
  return button;
}

function loginView() {
  const server = h('input', { value: accounts.at(-1)?.server || 'https://vault.bitwarden.com', required: true, oninput: resetVerification });
  const email = h('input', { type: 'email', required: true, oninput: resetVerification });
  const pw = h('input', { type: 'password', required: true, oninput: resetVerification });
  const label = h('input', { placeholder: t('defaultLabel') });
  const code = h('input', { id: 'login-code', autocomplete: 'one-time-code', inputMode: 'numeric' });
  const remember = h('input', { type: 'checkbox', id: 'remember-two-factor' });
  const rememberField = h('label', { className: 'check' }, remember, t('rememberTwoFactor'));
  const codeLabel = h('label', { htmlFor: code.id });
  const codeLabels = { '2fa': 'authenticatorCode', email: 'emailCode', device: 'deviceCode' };
  const switchButton = h('button', { type: 'button', className: 'link', onclick: () => runVerification(async () => {
    showMethod(challenge.methods.find((other) => other !== method));
    if (method === 'email' && !emailSent) await sendEmail();
  }) }, t('switchVerificationMethod'));
  const emailButton = h('button', { type: 'button', className: 'link', onclick: () => runVerification(async () => {
    if (method === 'device') {
      await challenge.resendDevice();
      code.value = '';
    } else await sendEmail();
  }) });
  const codeField = h('div', { className: 'login-code', hidden: true },
    h('div', { className: 'inline' }, codeLabel, switchButton, emailButton), code, rememberField);
  const btn = h('button', { className: 'primary' }, t('logIn'));
  const cancel = h('button', { type: 'button', onclick: accountsView }, t('cancel'));
  const err = h('p', { className: 'err', role: 'alert' });
  let challenge, method, emailSent = false;

  function showMethod(next) {
    if (method !== next) code.value = '';
    method = next;
    codeField.hidden = !method;
    rememberField.hidden = method !== '2fa' && method !== 'email';
    if (rememberField.hidden) remember.checked = false;
    code.required = Boolean(method);
    if (!method) return;
    codeLabel.textContent = t(codeLabels[method]);
    switchButton.hidden = challenge.methods.length < 2;
    emailButton.hidden = method !== 'email' && (method !== 'device' || !challenge.resendDevice);
    emailButton.textContent = t(method === 'device' || emailSent ? 'resendEmailCode' : 'sendEmailCode');
  }

  function resetVerification() {
    challenge = undefined;
    emailSent = false;
    showMethod();
    err.textContent = '';
  }

  async function sendEmail() {
    await challenge.sendEmail();
    code.value = '';
    emailSent = true;
    emailButton.textContent = t('resendEmailCode');
  }

  function runVerification(action) {
    if (btn.disabled) return;
    return run(btn, err, async () => {
      const controls = [server, email, pw, code, remember, switchButton, emailButton, cancel];
      for (const control of controls) control.disabled = true;
      try { await action(); }
      finally {
        for (const control of controls) control.disabled = false;
        if (method) code.focus();
      }
    });
  }

  const form = h('form', { id: 'login-form',
    onsubmit: (e) => {
      e.preventDefault();
      const signingIn = viewVersion;
      const verification = method && { kind: method, value: code.value.trim(), remember: !rememberField.hidden && remember.checked === true };
      if (verification && !verification.value) return code.focus();
      return runVerification(async () => {
        const endpoint = bw.vaultServerUrl(server.value);
        const srv = endpoint.href.replace(/\/$/, ''), mail = email.value.trim();
        const sameVault = a => {
          if (a.email.toLowerCase() !== mail.toLowerCase()) return false;
          try { return bw.vaultServerUrl(a.server).href === endpoint.href; } catch { return false; }
        };
        adoptAccounts((await local.get('accounts')).accounts);
        // the same vault again (after a master password or KDF change elsewhere) is logged in again in place
        const old = accounts.find(sameVault);
        const expectedWrapper = old?.protectedKey;
        const trusted = old?.rememberedTwoFactorToken;
        if (!st.deviceId) await local.set({ deviceId: (st.deviceId = crypto.randomUUID()) }); // one id per install avoids new-device emails
        let r;
        try {
          r = verification && challenge?.continueLogin
            ? await challenge.continueLogin(pw.value, verification, trusted)
            : await bw.login(srv, mail, pw.value, st.deviceId, verification, trusted, local);
        } catch (e) {
          if (trusted && (e.methods?.some(m => m !== 'device') || e.messageId === 'unsupportedTwoFactor')) {
            await updateAccounts(list => list.map(a => a.id === old.id && a.rememberedTwoFactorToken === trusted
              ? { ...a, rememberedTwoFactorToken: null } : a));
          }
          if (!e.methods) {
            if (e.messageId === 'unsupportedTwoFactor') resetVerification();
            throw e;
          }
          const retrying = e.methods.includes(method);
          challenge = e;
          if (!e.methods.includes('email')) emailSent = false;
          showMethod(retrying ? method : e.methods[0]);
          if (method === 'email' && !emailSent) await sendEmail();
          if (retrying) err.textContent = t('invalidVerificationCode');
          return;
        }
        pw.value = '';
        code.value = '';
        btn.textContent = t('openingVault');
        const fields = { kdf: r.kdf, protectedKey: r.protectedKey, tokens: r.tokens };
        if (r.requireUriChecksums) fields.requireUriChecksums = true;
        if (verification?.remember) fields.rememberedTwoFactorToken = r.twoFactorToken || null;
        const draft = old || { id: newId(), server: srv, email: mail, label: label.value.trim() || mail };
        try {
          const a = await setKey(draft, r.userKey, fields, expectedWrapper, old ? undefined : sameVault);
          if (!verification?.remember && trusted && r.twoFactorToken && r.twoFactorToken !== trusted) {
            await updateAccounts(list => list.map(x => x.id === a.id && x.rememberedTwoFactorToken === trusted
              ? { ...x, rememberedTwoFactorToken: r.twoFactorToken } : x));
          }
          let syncError;
          try { await syncAccount(a, { skipTokenRefresh: true }); }
          catch (error) {
            syncError = errorText(error);
            await accountTask(a, () => loadAccount(a)).catch(() => {});
          }
          if (viewVersion !== signingIn) return;
          if (!keys[a.id]) return showAccountState();
          merge();
          await openUnlockedView();
          if (syncError) status(syncError);
        } finally {
          if (viewVersion === signingIn) {
            btn.textContent = t('logIn');
            resetVerification();
          }
        }
      });
    },
  },
    field(t('server'), server), field(t('email'), email), field(t('masterPassword'), pw), field(t('vaultLabel'), label), codeField,
    h('div', { className: 'inline' }, btn, accounts.length && cancel), err);
  showView(title(accounts.length ? t('addVault') : brand()), form);
  email.focus();
}

// One password box for every locked vault: each vault it opens unlocks, the rest stay locked.
function unlockView() {
  const todo = locked();
  const pw = h('input', { type: 'password', required: true });
  const btn = h('button', { className: 'primary' }, t('unlock'));
  const err = h('p', { className: 'err' });
  const form = h('form', { id: 'unlock-form',
    onsubmit: (e) => {
      e.preventDefault();
      run(btn, err, async () => {
        const opened = await Promise.all(todo.map(a => {
          const wrapper = a.protectedKey;
          return bw.unlock(pw.value, a.email, a.kdf, wrapper).then(k => setKey(a, k, undefined, wrapper)).then(() => true, e => e);
        }));
        if (!opened.includes(true)) throw new Error([...new Set(opened.map((e) => errorText(e)))].join('\n'));
        pw.value = '';
        const problems = await loadVaults();
        await openUnlockedView();
        if (problems) status(problems);
        refreshStale();
      });
    },
  },
    field(todo.length > 1 ? t('masterPasswordAll') : t('masterPassword'), pw),
    h('p', { className: 'muted' }, t('lockedVaults', new Intl.ListFormat(document.documentElement.lang).format(todo.map(a => a.label)))),
    h('div', { className: 'inline' }, btn,
      h('button', { type: 'button', onclick: () => logoutView(locked(), unlockView) }, t('logOut')),
      unlocked().length && h('button', { type: 'button', onclick: vaultView }, t('skip'))), err);
  showView(title(brand()), form, h('button', { className: 'link', onclick: mode ? accountsView : () => settingsView() }, t(mode ? 'vaults' : 'navSettings')));
  pw.focus();
}

function vaultAccountRow(a, showServer, err) {
  const alias = a.label !== a.email && a.label;
  const lockedLabel = !keys[a.id] && t('locked');
  const details = [a.email, showServer ? a.server : alias, lockedLabel].filter(Boolean).join(' · ');
  const title = [a.email, a.server, alias, lockedLabel].filter(Boolean).join(' · ');
  const remove = h('button', {
    type: 'button', className: 'quiet', title: t('removeVaultHint'),
    onclick: () => {
      if (remove.textContent === t('confirmAction')) return run(remove, err, () => removeAccount(a, () => {
        if (accounts.length) accountsView();
        else showAccountState();
      }));
      remove.textContent = t('confirmAction');
    },
  }, t('remove'));
  const forget = a.rememberedTwoFactorToken && h('button', {
    type: 'button', className: 'quiet', title: t('forgetTwoFactor'),
    onclick: () => {
      const focused = document.activeElement === forget;
      return run(forget, err, async () => {
        await update(a, { rememberedTwoFactorToken: null });
        if (!forget.isConnected) return;
        forget.remove();
        if (focused && document.activeElement === document.body) remove.focus();
      });
    },
  }, t('forgetDeviceButton'));
  return h('div', { className: 'row vault-account' },
    h('div', { className: 'info' }, h('span', { className: 'login-username', title }, details)),
    h('div', { className: 'actions' }, forget, remove));
}

function accountsView() {
  const err = h('p', { className: 'err', role: 'alert' });
  const byServer = new Map();
  for (const a of accounts) {
    const domain = new URL(a.server).hostname;
    if (!byServer.has(domain)) byServer.set(domain, []);
    byServer.get(domain).push(a);
  }
  const cards = [...byServer].map(([domain, group]) => h('section', { className: 'login-card vault-server-card', ariaLabel: domain },
    h('h2', { className: 'login-name' }, domain), group.map(a => vaultAccountRow(a,
      group.some(other => other !== a && other.email.toLowerCase() === a.email.toLowerCase()), err))));
  const content = [
    h('div', { className: 'list' }, cards),
    h('div', { className: 'inline' },
      h('button', { className: 'primary', onclick: loginView }, t('addVault')),
      mode && h('button', { onclick: () => (unlocked().length ? vaultView() : unlockView()) }, t('done'))), err,
  ];
  if (mode) showView(title(t('vaults')), ...content);
  else showSettingsPage(t('manageVaults'), () => vaultSettingsView('manage-vaults'), ...content);
}

function showSettingsPage(title, back, ...nodes) {
  const heading = h('h1', { className: 'settings-title', tabIndex: -1 }, title);
  const header = h('header', { className: 'settings-heading' }, heading,
    back && h('button', { type: 'button', className: 'link', onclick: back }, t('genBack')));
  const panel = h('div', { className: 'main-scroll settings-panel' }, header, ...nodes);
  if (!mode && unlocked().length) {
    showMainTab(back ? 'settings-page' : 'settings', [], panel);
  } else {
    showView(panel);
  }
  heading.focus();
}

const settingEnabled = key => key === 'autoFill' ? st.autoFill !== false : !!st.neverLock;

function settingToggle(key, label, err, save, hint) {
  const id = `setting-${key}`;
  const input = h('input', { id, type: 'checkbox', checked: settingEnabled(key), onchange: () => {
    const enabled = input.checked;
    const focused = document.activeElement === input;
    return run(input, err, async () => {
      await save(enabled);
      st[key] = enabled;
    }).finally(() => {
      input.checked = settingEnabled(key);
      if (focused && input.isConnected && document.activeElement === document.body) input.focus();
    });
  } });
  if (hint) input.setAttribute('aria-describedby', `${id}-hint`);
  return [h('label', { className: 'check settings-check' }, input, label),
    hint && h('p', { className: 'settings-hint', id: `${id}-hint` }, hint)];
}

const autoFillMatchOptions = {
  domain: ['matchDomain', 'autoFillMatchDomainHint'],
  hostname: ['autoFillMatchHostname', 'autoFillMatchHostnameHint'],
  host: ['matchHost', 'autoFillMatchHostHint'],
  hostPath: ['autoFillMatchHostPath', 'autoFillMatchHostPathHint'],
};

function updateAutoFillMatchSetting(select, hint) {
  const mode = bw.normalizeAutoFillMatch(st.autoFillMatch);
  select.value = mode;
  hint.textContent = t(autoFillMatchOptions[mode][1]);
}

function autoFillMatchSetting(err) {
  const id = 'setting-autoFillMatch';
  const hint = h('p', { id: `${id}-hint`, className: 'settings-hint' });
  const select = h('select', { id, onchange: () => {
    const autoFillMatch = select.value;
    const focused = document.activeElement === select;
    return run(select, err, async () => {
      await local.set({ autoFillMatch });
      st.autoFillMatch = autoFillMatch;
    }).finally(() => {
      updateAutoFillMatchSetting(select, hint);
      if (focused && select.isConnected && document.activeElement === document.body) select.focus();
    });
  } }, Object.entries(autoFillMatchOptions).map(([mode, [label]]) => h('option', { value: mode }, t(label))));
  select.setAttribute('aria-describedby', hint.id);
  updateAutoFillMatchSetting(select, hint);
  return h('div', { className: 'settings-match' }, h('label', { htmlFor: id }, t('defaultUriMatchDetection')), select, hint);
}

function setNeverLock(enabled) {
  return withStateLock(async () => {
    const latest = normalizedAccounts((await local.get('accounts')).accounts);
    const open = enabled ? await session.get(latest.map(a => `${a.id}:key`)) : {};
    const next = latest.map(a => {
      const copy = { ...a }, key = open[`${a.id}:key`];
      if (key) copy.persistKey = key;
      else delete copy.persistKey;
      return copy;
    });
    await local.set({ neverLock: enabled, accounts: next });
    adoptAccounts(next);
  });
}

function settingsLink(id, label, open, { disabled } = {}) {
  return h('button', { id, className: 'settings-link', type: 'button', disabled, onclick: open }, label,
    h('span', { className: 'settings-next', ariaHidden: 'true' }));
}

function settingsMenu(label, ...links) {
  return h('nav', { className: 'settings-menu', ariaLabel: label }, links);
}

function settingsView(focusId) {
  const links = settingsMenu(t('navSettings'),
    settingsLink('account-security', t('settingsSecurity'), securitySettingsView),
    settingsLink('autofill-settings', t('settingsAutofill'), autofillSettingsView),
    settingsLink('vault-settings', t('settingsVaultOptions'), vaultSettingsView),
    settingsLink('appearance-settings', t('settingsAppearance'), appearanceSettingsView));
  showSettingsPage(t('navSettings'), unlocked().length ? null : unlockView, links);
  if (typeof focusId === 'string') document.getElementById(focusId)?.focus();
}

function securitySettingsView() {
  const err = h('p', { className: 'err', role: 'alert' });
  showSettingsPage(t('settingsSecurity'), () => settingsView('account-security'),
    ...settingToggle('neverLock', t('neverLock'), err, setNeverLock, t('neverLockHint')), err,
    settingsMenu(t('settingsSecurity'), settingsLink('logout-settings', t('logOut'), () => logoutView(accounts, () => {
      securitySettingsView();
      document.getElementById('logout-settings')?.focus();
    }))));
}

function autofillSettingsView() {
  const err = h('p', { className: 'err', role: 'alert' });
  showSettingsPage(t('settingsAutofill'), () => settingsView('autofill-settings'),
    ...settingToggle('autoFill', t('autoFillHttps'), err, autoFill => local.set({ autoFill })), autoFillMatchSetting(err), err);
}

function appearanceSettingsView() {
  const theme = h('select', { id: 'setting-theme', onchange: () => setTheme(theme.value) },
    h('option', { value: 'dark' }, t('themeDark')), h('option', { value: 'light' }, t('themeLight')));
  theme.value = currentTheme();
  showSettingsPage(t('settingsAppearance'), () => settingsView('appearance-settings'),
    h('div', { className: 'settings-theme' }, h('label', { htmlFor: theme.id }, t('settingsTheme')), theme));
}

function vaultSettingsView(focusId) {
  const available = unlocked().length > 0;
  const err = h('p', { className: 'err', role: 'alert' });
  const menu = settingsMenu(t('settingsVaultOptions'),
    settingsLink('manage-vaults', t('manageVaults'), accountsView),
    settingsLink('import-vault', t('transferImport'), () => vaultTransferView('import'), { disabled: !available }),
    settingsLink('export-vault', t('transferExport'), () => vaultTransferView('export'), { disabled: !available }));
  const sync = available && vaultSyncButton(err);
  showSettingsPage(t('settingsVaultOptions'), () => settingsView('vault-settings'), menu, sync,
    !available && h('p', { className: 'settings-description' }, t('transferUnlockFirst')), err);
  if (typeof focusId === 'string') document.getElementById(focusId)?.focus();
}

async function vaultTransferView(action) {
  if (!unlocked().length) return;
  const body = h('div', {}, h('p', { className: 'settings-description', role: 'status' }, t('transferLoading')));
  showSettingsPage(t(action === 'import' ? 'transferImport' : 'transferExport'), () => vaultSettingsView(`${action}-vault`), body);
  const before = viewVersion;
  try {
    const { vaultTransferForm } = await import('./vault-transfer-view.js');
    if (viewVersion !== before || !unlocked().length) return;
    body.replaceChildren(vaultTransferForm(action, {
      h, available: unlocked(),
      accountContext: (id, current) => {
        const account = acct(id), key = keys[id];
        if (!account || !key) throw new Error(t('transferUnlockFirst'));
        const { server, protectedKey } = account;
        const authorize = async () => current() && account.server === server && account.protectedKey === protectedKey &&
          await keyIsCurrent(id, key) && current();
        return { account, key, authorize, session: sess(account), sync: async () => { await syncAccount(account); merge(); } };
      },
    }));
  } catch {
    if (viewVersion === before) body.replaceChildren(h('p', { className: 'err', role: 'alert' }, t('transferLoadFailed')));
  }
}

function logoutView(candidates, back) {
  if (!candidates.length) return showAccountState();
  const identity = a => [a.email, a.server].join(' · ');
  const select = candidates.length > 1 && h('select', { id: 'logout-account', required: true },
    h('option', { value: '', disabled: true }, t('transferSelectAccount')),
    candidates.map(a => h('option', { value: a.id }, identity(a))));
  if (select) select.value = '';
  const submit = h('button', { className: 'primary', type: 'submit' }, t('logOut'));
  const err = h('p', { className: 'err', role: 'alert' });
  const form = h('form', { className: 'logout-form', onsubmit: e => {
    e.preventDefault();
    if (submit.disabled) return;
    return run(submit, err, async () => {
      const account = acct(select ? select.value : candidates[0].id);
      if (!account) return showAccountState();
      if (select) select.disabled = true;
      try { await removeAccount(account); }
      finally { if (select) select.disabled = false; }
    });
  } }, select ? h('div', { className: 'transfer-input' }, h('label', { htmlFor: select.id }, t('transferSelectAccount')), select)
    : h('p', { className: 'logout-account' }, identity(candidates[0])),
  h('p', { className: 'settings-description' }, t('logOutHint')),
  h('div', { className: 'inline' }, submit), err);
  showSettingsPage(t('logOut'), back, form);
}

function showAccountState() {
  if (pk) return answer(CANCEL);
  if (!accounts.length) return loginView();
  return unlocked().length ? vaultView() : unlockView();
}

async function removeAccount(a, done = showAccountState) {
  const p = `${a.id}:`;
  const before = viewVersion;
  const accountSlots = async storage => (storage.getKeys ? await storage.getKeys() : Object.keys(await storage.get(null)))
    .filter(slot => slot.startsWith(p));
  signingOut.add(a.id);
  try {
    await withStateLock(async () => {
      const [{ accounts: current, used = {} }, localSlots, sessionSlots] = await Promise.all([
        local.get(['accounts', 'used']), accountSlots(local), accountSlots(session),
      ]);
      const latest = normalizedAccounts(current);
      const next = latest.filter(row => row.id !== a.id);
      // Revoke the account first so no other context can reopen its persisted key or refresh its tokens.
      if (latest.length !== next.length) await local.set({ accounts: next,
        used: Object.fromEntries(Object.entries(used || {}).filter(([slot]) => !slot.startsWith(p))) });
      adoptAccounts(next);
      dropAccountKey(a.id);
      generatorState = undefined;
      await Promise.all([local.remove(localSlots), session.remove(sessionSlots)]);
    });
  } finally { signingOut.delete(a.id); }
  merge();
  if (viewVersion === before) await done();
}

async function lockAll() {
  generatorState = undefined;
  await withStateLock(async () => {
    const stored = await local.get('accounts');
    const latest = normalizedAccounts(stored.accounts);
    // A single global lock avoids deadlocks between two windows locking the
    // same accounts in different orders.
    adoptAccounts(latest);
    for (const id of Object.keys(keys)) dropAccountKey(id);
    vault = [];
    const next = latest.map((a) => { const copy = { ...a }; delete copy.persistKey; return copy; });
    await local.set({ accounts: next }); // first, so background cannot reopen a persisted key in between
    adoptAccounts(next);
    await session.clear();
  });
  showAccountState();
}

async function latestList(a, restoreSession = false) {
  const slot = `${a.id}:summary8`;
  const stored = (await session.get(slot))[slot];
  if (stored != null) {
    try {
      const cached = JSON.parse(stored);
      if (bw.isVaultList(cached) && cached.every(i => i.a === a.id)) return cached;
    } catch {}
    await session.remove(slot);
  }
  const fromDisk = await readVaultIndex(local, a.id, keys[a.id]);
  if (restoreSession && fromDisk) await writeVaultSummary(session, a.id, JSON.stringify(fromDisk));
  return fromDisk;
}

async function keyIsCurrent(id, key) {
  if (!key || keys[id] !== key) return false;
  const slot = `${id}:key`;
  const [open, stored] = await Promise.all([session.get(slot), local.get('accounts')]);
  const a = acct(id);
  return keys[id] === key && open[slot] === bw.b64(key) && !!a &&
    stored.accounts?.some(other => other.id === id && other.server === a.server && other.protectedKey === a.protectedKey);
}

async function itemIsCurrent(item, key) {
  return await vaultItemIsCurrent(local, item) && await keyIsCurrent(item.a, key);
}

async function loadItem(i, purpose = 'full') {
  const key = keys[i.a], before = viewVersion;
  if (!await keyIsCurrent(i.a, key) || before !== viewVersion) throw new Error(t('vaultLockedForFill'));
  const item = await readVaultItem(local, i, key, purpose);
  if (!await itemIsCurrent(i, key) || before !== viewVersion) throw new Error(t('loginUnavailable'));
  return item;
}
const openEdit = async (i, confirmed) => (i.reprompt && !confirmed ? repromptView(i, () => openEdit(i, true).catch((e) => status(errorText(e)))) : editView(await loadItem(i, 'review')));

function passwordPrompt(label, verify, cancel) {
  const pw = h('input', { type: 'password', required: true });
  const btn = h('button', { className: 'primary' }, t('continueButton'));
  const err = h('p', { className: 'err' });
  const form = h('form', {
    onsubmit: (e) => {
      e.preventDefault();
      if (btn.disabled) return;
      return run(btn, err, async () => {
        const before = viewVersion;
        const password = pw.value;
        pw.value = '';
        await verify(password, () => viewVersion === before);
      });
    },
  }, field(label, pw), h('div', { className: 'inline' }, btn, h('button', {
    type: 'button', onclick: cancel,
  }, t('cancel'))), err);
  showView(title(brand()), form);
  pw.focus();
}

// Vault operations and passkey ceremonies verify the selected account locally.
function repromptView(i, next, label = t('masterPasswordFor', i.name || t('thisLogin'))) {
  const a = acct(i.a);
  passwordPrompt(label, async (password, current) => {
    const k = a && keys[a.id] && await bw.unlock(password, a.email, a.kdf, a.protectedKey);
    try {
      if (!k || !await keyIsCurrent(a.id, keys[a.id]) || bw.b64(k) !== bw.b64(keys[a.id])) throw new Error(t('wrongMasterPassword'));
    } finally { if (k) bw.clearKey(k); }
    if (!current()) return;
    if (mode !== 'pk') vaultView();
    await next();
  }, mode === 'pk' ? () => answer(CANCEL) : vaultView);
}

// Applies a saved cipher from the server's reply locally, no full sync needed.
async function storeCipher(a, raw) {
  if (acct(a.id) !== a || !keys[a.id]) return false;
  lists[a.id] = await cacheSavedCipher(local, session, a.id, keys[a.id], raw);
  merge();
  return true;
}

async function deleteItem(item) {
  const a = acct(item.a);
  if (!a || !keys[a.id]) return;
  await bw.deleteCipher(sess(a), item.id); // outside the lock, like syncAccount
  await accountTask(a, async () => {
    if (acct(a.id) !== a || !keys[a.id]) return;
    const p = `${a.id}:`;
    const stored = await local.get(`${p}ids`);
    const ids = Array.isArray(stored[`${p}ids`]) ? stored[`${p}ids`] : [];
    await setList(a, ((await latestList(a)) ?? []).filter((i) => i.id !== item.id),
      { [`${p}ids`]: ids.filter(id => id !== item.id) }, [`${p}c:${item.id}`]);
    merge();
    vaultView();
  });
}

// Manual edits are committed by the background worker so closing the popup
// after dispatch cannot interrupt cache publication or a collection assignment.
async function saveEditedLogin(a, item, value, key) {
  const { name, username, password, notes, totp, uris, review } = value;
  const { server, protectedKey } = a;
  const guard = item && { id: item.id, rev: item.rev, uriStamp: item.uriStamp, reprompt: !!item.reprompt,
    viewPassword: item.viewPassword, placement: cipherPlacement(item.raw), raw: { edit: item.raw.edit } };
  const pending = { changed: false };
  if (item) item.pendingManualSave = pending;
  try {
    const reply = await chrome.runtime.sendMessage({ bwliteSaveLogin: { accountId: a.id, server, protectedKey,
      item: guard, value: { name, username, password, notes, totp, uris, review } } }).catch(() => null);
    let current = false;
    if (reply?.ok || reply?.savedLogin || pending.changed) {
      try {
        current = await accountTask(a, async () => {
          if (a.server !== server || a.protectedKey !== protectedKey || !await keyIsCurrent(a.id, key)) return false;
          lists[a.id] = await latestList(a) ?? [];
          merge();
          return true;
        });
      } catch (error) {
        if (reply?.ok) throw Object.assign(new Error(t('loginSavedCacheError', errorText(error))), { savedLogin: true });
      }
    }
    if (!reply?.ok) {
      const message = reply?.error ? errorText(reply.error) : t('loginSaveUnconfirmed');
      const error = Object.assign(new Error(message), { savedLogin: !!(reply?.savedLogin || reply?.error?.savedLogin),
        unconfirmed: !reply?.error || reply.error.messageId === 'loginSaveUnconfirmed' });
      if (pending.changed && (editingItem === item || document.getElementById('search'))) vaultView();
      if (document.getElementById('search')) status(message);
      throw error;
    }
    if (current && document.getElementById('search')) vaultView();
    return !!current;
  } finally {
    if (item?.pendingManualSave === pending) delete item.pendingManualSave;
  }
}

async function saveItem(a, item, value, permitted = async () => true) {
  if (acct(a.id) !== a || !keys[a.id]) return false;
  if (item && (!item.raw || item.raw.edit === false)) throw new Error(item?.raw?.edit === false ? t('readOnlyLogin') : t('loginUnavailable'));
  const key = keys[a.id];
  if (value.review) return saveEditedLogin(a, item, value, key);
  const authorize = async () => acct(a.id) === a && await permitted()
    && (!item || await vaultItemIsCurrent(local, item)) && await keyIsCurrent(a.id, key);
  if (!await authorize()) return false;
  let raw;
  try {
    const profileSlot = a.id + ':profile';
    const profile = (await local.get(profileSlot))[profileSlot] ?? value.profile;
    raw = await bw.saveCipher(sess(a), key, item, { ...value, profile }, authorize);
  } catch (e) {
    if (e.messageId === 'apiFailed' && e.messageArgs?.[2] === 409) throw new Error(t('loginChanged'));
    throw e;
  }
  if (typeof raw?.id !== 'string' || !raw.id || (item && raw.id !== item.id) || raw.type !== 1 || raw.deletedDate)
    throw new Error(t('loginSaveUnconfirmed'));
  return !!await accountTask(a, async () => await authorize() && await storeCipher(a, raw));
}

function status(msg) {
  const el = document.getElementById('status');
  if (el) el.textContent = msg;
}

async function copy(btn, text) {
  await navigator.clipboard.writeText(text);
  const old = btn.textContent;
  btn.textContent = t('copied');
  setTimeout(() => (btn.textContent = old), 1000);
}

async function fill(item, write, failureMessage = 'noLoginForm', verified = false) {
  const key = keys[item.a];
  if (!key) return status(t('vaultLockedForFill'));
  if (item.reprompt && !verified) return repromptView(item, () => fill(item, write, failureMessage, true));
  const before = viewVersion;
  const guard = async () => before === viewVersion && await itemIsCurrent(item, key) && before === viewVersion;
  try {
    const selected = await loadItem(item, 'fill');
    const code = selected.totp ? (await bw.totp(selected.totp).catch(() => null))?.code : null;
    const kind = await write(selected, code, guard);
    if (!kind) return status(t(failureMessage));
    if (!await guard()) return status(t('vaultLockedDuringFill'));
    await markUsed(item);
    if (code && kind !== 'register' && await guard()) await navigator.clipboard.writeText(code);
    window.close();
  } catch (error) { status(errorText(error)); }
}

let renderTimer, totpObserver, viewVersion = 0;
const visibleTotps = new Set();

function clearListWork() {
  clearTimeout(renderTimer);
  totpObserver?.disconnect();
  for (const button of visibleTotps) button._hide();
  visibleTotps.clear();
}

function renderView(nodes, mainTab) {
  editingItem = undefined;
  viewVersion++;
  clearListWork();
  if (mainTab) app.dataset.mainTab = mainTab;
  else delete app.dataset.mainTab;
  app.replaceChildren(...nodes);
}

function showView(...nodes) {
  renderView(nodes);
}

function showMainTab(active, actions, ...nodes) {
  const selected = active === 'settings-page' ? 'settings' : active;
  const bar = h('div', { className: 'bar' }, brand(), h('nav', {}, ...actions,
    h('button', { type: 'button', className: 'quiet', title: t('lockAllVaults'), onclick: lockAll }, t('lockButton'))));
  const button = (id, label, open) => h('button', {
    type: 'button', className: 'nav-' + id, ariaCurrent: selected === id ? 'page' : null,
    onclick: () => {
      if (active !== id) open();
    },
  }, label);
  const nav = h('nav', { className: 'main-nav', ariaLabel: t('navMain') },
    button('vault', t('navVault'), vaultView), button('generator', t('navGenerator'), generatorView),
    button('send', t('navSend'), sendView), button('settings', t('navSettings'), settingsView));
  renderView([bar, ...nodes, nav], selected);
}

// Hand each request to the background before returning to the UI so an
// accepted history write can finish even if the toolbar popup closes.
function generatorHistory(account, key) {
  const { id: accountId, protectedKey } = account;
  const request = async (op, data) => {
    if (keys[accountId] !== key) throw new Error(t('vaultClosedDuringSave'));
    const reply = await chrome.runtime.sendMessage({ bwliteGeneratorHistory: { accountId, protectedKey, op, ...data } });
    if (!reply?.ok || keys[accountId] !== key) throw new Error(t('genHistoryWriteError'));
    return reply.rows;
  };
  return {
    getHistory: () => request('list'),
    addHistory: (entry, source) => request('add', { entry, source }),
    markCopied: (id, status) => request('mark', { id, status }),
    clearHistory: () => request('clear'),
  };
}

async function generatorPolicies(account) {
  const read = async () => (await local.get('accounts')).accounts?.find(a =>
    a.id === account.id && a.server === account.server && a.protectedKey === account.protectedKey)?.generatorPolicies;
  let policies = await read();
  if (!Array.isArray(policies)) {
    // Upgrades need one sync before the generator can use the account's policies offline.
    await syncAccount(account);
    policies = await read();
    if (!Array.isArray(policies)) throw new Error(t('genPolicyUnavailable'));
  }
  return policies;
}

async function generatorView() {
  const account = unlocked()[0];
  if (mode || !account) return;
  const key = keys[account.id];
  if (generatorState?.accountId !== account.id) {
    generatorState = { accountId: account.id, preferences: structuredClone(st.generatorPreferences || {}) };
  }
  const state = generatorState;
  const panel = h('div', { className: 'main-scroll' });
  showMainTab('generator', [], panel);
  try {
    const [{ createGeneratorView }, policies] = await Promise.all([import('./generator-view.js'), generatorPolicies(account)]);
    if (!panel.isConnected || generatorState !== state) return;
    panel.append(createGeneratorView({ h, state, policies, website: host || '', ...generatorHistory(account, key),
      savePreferences: async preferences => {
        st.generatorPreferences = structuredClone(preferences);
        await local.set({ generatorPreferences: st.generatorPreferences });
      },
    }));
  } catch (e) {
    panel.replaceChildren(h('p', { className: 'err', role: 'alert' }, errorText(e)));
  }
}

function openUnlockedView() {
  const id = fileSendRequest;
  fileSendRequest = null;
  if (id && keys[id]) return sendView(id, 'file');
  return pk ? passkeyView() : vaultView();
}

async function sendView(accountId = sendAccountId, initialType) {
  const available = unlocked();
  const account = available.find(a => a.id === accountId) || available[0];
  if (mode || !account) return;
  sendAccountId = account.id;
  const { id, server, protectedKey } = account;
  const key = keys[id], keySlot = `${id}:key`, sendsSlot = `${id}:sends`;
  const cachedSends = async () => (await local.get(sendsSlot))[sendsSlot];
  const panel = h('div', { className: 'main-scroll' });
  showMainTab('send', [], panel);

  const current = () => panel.isConnected && keys[id] === key && acct(id)?.server === server && acct(id)?.protectedKey === protectedKey;
  const authorize = async () => {
    const [stored, open] = await Promise.all([local.get('accounts'), session.get(keySlot)]);
    return current() && open[keySlot] === bw.b64(key) &&
      stored.accounts?.some(a => a.id === id && a.server === server && a.protectedKey === protectedKey);
  };
  const updateSends = (sendId, row) => withStateLock(async () => {
    const [stored, { accounts: latest }] = await Promise.all([local.get(sendsSlot), local.get('accounts')]);
    if (!latest?.some(a => a.id === id && a.server === server && a.protectedKey === protectedKey)) return;
    const rows = stored[sendsSlot];
    if (!Array.isArray(rows)) return;
    const next = rows.filter(entry => entry?.id !== sendId);
    if (row) next.push(row);
    await local.set({ [sendsSlot]: next });
  }, `bwlite:sync:${id}`).catch(() => {});
  try {
    const [api, { createSendView }] = await Promise.all([import('./send.js'), import('./send-view.js')]);
    if (!panel.isConnected || !current()) return;
    const link = async item => {
      const result = await api.sendLink(server, item, key);
      if (!await authorize()) throw new Error(t('vaultClosedDuringSave'));
      return result;
    };
    const toolbar = chrome.extension.getViews({ type: 'popup' }).includes(window);
    panel.append(createSendView({
      h, accountId: id, accounts: available.map(({ id, label }) => ({ id, label })),
      onSelectAccount: sendView, initialType,
      openFileWindow: toolbar ? () => {
        const url = new URL(chrome.runtime.getURL('popup.html'));
        url.searchParams.set('sendFile', id);
        // Keep the file picker and upload alive when the toolbar popup loses focus.
        if (!chrome.windows?.create) return chrome.tabs.create({ url: url.href });
        return chrome.windows.create({ url: url.href, type: 'popup', width: 400, height: 640 });
      } : undefined,
      operations: {
        list: async refresh => {
          let rows = await cachedSends();
          if (refresh || rows === undefined) {
            if (!await authorize()) throw new Error(t('vaultClosedDuringSave'));
            await syncAccount(account);
            rows = await cachedSends();
          }
          const items = await api.listSends(rows, key, server);
          if (!await authorize()) throw new Error(t('vaultClosedDuringSave'));
          return items;
        },
        get: async item => api.readCachedSend(await cachedSends(), key, item, authorize),
        create: async (draft, source) => {
          let leaving = false;
          const onLeave = () => { leaving = true; };
          window.addEventListener('pagehide', onLeave);
          const allowed = () => !leaving && authorize();
          try {
            const sendSession = sess(account);
            const onSaved = row => updateSends(row.id, row);
            return await (source ? api.copyTextSend(sendSession, key, await cachedSends(), source, draft, allowed, onSaved) :
              api.createSend(sendSession, key, draft, allowed, onSaved));
          }
          finally { window.removeEventListener('pagehide', onLeave); }
        },
        remove: async item => {
          await api.deleteSend(sess(account), item.id, authorize);
          await updateSends(item.id);
        },
        openWebVault: () => chrome.tabs.create({ url: api.sendManagementUrl(server) }),
        link,
      },
    }));
  } catch (error) {
    if (panel.isConnected) panel.replaceChildren(h('p', { className: 'err', role: 'alert' }, errorText(error)));
  }
}

function totpButton(item) {
  // Retain a displayed code until its interval ends; the seed only lives during derivation.
  let displayCode, pending, retryAt = 0;
  const currentCode = async () => {
    const key = keys[item.a];
    const { totp } = await loadItem(item, 'totp');
    const now = Date.now();
    const { code, remaining } = await bw.totp(totp, now);
    if (!await itemIsCurrent(item, key)) throw new Error(t('vaultLockedForFill'));
    return { code, expires: Math.floor(now / 1000) + remaining };
  };
  const copyCode = async () => {
    await navigator.clipboard.writeText((await currentCode()).code);
    if (!b.isConnected) return status(t('copied'));
    b.textContent = t('copied');
    setTimeout(() => {
      if (b.textContent !== t('copied')) return;
      b.textContent = t('totpLabel');
      if (visibleTotps.has(b)) b._tick();
    }, 1000);
  };
  const b = h('button', { className: 'quiet totp', title: t('copyTotp'), onclick: () =>
    item.reprompt ? repromptView(item, copyCode) : copyCode().catch(e => status(errorText(e))) }, t('totpLabel'));
  if (item.reprompt) return b;
  const copied = t('copied');
  b._tick = async () => {
    if (pending || b.textContent === copied || Date.now() < retryAt) return;
    if (!displayCode || displayCode.expires <= Math.floor(Date.now() / 1000)) {
      pending = true;
      try {
        const fresh = await currentCode();
        if (!visibleTotps.has(b) || !b.isConnected) return;
        displayCode = fresh;
      } catch {
        if (visibleTotps.has(b)) {
          b.textContent = t('badTotp');
          retryAt = Date.now() + 30_000;
        }
        return;
      } finally { pending = false; }
    }
    if (b.textContent !== copied) b.textContent = t('totpRemaining', displayCode.code, displayCode.expires - Math.floor(Date.now() / 1000));
  };
  b._hide = () => { displayCode = undefined; retryAt = 0; b.textContent = t('totpLabel'); };
  totpObserver ??= new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting && target.isConnected) {
        visibleTotps.add(target);
        target._tick();
      } else { visibleTotps.delete(target); target._hide(); }
    }
  });
  totpObserver.observe(b);
  return b;
}
setInterval(() => visibleTotps.forEach(button => button._tick()), 1000);

function websiteHref(uri) {
  // A bare hostname may include a port. Other URI schemes and relative paths are display-only.
  const web = /^https?:\/\//i.test(uri);
  if (!web && !/^(?:\[[\da-f:.]+\]|[^:/?#@\s\\]+)(?::\d+)?(?:[/?#]|$)/i.test(uri)) return null;
  try {
    const address = new URL(web ? uri : `https://${uri}`);
    return /^\.+$/.test(address.hostname) ? null : address.href;
  } catch { return null; }
}

function loginSites(item) {
  const sites = new Map();
  item.uris.forEach((raw, n) => {
    const uri = raw.trim();
    if (uri && !sites.get(uri)) sites.set(uri, item.m?.[n] === 4 ? null : websiteHref(uri));
  });
  return [...sites];
}

function loginCard(item, sites, mixed) {
  const name = typeof item.name === 'string' ? item.name.trim() : '';
  const lines = sites.map(([uri, href]) => {
    const label = href && t('openWebsite', href);
    return h('div', { className: 'login-site' },
      h('span', { className: 'login-uri', title: uri }, uri),
      href && h('a', { className: 'open-website', href, target: '_blank', rel: 'noopener noreferrer', title: label, ariaLabel: label }));
  });
  return h('section', { className: 'login-card', ariaLabel: name || sites[0]?.[0] || item.username || t('noName') },
    mixed && vaultTag(item.a),
    name && h('h2', { className: 'login-name' }, name),
    ...lines);
}

async function reviewManualFill(item, site, button) {
  button.disabled = true;
  let selection;
  try {
    selection = await prepareManualFill(tab, site, item);
  } finally {
    button.disabled = false;
  }
  if (!button.isConnected) return;
  if (!selection) {
    status(t('noLoginForm'));
    document.getElementById('status')?.scrollIntoView({ block: 'nearest' });
    return;
  }
  const cancel = h('button', { type: 'button', onclick: vaultView }, t('cancel'));
  const write = async (selected, code, guard) => {
    const account = acct(item.a);
    const list = account && await accountTask(account, latestList);
    const current = list?.find(i => i.id === item.id);
    if (!current) throw new Error(t('loginUnavailable'));
    if (current.rev !== item.rev || current.viewPassword === false || !!current.reprompt !== !!item.reprompt
      || (!current.rev && JSON.stringify(current) !== JSON.stringify(item))) throw new Error(t('loginChanged'));
    return fillManualSelection(selection, selected, code, guard);
  };
  const once = h('button', { type: 'button', className: 'primary', onclick: () => {
    vaultView();
    return fill(item, write, 'manualFillChanged');
  } }, t('fillOnce'));
  const sites = loginSites(item);
  showView(title(t('reviewManualFill')),
    h('dl', { className: 'fill-destination' },
      h('dt', {}, t('loginItem')), h('dd', {}, item.name || t('noName')),
      item.username && h('dd', {}, item.username),
      h('dt', {}, t('savedWebsites')), sites.length ? sites.map(([uri]) => h('dd', {}, uri)) : h('dd', {}, t('noSavedWebsite')),
      h('dt', {}, t('fillDestination')), h('dd', {}, h('strong', {}, new URL(selection.href).origin))),
    h('div', { className: 'inline' }, once, cancel));
  cancel.focus();
}

function* appendLoginCards(list, items, row) {
  const mixed = items.some(i => i.a !== items[0].a);
  const cards = new Map();
  for (const item of items) {
    const sites = loginSites(item);
    const key = JSON.stringify([item.a, item.name, [...sites].sort()]);
    let card = cards.get(key);
    if (!card) {
      card = loginCard(item, sites, mixed);
      cards.set(key, card);
      list.append(card);
    }
    card.append(row(item));
    yield;
  }
}

function vaultView() {
  if (pk) return passkeyView();
  sv = null;
  ++reviewRead;
  const multi = accounts.length > 1;
  const siteFor = loginsBySite(vault, tabSites, i => equiv.get(i.a), rank, st.used);
  const here = [...siteFor.keys()];
  const topSite = pageUrl?.startsWith('https://') && tabSites.find(site => site.frameId === 0 && site.href === pageUrl);
  const fillHere = item => fill(item, (selected, code, guard) => fillTab(tab.id, selected, equiv.get(item.a), code, guard, siteFor.get(item)));
  let top;
  const q = h('input', {
    id: 'search', type: 'search', placeholder: t('searchAllLogins'), value: query,
    oninput: () => ((query = q.value), draw()),
    onkeydown: (e) => e.key === 'Enter' && !e.isComposing && top && fillHere(top),
  });
  const sections = h('div', { className: 'vault-sections main-scroll' });
  const quiet = (text, title, onclick) => h('button', { className: 'quiet', title, onclick }, text);
  const row = (i, enterTarget) => h('div', { className: 'row' },
    h('div', { className: 'info' },
      h('span', { className: 'login-username', title: i.username }, i.username || t('noUsername')),
      siteFor.has(i) && new URL(siteFor.get(i).href).origin !== new URL(pageUrl).origin
        && h('small', {}, new URL(siteFor.get(i).href).host),
      (i.hasTotp || i.passkeys || i.note) && h('small', {}, i.hasTotp && totpButton(i), i.passkeys && h('span', {}, t('passkey')),
        i.note && h('button', { className: 'quiet tag', title: t('openNote'), onclick: () => openEdit(i).catch((e) => status(errorText(e))) }, t('note')))),
    h('div', { className: 'actions' },
      (siteFor.has(i) || (topSite && i.viewPassword !== false)) && h('button', {
        className: 'login-fill', title: i === enterTarget ? t('fillEnter') : t('fill'),
        onclick: e => siteFor.has(i) ? fillHere(i) : reviewManualFill(i, topSite, e.currentTarget).catch(e => status(errorText(e))),
      }, t('fill')),
      i.username && quiet(t('userButton'), t('copyUsername'), (e) => copy(e.target, i.username)),
      i.hasPassword && i.viewPassword !== false && quiet(t('passwordButton'), t('copyPassword'), e => {
        const button = e.currentTarget;
        const copyPassword = async () => copy(button, (await loadItem(i, 'password')).password);
        return i.reprompt ? repromptView(i, () => copyPassword().then(() => status(t('passwordCopied'))))
          : copyPassword().catch(error => status(errorText(error)));
      }),
      quiet(t('editButton'), t('edit'), () => openEdit(i).catch((e) => status(errorText(e))))));
  const draw = () => {
    clearListWork();
    sections.scrollTop = 0;
    const pending = [];
    const section = (label, items, enterTarget, empty) => {
      const list = h('div', { className: 'list' });
      pending.push(appendLoginCards(list, items, i => row(i, enterTarget)));
      return h('section', { className: 'vault-section', ariaLabel: label },
        h('h2', { className: 'section-heading' }, label, h('span', { className: 'section-count' }, String(items.length))),
        items.length ? list : h('p', { className: 'section-empty' }, empty));
    };
    const term = q.value.trim().toLowerCase();
    if (term) {
      const items = vault.filter(i => `${i.name || ''} ${i.username || ''} ${i.uris.join(' ')}`.toLowerCase().includes(term));
      top = siteFor.has(items[0]) ? items[0] : null;
      sections.replaceChildren(section(t('searchResults'), items, top, t('noSearchMatches')));
    } else {
      top = here[0];
      const groups = [];
      if (pageUrl) groups.push(section(t('autofillSuggestions'), here, top, t('noSuggestions')));
      groups.push(section(t('allItems'), vault, null, t('noLogins')));
      sections.replaceChildren(...groups);
    }
    // Both sections share a rendering budget. A new query cancels the previous batch.
    const appendBatch = () => {
      const deadline = Date.now() + 6;
      while (pending.length) {
        if (pending[0].next().done) pending.shift();
        if (Date.now() >= deadline && pending.length) {
          renderTimer = setTimeout(appendBatch, 0);
          return;
        }
      }
    };
    appendBatch();
  };
  const result = h('p', { id: 'status', className: 'err', role: 'status' });
  const stillLocked = locked().length;
  showMainTab('vault', [quiet(t('newButton'), t('addLogin'), () => editView(null).catch(e => status(errorText(e)))), vaultSyncButton(result, true)],
    h('section', { id: 'pending-logins', className: 'pending-logins', hidden: true }),
    h('header', {}, q), result, sections,
    ...(stillLocked ? [h('footer', {}, h('button', { className: 'link', onclick: unlockView }, t('lockedCount', stillLocked)))] : []));
  draw();
  q.focus();
  return refreshPendingBar();
}

async function editView(item) {
  const target = !item && unlocked().length > 1 && h('select', { id: 'save-account' }, unlocked().map(a => h('option', { value: a.id }, a.label)));
  const owner = () => acct(item?.a || (target ? target.value : unlocked()[0]?.id));
  const account = owner(), initialKey = account && keys[account.id], before = viewVersion;
  if (item?.key && item.key !== initialKey) bw.clearKey(item.key);
  if (item) delete item.key;
  if (!initialKey) throw new Error(t('vaultClosedDuringSave'));
  const options = await readLoginOptions(local, account.id, initialKey);
  if (item && !await itemIsCurrent(item, initialKey)) throw new Error(t('loginChanged'));
  if (!await keyIsCurrent(account.id, initialKey) || before !== viewVersion) return;
  const name = h('input', { id: 'save-name', value: item ? item.name : host || '', required: true });
  const user = h('input', { id: 'save-username', value: item?.username || '', spellcheck: false });
  const hidden = item?.viewPassword === false;
  const pass = h('input', { id: 'save-password', type: 'password', disabled: hidden, value: item?.password || '', placeholder: hidden ? t('orgHidden') : null });
  const readOnly = item?.raw.edit === false;
  const site = host ? new URL(tab.url).origin : '';
  const extra = loginReviewFields({ h, field, t, item, values: {}, capturedUrl: site, options,
    manual: true, showAutofill: st.autoFill !== false });
  let generatedFor, unconfirmed = false;
  let selection = 0;
  if (target) target.addEventListener('change', async () => {
    const order = ++selection, a = owner(), key = a && keys[a.id];
    btn.disabled = true;
    err.textContent = '';
    extra.setOptions({ organizations: [], collections: [], folders: [], allowPersonal: true });
    if (generatedFor && generatedFor !== target.value) {
      pass.value = '';
      pass.type = 'password';
      generatedFor = undefined;
    }
    try {
      if (!key) throw new Error(t('vaultClosedDuringSave'));
      const options = await readLoginOptions(local, a.id, key);
      if (!target.isConnected || order !== selection || owner() !== a || keys[a.id] !== key) return;
      extra.setOptions(options);
      btn.disabled = unconfirmed;
    } catch (error) { if (order === selection) err.textContent = errorText(error); }
  });
  const btn = h('button', { type: 'submit', className: 'primary', disabled: readOnly }, readOnly ? t('readOnly') : t('save'));
  const err = h('p', { className: 'err', role: 'alert' });
  // second click confirms; the item goes to the server's trash
  const del = h('button', {
    type: 'button', className: 'danger', title: t('deleteHint'),
    onclick: () => (del.textContent === t('confirmAction') ? run(del, err, () => deleteItem(item)) : (del.textContent = t('confirmAction'))),
  }, t('deleteButton'));
  const controls = h('fieldset', { className: 'review-advanced', disabled: readOnly });
  const cancel = h('button', { type: 'button', onclick: vaultView }, t('cancel'));
  const form = h('form', { id: 'edit-login', autocomplete: 'off',
    onsubmit: (e) => {
      e.preventDefault();
      if (btn.disabled || readOnly) return;
      return run(btn, err, async () => {
        const a = owner();
        if (!a || (generatedFor && generatedFor !== a.id)) throw new Error(t('vaultClosedDuringSave'));
        const review = extra.read();
        const value = { name: name.value.trim(), username: user.value, password: pass.value,
          notes: review.notes ?? item?.notes ?? '', totp: review.totp?.trim() ?? item?.totp ?? '', review };
        if (!value.name) throw new Error(t('nameRequired'));
        if (review.uris) review.uris = review.uris.map(row => ({ ...row, uri: row.uri.trim() })).filter(row => row.uri);
        value.uris = review.uris?.map(row => row.uri) ?? item?.uris ?? (site ? [site] : []);
        controls.disabled = cancel.disabled = del.disabled = true;
        try {
          if (!await saveItem(a, item, value)) throw new Error(t('vaultClosedDuringSave'));
          if (form.isConnected) await vaultView();
        } catch (error) {
          if (error.unconfirmed) unconfirmed = true;
          if (!error.savedLogin) throw error;
          if (form.isConnected) await vaultView();
          status(errorText(error));
        } finally { controls.disabled = cancel.disabled = del.disabled = false; }
      }).finally(() => { if (unconfirmed) btn.disabled = true; });
    },
  });
  const show = h('button', { type: 'button', ariaControls: pass.id, onclick: () => {
    pass.type = pass.type === 'password' ? 'text' : 'password';
    show.textContent = t(pass.type === 'password' ? 'show' : 'hidePassword');
  } }, t('show'));
  controls.append(...[
    target && field(t('vault'), target),
    field(t('nameLabel'), name), field(t('username'), user),
    h('div', { className: 'review-password' }, h('label', { htmlFor: pass.id }, t('password')), h('div', { className: 'inline' }, pass, !hidden && show,
      !hidden && !readOnly && h('button', { type: 'button', onclick: e => run(e.currentTarget, err, async () => {
        const account = owner();
        if (!account) throw new Error(t('vaultClosedDuringSave'));
        const key = keys[account.id];
        const previous = pass.value;
        const { generate, requiredPasswordType } = await import('./generator.js');
        const policies = await generatorPolicies(account);
        if (item && !await itemIsCurrent(item, key)) throw new Error(t('loginChanged'));
        if (!pass.isConnected || owner() !== account || keys[account.id] !== key || pass.value !== previous) return;
        const mode = requiredPasswordType(policies) || 'password';
        const value = generate(mode, st.generatorPreferences?.[mode], policies);
        const entry = { id: crypto.randomUUID(), value, mode, createdAt: Date.now(), copied: false };
        const source = item && { id: item.id, rev: item.rev };
        if (!item?.reprompt) generatorHistory(account, key).addHistory(entry, source).catch(() => {
          if (pass.isConnected) err.textContent = t('genHistoryWriteError');
        });
        generatedFor = account.id;
        pass.value = value;
        pass.type = 'text';
      }) }, t('generate')))),
    extra.websites, ...extra.sections,
  ].filter(Boolean));
  form.append(controls, err, h('div', { className: 'inline review-actions' }, btn, cancel, item && !readOnly && del));
  showView(title(item ? t('editLogin') : t('addLogin')), item && accounts.length > 1 && h('p', { className: 'muted' }, vaultTag(item.a)), form);
  editingItem = item;
  name.focus();
}

const CANCEL = { error: { name: 'NotAllowedError', message: 'Cancelled' } };
const TIMEOUT = { error: { name: 'NotAllowedError', message: 'Timed out' } };
let pkTimer;

async function refreshPendingBar() {
  const bar = document.getElementById('pending-logins');
  if (!bar) return;
  const read = ++pendingBarRead;
  const { saveQueue = [] } = await session.get('saveQueue');
  const offers = saveQueue.length ? await session.get(saveQueue.map(key => 'save:' + key)) : {};
  if (read !== pendingBarRead || document.getElementById('pending-logins') !== bar) return;
  const buttons = [];
  for (const key of saveQueue) {
    const offer = offers['save:' + key];
    if (!offer?.accountIds?.some(id => keys[id])) continue;
    const host = new URL(offer.origin).host;
    const name = offer.draft?.name?.trim() || offer.name || host;
    const site = offer.url || offer.origin;
    const user = (offer.draft?.username ?? offer.username) || t('noUsername');
    const button = h('button', {
      type: 'button', className: 'login-card pending-login-bubble', ariaLabel: `${name} · ${site} · ${user}`,
      onclick: () => openPendingSave(key).catch(e => status(errorText(e))),
    }, h('span', { className: 'login-name' }, name),
    h('span', { className: 'login-site' }, h('span', { className: 'login-uri', title: site }, site)),
    h('span', { className: 'row' }, h('span', { className: 'login-username', title: user }, user)));
    button.dataset.key = key;
    buttons.push(button);
  }
  const heading = t('pendingLogins', buttons.length);
  const focusKey = document.activeElement?.dataset?.key;
  const scroll = document.getElementById('pending-choices')?.scrollTop || 0;
  bar.hidden = !buttons.length;
  bar.ariaLabel = heading;
  const choices = h('div', { id: 'pending-choices', className: 'pending-bubbles' }, buttons);
  bar.replaceChildren(h('h2', {}, heading), choices);
  choices.scrollTop = scroll;
  if (focusKey) (buttons.find(b => b.dataset.key === focusKey) || buttons[0] || document.getElementById('search'))?.focus({ preventScroll: true });
}

async function openPendingSave(key) {
  const read = ++reviewRead, before = viewVersion;
  const slot = `save:${key}`;
  const { [slot]: offer, saveQueue = [] } = await session.get([slot, 'saveQueue']);
  if (read !== reviewRead || before !== viewVersion) return;
  if (!saveQueue.includes(key) || !offer?.accountIds?.some(id => keys[id])) return vaultView();
  const cipherSlot = offer.kind === 'update' && `${offer.a}:c:${offer.id}`;
  const raw = cipherSlot && (await local.get(cipherSlot))[cipherSlot];
  const current = cipherSlot ? (await session.get(slot))[slot] : offer;
  if (read !== reviewRead || before !== viewVersion) return;
  if (!current?.accountIds?.some(id => keys[id])) return vaultView();
  sv = { ...current, key, readOnly: raw?.edit === false };
  return saveView();
}

// A lock/removal in another popup revokes this window's in-memory keys and any hand-off UI.
function accountAccessChanged(ids) {
  sv = null;
  ++reviewRead;
  generatorState = undefined;
  for (const id of ids) dropAccountKey(id);
  merge();
  if (st && !document.getElementById('login-form')) showAccountState();
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.accounts && st) {
    const next = normalizedAccounts(changes.accounts.newValue);
    const retained = new Set(next.map(a => a.id));
    const removed = normalizedAccounts(changes.accounts.oldValue)
      .filter(a => !retained.has(a.id) && !signingOut.has(a.id) && (acct(a.id) || keys[a.id]));
    if (removed.length) {
      adoptAccounts(next);
      return accountAccessChanged(removed.map(a => a.id));
    }
  }
  if (area === 'local' && st) {
    for (const key of ['autoFill', 'neverLock']) {
      if (!changes[key]) continue;
      st[key] = changes[key].newValue;
      const input = document.getElementById(`setting-${key}`);
      if (input && !input.disabled) input.checked = settingEnabled(key);
    }
    if (changes.autoFillMatch) {
      st.autoFillMatch = changes.autoFillMatch.newValue;
      const select = document.getElementById('setting-autoFillMatch');
      if (select && !select.disabled) updateAutoFillMatchSetting(select, document.getElementById(`${select.id}-hint`));
    }
  }
  if (area === 'local' && (sv || document.getElementById('search'))) {
    const changed = Object.keys(changes).filter(slot => slot.endsWith(':index8'))
      .map(slot => acct(slot.slice(0, -7))).filter(a => a && keys[a.id]);
    if (changed.length) {
      // Hide current codes as soon as another window commits a new generation.
      clearListWork();
      void Promise.allSettled(changed.map(a => accountTask(a, async () => {
        lists[a.id] = await latestList(a) ?? [];
      }))).then(() => {
        merge();
        if (document.getElementById('search')) vaultView();
      });
    }
  }
  if (area === 'local' && editingItem) {
    const change = changes[`${editingItem.a}:c:${editingItem.id}`];
    if (change && JSON.stringify(change.newValue) !== JSON.stringify(editingItem.raw)) {
      const pending = editingItem.pendingManualSave, raw = change.newValue;
      if (pending) pending.changed = true;
      // The worker's own write also fires onChanged. Keep the form in place
      // until its reply, except when access to the displayed secrets changes.
      if (!pending || !raw || raw.deletedDate || raw.partialData != null || raw.type !== 1 ||
          (raw.viewPassword === false) !== (editingItem.raw.viewPassword === false) ||
          (raw.edit === false) !== (editingItem.raw.edit === false) ||
          (raw.reprompt === 1) !== (editingItem.raw.reprompt === 1)) {
        vaultView();
        if (!pending) status(t('loginChanged'));
      }
    }
  }
  if (area === 'local' && changes.accounts && generatorState && app.dataset.mainTab === 'generator') {
    const { oldValue, newValue } = changes.accounts;
    const policies = rows => rows?.find(a => a.id === generatorState.accountId)?.generatorPolicies;
    if (JSON.stringify(policies(oldValue)) !== JSON.stringify(policies(newValue))) {
      generatorState = undefined;
      void generatorView();
    }
  }
  if (area !== 'session') return;
  const has = (key) => Object.prototype.hasOwnProperty.call(changes, key);
  if (mode === 'pk' && has(`pk:${modeKey}`) && changes[`pk:${modeKey}`].newValue === undefined) return answer(CANCEL);
  const removed = [];
  for (const [slot, { oldValue, newValue }] of Object.entries(changes)) {
    if (!slot.endsWith(':key') || oldValue === newValue) continue;
    if (newValue === undefined && replacingSessionKeys.has(slot) && replacingSessionKeys.get(slot) === oldValue) {
      replacingSessionKeys.delete(slot);
      continue;
    }
    const id = slot.slice(0, -4);
    if (keys[id] && newValue !== bw.b64(keys[id])) removed.push(id);
  }
  if (!removed.length) {
    const change = sv && changes[`save:${sv.key}`];
    if (sv && ((has('saveQueue') && !changes.saveQueue.newValue?.includes(sv.key)) || (change && !change.newValue))) {
      return vaultView();
    } else if (change && !sv.submitting && (!!change.oldValue?.commit !== !!change.newValue?.commit ||
      !!change.oldValue?.commit?.raw !== !!change.newValue?.commit?.raw)) {
      return openPendingSave(sv.key).catch(e => status(errorText(e)));
    }
    if (has('saveQueue') || Object.keys(changes).some(k => k.startsWith('save:'))) return refreshPendingBar();
    return;
  }
  accountAccessChanged(removed);
});

// Sends the page its answer, once, and closes the window.
async function answer(res) {
  if (!pk) return;
  const { id, tabId, documentId } = pk;
  pk = null;
  clearTimeout(pkTimer);
  // Cancel and timeout go out before any await: on pagehide (window closed) the document is gone after the first one.
  if (!res.error) {
    const handoff = await session.get(`pk:${modeKey}`).catch(() => ({}));
    if (handoff[`pk:${modeKey}`]?.id !== id) return window.close();
    // the page's own passkey UI needs its window focused
    if (res.fallback) {
      const t = await chrome.tabs.get(tabId).catch(() => null);
      if (t) await chrome.windows.update(t.windowId, { focused: true }).catch(() => {});
    }
  }
  // Firefox before 153 rejects a documentId option, even an undefined one; bridge.js runs only in the top frame.
  chrome.tabs.sendMessage(tabId, { bwliteRes: id, ...res }, documentId ? { documentId } : { frameId: 0 }).catch(() => {});
  session.remove(`pk:${modeKey}`);
  window.close();
}

// Chrome sizes the window before the page renders; shrink or grow it to what the passkey view shows.
async function fitWindow() {
  try {
    const w = await chrome.windows.getCurrent();
    await chrome.windows.update(w.id, { height: Math.min(outerHeight - innerHeight + document.body.offsetHeight, 620) });
  } catch {}
}

// Choosing a credential confirms presence. Only a fresh master-password check verifies its user.
function passkeyView() {
  const request = pk;
  const { kind, rpId, origin, options: o } = request;
  const err = h('p', { className: 'err' });
  const multi = unlocked().length > 1;
  const pkRow = (text, sub, btn) => h('div', { className: 'row' },
    h('div', { className: 'info' }, h('b', { title: text }, text), sub && h('small', {}, sub)), h('div', { className: 'actions' }, btn));
  const action = (text, primary, fn) => {
    const b = h('button', { type: 'button', className: primary ? 'primary' : '', onclick: () => run(b, err, fn) }, text);
    return b;
  };
  const authorized = async (id, key) => {
    if (!key || request !== pk || Date.now() >= request.expires) return false;
    const handoff = `pk:${modeKey}`;
    if (!await keyIsCurrent(id, key)) return false;
    const current = await session.get(handoff);
    return request === pk && Date.now() < request.expires && keys[id] === key && current[handoff]?.id === request.id;
  };
  let working = false;
  const confirm = (a, item, use) => {
    if (!a || working) return;
    working = true;
    const key = keys[a.id];
    const proceed = async verified => {
      try {
        if (!await authorized(a.id, key) || (item && !await itemIsCurrent(item, key))) return answer(CANCEL);
        await use(verified, key);
      } finally { working = false; }
    };
    const preference = kind === 'get' ? o.userVerification : o.authenticatorSelection?.userVerification;
    if (item?.reprompt || preference !== 'discouraged')
      return repromptView({ a: a.id }, () => proceed(true), t('verifyPasskeyVault', a.label || a.email, rpId));
    return proceed(false);
  };
  const ids = (list) => new Set((Array.isArray(list) ? list : [])
    .filter((c) => c && typeof c.id === 'string' && (c.type ?? 'public-key') === 'public-key').map((c) => c.id));
  const mine = vault.flatMap((i) => (i.passkeys || []).filter((p) => typeof p.rpId === 'string' && p.rpId.toLowerCase() === rpId).map((p) => {
    try { return { i, p, id: bw.b64u(bw.credIdBytes(p.credentialId)) }; } catch { return null; }
  }).filter(Boolean));
  const others = h('div', { className: 'inline' },
    h('button', { type: 'button', onclick: () => answer({ fallback: true }) }, t('deviceOrKey')),
    h('button', { type: 'button', onclick: () => answer(CANCEL) }, t('cancel')));
  const show = (heading, text, rows, extra = '') =>
    (showView(title(heading), h('p', { className: 'muted' }, text, ' ',
      locked().length && h('button', { className: 'link', onclick: unlockView }, t('lockedCount', locked().length))),
    h('div', { className: 'list' }, rows), extra, others, err), fitWindow());

  if (kind === 'get') {
    const allow = ids(o.allowCredentials);
    // a non-empty allow list stays a restriction even when all its entries are of an unknown type
    const rows = mine.filter((m) => !o.allowCredentials?.length || allow.has(m.id)).map(({ i, p }) =>
      pkRow(p.userName || i.username || t('noUsername'), `${i.name}${multi ? ` · ${acct(i.a)?.label}` : ''}`,
        action(t('use'), true, () => confirm(acct(i.a), i, async (verified, key) => {
          const selected = await loadItem(i, 'passkey');
          const credential = selected.passkeys?.find(c => c.credentialId === p.credentialId && c.rpId?.toLowerCase() === rpId);
          if (!credential || !await itemIsCurrent(i, key) || !await authorized(i.a, key)) return answer(CANCEL);
          const result = await bw.passkeyGet(credential, o, origin, verified);
          await markUsed(i);
          if (!await itemIsCurrent(i, key) || !await authorized(i.a, key)) return answer(CANCEL);
          await answer({ result });
        }))));
    return show(t('signInWithPasskey'), rows.length ? t('passkeysFor', rpId) : t('noPasskeys', rpId), rows);
  }

  const exclude = ids(o.excludeCredentials);
  // no auto-answer: the user may still want to add a security key next to it
  if (mine.some((m) => exclude.has(m.id))) return show(t('savePasskey'), t('passkeyExists'), []);
  const save = (a, summary) => confirm(a, summary, async (verified, key) => {
    const item = summary ? await loadItem(summary, 'edit') : null;
    const { passkey, result } = await bw.passkeyCreate(o, origin, rpId, verified);
    const canSave = async () => await authorized(a.id, key) && (!summary || await itemIsCurrent(summary, key));
    if (!await canSave()) return answer(CANCEL);
    const v = item ? { ...item, passkey }
      : { name: o.rp.name || rpId, username: o.user.name || '', password: '', totp: '', notes: '', uris: [origin], passkey };
    if (!await saveItem(a, item, v, canSave) || !await authorized(a.id, key)) return answer(CANCEL);
    await answer({ result });
  });
  // existing logins for the site that have no passkey yet
  const rows = vault.filter((i) => bw.matches(i, pageUrl, equiv.get(i.a)) && !i.passkeys).map((i) =>
    pkRow(i.username || t('noUsername'), `${i.name}${multi ? ` · ${acct(i.a)?.label}` : ''}`,
      action(t('saveHere'), false, () => save(acct(i.a), i))));
  const target = multi && h('select', {}, unlocked().map((a) => h('option', { value: a.id }, a.label)));
  const create = h('div', { className: 'inline' }, target,
    action(t('saveAsNew'), true, () => save(target ? acct(target.value) : unlocked()[0])));
  show(t('savePasskey'), t(rows.length ? 'choosePasskeyLogin' : 'askSavePasskey', o.user.name || t('thisAccount'), rpId), rows, create);
}

async function saveView(proof) {
  const offer = sv;
  if (!offer || mode) return;
  const { key, kind, origin } = offer;
  const slot = `save:${key}`, lock = `bwlite:save:${key}`;
  const available = unlocked().filter(a => offer.accountIds.includes(a.id));
  if (!available.length) return vaultView();
  const entry = kind === 'update' && vault.find(i => i.a === offer.a && i.id === offer.id);
  const err = h('p', { className: 'err', role: 'alert' });
  const finish = () => removePendingSave(session, key);
  const discard = h('button', { type: 'button', onclick: () =>
    run(discard, err, () => withStateLock(finish, lock)) }, t('discardLogin'));
  let lastWrite = Promise.resolve(true);
  const back = h('button', { type: 'button', title: t('rvBack'), onclick: async () => {
    if (await lastWrite && sv === offer) return vaultView();
  } }, t('genBack'));
  const heading = title(t(kind === 'update' ? 'updateLogin' : 'saveLogin'));
  const sendCommit = async request => {
    offer.submitting = true;
    try {
      const reply = await chrome.runtime.sendMessage({ bwliteCommitPending: request }).catch(() => null);
      if (reply?.ok) return;
      const accepted = (await session.get(slot))[slot]?.commit;
      if (accepted && sv === offer && !offer.commit) {
        await openPendingSave(offer.key);
        return;
      }
      const error = reply?.error;
      throw new Error(error?.messageId ? t(error.messageId, ...(error.messageArgs || [])) : error?.message || t('pendingCommitFailed'));
    } finally { offer.submitting = false; }
  };
  if (offer.commit) {
    const { accountId, raw } = offer.commit;
    const a = acct(accountId);
    const retry = raw && a && h('button', { type: 'button', className: 'primary', onclick: () =>
      run(retry, err, () => sendCommit({ id: key, draft: offer.draft, server: a.server, protectedKey: a.protectedKey })) }, t('finishPendingSave'));
    return showView(heading, h('p', {}, offer.draft?.name || offer.name),
      h('p', { role: 'status' }, t(raw ? 'pendingCacheRetry' : 'pendingSaveUnconfirmed')),
      h('div', { className: 'inline' }, retry, discard, back), err);
  }
  if (kind === 'update' && (!entry || offer.readOnly || entry.viewPassword === false || !offer.uriStamp ||
    entry.rev !== offer.rev || entry.uriStamp !== offer.uriStamp)) {
    return showView(heading, h('p', {}, t(offer.readOnly ? 'readOnlyLogin' : 'loginChanged')),
      h('div', { className: 'inline' }, discard, back), err);
  }
  const values = normalizeLoginReviewDraft(offer.draft || {}, entry, offer.url);
  const name = h('input', { id: 'save-name', required: true, value: values.name ?? (entry?.name || offer.name) });
  const user = h('input', { id: 'save-username', value: values.username ?? offer.username, spellcheck: false });
  const pass = h('input', { id: 'save-password', type: 'password', value: values.password ?? offer.password, spellcheck: false });
  const protectedDetails = entry?.reprompt && typeof proof !== 'string';
  const url = protectedDetails && h('input', { id: 'save-url', type: 'url', value: values.url ?? offer.url, spellcheck: false });
  const show = h('button', { type: 'button', ariaControls: pass.id, onclick: () => {
    pass.type = pass.type === 'password' ? 'text' : 'password';
    show.textContent = t(pass.type === 'password' ? 'show' : 'hidePassword');
  } }, t('show'));
  const target = !entry && available.length > 1 && h('select', { id: 'save-account' }, available.map(a => h('option', { value: a.id }, a.label)));
  if (target) target.value = available.find(a => a.id === values.accountId)?.id || available[0].id;
  const selectedAccount = () => entry ? entry.a : target ? target.value : available[0].id;
  let extra, accountSelection = 0;
  const snapshot = () => {
    const extended = extra ? extra.read() : { ...values };
    if (protectedDetails && extended.uris && url.value !== values.url) {
      extended.uris = [{ ...extended.uris[0], uri: url.value, match: extended.uris[0]?.match ?? null }, ...extended.uris.slice(1)];
    }
    const first = extended.uris?.[0]?.uri;
    return { ...extended, name: name.value, username: user.value, password: pass.value,
      url: protectedDetails ? url.value : /^https?:\/\//i.test(first || '') ? first : offer.url, accountId: selectedAccount() };
  };
  function remember() {
    if (sv !== offer || offer.submitting) return lastWrite;
    const draft = snapshot();
    offer.draft = draft;
    // Dispatch before yielding: a toolbar popup may disappear at the next click.
    lastWrite = chrome.runtime.sendMessage({ bwlitePendingDraft: { id: key, draft } }).then(reply => {
      if (!reply?.ok) throw new Error();
      return true;
    }).catch(() => {
      if (sv === offer) err.textContent = t('pendingDraftFailed');
      return false;
    });
    return lastWrite;
  }
  if (!protectedDetails) {
    const id = selectedAccount(), liveKey = keys[id];
    try {
      const [item, options] = await Promise.all([entry ? loadItem(entry, 'review') : null, readLoginOptions(local, id, liveKey)]);
      if (item) {
        item.canShare = item.raw?.permissions?.share !== false;
        if (item.key !== liveKey) bw.clearKey(item.key);
        delete item.key;
        delete item.raw;
        delete item.password;
      }
      if (sv !== offer || keys[id] !== liveKey) return;
      extra = loginReviewFields({ h, field, t, item, values, options, capturedUrl: offer.url, remember });
    } catch (error) {
      if (sv === offer) showView(heading, h('p', { className: 'err' }, errorText(error)), back, discard);
      return;
    }
  }
  const save = h('button', { type: 'submit', className: 'primary' }, t(kind === 'update' ? 'update' : 'save'));
  if (target) target.addEventListener('input', async () => {
    const selection = ++accountSelection, id = selectedAccount(), liveKey = keys[id];
    save.disabled = true;
    extra.setOptions({ folders: [], organizations: [], collections: [], allowPersonal: true });
    // Persist the account change before loading its folder and organization names.
    // Closing the popup during that lookup must not put it back in the old vault.
    remember();
    try {
      const options = await readLoginOptions(local, id, liveKey);
      if (sv !== offer || selection !== accountSelection || keys[id] !== liveKey) return;
      extra.setOptions(options);
      save.disabled = false;
      remember();
    } catch (error) { if (sv === offer && selection === accountSelection) err.textContent = errorText(error); }
  });
  const hostname = new URL(origin).hostname;
  const never = !entry && h('button', { type: 'button', className: 'link', title: t('neverSaveHint', hostname),
    onclick: () => run(never, err, () => withStateLock(async () => {
      if (sv !== offer || !(await session.get(slot))[slot]) return;
      await withStateLock(async () => {
        const { neverSave = [] } = await local.get('neverSave');
        await local.set({ neverSave: [...new Set([...(Array.isArray(neverSave) ? neverSave : []), hostname])] });
      });
      await finish();
    }, lock)) }, t('neverSaveSite'));
  const form = h('form', { id: 'pending-login', autocomplete: 'off', oninput: e => {
    if (!target || e?.target !== target) return remember();
  }, onsubmit: e => {
    e.preventDefault();
    if (save.disabled) return;
    return run(save, err, async () => {
      const draft = snapshot();
      if (!draft.name.trim()) throw new Error(t('nameRequired'));
      if (protectedDetails) {
        let address;
        try { address = new URL(draft.url); } catch {}
        if (!address || !/^https?:$/.test(address.protocol) || address.username || address.password) throw new Error(t('invalidLoginUrls'));
      }
      const a = acct(draft.accountId);
      if (!a || !keys[a.id]) throw new Error(t('vaultClosedDuringSave'));
      const commit = async verificationKey => {
        const before = viewVersion;
        if ((entry && !await vaultItemIsCurrent(local, entry)) || sv !== offer || !keys[a.id] || before !== viewVersion) throw new Error(t('loginChanged'));
        const request = { id: key, draft, server: a.server, protectedKey: a.protectedKey, verificationKey };
        const controls = [name, user, pass, url, show, target, discard, back, never, advanced].filter(Boolean);
        for (const control of controls) control.disabled = true;
        try {
          await sendCommit(request);
        } finally {
          for (const control of controls) control.disabled = false;
        }
      };
      if (protectedDetails) {
        offer.draft = draft;
        return passwordPrompt(t('masterPasswordFor', entry.name || t('thisLogin')), async (password, current) => {
          let master, wrapping;
          try {
            master = await bw.makeMasterKey(password, a.email, a.kdf);
            wrapping = await bw.stretch(master);
            if (current() && await keyIsCurrent(a.id, keys[a.id]) && current()) await commit(bw.b64(wrapping));
          } finally {
            bw.clearKey(master);
            bw.clearKey(wrapping);
          }
        }, () => saveView());
      }
      await commit(typeof proof === 'string' ? proof : undefined);
    });
  } },
  target && field(t('vault'), target),
  field(t('nameLabel'), name), field(t('username'), user),
  h('div', { className: 'review-password' }, h('label', { htmlFor: pass.id }, t('password')), h('div', { className: 'inline' }, pass, show)),
  protectedDetails ? field(t('loginWebsite'), url) : extra.websites);
  const advanced = h('fieldset', { className: 'review-advanced' });
  if (protectedDetails) {
    const unlock = h('button', { type: 'button', onclick: () => {
      const a = acct(entry.a), liveKey = keys[a.id];
      offer.draft = snapshot();
      passwordPrompt(t('masterPasswordFor', entry.name), async (password, current) => {
        let master, wrapping, unlocked;
        try {
          master = await bw.makeMasterKey(password, a.email, a.kdf);
          wrapping = await bw.stretch(master);
          try { unlocked = await bw.decrypt(a.protectedKey, wrapping); } catch { throw new Error(t('wrongMasterPassword')); }
          if (bw.b64(unlocked) !== bw.b64(liveKey)) throw new Error(t('wrongMasterPassword'));
          if (current() && await keyIsCurrent(a.id, liveKey) && current() && sv === offer) await saveView(bw.b64(wrapping));
        } finally { bw.clearKey(master); bw.clearKey(wrapping); bw.clearKey(unlocked); }
      }, () => saveView());
    } }, t('rvUnlockDetails'));
    advanced.append(unlock);
  } else advanced.append(...extra.sections);
  form.append(advanced, err, h('div', { className: 'inline review-actions' }, save, discard, back));
  showView(heading,
    ...(entry ? [h('div', { className: 'row' }, h('div', { className: 'info' },
      h('b', {}, entry.name), entry.uris.map(uri => h('small', {}, uri))), vaultTag(entry.a))] : []),
    form, ...(!entry ? [h('footer', { className: 'review-footer' }, never)] : []));
  name.focus();
}

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 's') {
    const editor = document.getElementById('edit-login'), sync = document.getElementById('sync');
    if (!editor && !sync) return;
    e.preventDefault();
    if (editor) editor.requestSubmit();
    else sync.click();
  }
});

start().catch((e) => showView(h('p', { className: 'err' }, errorText(e))));
