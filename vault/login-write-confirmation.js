import * as bw from '../platform/bitwarden.js';

const issue = messageId => Object.assign(new Error(messageId), { messageId, messageArgs: [] });

const sameAccount = (a, b) => a.id === b.id && a.server === b.server && a.protectedKey === b.protectedKey;

function matchesSavedLogin(saved, sent, id, item, review) {
  if (typeof id !== 'string' || !id || saved?.id !== id || saved.type !== 1 || saved.deletedDate ||
      saved.partialData != null || typeof saved.revisionDate !== 'string' || !saved.revisionDate) return false;
  const same = (actual, expected, properties) => properties.every(key => (actual?.[key] ?? null) === (expected[key] ?? null));
  const sameRows = (actual, expected, match) =>
    Array.isArray(actual) && actual.length === expected.length && expected.every((row, index) => match(actual[index], row));
  if (!same(saved, sent, ['folderId', 'organizationId', 'key']) ||
      !!saved.favorite !== !!sent.favorite || (saved.reprompt ?? 0) !== (sent.reprompt ?? 0)) return false;
  // The cache also needs the effective permissions from the server.
  if (saved.object === 'cipherMini' || ['edit', 'viewPassword', 'permissions']
    .some(key => Object.hasOwn(item?.raw ?? {}, key) && !Object.hasOwn(saved, key)) ||
    (bw.cipherCollectionIds(item?.raw) && !bw.cipherCollectionIds(saved))) return false;
  if (sent.organizationId && sent.organizationId !== item?.organizationId) {
    const collections = bw.cipherCollectionIds(saved), requested = review.collectionIds || [];
    if (!Array.isArray(collections) || collections.length !== requested.length ||
        !requested.every(id => collections.includes(id))) return false;
  }
  // With Blob v1, every sensitive edit is inside a single authenticated value.
  if (typeof sent.data === 'string' && !sent.login) return saved.data === sent.data;
  const login = saved.login, expected = sent.login, hidden = item?.viewPassword === false;
  if (!login || !same(saved, sent, ['name', 'notes']) ||
      !same(login, expected, hidden ? ['username'] : ['username', 'password', 'totp'])) return false;
  if (Object.hasOwn(review, 'autofillOnPageLoad') && !same(login, expected, ['autofillOnPageLoad'])) return false;
  if ((!item || review.uris) && !sameRows(login.uris ?? [], expected.uris ?? [],
    (actual, row) => same(actual, row, ['uri', 'match', 'uriChecksum']))) return false;
  if (review.fields && !sameRows(saved.fields ?? [], sent.fields ?? [],
    (actual, row) => same(actual, row, hidden && row.type === 1 ? ['name', 'type'] : ['name', 'type', 'value', 'linkedId']))) return false;
  return !review.removePasskey || !login.fido2Credentials?.length;
}

async function verifyWrappedKey(proof, wrapper, encoded) {
  let wrapping, unlocked;
  try {
    wrapping = bw.unb64(proof);
    if (wrapping.length !== 64) throw issue('wrongMasterPassword');
    unlocked = await bw.decrypt(wrapper, wrapping);
    if (bw.b64(unlocked) !== encoded) throw issue('wrongMasterPassword');
  } catch { throw issue('wrongMasterPassword'); }
  finally {
    if (wrapping) bw.clearKey(wrapping);
    if (unlocked) bw.clearKey(unlocked);
  }
}

export { issue, matchesSavedLogin, sameAccount, verifyWrappedKey };
