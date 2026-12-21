import { withStateLock } from '../auth/account-state.js';

// Only an extension context can access these session slots. The index lets the
// toolbar find pending reviews without loading unrelated vault summaries.
export async function restorePendingSaves(session, local) {
  return withStateLock(async () => {
    const { saveQueue } = await session.get('saveQueue');
    if (Array.isArray(saveQueue)) {
      if (!saveQueue.length) return;
      const { accounts, neverSave } = await local.get(['accounts', 'neverSave']);
      const ids = (Array.isArray(accounts) ? accounts : []).map(a => a?.id).filter(Boolean);
      const open = await session.get(ids.map(id => id + ':key'));
      const enabled = new Set(ids.filter(id => open[id + ':key']));
      return prunePendingSaves(session, saveQueue, id => enabled.has(id), new Set(Array.isArray(neverSave) ? neverSave : []));
    }
    // Upgrade from the page bar. Its one-minute offers were bound to a tab and
    // never became toolbar drafts. An account can also be named "save", so only
    // remove the old UUID slots, never an account's unlock key or summary.
    const keys = session.getKeys ? await session.getKeys() : Object.keys(await session.get(null));
    const obsolete = keys.filter(key => /^save:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(key));
    const steps = await session.get(keys.filter(key => /^pending:\d+$/.test(key)));
    for (const [slot, step] of Object.entries(steps)) if (step?.key) obsolete.push(slot);
    if (obsolete.length) await session.remove(obsolete);
    await session.set({ saveQueue: [] });
  });
}

// Use the submitting origin and username, never an edited draft or the
// autofill domain rules. Password-only forms may belong to different users.
const loginKey = offer => JSON.stringify([offer.origin, offer.username]);

function sameSubmission(a, b) {
  return a.kind === b.kind && a.url === b.url && a.a === b.a && a.id === b.id &&
    a.rev === b.rev && a.uriStamp === b.uriStamp && a.username === b.username && a.password === b.password;
}

// Tabs can finish processing out of order. Queue order breaks timestamp ties.
// A dispatched write must keep its ID and receipt until it is resolved.
function latestReviews(queue, offers, removed) {
  const latest = new Map();
  for (const id of queue) {
    const offer = offers['save:' + id];
    if (!offer?.username || offer.commit || removed.has(id)) continue;
    const key = loginKey(offer), prior = latest.get(key);
    if (prior && offers['save:' + prior].at > offer.at) {
      removed.add(id);
      continue;
    }
    if (prior) removed.add(prior);
    latest.set(key, id);
  }
  return latest;
}

async function writeReviews(session, queue, updates, removed, add) {
  const slots = [...removed].map(id => 'save:' + id);
  // Clear superseded credentials in the same write as the replacement and
  // index, so an interrupted cleanup can only leave empty slots behind.
  for (const slot of slots) updates[slot] = null;
  if (slots.length || add) updates.saveQueue = queue.filter(id => !removed.has(id));
  if (add) {
    // A fresh ID invalidates open editors and late draft messages.
    const id = crypto.randomUUID();
    updates['save:' + id] = add;
    updates.saveQueue.push(id);
  }
  if (Object.keys(updates).length) await session.set(updates);
  if (slots.length) await session.remove(slots);
}

// Called inside the state lock after the capture's eligible accounts have been rechecked.
export async function enqueuePendingSave(session, offer) {
  const { saveQueue = [] } = await session.get('saveQueue');
  const previous = await session.get(saveQueue.map(id => 'save:' + id));
  if (Object.values(previous).some(other => other && (other.commit || !offer.username) && sameSubmission(other, offer))) return;
  const removed = new Set(), updates = {};
  const prior = latestReviews(saveQueue, previous, removed).get(loginKey(offer));
  const other = prior && previous['save:' + prior];
  if (other?.at > offer.at) return writeReviews(session, saveQueue, updates, removed);
  if (other && sameSubmission(other, offer)) {
    // Keep edits and the reminder acknowledgement on an identical retry.
    // Protect a password change even if a sign-in used the same values.
    const next = { ...other, at: offer.at, name: offer.name, tabId: offer.tabId };
    if (offer.fromLogin === false) next.fromLogin = false;
    updates['save:' + prior] = next;
    return writeReviews(session, saveQueue, updates, removed);
  }
  if (prior) removed.add(prior);
  await writeReviews(session, saveQueue, updates, removed, offer);
}

// A retry with the saved password makes an earlier typo obsolete. Only clear
// unedited updates for the specific vault item verified by the caller.
export async function clearPendingUpdate(session, target, origin, username, at) {
  const { saveQueue = [] } = await session.get('saveQueue');
  if (!saveQueue.length) return;
  const offers = await session.get(saveQueue.map(id => 'save:' + id));
  const removed = new Set(saveQueue.filter(id => {
    const offer = offers['save:' + id];
    return offer?.kind === 'update' && offer.fromLogin && offer.a === target.a && offer.id === target.id &&
      offer.origin === origin && offer.username === username && !offer.commit && !offer.draft && offer.at <= at;
  }));
  await writeReviews(session, saveQueue, {}, removed);
}

