import * as bw from './bw.js';

const decoder = new TextDecoder();
const issue = messageId => Object.assign(new Error(messageId), { messageId, messageArgs: [] });

// Old versions stored full login values in session storage. Remove those slots
// without reading their contents; encrypted ciphers remain available offline.
export async function clearLegacyLists(session, accountIds, local) {
  const keys = session.getKeys ? await session.getKeys()
    : accountIds ? accountIds.flatMap(id => [id + ':list', id + ':summary']) : Object.keys(await session.get(null));
  const legacy = keys.filter(key => key.endsWith(':list') || key.endsWith(':summary'));
  if (local && accountIds) {
    // An interrupted upgrade can leave both generations on disk even with a
    // usable session cache. Force one authenticated disk read to finish it.
    const live = new Set(keys);
    const ids = accountIds.filter(id => !session.getKeys || live.has(id + ':summary6'));
    if (ids.length) {
      const old = ids.flatMap(legacyIndexes);
      const present = local.getKeys ? new Set(await local.getKeys()) : new Set(Object.keys(await local.get(old)));
      for (const id of ids) if (legacyIndexes(id).some(slot => present.has(slot))) legacy.push(id + ':summary6');
    }
  }
  if (legacy.length) await session.remove(legacy);
}

export function legacyIndexes(id) {
  return [':index', ':index2', ':index3', ':index4', ':index5'].map(suffix => id + suffix);
}

function cachedProfile(profile) {
  // Older versions discarded accountKeys, so a missing state cannot prove a
  // keyless cipher belongs to Crypto V1. Sync records the actual decision.
  return profile && typeof profile.requireUriChecksums !== 'boolean' && !Object.hasOwn(profile, 'accountKeys')
    ? { ...profile, requireUriChecksums: true } : profile;
}

// The encrypted disk index remains authoritative if a large unlocked vault
// exceeds the browser's session-storage quota. Drop a stale smaller snapshot.
export async function writeVaultSummary(session, id, json) {
  const slot = id + ':summary6';
  try {
    await session.set({ [slot]: json });
    return true;
  } catch (error) {
    const exists = session.getKeys ? (await session.getKeys()).includes(slot) : (await session.get(slot))[slot] != null;
    if (exists) await session.remove(slot);
    if (!/quota/i.test(error?.name + ' ' + error?.message)) throw error;
    return false;
  }
}

// Called under the account's storage lock. Migrate or rebuild from local data
// so upgrading an offline vault does not require a sync or another sign-in.
export async function readVaultIndex(local, id, key) {
  const index = id + ':index6', obsolete = legacyIndexes(id);
  async function read(slot) {
    const value = (await local.get(slot))[slot];
    if (!value) return null;
    let bytes;
    try {
      bytes = await bw.decrypt(value, key);
      const items = JSON.parse(decoder.decode(bytes));
      if (!Array.isArray(items)) return null;
      if (slot !== index) return items;
      if (bw.isVaultList(items)) return items.map(item => ({ ...item, a: id }));
    } catch { /* Fall back to the encrypted source ciphers. */ }
    finally { bytes?.fill(0); }
    return null;
  }
  const current = await read(index);
  if (current) {
    await local.remove(obsolete);
    return current;
  }
  const stored = await local.get([id + ':ids', id + ':profile']);
  const profile = cachedProfile(stored[id + ':profile']);
  let ids = stored[id + ':ids'];
  if (!Array.isArray(ids)) {
    // Old rows never verified URI checksums. Only use them to locate encrypted
    // source records when the legacy ID directory itself is unavailable.
    const legacy = await read(id + ':index5') ?? await read(id + ':index4');
    if (!legacy?.every(i => typeof i?.id === 'string')) return null;
    ids = legacy.map(i => i.id);
  }
  if (!profile) return null;
  const slots = ids.map(itemId => id + ':c:' + itemId);
  const raw = await local.get(slots);
  if (slots.some((slot, i) => raw[slot]?.id !== ids[i])) return null;
  const ciphers = slots.map(slot => raw[slot]);
  const items = (await bw.listVault({ ciphers, profile }, key)).map(item => ({ ...item, a: id }));
  if (!items.length && ciphers.some(c => c.type === 1 && !c.deletedDate)) return null;
  await local.set({ [index]: await bw.encrypt(JSON.stringify(items), key) });
  await local.remove(obsolete);
  return items;
}

// The caller checks that its account and session are still unlocked before
// using the result. Match the actual encrypted item's revision and policies
// so a stale button cannot authorize an updated or restricted credential.
async function selectedCipher(local, summary) {
  const id = summary.a, slot = id + ':c:' + summary.id, profileSlot = id + ':profile';
  const stored = await local.get([slot, profileSlot]), raw = stored[slot];
  if (!raw || raw.id !== summary.id || raw.type !== 1 || raw.deletedDate) throw issue('loginUnavailable');
  if ((summary.raw && (raw.edit === false) !== (summary.raw.edit === false)) ||
      raw.revisionDate !== summary.rev || (raw.reprompt === 1) !== !!summary.reprompt ||
      (raw.viewPassword === false) !== (summary.viewPassword === false)) throw issue('loginChanged');
  const profile = cachedProfile(stored[profileSlot]);
  if (raw.organizationId && !profile) throw issue('profileMissing');
  if (summary.uriStamp && summary.uriStamp !== await bw.uriSourceStamp(raw, profile)) throw issue('loginChanged');
  return { raw, profile };
}

export async function vaultItemIsCurrent(local, summary) {
  try { await selectedCipher(local, summary); return true; }
  catch { return false; }
}

export async function readVaultItem(local, summary, userKey, purpose = 'full') {
  if (!userKey) throw issue('loginUnavailable');
  const { raw, profile } = await selectedCipher(local, summary);
  const item = await bw.decryptLogin(raw, profile || {}, userKey, purpose);
  return { ...summary, ...item, a: summary.a };
}
