import * as bw from '../platform/bitwarden.js';
import { mutateAccounts, vaultApiSession, withStateLock } from '../auth/account-state.js';
import { readVaultIndex } from './cache.js';
import { applyVaultSnapshot } from './sync-snapshot.js';
import { passwordPolicyFromSync } from '../auth/master-password-policy.js';
import { warmServerConfig } from '../platform/server-features.js';
import { anonymousConfig } from '../platform/config-cache.js';
import { accessTokenClaims } from '../auth/session.js';

const interval = 6 * 60 * 60 * 1000;
const issue = id => Object.assign(new Error(id), { messageId: id, messageArgs: [] });
const sameAccount = (left, right) => left?.id === right.id && left.server === right.server && left.protectedKey === right.protectedKey;
const sameTokens = (left, right) => left?.access === right?.access && left?.refresh === right?.refresh;
const due = timestamp => !timestamp || Date.now() - timestamp >= interval;

async function saveForUnlock(local, session, prefix, sync, meta) {
  const marker = prefix + 'syncPending', response = prefix + 'syncResponse', spill = prefix + 'syncSpill';
  try {
    await session.set({ [marker]: meta, [response]: sync });
  } catch {
    // A large sync can exceed storage.session. Encrypt everything (including
    // profile metadata) with a fresh, session-only key before using local storage.
    const key = crypto.getRandomValues(new Uint8Array(64));
    try {
      const sealed = await bw.encrypt(JSON.stringify(sync), key);
      await local.set({ [spill]: sealed });
      await session.remove(response);
      await session.set({ [marker]: { ...meta, spillKey: bw.b64(key) } });
    } catch (error) {
      await local.remove(spill);
      throw error;
    } finally { bw.clearKey(key); }
    return;
  }
  await local.remove(spill);
}

async function readStaged(local, session, prefix, marker) {
  if (!marker.spillKey) return (await session.get(prefix + 'syncResponse'))[prefix + 'syncResponse'];
  const key = bw.vaultKeyBytes(marker.spillKey);
  if (!key) throw issue('transferInvalidVault');
  try {
    const slot = prefix + 'syncSpill';
    return JSON.parse(await bw.decStr((await local.get(slot))[slot], key));
  } finally { bw.clearKey(key); }
}

export function syncVaultAccount(local, session, account, options = {}) {
  const run = () => syncAccountRequest(local, session, account, options);
  // Browser foreground messages run serially. Only a direct background call
  // can share a foreground attempt, never the next explicit retry.
  return options.scheduled ? run() : withStateLock(run, 'bwlite:foreground-sync:' + account.id);
}

