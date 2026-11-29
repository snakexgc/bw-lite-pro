import * as bw from './bw.js';

const decoder = new TextDecoder();
const issue = messageId => Object.assign(new Error(messageId), { messageId, messageArgs: [] });

// Old versions stored full login values in session storage. Remove those slots
// without reading their contents; encrypted ciphers remain available offline.
export async function clearLegacyLists(session, accountIds) {
  const keys = session.getKeys ? await session.getKeys()
    : accountIds ? accountIds.map(id => id + ':list') : Object.keys(await session.get(null));
  const legacy = keys.filter(key => key.endsWith(':list'));
  if (legacy.length) await session.remove(legacy);
}

// The encrypted disk index remains authoritative if a large unlocked vault
// exceeds the browser's session-storage quota. Drop a stale smaller snapshot.
export async function writeVaultSummary(session, id, json) {
  const slot = id + ':summary';
  try {
    await session.set({ [slot]: json });
    return true;
  } catch (error) {
    if (!/quota/i.test(error?.name + ' ' + error?.message)) throw error;
    const exists = session.getKeys ? (await session.getKeys()).includes(slot) : (await session.get(slot))[slot] != null;
    if (exists) await session.remove(slot);
    return false;
  }
}

// Called under the account's storage lock. Migrate or rebuild from local data
// so upgrading an offline vault does not require a sync or another sign-in.
export async function readVaultIndex(local, id, key) {
  const index = id + ':index5', legacy = id + ':index4';
  async function read(slot) {
    const value = (await local.get(slot))[slot];
    if (!value) return null;
    let bytes;
    try {
      bytes = await bw.decrypt(value, key);
      const items = JSON.parse(decoder.decode(bytes));
      if (!Array.isArray(items)) return null;
      const summaries = slot === legacy ? items.map(bw.toVaultSummary) : items;
      if (bw.isVaultList(summaries)) return summaries.map(item => ({ ...item, a: id }));
    } catch { /* Fall back to the encrypted source ciphers. */ }
    finally { bytes?.fill(0); }
    return null;
  }
  const current = await read(index);
  if (current) return current;
  let items = await read(legacy);
  if (!items) {
    const stored = await local.get([id + ':ids', id + ':profile']);
    const ids = stored[id + ':ids'], profile = stored[id + ':profile'];
    if (!Array.isArray(ids) || !profile) return null;
    const slots = ids.map(itemId => id + ':c:' + itemId);
    const raw = await local.get(slots);
    if (slots.some((slot, i) => raw[slot]?.id !== ids[i])) return null;
    const ciphers = slots.map(slot => raw[slot]);
    items = (await bw.listVault({ ciphers, profile }, key))
      .map(item => ({ ...item, a: id }));
    if (!items.length && ciphers.some(c => c.type === 1 && !c.deletedDate)) return null;
  }
  await local.set({ [index]: await bw.encrypt(JSON.stringify(items), key) });
  await local.remove(legacy);
  return items;
}

// The caller checks that its account and session are still unlocked before
// using the result. Match the actual encrypted item's revision and policies
// so a stale button cannot authorize an updated or restricted credential.
export async function readVaultItem(local, summary, userKey, purpose = 'full') {
  const id = summary.a, slot = id + ':c:' + summary.id, profileSlot = id + ':profile';
  const stored = await local.get([slot, profileSlot]), raw = stored[slot];
  if (!userKey || !raw || raw.id !== summary.id || raw.type !== 1 || raw.deletedDate) throw issue('loginUnavailable');
  if (raw.revisionDate !== summary.rev || (raw.reprompt === 1) !== !!summary.reprompt ||
      (raw.viewPassword === false) !== (summary.viewPassword === false)) throw issue('loginChanged');
  const profile = stored[profileSlot];
  if (raw.organizationId && !profile) throw issue('profileMissing');
  const item = await bw.decryptLogin(raw, profile || {}, userKey, purpose);
  return { ...summary, ...item, a: id };
}
