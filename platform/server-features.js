import { withStateLock } from '../auth/account-state.js';
import { api } from '../auth/session.js';
import { configOrFallback, previousGlobalConfig, serverConfig } from './config-cache.js';

const answers = new WeakMap();

function validConfig(record, server, protectedKey) {
  return !!record && record.server === server && record.protectedKey === protectedKey && record.expires >= Date.now();
}

export function cachedServerFeature(record, account, name) {
  if (validConfig(record, account.server, account.protectedKey) && typeof record.features?.[name] === 'boolean') {
    return record.features[name];
  }
}

async function readConfig(client, authorize) {
  const row = await api(client, '/config', 'GET', undefined, authorize);
  return serverConfig(client.server, row);
}

async function accountConfig(client, authorize, state) {
  const { local, id, protectedKey } = client.configStore;
  const slot = id + ':serverConfig';
  const active = async () => {
    const { accounts = [], activeAccountId } = await local.get(['accounts', 'activeAccountId']);
    const current = accounts.find(a => a.id === activeAccountId && a.tokens?.access)
      ?? accounts.find(a => a.tokens?.access);
    return current?.id === id && current.server === client.server && current.protectedKey === protectedKey &&
      (!authorize || await authorize());
  };
  // Only other config readers for this account queue behind a network request.
  // Never hold the account mutation lock across fetch or token refresh.
  return withStateLock(async () => {
    const cached = (await local.get(slot))[slot];
    if (validConfig(cached, client.server, protectedKey)) return cached;
    // Rendering a unified list may inspect other accounts' cached flags. It
    // must never cause a background fetch or token refresh for those accounts.
    if (!await active()) return;
    // The previous config is only a fallback, never renewed by a failed read.
    state.previous = cached?.server === client.server && cached.protectedKey === protectedKey
      ? cached : await previousGlobalConfig(client.server, local);
    const record = await readConfig(client, active);
    record.protectedKey = protectedKey;
    if (authorize && !await authorize()) return;
    return withStateLock(async () => {
      const { accounts = [] } = await local.get('accounts');
      if (!accounts.some(row => row.id === id && row.server === client.server &&
          row.protectedKey === protectedKey && row.tokens?.access === client.tokens.access)) return;
      await local.set({ [slot]: record });
      return record;
    });
  }, 'bwlite:config:' + id);
}

// An extension session persists only supported flags. Standalone clients without
// account storage can share requests within one unlocked key's lifetime.
export async function warmServerConfig(client, key, authorize) {
  const store = client.configStore;
  const identity = key ?? client;
  let record = answers.get(identity);
  if (!validConfig(record, client.server, store?.protectedKey) || record.id !== store?.id) {
    const previous = record?.server === client.server && record.id === store?.id &&
      record.protectedKey === store?.protectedKey ? record.previous : undefined;
    record = { server: client.server, protectedKey: store?.protectedKey, id: store?.id, expires: Infinity, previous };
    record.answer = (store ? accountConfig(client, authorize, record) : readConfig(client, authorize))
      .catch(() => undefined).then(answer => {
        record.expires = answer?.expires ?? 0;
        if (answer) record.previous = answer;
        return answer;
      });
    answers.set(identity, record);
  }
  return configOrFallback(record.answer, async () => {
    if (!record.previous || (authorize && !await authorize())) return;
    if (store) {
      const { accounts = [] } = await store.local.get('accounts');
      if (!accounts.some(a => a.id === store.id && a.server === client.server &&
          a.protectedKey === store.protectedKey && a.tokens?.access === client.tokens.access)) return;
    }
    return record.previous;
  });
}

export async function serverFeature(client, key, name, authorize, onVerified) {
  const answer = await warmServerConfig(client, key, authorize);
  const enabled = answer?.features[name] === true;
  if (answer && onVerified) await onVerified(enabled, answer.expires);
  return enabled;
}
