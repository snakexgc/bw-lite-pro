import { api, accessTokenClaims } from '../auth/session.js';
import { cipherCollectionIds, syncSecurityVersion } from './profile.js';
import { PASSKEY_FIELDS } from '../platform/passkey.js';
import { types } from './item-types.js';
import { cipherWriteResponse, requestId } from './cipher-response.js';

// Use the same local security state as vault sync. A partial or stale profile
// must not cause an independent sync (or an implicit downgrade) mid-write.
export async function usesCipherBlob(profile, userKey, organizationId) {
  if (organizationId || userKey.length === 64) return false;
  const version = profile?.securityVersion;
  if (Number.isSafeInteger(version) && version >= 1) return version >= 2;
  if (profile?.accountKeys || profile?.AccountKeys) return await syncSecurityVersion(profile, userKey) >= 2;
  throw Object.assign(new Error('Sync the vault before saving'), { messageId: 'loginIncomplete', messageArgs: [] });
}

// The browser hands JS dates to the SDK. chrono's to_rfc3339() retains
// non-zero milliseconds and writes the offset explicitly for these fields.
function sdkDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(value) || !Number.isFinite(Date.parse(value))) return value;
  return new Date(value).toISOString().replace(/(?:\.000)?Z$/, '+00:00');
}

// Admin write responses are mini models. They do not contain user-local
// metadata. Never copy the original secrets over the server's new payload.
export function mergeMiniCipher(response, original, filing) {
  if (!response || response.id !== requestId(original.id) || response.organizationId !== requestId(original.organizationId) ||
      response.type !== original.type || !response.revisionDate || response.deletedDate) throw new Error('Invalid cipher response');
  return {
    ...response, object: original.object, permissions: original.permissions,
    edit: response.edit === false ? false : original.edit, viewPassword: response.viewPassword === false ? false : original.viewPassword,
    folderId: filing.folderId, favorite: filing.favorite, archivedDate: original.archivedDate,
  };
}

export function submitCipher(s, item, v, c, authorize, changeOwner, confirm) {
  const review = v.review || {};
  const sharing = !!item && changeOwner;
  const omitNull = object => Object.fromEntries(Object.entries(object).filter(([, value]) => value != null));
  const fieldsOf = (row, keys) => Object.fromEntries(keys.filter(key => row[key] != null).map(key => [key, row[key]]));
  const revisionDate = item ? c.revisionDate : new Date().toISOString();
  const dated = typeof revisionDate === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(revisionDate) && Number.isFinite(Date.parse(revisionDate));
  if (!dated) throw Object.assign(new Error('Sync the vault before saving'), { messageId: 'loginIncomplete', messageArgs: [] });
  const iso = new Date(revisionDate).toISOString();
  const login = c.login && omitNull({ ...fieldsOf(c.login, ['username', 'password', 'totp', 'autofillOnPageLoad', 'httpAuthenticationEnabled']),
    passwordRevisionDate: sdkDate(c.login.passwordRevisionDate),
    uris: (c.login.uris ?? []).map(row => fieldsOf(row, ['uri', 'uriChecksum', 'match'])),
    fido2Credentials: c.login.fido2Credentials?.length ? c.login.fido2Credentials.map(row =>
      omitNull({ ...fieldsOf(row, PASSKEY_FIELDS), creationDate: sdkDate(row.creationDate) })) : undefined,
  });
  const type = types[c.type];
  const typed = c.type !== 1 && c[type] ? { [type]: omitNull(c[type]) } : {};
  const structured = c[type] != null;
  const attachments = c.attachments ?? (item ? [] : undefined);
  if (attachments?.some(row => !row?.id) || (attachments && new Set(attachments.map(row => row.id)).size !== attachments.length))
    throw Object.assign(new Error('Invalid attachment metadata'), { messageId: 'vaultUnsupportedEdit', messageArgs: [] });
  const request = omitNull({
    type: c.type, organizationId: c.organizationId == null ? null : requestId(c.organizationId), folderId: c.folderId == null ? null : requestId(c.folderId), favorite: c.favorite ?? false,
    reprompt: c.reprompt ?? 0, key: c.key, archivedDate: sdkDate(c.archivedDate), name: c.name, notes: c.notes,
    ...typed, login, fields: c.fields?.map(row => fieldsOf(row, ['type', 'name', 'value', 'linkedId'])) ?? (structured || sharing ? [] : undefined),
    passwordHistory: c.passwordHistory?.map(row => omitNull({ password: row.password, lastUsedDate: sdkDate(row.lastUsedDate) }))
      ?? (item && (structured || sharing) ? [] : undefined), data: c.data,
    encryptedByKeyId: c.encryptedByKeyId,
    encryptedFor: accessTokenClaims(s.tokens.access)?.sub,
    lastKnownRevisionDate: !sharing ? iso.replace(/\.\d{3}Z$/, 'Z') : iso,
    attachments2: attachments && Object.fromEntries(attachments.map(a => [a.id, omitNull({ fileName: a.fileName, key: a.key })])),
  });
  const unassigned = item?.raw?.organizationId && review.collectionIds?.length && !cipherCollectionIds(item.raw)?.length;
  const path = item ? '/ciphers/' + requestId(item.id) + (changeOwner ? '/share' : unassigned ? '/admin' : '')
    : changeOwner ? '/ciphers/create' : '/ciphers';
  const payload = changeOwner ? { cipher: request, collectionIds: review.collectionIds.map(requestId) } : request;
  return api(s, path, item ? 'PUT' : 'POST', payload, authorize, { sdk: true }).then(reply => {
    let response = cipherWriteResponse(reply, { mini: !!unassigned });
    if (response.type !== c.type || (item && response.id !== requestId(item.id)) ||
        (response.organizationId ?? null) !== (request.organizationId ?? null) || response.key !== request.key)
      throw Object.assign(new Error('Unconfirmed cipher write'), { messageId: 'loginSaveUnconfirmed', messageArgs: [] });
    if (unassigned) response = mergeMiniCipher(response, item.raw, request);
    response.collectionIds = (changeOwner ? payload.collectionIds : cipherCollectionIds(item?.raw)) ?? [];
    return confirm ? confirm(response, request) : response;
  });
}
