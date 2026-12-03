import { api, accessTokenClaims } from '../auth/session.js';
import { cipherCollectionIds } from './profile.js';
import { PASSKEY_FIELDS } from '../platform/passkey.js';
import { types } from './item-types.js';

export function submitCipher(s, item, v, c, authorize, changeOwner, confirm) {
  const review = v.review || {};
  const sharing = !!item && changeOwner;
  const omitNull = object => Object.fromEntries(Object.entries(object).filter(([, value]) => value != null));
  const fieldsOf = (row, keys) => Object.fromEntries(keys.filter(key => row[key] != null).map(key => [key, row[key]]));
  const revisionDate = item ? c.revisionDate : new Date().toISOString();
  const dated = typeof revisionDate === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(revisionDate) && Number.isFinite(Date.parse(revisionDate));
  const iso = dated ? new Date(revisionDate).toISOString() : revisionDate;
  const login = c.login && omitNull({ ...fieldsOf(c.login, ['username', 'password', 'totp', 'passwordRevisionDate', 'autofillOnPageLoad', 'httpAuthenticationEnabled']),
    uris: c.login.uris?.map(row => fieldsOf(row, ['uri', 'uriChecksum', 'match'])),
    fido2Credentials: c.login.fido2Credentials?.length ? c.login.fido2Credentials.map(row => fieldsOf(row, [...PASSKEY_FIELDS, 'creationDate'])) : undefined,
  });
  const type = types[c.type];
  const typed = c.type !== 1 && c[type] ? { [type]: omitNull(c[type]) } : {};
  const structured = c[type] != null;
  const attachments = c.attachments ?? (sharing ? [] : undefined);
  const request = omitNull({
    type: c.type, organizationId: c.organizationId, folderId: c.folderId, favorite: c.favorite,
    reprompt: c.reprompt, key: c.key, archivedDate: c.archivedDate, name: c.name, notes: c.notes,
    ...typed, login, fields: c.fields?.map(row => fieldsOf(row, ['type', 'name', 'value', 'linkedId'])) ?? (structured || sharing ? [] : undefined),
    passwordHistory: c.passwordHistory?.map(row => fieldsOf(row, ['password', 'lastUsedDate'])) ?? (item && (structured || sharing) ? [] : undefined), data: c.data,
    encryptedByKeyId: c.encryptedByKeyId,
    encryptedFor: accessTokenClaims(s.tokens.access)?.sub,
    lastKnownRevisionDate: dated && !sharing ? iso.replace(/\.\d{3}Z$/, 'Z') : iso,
    attachments2: attachments && Object.fromEntries(attachments.map(a => [a.id, omitNull({ fileName: a.fileName, key: a.key })])),
  });
  const path = item ? '/ciphers/' + encodeURIComponent(item.id) + (changeOwner ? '/share' : '') : changeOwner ? '/ciphers/create' : '/ciphers';
  const payload = changeOwner ? { cipher: request, collectionIds: review.collectionIds } : request;
  return api(s, path, item ? 'PUT' : 'POST', payload, authorize, { sdk: true }).then(response => {
    const collectionIds = changeOwner ? review.collectionIds : cipherCollectionIds(item?.raw);
    if (response?.id && collectionIds && !cipherCollectionIds(response)) response.collectionIds = collectionIds;
    return confirm ? confirm(response, request) : response;
  });
}
