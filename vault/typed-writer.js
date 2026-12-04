import { b64, clearKey, decStr, decrypt, encrypt, unb64, wrapVaultKey } from '../platform/crypto.js';
import { api } from '../auth/session.js';
import { cipherBlob, openCipherBlob, sealCipherBlob } from './cipher-blob.js';
import { vaultKeyId } from '../platform/cose.js';
import { fromBlob, mapContent, toBlob } from '../transfer/cipher-codec.js';
import { hiddenFieldHistory } from './login-details.js';
import { checkSyncKey, loginOrganizationKey, syncSecurityVersion } from './profile.js';
import { submitCipher } from './cipher-request.js';
import { rotateCipher } from './login-writer.js';
import { concealedItemField, linkedFields, secretFields, types } from './item-types.js';

const issue = id => Object.assign(new Error(id), { messageId: id, messageArgs: [] });
const withoutObject = data => Object.fromEntries(Object.entries(data).filter(([field]) => field !== 'object'));

function changedCustomFields(original, values, hidden, type) {
  if (!Array.isArray(values)) throw issue('loginIncomplete');
  const concealed = original.filter(f => f.type === 1);
  let index = 0;
  const rows = values.map(row => {
    if (!row || ![0, 1, 2, 3].includes(row.type) || typeof row.name !== 'string' ||
        (row.type === 3 ? !linkedFields(type).some(([id]) => id === row.linkedId) : typeof row.value !== 'string')) throw issue('loginIncomplete');
    if (hidden && row.type === 1) {
      const previous = concealed[index++];
      if (!previous || previous.name !== row.name || row.value) throw issue('readOnlyLogin');
      return previous;
    }
    return { type: row.type, name: row.name, value: row.value || null, linkedId: row.type === 3 ? row.linkedId : null };
  });
  if (hidden && index !== concealed.length) throw issue('readOnlyLogin');
  return rows;
}

function updateContent(content, type, name, changes, review, hidden) {
  if (typeof name !== 'string' || !name.trim() || !changes || typeof changes !== 'object' || Array.isArray(changes)) throw issue('nameRequired');
  const tag = types[type], fields = secretFields[tag] ?? [];
  content.name = name.trim();
  if (Object.hasOwn(review, 'notes')) {
    if (typeof review.notes !== 'string') throw issue('loginIncomplete');
    content.notes = review.notes || null;
  }
  for (const [field, value] of Object.entries(changes)) {
    if (!fields.includes(field) || typeof value !== 'string' || (hidden && concealedItemField(type, field))) throw issue('readOnlyLogin');
    content[tag][field] = value || null;
  }
  if (tag === 'sshKey' && fields.some(field => !content[tag][field])) throw issue('vaultSshFieldsRequired');
  if (review.fields) {
    const original = content.fields ?? [];
    const rows = changedCustomFields(original, review.fields, hidden, type);
    const now = new Date().toISOString();
    const history = hidden ? [] : hiddenFieldHistory(original, rows).map(password => ({ password, lastUsedDate: now }));
    if (history.length) content.passwordHistory = [...history, ...(content.passwordHistory ?? [])].slice(0, 5);
    content.fields = rows;
  }
}

function checkMigration(content, detail, known, blob) {
  const standard = blob ? ['name', 'notes', 'typeData', 'fields', 'passwordHistory'] : null;
  if ((standard && Object.keys(content).some(field => !standard.includes(field))) ||
    Object.keys(detail).some(field => !known.includes(field) && field !== 'object') ||
    (content.fields ?? []).some(row => Object.keys(row).some(field => !['type', 'name', 'value', 'linkedId', 'object'].includes(field))) ||
    (content.passwordHistory ?? []).some(row => Object.keys(row).some(field => !['password', 'lastUsedDate', 'object'].includes(field))))
    throw issue('vaultUnsupportedEdit');
}

