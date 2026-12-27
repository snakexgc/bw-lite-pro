import * as bw from '../platform/bitwarden.js';
import { collator, local, mode, popup, replacingSessionKeys, session } from './state.js';
import { mutateAccounts, vaultApiSession, withStateLock } from '../auth/account-state.js';
import { t } from '../i18n/messages.js';
import { requiresPasswordChange } from '../auth/master-password-policy.js';

const newId = () => crypto.randomUUID().slice(0, 8);

const keyBytes = bw.vaultKeyBytes;

function dropAccountKey(id) {
  if (popup.keys[id]) bw.clearKey(popup.keys[id]);
  delete popup.keys[id];
  delete popup.lists[id];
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
  const old = new Map(popup.accounts.map((a) => [a.id, a]));
  popup.accounts = normalizedAccounts(next).map((raw) => {
    const a = old.get(raw.id);
    if (!a) return raw;
    // A storage snapshot is authoritative. Remove fields omitted by it so a
    // stale persisted key cannot survive a lock or removal in another window.
    for (const key of Object.keys(a)) if (!Object.prototype.hasOwnProperty.call(raw, key)) delete a[key];
    return Object.assign(a, raw);
  });
  if (popup.settings) popup.settings.accounts = popup.accounts;
  return popup.accounts;
};

const acct = (id) => popup.accounts.find((a) => a.id === id);

const unlocked = () => popup.accounts.filter((a) => popup.keys[a.id]);

const locked = () => popup.accounts.filter((a) => !popup.keys[a.id]);

const rank = (id) => popup.accounts.findIndex((a) => a.id === id);

// Account changes are patches against the latest storage value. No popup writes
// its old complete array back after another popup has changed it.
const updateAccounts = (mutate) => mutateAccounts(local, async (current) => normalizedAccounts(await mutate(normalizedAccounts(current))))
  .then((next) => adoptAccounts(next));

const update = (a, patch) => updateAccounts((list) => list.map((x) => x.id === a.id ? { ...x, ...patch } : x));

const sess = a => vaultApiSession(a, local, updateAccounts, adoptAccounts, session);

const accountTask = (a, fn) => withStateLock(async () => {
  const latest = normalizedAccounts((await local.get('accounts')).accounts);
  if (!latest.some((x) => x.id === a.id)) return;
  adoptAccounts(latest);
  const current = acct(a.id);
  const cached = await session.get(`${a.id}:key`);
  if (!popup.keys[a.id] || bw.b64(popup.keys[a.id]) !== cached[`${a.id}:key`]) return;
  return fn(current);
});

// used: { 'account:cipher': time of last fill or passkey sign-in }, kept on this computer only, like Bitwarden's last used.
const markUsed = (i) => {
  if (mode === 'pk' && !popup.passkeyRequest) return Promise.resolve();
  popup.settings.used = { ...(popup.settings.used && typeof popup.settings.used === 'object' ? popup.settings.used : {}), [`${i.a}:${i.id}`]: Date.now() };
  return chrome.runtime.sendMessage({ bwliteUsed: { a: i.a, id: i.id } }).catch(() => {});
};

const byName = (a, b) => collator.compare(a.name, b.name) || collator.compare(a.username, b.username);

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
    popup.settings = migrated;
    await session.clear();
  });
}

// "Never lock" (like Bitwarden's Never timeout) also keeps the key in local storage so it survives a browser restart.
async function setKey(a, key, fields, expectedWrapper = a.protectedKey, matchesNewVault, unlockPassword) {
  return withStateLock(async () => {
    const latest = normalizedAccounts((await local.get('accounts')).accounts);
    const existing = latest.find(x => x.id === a.id && x.server === a.server && x.email === a.email && x.protectedKey === expectedWrapper);
    if (matchesNewVault && latest.some(row => row.id === a.id || matchesNewVault(row))) throw new Error(t('loginChanged'));
    if (!matchesNewVault && !existing) {
      throw new Error(t('vaultLockedForFill'));
    }
    if (fields?.tokens && !validLoginSubject(a, existing, fields.tokens)) {
      throw new Error(t('invalidIdentityToken'));
    }
    if (unlockPassword !== undefined && await requiresPasswordChange(unlockPassword, existing.email, existing)) {
      throw Object.assign(new Error(t('passwordResetRequired')), { messageId: 'passwordResetRequired' });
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
      try { await local.set({ accounts: next, activeAccountId: row.id }); (popup.settings ??= {}).activeAccountId = row.id; }
      catch (error) {
        await session.remove(keySlot).catch(() => {});
        throw error;
      }
      popup.keys[a.id] = key;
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
    if (popup.keys[a.id] && popup.keys[a.id] !== key) dropAccountKey(a.id);
    const changes = { accounts: next };
    if (fields?.tokens) changes.activeAccountId = row.id;
    if (upgraded) {
      const slot = a.id + ':profile';
      const stored = (await local.get(slot))[slot];
      changes[a.id + ':index8'] = null;
      if (stored) changes[slot] = { ...stored, requireUriChecksums: true };
      delete popup.lists[a.id];
    }
    await local.set(changes);
    if (changes.activeAccountId) (popup.settings ??= {}).activeAccountId = row.id;
    adoptAccounts(next);
    await session.set({ [keySlot]: k });
    popup.keys[a.id] = key;
    return acct(a.id);
  }).catch(error => {
    if (popup.keys[a.id] !== key) bw.clearKey(key);
    throw error;
  });
}

async function keyIsCurrent(id, key) {
  if (!key || popup.keys[id] !== key) return false;
  const slot = `${id}:key`;
  const [open, stored] = await Promise.all([session.get(slot), local.get('accounts')]);
  const a = acct(id);
  return popup.keys[id] === key && open[slot] === bw.b64(key) && !!a &&
    stored.accounts?.some(other => other.id === id && other.server === a.server && other.protectedKey === a.protectedKey);
}

// Compare the account seen at login with the latest one under the storage lock.
// Both cloud and self-hosted sign-ins require a nonempty JWT subject.
function validLoginSubject(draft, current, tokens) {
  const subject = bw.accessTokenClaims(tokens.access)?.sub;
  if (typeof subject !== 'string' || !subject) return false;
  return [draft, current].every(account => {
    const previous = account?.tokens?.access && bw.accessTokenClaims(account.tokens.access)?.sub;
    return !previous || previous === subject;
  });
}

export { accountTask, acct, adoptAccounts, byName, dropAccountKey, keyBytes, keyIsCurrent, locked, markUsed, migrate, newId, normalizedAccounts, rank, sess, setKey, unlocked, update, updateAccounts };