async function syncAccountRequest(local, session, account, {
  key, previous, force = true, scheduled = false, useStaged = false, stagedOnly = false, skipTokenRefresh = false,
  reportRevisionError = false,
} = {}) {
  const prefix = account.id + ':', generationSlot = prefix + 'generation', keySlot = prefix + 'key';
  const identity = { id: account.id, server: account.server, protectedKey: account.protectedKey };
  const pendingSlot = prefix + 'syncPending', responseSlot = prefix + 'syncResponse';
  const expectedKey = key && bw.b64(key);
  // Foreground messages are serialized. If a background full sync completes
  // while we queue, reuse its committed generation across extension contexts.
  const completed = prefix + 'backgroundCommit', failed = prefix + 'syncFailure';
  const share = (key || scheduled) && !skipTokenRefresh && !stagedOnly;
  const before = share ? await session.get([completed, failed]) : {};
  const clearStage = () => Promise.all([session.remove([pendingSlot, responseSlot]), local.remove(prefix + 'syncSpill')]);
  let attempt;
  return withStateLock(async () => {
    try { return await run(); }
    catch (error) {
      if (attempt) await recordFailure().catch(() => {});
      throw error;
    }
  }, 'bwlite:sync:' + account.id);

  async function run() {
    const [stored, memory] = await Promise.all([local.get(['accounts', generationSlot]), session.get([keySlot, pendingSlot, completed, failed])]);
    const current = stored.accounts?.find(row => sameAccount(row, identity));
    if (!current?.tokens?.access) return;
    const openKey = memory[keySlot] ?? current.persistKey;
    if (expectedKey && openKey !== expectedKey) return;
    const generation = stored[generationSlot] ?? null;
    if (key && share && generation && memory[completed] === generation && before[completed] !== generation) {
      const items = await readVaultIndex(local, current.id, key);
      if (items) return { items };
    }
    const staged = memory[pendingSlot];
    const validStage = staged && sameAccount(staged, current) && staged.generation === generation;
    if (validStage && !openKey && scheduled && !due(staged.started)) return;
    if (stagedOnly && (!validStage || !openKey)) return;
    if (scheduled && !validStage && !due(current.lastSync)) return;

    const client = vaultApiSession(current, local, mutate => mutateAccounts(local, mutate), undefined, session);
    let started = Date.now(), sync;
    const applying = validStage && openKey && (scheduled || useStaged);
    if (applying) {
      sync = await readStaged(local, session, prefix, staged);
      if (!sync) throw issue('transferInvalidVault');
      started = staged.started;
    }
    let unchanged = false;
    const lastSync = validStage ? staged.started : current.lastSync;
    if (!sync && !force && lastSync > 0) {
      let revision;
      try { revision = await bw.api(client, '/accounts/revision-date'); }
      catch {
        if (reportRevisionError) throw issue('syncFailed');
        return;
      }
      if (revision < 0) {
        await client.invalidate(client.tokens);
        return;
      }
      unchanged = new Date(revision).getTime() <= lastSync;
    }
    if (!sync && !unchanged) {
      // A revision probe is independent. Only join a failed full sync that
      // finished while this caller was queued for the same unlocked snapshot.
      if (share && openKey && generation) {
        const failure = memory[failed];
        if (failure?.generation === generation && failure.id !== before[failed]?.id &&
            (scheduled || failure.scheduled)) throw issue('syncFailed');
        attempt = { generation, openKey, client };
      }
      sync = await bw.api(client, '/sync', 'GET', undefined, undefined, { refreshBefore: !skipTokenRefresh });
    }
    const stamp = sync?.profile?.securityStamp;
    const stampHash = typeof stamp === 'string' ? bw.b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(stamp))) : null;
    const result = await withStateLock(async () => {
      const [latest, unlocked] = await Promise.all([local.get(['accounts', generationSlot]), session.get(keySlot)]);
      const row = latest.accounts?.find(entry => sameAccount(entry, identity));
      if (!row?.tokens?.access) return;
      if ((latest[generationSlot] ?? null) !== generation) throw issue('loginChanged');
      const subject = accessTokenClaims(client.tokens.access)?.sub;
      if (!sameTokens(row.tokens, client.tokens)) {
        // A concurrent refresh alone doesn't invalidate a matching snapshot.
        if (!subject || accessTokenClaims(row.tokens.access)?.sub !== subject || sync?.profile?.id !== subject) throw issue('loginChanged');
        client.tokens = row.tokens;
      }
      // Invalid or incomplete responses must never revoke an account, advance its
      // sync clock, or replace a working snapshot with a partially decoded one.
      if (!unchanged && (!sync?.profile || typeof sync.profile !== 'object' || Array.isArray(sync.profile) ||
          !Array.isArray(sync.ciphers) || (row.securityStampHash && !stampHash) ||
          (subject && sync.profile.id !== subject))) {
        if (validStage) await clearStage();
        throw issue('transferInvalidVault');
      }
      if (sync?.profile?.forcePasswordReset === true) return 'passwordResetRequired';
      if (sync && row.securityStampHash && row.securityStampHash !== stampHash) return 'sessionExpired';
      const encoded = unlocked[keySlot] ?? row.persistKey;
      if (expectedKey && encoded !== expectedKey) return;
      if (sync && !encoded) {
        const policy = passwordPolicyFromSync(sync);
        if (JSON.stringify(row.masterPasswordPolicy ?? null) !== JSON.stringify(policy)) {
          await local.set({ accounts: latest.accounts.map(entry => entry === row ? { ...entry, masterPasswordPolicy: policy } : entry) });
        }
        await saveForUnlock(local, session, prefix, sync, { id: row.id, server: row.server, protectedKey: row.protectedKey, started, generation });
        return 'staged';
      }
      if (unchanged) {
        if (validStage) {
          await session.set({ [pendingSlot]: { ...staged, started } });
          return;
        }
        await local.set({ accounts: latest.accounts.map(entry => entry === row ? { ...entry, lastSync: started } : entry) });
        return;
      }
      const currentKey = bw.vaultKeyBytes(encoded);
      if (!currentKey) return;
      try {
        await bw.checkSyncKey(sync, currentKey);
        if (!unlocked[keySlot]) await session.set({ [keySlot]: encoded });
        const items = await applyVaultSnapshot(local, session, latest.accounts, row, currentKey, previous, sync, started, stampHash);
        await clearStage();
        if (scheduled && !applying) {
          const commit = (await local.get(generationSlot))[generationSlot];
          await session.set({ [completed]: commit }).catch(() => {});
        }
        return { items };
      } finally { bw.clearKey(currentKey); }
    });
    attempt = undefined;
    if (result === 'staged') {
      await anonymousConfig(client.server, await client.getDeviceId(), local);
      return;
    }
    if (result === 'sessionExpired' || result === 'passwordResetRequired') {
      await client.invalidate(client.tokens);
      throw issue(result);
    }
    if (result?.items) {
      const stillUnlocked = async () => {
        const [{ accounts = [] }, memory] = await Promise.all([local.get('accounts'), session.get(keySlot)]);
        const row = accounts.find(entry => sameAccount(entry, identity));
        const encoded = memory[keySlot] ?? row?.persistKey;
        return !!encoded && (!expectedKey || expectedKey === encoded) && sameTokens(row?.tokens, client.tokens);
      };
      await warmServerConfig(client, key, stillUnlocked);
    }
    return result;
  }

  // Do not persist credentials, errors or server bodies. A new caller samples
  // the same nonce on entry and is therefore free to try again immediately.
  function recordFailure() {
    return withStateLock(async () => {
      const [latest, unlocked] = await Promise.all([local.get(['accounts', generationSlot]), session.get(keySlot)]);
      const row = latest.accounts?.find(entry => sameAccount(entry, identity));
      if (!row?.tokens?.access || !sameTokens(row.tokens, attempt.client.tokens) ||
          latest[generationSlot] !== attempt.generation || (unlocked[keySlot] ?? row.persistKey) !== attempt.openKey) return;
      await session.set({ [failed]: { id: crypto.randomUUID(), generation: attempt.generation, scheduled } });
    });
  }
}
