import * as bw from '../platform/bitwarden.js';
import { mutateAccounts, vaultApiSession, withStateLock } from '../auth/account-state.js';
import { applyVaultSnapshot } from './sync-snapshot.js';
import { passwordPolicyFromSync } from '../auth/master-password-policy.js';

const interval = 6 * 60 * 60 * 1000;
const issue = id => Object.assign(new Error(id), { messageId: id, messageArgs: [] });
const sameAccount = (left, right) => left?.id === right.id && left.server === right.server && left.protectedKey === right.protectedKey;
const sameTokens = (left, right) => left?.access === right?.access && left?.refresh === right?.refresh;
const due = timestamp => !timestamp || Date.now() - timestamp >= interval;

async function saveForUnlock(session, prefix, sync, meta) {
  // Only extension contexts can read session storage. Leave a retry marker when
  // an encrypted response exceeds the browser's in-memory storage quota.
  try {
    await session.set({ [prefix + 'syncPending']: { ...meta, hasResponse: true }, [prefix + 'syncResponse']: sync });
  } catch {
    await session.remove(prefix + 'syncResponse');
    await session.set({ [prefix + 'syncPending']: { ...meta, hasResponse: false } });
  }
}

export async function syncVaultAccount(local, session, account, {
  key, previous, force = true, scheduled = false, useStaged = false, skipTokenRefresh = false,
} = {}) {
  const prefix = account.id + ':', generationSlot = prefix + 'generation', keySlot = prefix + 'key';
  const identity = { id: account.id, server: account.server, protectedKey: account.protectedKey };
  const pendingSlot = prefix + 'syncPending', responseSlot = prefix + 'syncResponse';
  const expectedKey = key && bw.b64(key);
  return withStateLock(async () => {
    let refreshBefore = !skipTokenRefresh;
    for (let attempt = 0; attempt < 2; attempt++) {
      const [stored, memory] = await Promise.all([local.get(['accounts', generationSlot]), session.get([keySlot, pendingSlot])]);
      const current = stored.accounts?.find(row => sameAccount(row, identity));
      if (!current?.tokens?.access) return;
      const openKey = memory[keySlot] ?? current.persistKey;
      if (expectedKey && openKey !== expectedKey) return;
      const generation = stored[generationSlot] ?? null;
      const staged = memory[pendingSlot];
      const validStage = staged && sameAccount(staged, current) && staged.generation === generation;
      if (validStage && !openKey && scheduled && !due(staged.started)) return;
      const needsMigration = current.lastSync && !current.syncSchema &&
        Array.isArray((await local.get(prefix + 'ids'))[prefix + 'ids']);
      if (scheduled && !validStage && !needsMigration && !due(current.lastSync)) return;

      const client = vaultApiSession(current, local, mutate => mutateAccounts(local, mutate), undefined, session);
      let started = Date.now(), sync;
      if (validStage && openKey && staged.hasResponse && (scheduled || useStaged)) {
        sync = (await session.get(responseSlot))[responseSlot];
        if (sync) started = staged.started;
      }
      let unchanged = false;
      if (!sync && !force && !needsMigration && !validStage && current.lastSync > 0 && current.lastSync <= started &&
          Array.isArray((await local.get(prefix + 'ids'))[prefix + 'ids'])) {
        const revision = await bw.api(client, '/accounts/revision-date');
        if (Number.isFinite(revision) && revision < 0) {
          await client.invalidate(client.tokens);
          throw issue('sessionExpired');
        }
        unchanged = Number.isFinite(revision) && revision <= current.lastSync;
      }
      if (!sync && !unchanged) {
        sync = await bw.api(client, '/sync', 'GET', undefined, undefined, { refreshBefore });
        refreshBefore = false;
      }
      const stamp = sync?.profile?.securityStamp;
      const stampHash = typeof stamp === 'string' ? bw.b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(stamp))) : null;
      const result = await withStateLock(async () => {
        const [latest, unlocked] = await Promise.all([local.get(['accounts', generationSlot]), session.get(keySlot)]);
        const row = latest.accounts?.find(entry => sameAccount(entry, identity));
        if (!row?.tokens?.access) return;
        if (!sameTokens(row.tokens, client.tokens) || (latest[generationSlot] ?? null) !== generation) return 'retry';
        if (sync?.profile?.forcePasswordReset === true) return 'passwordResetRequired';
        if (sync && row.securityStampHash && row.securityStampHash !== stampHash) return 'sessionExpired';
        const encoded = unlocked[keySlot] ?? row.persistKey;
        if (expectedKey && encoded !== expectedKey) return;
        if (sync && !encoded) {
          const policy = passwordPolicyFromSync(sync);
          if (JSON.stringify(row.masterPasswordPolicy ?? null) !== JSON.stringify(policy)) {
            await local.set({ accounts: latest.accounts.map(entry => entry === row ? { ...entry, masterPasswordPolicy: policy } : entry) });
          }
          await saveForUnlock(session, prefix, sync, { id: row.id, server: row.server, protectedKey: row.protectedKey, started, generation });
          return;
        }
        if (unchanged) {
          await local.set({ accounts: latest.accounts.map(entry => entry === row ? { ...entry, lastSync: started } : entry) });
          return;
        }
        const currentKey = bw.vaultKeyBytes(encoded);
        if (!currentKey) return;
        try {
          await bw.checkSyncKey(sync, currentKey);
          if (!unlocked[keySlot]) await session.set({ [keySlot]: encoded });
          const items = await applyVaultSnapshot(local, session, latest.accounts, row, currentKey, previous, sync, started, stampHash);
          await session.remove([pendingSlot, responseSlot]);
          return { items };
        } catch (error) {
          if (validStage && staged.hasResponse) {
            await session.remove(responseSlot);
            await session.set({ [pendingSlot]: { ...staged, hasResponse: false } });
          }
          throw error;
        } finally { bw.clearKey(currentKey); }
      });
      if (result === 'retry') continue;
      if (result === 'sessionExpired' || result === 'passwordResetRequired') {
        await client.invalidate(client.tokens);
        throw issue(result);
      }
      return result;
    }
    throw issue('loginChanged');
  }, 'bwlite:sync:' + account.id);
}