export async function writeTypedCipher(server, userKey, raw, value, profile, authorize, confirm) {
  const { type, review = {}, name, changes } = value;
  const tag = types[type], names = secretFields[tag] ?? [];
  if (!Number.isInteger(type) || type < 2 || !tag || (raw && (raw.type !== type || raw.edit === false ||
      raw.deletedDate || raw.archivedDate || raw.partialData != null))) throw issue('readOnlyLogin');
  const c = raw ? structuredClone(raw) : { type, favorite: false, reprompt: 0 };
  const previousOrg = c.organizationId, organizationId = review.organizationId ?? previousOrg ?? null;
  const changeOwner = !!organizationId && organizationId !== previousOrg;
  if (changeOwner && (previousOrg || c.permissions?.share === false || c.attachments?.some(a => !a.key))) throw issue('invalidLoginLocation');
  let ownerKey, key;
  try {
    ownerKey = organizationId ? await loginOrganizationKey(profile, userKey, organizationId) : userKey;
    key = c.key ? await decrypt(c.key, previousOrg ? ownerKey : userKey) : crypto.getRandomValues(new Uint8Array(64));
    const oldKey = raw?.key ? key : previousOrg ? ownerKey : userKey;
    const sealed = raw && cipherBlob(raw, tag);
    const oldContent = sealed && await openCipherBlob(sealed, oldKey, decrypt, unb64, tag);
    const plain = oldContent ? fromBlob(oldContent, type) : raw
      ? await mapContent(raw, value => decStr(value, oldKey), 'decrypt')
      : { name: '', notes: null, [tag]: tag === 'secureNote' ? { type: 0 } : {}, fields: [], passwordHistory: [] };
    if ((!oldContent || review.fields) && (raw?.fields ?? oldContent?.fields ?? []).some(row =>
      Object.keys(row).some(key => !['type', 'name', 'value', 'linkedId', 'object'].includes(key)))) throw issue('vaultUnsupportedEdit');
    if (!oldContent && raw?.passwordHistory?.some(row => Object.keys(row).some(key => !['password', 'lastUsedDate', 'object'].includes(key))))
      throw issue('vaultUnsupportedEdit');
    const previous = structuredClone(plain);
    updateContent(plain, type, name, changes, review, raw?.viewPassword === false);
    if (raw && !raw.key) await rotateCipher(c, oldKey, key);
    if (!c.key || changeOwner) c.key = await wrapVaultKey(key, ownerKey);
    c.organizationId = organizationId;
    c.encryptedByKeyId = await vaultKeyId(ownerKey);
    c.folderId = review.folderId ?? null;
    if (Object.hasOwn(review, 'favorite')) c.favorite = review.favorite;
    if (Object.hasOwn(review, 'reprompt')) c.reprompt = review.reprompt ? 1 : 0;
    let version = profile?.securityVersion;
    if (!organizationId && userKey.length !== 64 && !Number.isSafeInteger(version)) {
      const sync = await api(server, '/sync', 'GET', undefined, () => authorize(false));
      await checkSyncKey(sync, userKey);
      version = await syncSecurityVersion(sync.profile, userKey);
    }
    const useBlob = !organizationId && userKey.length !== 64 && version >= 2;
    if (raw && useBlob !== !!sealed) {
      const known = sealed ? ['type', ...(tag === 'sshKey' ? ['privateKey', 'publicKey', 'fingerprint'] : tag === 'secureNote' ? ['secureNoteType'] : names)]
        : tag === 'secureNote' ? ['type'] : names;
      checkMigration(oldContent ?? raw, oldContent?.typeData ?? raw[tag], known, !!sealed);
    }
    if (useBlob) {
      const next = toBlob(plain, tag);
      const content = { ...oldContent, ...next, typeData: { ...oldContent?.typeData, ...next.typeData } };
      c.data = await sealCipherBlob(content, key, wrapVaultKey, b64);
      for (const field of ['name', 'notes', tag, 'fields', 'passwordHistory']) delete c[field];
    } else {
      delete c.data;
      const encoded = await mapContent({ ...plain, type }, text => encrypt(text, key), 'encrypt');
      if (!raw || sealed) {
        Object.assign(c, encoded);
        if (!raw && !c.passwordHistory.length) delete c.passwordHistory;
      } else {
        for (const field of ['name', 'notes', 'fields', 'passwordHistory']) {
          if (JSON.stringify(plain[field]) !== JSON.stringify(previous[field])) c[field] = encoded[field];
        }
        c[tag] = withoutObject(c[tag]);
        for (const field of names) if (plain[tag][field] !== previous[tag][field]) c[tag][field] = encoded[tag][field];
      }
    }
    return await submitCipher(server, raw && { raw, id: raw.id }, { review }, c, authorize, changeOwner, confirm);
  } finally {
    clearKey(key);
    if (ownerKey !== userKey) clearKey(ownerKey);
  }
}
