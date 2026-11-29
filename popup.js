import * as bw from './bw.js';
import { clearLegacyLists, readVaultIndex, readVaultItem, writeVaultSummary } from './vault-cache.js';
import { fillTab, findFillSites, loginsBySite, prepareManualFill, fillManualSelection } from './autofill.js';
import { withStateLock, mutateAccounts } from './coord.js';
import { t, errorText } from './i18n/messages.js';

document.documentElement.lang = t('interfaceLanguage');
const app = document.getElementById('app');
const local = chrome.storage.local, session = chrome.storage.session; // session = memory only, gone when the browser quits
const collator = new Intl.Collator();

// accounts: ordered list (the order is the autofill priority) of
//   { id, server, email, label, kdf, protectedKey, tokens, lastSync, persistKey? }
// Per account in local storage: `${id}:index5` (encrypted search metadata), `${id}:ids`,
// `${id}:profile`, `${id}:eq` (equivalent domain groups), `${id}:c:${cipherId}` (raw).
// Session storage holds the unlock key and searchable summaries. Read secrets from the selected cipher.
let st, accounts = [], keys = Object.create(null), lists = Object.create(null), vault = [], equiv = new Map(), tab, host, pageUrl, query = '';
// Opened by background.js for a page: #pk=<key> a passkey request or #save=<key>
// an extension-owned save confirmation window. pk / sv are hand-offs from session storage.
const [mode, modeKey] = location.hash.slice(1).split('=');
let fileSendRequest = !mode && location.search && new URLSearchParams(location.search).get('sendFile');
let pk, sv, tabSites = [];
let saveCancelled = false;
let saveTimer;
let generatorState;
let sendAccountId;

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
const keyBytes = (encoded) => {
  try {
    const key = typeof encoded === 'string' ? bw.unb64(encoded) : null;
    return key?.length === 64 ? key : null;
  } catch { return null; }
};
function dropAccountKey(id) {
  if (keys[id]) bw.clearKey(keys[id]);
  delete keys[id];
  delete lists[id];
}
const validAccount = (a) => {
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
const patchAccountsUnlocked = async (id, patch) => {
  const current = normalizedAccounts((await local.get('accounts')).accounts);
  const next = current.map((a) => a.id === id ? { ...a, ...patch } : a);
  await local.set({ accounts: next });
  adoptAccounts(next);
  return acct(id);
};
const update = (a, patch) => updateAccounts((list) => list.map((x) => x.id === a.id ? { ...x, ...patch } : x));
const sess = (a, locked = false) => ({
  server: a.server,
  tokens: a.tokens,
  onTokens: (tokens) => locked ? patchAccountsUnlocked(a.id, { tokens }) : update(a, { tokens }),
});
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
function themeButton() {
  const root = document.documentElement;
  const label = () => (root.dataset.theme === 'light' ? t('night') : t('day'));
  const b = h('button', {
    type: 'button', className: 'link', title: t('toggleTheme'),
    onclick: () => {
      if (root.dataset.theme === 'light') delete root.dataset.theme;
      else root.dataset.theme = 'light';
      try { localStorage.theme = root.dataset.theme || 'dark'; } catch {}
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
  if (window !== top) return mode === 'save' ? closeSave() : undefined;
  let s;
  [st, s, [tab]] = await Promise.all([
    local.get(['accounts', 'used', 'deviceId', 'neverLock', 'autoFill', 'generatorPreferences', 'server', 'email', 'kdf', 'protectedKey', 'tokens', 'persistKey']),
    mode === 'pk' || mode === 'save' ? session.get(`${mode}:${modeKey}`) : {}, chrome.tabs.query({ active: true, currentWindow: true })]);
  await clearLegacyLists(session, normalizedAccounts(st.accounts).map(a => a.id));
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
  if (mode === 'save') {
    if (!(sv = s[`save:${modeKey}`])) return closeSave();
    saveCancelled = false;
    let offer;
    try { offer = new URL(sv.origin); } catch { return closeSave(); }
    if (!['add', 'update'].includes(sv.kind) || !/^https?:$/i.test(offer.protocol) || offer.origin !== sv.origin
      || !Number.isFinite(sv.expires) || sv.expires <= Date.now() || typeof sv.password !== 'string'
      || (sv.kind === 'update' && (!/^[\w-]{1,64}$/.test(sv.a) || typeof sv.id !== 'string'))) return closeSave();
    // The background authenticated the originating tab and origin before it
    // opened this extension window. Do not rely on whichever tab happens to
    // be active now, and never allow a web page to frame this view.
    if (!Number.isInteger(sv.tabId) || window !== top) return closeSave();
    tab = { id: sv.tabId, url: sv.origin };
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
    const latest = normalizedAccounts((await local.get('accounts')).accounts);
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
  // The save offer is a tiny extension-owned window. It must never fall
  // through to the full login/unlock/vault views when its account closed.
  if (mode === 'save' && (!accounts.length || !unlocked().length)) return closeSave();
  if (fileSendRequest) history.replaceState(null, '', chrome.runtime.getURL('popup.html'));
  if (!accounts.length) return loginView();
  if (!unlocked().length) return unlockView();
  const problems = await loadVaults();
  await loadEquiv();
  openUnlockedView();
  if (problems) status(problems);
  if (!mode) refreshStale();
}

// 0.1/0.2 stored one account in flat keys. Move it into the accounts list; its cached vault is re-synced.
async function migrate() {
  return withStateLock(async () => {
    const latest = await local.get(['accounts', 'server', 'email', 'kdf', 'protectedKey', 'tokens', 'persistKey', 'deviceId', 'neverLock']);
    if (Array.isArray(latest.accounts)) return;
    const a = { id: newId(), server: latest.server, email: latest.email, label: latest.email, kdf: latest.kdf,
      protectedKey: latest.protectedKey, tokens: latest.tokens };
    if (latest.neverLock && latest.persistKey) a.persistKey = latest.persistKey;
    st = { deviceId: latest.deviceId, neverLock: latest.neverLock, accounts: [a] };
    await local.clear();
    await local.set(st);
    await session.clear();
  });
}

// "Never lock" (like Bitwarden's Never timeout) also keeps the key in local storage so it survives a browser restart.
async function setKey(a, key) {
  await withStateLock(async () => {
    const latest = normalizedAccounts((await local.get('accounts')).accounts);
    if (!latest.some((x) => x.id === a.id)) return;
    adoptAccounts(latest);
    const current = acct(a.id);
    const k = bw.b64(key);
    const { neverLock } = await local.get('neverLock');
    const next = latest.map((x) => {
      if (x.id !== a.id) return x;
      const copy = { ...x };
      if (neverLock) copy.persistKey = k;
      else delete copy.persistKey;
      return copy;
    });
    if (keys[a.id] && keys[a.id] !== key) dropAccountKey(a.id);
    keys[a.id] = key;
    await local.set({ accounts: next });
    adoptAccounts(next);
    await session.set({ [`${current.id}:key`]: k });
  });
}

async function setList(a, items) {
  if (acct(a.id) !== a || !keys[a.id]) return;
  if (!bw.isVaultList(items)) throw new Error(t('invalidVaultCache'));
  const list = JSON.stringify(items);
  await local.set({ [`${a.id}:index5`]: await bw.encrypt(list, keys[a.id]) });
  // A vault that exceeds the browser's session quota can still search and fill from the disk index.
  await writeVaultSummary(session, a.id, list);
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
const syncAccount = async (a) => {
  if (acct(a.id) !== a || !keys[a.id]) return;
  const sync = await bw.api(sess(a), '/sync');
  return accountTask(a, () => syncAccountNow(a, sync));
};
async function syncAccountNow(a, sync) {
  const p = `${a.id}:`;
  if (acct(a.id) !== a || !keys[a.id]) return;
  const prev = new Map((Array.isArray(lists[a.id]) ? lists[a.id] : []).map((i) => [i.id, i]));
  const items = (await bw.listVault(sync, keys[a.id], prev)).map((i) => ({ ...i, a: a.id }));
  if (acct(a.id) !== a || !keys[a.id]) return;
  const ids = sync.ciphers.map((c) => c.id), keep = new Set(ids);
  const stored = await local.get(`${p}ids`);
  const old = Array.isArray(stored[`${p}ids`]) ? stored[`${p}ids`] : [];
  // raw ciphers stored one key per item so editing reads just the one it needs
  await local.remove(old.filter((id) => !keep.has(id)).map((id) => `${p}c:${id}`));
  const d = sync.domains || {};
  const eq = [...(d.equivalentDomains || []), ...(d.globalEquivalentDomains || []).filter((g) => !g.excluded).map((g) => g.domains)];
  // only what decrypting needs; the rest of the profile (hint, names, security stamp) stays off disk
  const profile = { privateKey: sync.profile.privateKey, organizations: (sync.profile.organizations || []).map(({ id, key }) => ({ id, key })) };
  await local.set({ [`${p}profile`]: profile, [`${p}ids`]: ids, [`${p}eq`]: eq, ...Object.fromEntries(sync.ciphers.map((c) => [`${p}c:${c.id}`, c])) });
  await setList(a, items);
  await patchAccountsUnlocked(a.id, { lastSync: Date.now() });
  await loadEquiv();
}

// Opening or unlocking the popup syncs vaults last synced over 5 minutes ago, in the background, so a change made in another
// client (a new TOTP secret, a changed password) shows up without pressing sync.
async function refreshStale() {
  const stale = unlocked().filter((a) => Date.now() - (a.lastSync || 0) > 5 * 60e3);
  if (!stale.length) return;
  const res = await Promise.allSettled(stale.map(syncAccount));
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
  const res = await Promise.allSettled(todo.map(syncAccount));
  merge();
  if (document.getElementById('search')) vaultView();
  const problems = failures(todo, res);
  if (problems) throw new Error(problems);
}

function loginView() {
  if (mode === 'save') return closeSave();
  const server = h('input', { value: accounts.at(-1)?.server || 'https://vault.bitwarden.com', required: true, oninput: resetVerification });
  const email = h('input', { type: 'email', required: true, oninput: resetVerification });
  const pw = h('input', { type: 'password', required: true, oninput: resetVerification });
  const label = h('input', { placeholder: t('defaultLabel') });
  const code = h('input', { id: 'login-code', autocomplete: 'one-time-code', inputMode: 'numeric' });
  const codeLabel = h('label', { htmlFor: code.id });
  const codeLabels = { '2fa': 'authenticatorCode', email: 'emailCode', device: 'deviceCode' };
  const switchButton = h('button', { type: 'button', className: 'link', onclick: () => runVerification(async () => {
    showMethod(challenge.methods.find((other) => other !== method));
    if (method === 'email' && !emailSent) await sendEmail();
  }) }, t('switchVerificationMethod'));
  const emailButton = h('button', { type: 'button', className: 'link', onclick: () => runVerification(sendEmail) });
  const codeField = h('div', { className: 'login-code', hidden: true },
    h('div', { className: 'inline' }, codeLabel, switchButton, emailButton), code);
  const btn = h('button', { className: 'primary' }, t('logIn'));
  const cancel = h('button', { type: 'button', onclick: accountsView }, t('cancel'));
  const err = h('p', { className: 'err', role: 'alert' });
  let challenge, method, emailSent = false;

  function showMethod(next) {
    if (method !== next) code.value = '';
    method = next;
    codeField.hidden = !method;
    code.required = Boolean(method);
    if (!method) return;
    codeLabel.textContent = t(codeLabels[method]);
    switchButton.hidden = challenge.methods.length < 2;
    emailButton.hidden = method !== 'email';
    emailButton.textContent = t(emailSent ? 'resendEmailCode' : 'sendEmailCode');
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
      const controls = [server, email, pw, code, switchButton, emailButton, cancel];
      for (const control of controls) control.disabled = true;
      try { await action(); }
      finally {
        for (const control of controls) control.disabled = false;
        if (method) code.focus();
      }
    });
  }

  const form = h('form', {
    onsubmit: (e) => {
      e.preventDefault();
      const verification = method && { kind: method, value: code.value.trim() };
      if (verification && !verification.value) return code.focus();
      return runVerification(async () => {
        const srv = server.value.trim().replace(/\/+$/, ''), mail = email.value.trim();
        // the same vault again (after a master password or KDF change elsewhere) is logged in again in place
        const old = accounts.find((a) => a.server === srv && a.email.toLowerCase() === mail.toLowerCase());
        if (!st.deviceId) await local.set({ deviceId: (st.deviceId = crypto.randomUUID()) }); // one id per install avoids new-device emails
        let r;
        try {
          r = await bw.login(srv, mail, pw.value, st.deviceId, verification, old?.twoFactorToken);
        } catch (e) {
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
        resetVerification();
        const fields = { kdf: r.kdf, protectedKey: r.protectedKey, tokens: r.tokens, ...(r.twoFactorToken && { twoFactorToken: r.twoFactorToken }) };
        const a = old || { id: newId(), server: srv, email: mail, label: label.value.trim() || mail, ...fields };
        await (old ? update(old, fields) : updateAccounts((list) => [...list, a]));
        await setKey(a, r.userKey);
        await syncAccount(a);
        merge();
        openUnlockedView();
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
  if (mode === 'save') return closeSave();
  const todo = locked();
  const pw = h('input', { type: 'password', required: true });
  const btn = h('button', { className: 'primary' }, t('unlock'));
  const err = h('p', { className: 'err' });
  const form = h('form', {
    onsubmit: (e) => {
      e.preventDefault();
      run(btn, err, async () => {
        const opened = await Promise.all(todo.map((a) =>
          bw.unlock(pw.value, a.email, a.kdf, a.protectedKey).then((k) => setKey(a, k)).then(() => true, (e) => e)));
        if (!opened.includes(true)) throw new Error([...new Set(opened.map((e) => errorText(e)))].join('\n'));
        pw.value = '';
        const problems = await loadVaults();
        openUnlockedView();
        if (problems) status(problems);
        refreshStale();
      });
    },
  },
    field(todo.length > 1 ? t('masterPasswordAll') : t('masterPassword'), pw),
    h('p', { className: 'muted' }, t('lockedVaults', new Intl.ListFormat(document.documentElement.lang).format(todo.map(a => a.label)))),
    h('div', { className: 'inline' }, btn, unlocked().length && h('button', { type: 'button', onclick: vaultView }, t('skip'))), err);
  showView(title(brand()), form, h('button', { className: 'link', onclick: accountsView }, t('vaults')));
  pw.focus();
}

function accountsView() {
  if (mode === 'save') return closeSave();
  const rows = accounts.map((a, i) => {
    const label = h('input', { value: a.label, title: t('vaultLabelHint'), onchange: () => update(a, { label: label.value.trim() || a.email }) });
    const remove = h('button', {
      title: t('removeVaultHint'),
      onclick: () => (remove.textContent === t('confirmAction') ? removeAccount(a) : (remove.textContent = t('confirmAction'))),
    }, t('remove'));
    return h('div', { className: 'row' },
      h('div', { className: 'info' }, label, h('small', {}, accounts.length > 1 && vaultTag(a.id), `${a.email} · ${new URL(a.server).host}${keys[a.id] ? '' : ' · ' + t('locked')}`)),
      h('div', { className: 'actions' },
        h('button', { title: t('raisePriority'), disabled: i === 0, onclick: () => move(i, -1) }, '↑'),
        h('button', { title: t('lowerPriority'), disabled: i === accounts.length - 1, onclick: () => move(i, 1) }, '↓'),
        remove));
  });
  const autoFill = h('input', { type: 'checkbox', checked: st?.autoFill !== false,
    onchange: async () => local.set({ autoFill: (st.autoFill = autoFill.checked) }) });
  showView(title(t('vaults')),
    h('p', { className: 'muted' }, t('vaultOrderHint')),
    h('div', { className: 'list' }, rows),
    h('label', { className: 'check' }, autoFill, t('autoFillHttps')),
    h('div', { className: 'inline' },
      h('button', { className: 'primary', onclick: loginView }, t('addVault')),
      h('button', { onclick: () => (unlocked().length ? vaultView() : unlockView()) }, t('done'))));
}

async function move(i, d) {
  const id = accounts[i]?.id;
  if (!id) return;
  await updateAccounts((list) => {
    const from = list.findIndex((a) => a.id === id), target = from + d;
    if (from < 0 || target < 0 || target >= list.length) return list;
    const next = [...list];
    [next[from], next[target]] = [next[target], next[from]];
    return next;
  });
  accountsView();
}

async function removeAccount(a) {
  const p = `${a.id}:`;
  await withStateLock(async () => {
    // Publish the removal before deleting session data so another popup cannot
    // reopen this account from its persisted key during the cleanup window.
    const latest = normalizedAccounts((await local.get('accounts')).accounts);
    if (!latest.some((x) => x.id === a.id)) return;
    const next = latest.filter((x) => x.id !== a.id);
    await local.set({ accounts: next });
    adoptAccounts(next);
    dropAccountKey(a.id);
    const stored = await local.get(`${p}ids`);
    const ids = Array.isArray(stored[`${p}ids`]) ? stored[`${p}ids`] : [];
    try {
      await local.remove([`${p}index`, `${p}index2`, `${p}index3`, `${p}index4`, `${p}index5`, `${p}eq`, `${p}ids`, `${p}profile`, `${p}generatorHistory`, ...ids.map((id) => `${p}c:${id}`)]);
    } finally {
      await session.remove([`${p}key`, `${p}summary`, `${p}list`]);
    }
    const { used = {} } = await local.get('used');
    await local.set({ used: Object.fromEntries(Object.entries(used || {}).filter(([k]) => !k.startsWith(`${a.id}:`))) });
  });
  merge();
  if (accounts.length) accountsView();
  else loginView();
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
  unlockView();
}

async function fullItem(a, raw) {
  if (!a || !keys[a.id] || !raw || typeof raw !== 'object') throw new Error(t('loginUnavailable'));
  const { [`${a.id}:profile`]: profile } = await local.get(`${a.id}:profile`);
  if (!profile || typeof profile !== 'object' || typeof profile.privateKey !== 'string') throw new Error(t('profileMissing'));
  const item = await bw.decryptLogin(raw, profile, keys[a.id]);
  return { ...item, a: a.id };
}

async function latestList(a, restoreSession = false) {
  const slot = `${a.id}:summary`;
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
  const active = (await session.get(slot))[slot];
  return keys[id] === key && active === bw.b64(key);
}

async function loadItem(i, purpose = 'full') {
  const key = keys[i.a], before = viewVersion;
  if (!await keyIsCurrent(i.a, key) || before !== viewVersion) throw new Error(t('vaultLockedForFill'));
  const item = await readVaultItem(local, i, key, purpose);
  if (!await keyIsCurrent(i.a, key) || before !== viewVersion) throw new Error(t('loginUnavailable'));
  return item;
}
const openEdit = async (i, confirmed) => (i.reprompt && !confirmed ? repromptView(i, () => openEdit(i, true).catch((e) => status(errorText(e)))) : editView(await loadItem(i)));

// Bitwarden's master password re-prompt: the password must open this vault's key again, then the list comes back and next runs.
function repromptView(i, next) {
  const a = acct(i.a);
  const pw = h('input', { type: 'password', required: true });
  const btn = h('button', { className: 'primary' }, t('continueButton'));
  const err = h('p', { className: 'err' });
  const form = h('form', {
    onsubmit: (e) => {
      e.preventDefault();
      return run(btn, err, async () => {
        const before = viewVersion;
        const k = a && keys[a.id] && await bw.unlock(pw.value, a.email, a.kdf, a.protectedKey);
        try {
          if (!k || !await keyIsCurrent(a.id, keys[a.id]) || bw.b64(k) !== bw.b64(keys[a.id])) throw new Error(t('wrongMasterPassword'));
        } finally { if (k) bw.clearKey(k); }
        if (viewVersion !== before) return;
        pw.value = '';
        if (mode !== 'save') vaultView();
        await next();
      });
    },
  }, field(t('masterPasswordFor', i.name || t('thisLogin')), pw), h('div', { className: 'inline' }, btn, h('button', { type: 'button', onclick: mode === 'save' ? closeSave : vaultView }, t('cancel'))), err);
  showView(title(brand()), form);
  pw.focus();
}

// Applies a saved cipher from the server's reply locally, no full sync needed.
async function storeCipher(a, raw) {
  if (acct(a.id) !== a || !keys[a.id] || !raw?.id) return;
  const p = `${a.id}:`;
  const stored = await local.get(`${p}ids`);
  const ids = Array.isArray(stored[`${p}ids`]) ? stored[`${p}ids`] : [];
  await local.set({ [`${p}c:${raw.id}`]: raw, [`${p}ids`]: ids.includes(raw.id) ? ids : [...ids, raw.id] });
  const base = (await latestList(a)) ?? [];
  const { [`${p}profile`]: profile } = await local.get(`${p}profile`);
  const [summary] = await bw.listVault({ profile, ciphers: [raw] }, keys[a.id]);
  if (!summary) throw new Error(t('decryptLoginFailed'));
  await setList(a, [...base.filter((i) => i.id !== raw.id), { ...summary, a: a.id }].sort(byName));
  merge();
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
    await local.remove(`${p}c:${item.id}`);
    await local.set({ [`${p}ids`]: ids.filter((id) => id !== item.id) });
    await setList(a, ((await latestList(a)) ?? []).filter((i) => i.id !== item.id));
    merge();
    vaultView();
  });
}

async function saveItem(a, item, value, permitted = async () => true) {
  let saved = false;
  if (acct(a.id) !== a || !keys[a.id]) return saved;
  const key = keys[a.id];
  const authorize = async () => acct(a.id) === a && await permitted() && await keyIsCurrent(a.id, key);
  if (item && (!item.raw || item.raw.edit === false)) throw new Error(item?.raw?.edit === false ? t('readOnlyLogin') : t('loginUnavailable'));
  // Keep the revision captured when the edit form opened. Reloading a newer
  // raw cipher here would turn a concurrent edit into an overwrite instead
  // of letting the server's lastKnownRevisionDate reject it.
  if (!await authorize()) return saved;
  let raw;
  try {
    raw = await bw.saveCipher(sess(a), key, item, value, authorize); // outside the lock, like syncAccount
  } catch (e) {
    if (/\(409\)/.test(e?.message || '')) throw new Error(t('loginChanged'));
    throw e;
  }
  await accountTask(a, async () => {
    if (!await authorize()) return;
    await storeCipher(a, raw);
    saved = true;
  });
  return saved;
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
  const guard = () => before === viewVersion && keyIsCurrent(item.a, key);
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

function showView(...nodes) {
  viewVersion++;
  clearListWork();
  delete app.dataset.mainTab;
  app.replaceChildren(...nodes);
}

function showMainTab(active, actions, ...nodes) {
  const theme = themeButton();
  theme.className = 'quiet';
  const bar = h('div', { className: 'bar' }, brand(), h('nav', {}, ...actions,
    h('button', { type: 'button', className: 'quiet', title: t('lockAllVaults'), onclick: lockAll }, t('lockButton')), theme));
  const button = (id, label, open) => h('button', {
    type: 'button', className: 'nav-' + id, ariaCurrent: active === id ? 'page' : null,
    onclick: () => {
      if (app.dataset.mainTab === id) return;
      open();
    },
  }, label);
  const nav = h('nav', { className: 'main-nav', ariaLabel: t('navMain') },
    button('vault', t('navVault'), vaultView), button('generator', t('navGenerator'), generatorView),
    button('send', t('navSend'), sendView));
  showView(bar, ...nodes, nav);
  app.dataset.mainTab = active;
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
    addHistory: entry => request('add', { entry }),
    markCopied: (id, status) => request('mark', { id, status }),
    clearHistory: () => request('clear'),
  };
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
    const { createGeneratorView } = await import('./generator-view.js');
    if (!panel.isConnected || generatorState !== state) return;
    panel.append(createGeneratorView({ h, state, website: host || '', ...generatorHistory(account, key),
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
  vaultView();
}

async function sendView(accountId = sendAccountId, initialType) {
  const available = unlocked();
  const account = available.find(a => a.id === accountId) || available[0];
  if (mode || !account) return;
  sendAccountId = account.id;
  const { id, server, protectedKey } = account;
  const key = keys[id], keySlot = `${id}:key`;
  const panel = h('div', { className: 'main-scroll' });
  showMainTab('send', [], panel);

  const current = () => keys[id] === key && acct(id)?.server === server && acct(id)?.protectedKey === protectedKey;
  const authorize = async () => {
    const [stored, open] = await Promise.all([local.get('accounts'), session.get(keySlot)]);
    return current() && open[keySlot] === bw.b64(key) &&
      stored.accounts?.some(a => a.id === id && a.server === server && a.protectedKey === protectedKey);
  };
  try {
    const [api, { createSendView }] = await Promise.all([import('./send.js'), import('./send-view.js')]);
    if (!panel.isConnected || !current()) return;
    const link = item => {
      if (!panel.isConnected || !current()) throw new Error(t('vaultClosedDuringSave'));
      return api.sendLink(server, item);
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
        list: () => api.listSends(sess(account), key, authorize),
        create: draft => api.saveSend(sess(account), key, draft, null, authorize),
        update: (item, draft) => api.saveSend(sess(account), key, draft, item, authorize),
        remove: item => api.deleteSend(sess(account), item.id, authorize),
        removePassword: item => api.removeSendPassword(sess(account), key, item, authorize),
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
    if (!await keyIsCurrent(item.a, key)) throw new Error(t('vaultLockedForFill'));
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
  if (mode === 'save' && !sv) return closeSave();
  if (pk) return passkeyView();
  if (sv) return saveView();
  const multi = accounts.length > 1;
  const siteFor = loginsBySite(vault, tabSites, i => equiv.get(i.a), rank, st.used);
  const here = [...siteFor.keys()];
  const topSite = tabSites.find(site => site.frameId === 0 && site.href === pageUrl);
  const fillHere = item => fill(item, (selected, code, guard) => fillTab(tab.id, selected, equiv.get(item.a), code, guard, siteFor.get(item)));
  let top;
  const q = h('input', {
    id: 'search', type: 'search', placeholder: t('searchAllLogins'), value: query,
    oninput: () => ((query = q.value), draw()),
    onkeydown: (e) => e.key === 'Enter' && !e.isComposing && top && fillHere(top),
  });
  const sections = h('div', { className: 'vault-sections main-scroll' });
  const quiet = (text, title, onclick) => h('button', { className: 'quiet', title, onclick }, text);
  const row = (i, primary) => h('div', { className: 'row' },
    h('div', { className: 'info' },
      h('span', { className: 'login-username', title: i.username }, i.username || t('noUsername')),
      siteFor.has(i) && new URL(siteFor.get(i).href).origin !== new URL(pageUrl).origin
        && h('small', {}, new URL(siteFor.get(i).href).host),
      (i.hasTotp || i.passkeys || i.note) && h('small', {}, i.hasTotp && totpButton(i), i.passkeys && h('span', {}, t('passkey')),
        i.note && h('button', { className: 'quiet tag', title: t('openNote'), onclick: () => openEdit(i).catch((e) => status(errorText(e))) }, t('note')))),
    h('div', { className: 'actions' },
      (siteFor.has(i) || (topSite && i.viewPassword !== false)) && h('button', {
        className: primary ? 'primary' : '', title: primary ? t('fillEnter') : t('fill'),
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
    const section = (label, items, primary, empty) => {
      const list = h('div', { className: 'list' });
      pending.push(appendLoginCards(list, items, i => row(i, i === primary)));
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
  const last = Math.min(...unlocked().map((a) => a.lastSync || 0));
  const ago = last ? Math.round((Date.now() - last) / 60e3) : null;
  const lastSynced = ago < 1 ? t('justNow') : ago < 120 ? t('minutesAgo', ago) : t('hoursAgo', Math.round(ago / 60));
  const syncBtn = h('button', {
    id: 'sync', className: 'quiet', title: ago == null ? t('syncNow') : t('syncNowWithTime', lastSynced),
    onclick: () => ((syncBtn.textContent = t('syncing')), run(syncBtn, document.getElementById('status'), syncAll).finally(() => (syncBtn.textContent = t('sync')))),
  }, t('sync'));
  const neverLock = h('input', {
    type: 'checkbox', checked: !!st.neverLock,
    onchange: async () => {
      await withStateLock(async () => {
        const latest = normalizedAccounts((await local.get('accounts')).accounts);
        const next = latest.map((a) => {
          const copy = { ...a }, key = keys[a.id];
          if (neverLock.checked && key) copy.persistKey = bw.b64(key);
          else delete copy.persistKey;
          return copy;
        });
        await local.set({ neverLock: (st.neverLock = neverLock.checked), accounts: next });
        adoptAccounts(next);
      });
    },
  });
  const stillLocked = locked().length;
  showMainTab('vault', [quiet(t('newButton'), t('addLogin'), () => editView(null)), syncBtn],
    h('header', {}, q), h('p', { id: 'status', className: 'err', role: 'status' }), sections,
    h('footer', {},
      h('label', { className: 'check', title: t('neverLockHint') }, neverLock, t('neverLock')),
      h('span', {},
        stillLocked > 0 && h('button', { className: 'link', onclick: unlockView }, t('lockedCount', stillLocked)),
        h('button', { className: 'link', onclick: accountsView }, multi ? t('vaultCount', accounts.length) : t('manageVaults')))));
  draw();
  q.focus();
}

function editView(item) {
  if (mode === 'save') return closeSave();
  const name = h('input', { value: item ? item.name : host || '', required: true });
  const user = h('input', { value: item?.username || '' });
  const hidden = item?.viewPassword === false; // hidden by an organization policy: left empty, the saved one is kept
  const pass = h('input', { type: 'password', value: hidden ? '' : item?.password || '', placeholder: hidden ? t('orgHidden') : null });
  const totp = h('input', { value: item?.totp || '', placeholder: t('totpPlaceholder') });
  const uris = h('textarea', { rows: 2, value: (item ? item.uris : host ? [new URL(tab.url).origin] : []).join('\n'), placeholder: t('oneUrlPerLine') });
  const notes = h('textarea', { rows: 3, value: item?.notes || '' });
  const target = !item && unlocked().length > 1 && h('select', {}, unlocked().map((a) => h('option', { value: a.id }, a.label)));
  const readOnly = item?.raw.edit === false;
  const btn = h('button', { className: 'primary', disabled: readOnly }, readOnly ? t('readOnly') : t('save'));
  const err = h('p', { className: 'err' });
  // second click confirms; the item goes to the server's trash
  const del = h('button', {
    type: 'button', className: 'danger', title: t('deleteHint'),
    onclick: () => (del.textContent === t('confirmAction') ? run(del, err, () => deleteItem(item)) : (del.textContent = t('confirmAction'))),
  }, t('deleteButton'));
  const form = h('form', {
    onsubmit: (e) => {
      e.preventDefault();
      if (readOnly) return;
      run(btn, err, async () => {
        if (totp.value.trim()) await bw.totp(totp.value.trim()); // reject a bad secret before saving it
        const a = acct(item?.a || (target ? target.value : unlocked()[0].id));
        if (!await saveItem(a, item, {
          name: name.value.trim(), username: user.value, password: hidden && !pass.value ? item.password : pass.value, totp: totp.value.trim(), notes: notes.value,
          uris: uris.value.split('\n').map((u) => u.trim()).filter(Boolean),
        })) throw new Error(t('vaultClosedDuringSave'));
        vaultView();
      });
    },
  },
    target && field(t('vault'), target),
    field(t('nameLabel'), name), field(t('username'), user),
    field(t('password'), h('div', { className: 'inline' }, pass,
      h('button', { type: 'button', onclick: () => (pass.type = pass.type === 'password' ? 'text' : 'password') }, t('show')),
      h('button', { type: 'button', onclick: e => run(e.currentTarget, err, async () => {
        const account = unlocked()[0];
        if (!account) throw new Error(t('vaultClosedDuringSave'));
        const key = keys[account.id];
        const previous = pass.value;
        const { generate } = await import('./generator.js');
        if (!pass.isConnected || keys[account.id] !== key || pass.value !== previous) return;
        const value = generate('password', st.generatorPreferences?.password);
        const entry = { id: crypto.randomUUID(), value, mode: 'password', createdAt: Date.now(), copied: false };
        generatorHistory(account, key).addHistory(entry).catch(() => {
          if (pass.isConnected) err.textContent = t('genHistoryWriteError');
        });
        pass.value = value;
        pass.type = 'text';
      }) }, t('generate')))),
    field(t('totpLabel'), totp), field(t('urls'), uris), field(t('notes'), notes),
    h('div', { className: 'inline' }, btn, h('button', { type: 'button', onclick: vaultView }, t('cancel')), item && !readOnly && del), err);
  showView(title(item ? t('editLogin') : t('addLogin')), item && accounts.length > 1 && h('p', { className: 'muted' }, vaultTag(item.a)), form);
  name.focus();
}

const CANCEL = { error: { name: 'NotAllowedError', message: 'Cancelled' } };
const TIMEOUT = { error: { name: 'NotAllowedError', message: 'Timed out' } };
let pkTimer;

function closeSave() {
  const active = !!sv;
  saveCancelled = true;
  sv = null;
  if (saveTimer) clearTimeout(saveTimer), saveTimer = null;
  showView();
  if (active) {
    session.remove(`save:${modeKey}`);
    window.close();
  } else if (mode === 'save') window.close();
}

// A lock/removal in another popup revokes this window's in-memory keys and any hand-off UI.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'session') return;
  const has = (key) => Object.prototype.hasOwnProperty.call(changes, key);
  if (mode === 'save' && has(`save:${modeKey}`) && changes[`save:${modeKey}`].newValue === undefined) return closeSave();
  if (mode === 'pk' && has(`pk:${modeKey}`) && changes[`pk:${modeKey}`].newValue === undefined) return answer(CANCEL);
  const removed = [...new Set(Object.entries(changes).filter(([k, v]) => /:key$/.test(k)
    && (v.newValue === undefined || (keys[k.slice(0, -4)] && v.newValue !== bw.b64(keys[k.slice(0, -4)]))))
    .map(([k]) => k.slice(0, k.lastIndexOf(':'))))];
  if (!removed.length) return;
  generatorState = undefined;
  for (const id of removed) dropAccountKey(id);
  merge();
  if (pk) answer(CANCEL);
  else if (mode === 'save') closeSave();
  else if (st && accounts.length) unlocked().length ? vaultView() : unlockView();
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

// ponytail: user verification is the unlocked vault plus this click; there is no extra master password prompt.
function passkeyView() {
  const { kind, rpId, origin, options: o } = pk;
  const err = h('p', { className: 'err' });
  const multi = unlocked().length > 1;
  const pkRow = (text, sub, btn) => h('div', { className: 'row' },
    h('div', { className: 'info' }, h('b', { title: text }, text), sub && h('small', {}, sub)), h('div', { className: 'actions' }, btn));
  const action = (text, primary, fn) => {
    const b = h('button', { type: 'button', className: primary ? 'primary' : '', onclick: () => run(b, err, fn) }, text);
    return b;
  };
  const authorized = async (a) => {
    const id = typeof a === 'string' ? a : a?.id || a?.a;
    const current = await session.get(`${id}:key`);
    return !!id && !!keys[id] && current[`${id}:key`] === bw.b64(keys[id]);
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
        action(t('use'), true, async () => {
          const selected = await loadItem(i, 'passkey');
          const credential = selected.passkeys?.find(c => c.credentialId === p.credentialId && c.rpId?.toLowerCase() === rpId);
          if (!pk || !credential) return answer(CANCEL);
          const result = await bw.passkeyGet(credential, o, origin);
          if (!await authorized(i.a)) return answer(CANCEL);
          await markUsed(i);
          answer({ result });
        })));
    return show(t('signInWithPasskey'), rows.length ? t('passkeysFor', rpId) : t('noPasskeys', rpId), rows);
  }

  const exclude = ids(o.excludeCredentials);
  // no auto-answer: the user may still want to add a security key next to it
  if (mine.some((m) => exclude.has(m.id))) return show(t('savePasskey'), t('passkeyExists'), []);
  const save = async (a, item) => {
    if (!a || !await authorized(a)) return answer(CANCEL);
    const { passkey, result } = await bw.passkeyCreate(o, origin, rpId);
    if (!await authorized(a)) return answer(CANCEL);
    const v = item ? { ...item, passkey }
      : { name: o.rp.name || rpId, username: o.user.name || '', password: '', totp: '', notes: '', uris: [origin], passkey };
    if (!pk) return; // timed out or cancelled meanwhile: never store a passkey the site won't receive
    if (!await saveItem(a, item, v, () => !!pk)) return answer(CANCEL);
    if (!await authorized(a)) return answer(CANCEL);
    answer({ result });
  };
  // existing logins for the site that have no passkey yet
  const rows = vault.filter((i) => bw.matches(i, pageUrl, equiv.get(i.a)) && !i.passkeys).map((i) =>
    pkRow(i.username || t('noUsername'), `${i.name}${multi ? ` · ${acct(i.a)?.label}` : ''}`,
      action(t('saveHere'), false, async () => save(acct(i.a), await loadItem(i)))));
  const target = multi && h('select', {}, unlocked().map((a) => h('option', { value: a.id }, a.label)));
  const create = h('div', { className: 'inline' }, target,
    action(t('saveAsNew'), true, () => save(target ? acct(target.value) : unlocked()[0])));
  show(t('savePasskey'), t(rows.length ? 'choosePasskeyLogin' : 'askSavePasskey', o.user.name || t('thisAccount'), rpId), rows, create);
}

// The "save this login?" bar. sv: { kind: 'add' | 'update', username, password, origin, a?, id? } from background.js.
function saveView() {
  if (mode !== 'save' || !sv) return closeSave();
  const offer = sv;
  const { kind, username, password, origin, expires } = offer;
  const entry = kind === 'update' && vault.find(i => i.a === offer.a && i.id === offer.id);
  if (kind === 'update' && (!entry || entry.rev !== offer.rev)) return closeSave();
  const err = h('p', { className: 'err' });
  const close = closeSave;
  const valid = () => !saveCancelled && sv === offer && expires > Date.now();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => sv?.expires === expires && close(), Math.max(0, expires - Date.now()));
  const target = kind === 'add' && unlocked().length > 1 && h('select', {}, unlocked().map((a) => h('option', { value: a.id }, a.label)));
  const save = h('button', {
    className: 'primary',
    onclick: () => run(save, err, async () => {
      if (!valid()) return close();
      const a = acct(offer.a || (target ? target.value : unlocked()[0]?.id));
      if (!a || !keys[a.id]) return close();
      const rawSlot = `${a.id}:c:${offer.id}`;
      const raw = entry ? (await local.get(rawSlot))[rawSlot] : null;
      if (!valid()) return close();
      if (entry && (!raw || raw.id !== entry.id || raw.deletedDate || raw.revisionDate !== offer.rev || raw.edit === false))
        throw new Error(t('loginChanged'));
      const authorize = async () => {
        const key = `${a.id}:key`, handoff = `save:${modeKey}`;
        const state = await session.get([key, handoff]);
        if (!valid() || !keys[a.id] || state[key] !== bw.b64(keys[a.id]) || state[handoff]?.expires !== expires) return false;
        if (entry) {
          const latest = (await local.get(rawSlot))[rawSlot];
          if (!latest || latest.deletedDate || latest.edit === false || latest.revisionDate !== offer.rev || latest.reprompt !== raw.reprompt) return false;
        }
        return valid();
      };
      const write = async () => {
        if (!await authorize()) return close();
        const item = entry ? await fullItem(a, raw) : null;
        await saveItem(a, item, item ? { ...item, password }
          : { name: new URL(origin).hostname, username, password, totp: '', notes: '', uris: [origin] }, authorize);
        close();
      };
      if (entry && (entry.reprompt || raw.reprompt === 1)) return repromptView(entry, write);
      await write();
    }),
  }, kind === 'add' ? t('save') : t('update'));
  const never = kind === 'add' && h('button', {
    title: t('neverSaveHint', new URL(origin).hostname),
    onclick: async () => {
      if (!valid()) return close();
      const { neverSave = [] } = await local.get('neverSave');
      const hostname = new URL(origin).hostname;
      await local.set({ neverSave: [...new Set((Array.isArray(neverSave) ? neverSave : []).concat(hostname))] });
      close();
    },
  }, t('neverSave'));
  showView(
    h('div', { className: 'bar' }, brand()),
    h('p', {}, username
      ? t(kind === 'add' ? 'askSaveUserLogin' : 'askUpdatePassword', username, new URL(origin).host)
      : t(kind === 'add' ? 'askSaveLogin' : 'askUpdateLogin', new URL(origin).host)),
    ...(entry ? [h('div', { className: 'row' }, h('div', { className: 'info' },
      h('b', { title: entry.name }, entry.name), entry.uris.map(uri => h('small', { title: uri }, uri))), vaultTag(entry.a))] : []),
    h('div', { className: 'inline' }, target, save, never, h('button', { onclick: close }, t('notNow'))), err);
  fitWindow();
}

document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 's') {
    e.preventDefault();
    document.getElementById('sync')?.click();
  }
});

start().catch((e) => mode === 'save' ? closeSave() : showView(h('p', { className: 'err' }, errorText(e))));