async function prunePendingSaves(session, queue, keepAccount, blockedHosts) {
  if (!queue.length) return;
  const offers = await session.get(queue.map(id => 'save:' + id));
  const updates = {}, removed = new Set();
  for (const id of queue) {
    const slot = 'save:' + id, offer = offers[slot];
    const accountIds = offer?.accountIds?.filter(keepAccount);
    if (!accountIds?.length || (offer.commit && !accountIds.includes(offer.commit.accountId)) ||
        (blockedHosts.size && blockedHosts.has(new URL(offer.origin).hostname))) {
      removed.add(id);
      continue;
    }
    if (accountIds.length === offer.accountIds.length) continue;
    const next = { ...offer, accountIds };
    if (next.draft?.accountId && !accountIds.includes(next.draft.accountId)) {
      const { accountId, organizationId, folderId, collectionIds, ...draft } = next.draft;
      next.draft = draft;
    }
    updates[slot] = next;
  }
  latestReviews(queue, offers, removed);
  await writeReviews(session, queue, updates, removed);
}

export async function revokePendingSaves(session, revokedAccounts, blockedHosts) {
  return withStateLock(async () => {
    const { saveQueue = [] } = await session.get('saveQueue');
    await prunePendingSaves(session, saveQueue, id => !revokedAccounts.has(id), blockedHosts);
  });
}

export async function removePendingSave(session, id) {
  return withStateLock(async () => {
    const { saveQueue = [] } = await session.get('saveQueue');
    if (!saveQueue.includes(id)) return false;
    await session.remove('save:' + id);
    await session.set({ saveQueue: saveQueue.filter(key => key !== id) });
    return true;
  });
}

// Keep the user's edits in session memory. Older four-field reviews continue
// to work. Only explicit extended edits may change the corresponding cipher
// fields, and authentication proofs never enter the stored form snapshot.
export function loginDraft(draft) {
  if (!draft || !['name', 'username', 'password', 'url'].every(field => typeof draft[field] === 'string')) return null;
  const { name, username, password, url } = draft, result = { name, username, password, url };
  for (const field of ['accountId', 'notes', 'totp', 'organizationId', 'folderId']) if (Object.hasOwn(draft, field)) {
    if (typeof draft[field] !== 'string' && !(draft[field] === null && ['organizationId', 'folderId'].includes(field))) return null;
    result[field] = draft[field];
  }
  for (const field of ['favorite', 'reprompt', 'autofillOnPageLoad', 'httpAuthenticationEnabled', 'removePasskey']) if (Object.hasOwn(draft, field)) {
    if (typeof draft[field] !== 'boolean' && !(field === 'autofillOnPageLoad' && draft[field] === null)) return null;
    result[field] = draft[field];
  }
  if (Object.hasOwn(draft, 'collectionIds')) {
    if (!Array.isArray(draft.collectionIds) || !draft.collectionIds.every(id => typeof id === 'string' && id)) return null;
    result.collectionIds = [...new Set(draft.collectionIds)];
  }
  if (Object.hasOwn(draft, 'uris')) {
    if (!Array.isArray(draft.uris) || !draft.uris.every(u => typeof u?.uri === 'string' && (u.match == null || [0,1,2,3,4,5].includes(u.match)) &&
      (u.sourceIndex == null || (Number.isSafeInteger(u.sourceIndex) && u.sourceIndex >= 0)))) return null;
    result.uris = draft.uris.map(({ uri, match, sourceIndex }) => ({ uri, match: match ?? null,
      ...(sourceIndex !== undefined && { sourceIndex }) }));
  }
  if (Object.hasOwn(draft, 'fields')) {
    if (!Array.isArray(draft.fields) || !draft.fields.every(f => typeof f?.name === 'string' && [0,1,2,3].includes(f.type) &&
      (f.type === 3 ? [100,101].includes(f.linkedId) : f.type === 2 ? ['true','false'].includes(f.value) : f.value == null || typeof f.value === 'string'))) return null;
    result.fields = draft.fields.map(({ name, type, value, linkedId }) => ({
      type, name, value: type === 3 ? null : value ?? '', linkedId: type === 3 ? linkedId : null,
    }));
  }
  return result;
}

export async function updatePendingDraft(session, id, draft) {
  const clean = loginDraft(draft);
  if (typeof id !== 'string' || !clean) return false;
  return withStateLock(async () => {
    const slot = 'save:' + id;
    const { saveQueue = [], [slot]: offer } = await session.get(['saveQueue', slot]);
    if (!saveQueue.includes(id) || !offer || offer.commit || (draft.accountId != null && !offer.accountIds.includes(draft.accountId))) return false;
    await session.set({ [slot]: { ...offer, draft: clean } });
    return true;
  });
}
