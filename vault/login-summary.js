import { protocolError } from '../platform/crypto.js';

const PUBLIC_PASSKEY_FIELDS = ['credentialId', 'rpId', 'userName', 'discoverable'];

const summaryFlags = ['note', 'hasPassword', 'hasTotp', 'hasFields', 'reprompt', 'viewPassword', 'autofillDisabled', 'favorite'];

const summaryFields = new Set(['id', 'rev', 'a', 'name', 'username', 'uris', 'm', 'uriStamp', 'passkeys', ...summaryFlags]);

const isString = value => typeof value === 'string';

const optionalString = value => value == null || isString(value);

function isSummary(item) {
  return !!item && Object.keys(item).every(key => summaryFields.has(key)) && isString(item.id) && !!item.id
    && optionalString(item.rev) && optionalString(item.a) && optionalString(item.uriStamp) && isString(item.name) && isString(item.username)
    && Array.isArray(item.uris) && item.uris.every(isString)
    && (item.m == null || (Array.isArray(item.m) && item.m.length === item.uris.length && item.m.every(v => v == null || Number.isSafeInteger(v))))
    && (item.uriStamp == null || typeof item.favorite === 'boolean')
    && summaryFlags.every(k => item[k] == null || typeof item[k] === 'boolean')
    && (item.passkeys == null || (Array.isArray(item.passkeys) && item.passkeys.every(p => p
      && Object.keys(p).every(k => PUBLIC_PASSKEY_FIELDS.includes(k)) && PUBLIC_PASSKEY_FIELDS.every(k =>
        isString(p[k]) || (k === 'discoverable' && p[k] === undefined)))));
}

const isVaultList = items => Array.isArray(items) && items.every(isSummary);

// Project legacy rows explicitly. Never spread a full login into list or session state.
function toVaultSummary(item) {
  const result = {
    id: item.id, rev: item.rev, favorite: !!(item.favorite ?? item.raw?.favorite), name: item.name ?? '', username: item.username ?? '', uris: item.uris,
    m: item.m, note: !!(item.notes || item.note) || undefined, hasPassword: !!(item.password || item.hasPassword) || undefined,
    hasTotp: !!(item.totp || item.hasTotp) || undefined, hasFields: !!(item.fields?.length || item.hasFields) || undefined,
    reprompt: item.reprompt || undefined, viewPassword: item.viewPassword === false ? false : undefined,
    autofillDisabled: (item.autofillDisabled || item.autofillOnPageLoad === false) || undefined,
    passkeys: item.passkeys?.map(p => Object.fromEntries(PUBLIC_PASSKEY_FIELDS.filter(k => k !== 'discoverable' || p[k] !== undefined)
      .map(k => [k, p[k] ?? '']))),
  };
  if (item.a != null) result.a = item.a;
  if (item.uriStamp != null) result.uriStamp = item.uriStamp;
  if (!isSummary(result)) throw protocolError('invalidVaultCache', 'Invalid vault cache');
  return result;
}

export { PUBLIC_PASSKEY_FIELDS, isSummary, isVaultList, toVaultSummary };
