import { b64, clearKey, decrypt, encrypt, encryptFile, wrapVaultKey } from '../platform/bitwarden.js';
import { sealCipherBlob } from '../vault/cipher-blob.js';
import { toBlob, types } from '../transfer/cipher-codec.js';
import { EMAIL, NONE, PASSWORD, fail, passwordProof, sendKey, validId } from './model.js';

function validate(draft, original) {
  const { type, name, text, file, maxAccessCount, expirationDate, deletionDate } = draft;
  const end = Date.parse(deletionDate), expires = expirationDate == null ? null : Date.parse(expirationDate);
  const now = Date.now();
  if (!['text', 'file', 'item'].includes(type) ||
      typeof name !== 'string' || !name.trim() || (type === 'text' && (typeof text !== 'string' || !text.length)) ||
      (type === 'file' && !original && (!(file instanceof Blob) || !file.name)) ||
      !Number.isFinite(end) || end <= now || end > now + 31 * 86400000 ||
      (expires !== null && (!Number.isFinite(expires) || expires > end)) ||
      (maxAccessCount != null && (!Number.isInteger(maxAccessCount) || maxAccessCount <= 0 || maxAccessCount > 2147483647))) {
    fail('sendInvalidData');
  }
  if (file?.size > 500 * 1024 * 1024) fail('sendFileTooLarge');
}

// The browser supplies JS dates to the SDK. Chrono serializes UTC as +00:00
// and omits a zero fractional part for Send requests.
function sendDate(value) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString().replace(/(?:\.000)?Z$/, '+00:00') : undefined;
}

export async function writePayload(userKey, draft, original) {
  validate(draft, original);
  const auth = draft.authType ?? (draft.password ? PASSWORD : NONE);
  if (![NONE, PASSWORD, EMAIL].includes(auth) ||
      (auth === PASSWORD && !draft.password?.trim() && original?.authType !== PASSWORD)) fail('sendInvalidData');
  if (auth === EMAIL && (!Array.isArray(draft.emails) || !draft.emails.length ||
      draft.emails.join(',').length >= 2500 || draft.emails.some(email => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))))
    fail('sendInvalidEmails');
  const seed = original ? await decrypt(original.wrappedKey, userKey) : crypto.getRandomValues(new Uint8Array(16));
  let key, data;
  try {
    key = await sendKey(seed);
    const request = {
      type: { text: 0, file: 1, item: 2 }[draft.type], authType: auth,
      key: await encrypt(seed, userKey), name: await encrypt(draft.name, key),
      notes: draft.notes == null ? undefined : await encrypt(draft.notes, key),
      disabled: !!draft.disabled, hideEmail: !!draft.hideEmail, deletionDate: sendDate(draft.deletionDate),
      expirationDate: sendDate(draft.expirationDate), maxAccessCount: draft.maxAccessCount ?? undefined,
    };
    if (auth === PASSWORD && draft.password) request.password = await passwordProof(draft.password, seed);
    if (auth === EMAIL) request.emails = draft.emails.join(',');
    if (draft.type === 'text') {
      request.text = { text: await encrypt(draft.text, key), hidden: !!draft.hidden };
    } else if (draft.type === 'item') {
      if (auth !== EMAIL) fail('sendInvalidData');
      // Edits re-seal the saved snapshot, never the current vault item.
      const item = original ? original.sharedItem : draft.sharedItem, raw = item?.raw;
      if (!validId(raw?.id) || raw.archivedDate || raw.deletedDate || raw.partialData != null || raw.type === 5 ||
          !types[raw.type] || raw.viewPassword === false || !item.data) fail('sendInvalidData');
      const content = { ...item.data, passwordHistory: [] };
      if (raw.type === 1) content.login = { ...content.login, fido2Credentials: [] };
      request.data = { encryptionVersion: 1, data: await sealCipherBlob(toBlob(content, types[raw.type]), key, wrapVaultKey, b64),
        metadata: { itemId: raw.id, creationDate: sendDate(raw.creationDate), revisionDate: sendDate(raw.revisionDate),
          folderName: item.folder != null ? await encrypt(item.folder, key) : undefined, organizationName: item.organization ?? undefined,
          collectionNames: item.collections == null ? undefined : await Promise.all(item.collections.map(name => encrypt(name, key))) } };
    } else if (original) {
      if (!original.fileName) fail('sendInvalidData');
      request.file = { id: original.fileId ?? undefined, fileName: await encrypt(original.fileName, key),
        size: original.fileSizeWire?.toString(), sizeName: original.fileSizeName ?? undefined };
    } else {
      request.file = { fileName: await encrypt(draft.file.name, key) };
      const bytes = new Uint8Array(await draft.file.arrayBuffer());
      try { data = await encryptFile(bytes, key); } finally { bytes.fill(0); }
      request.fileLength = data.size;
    }
    return { request, data };
  } finally { seed.fill(0); clearKey(key); }
}
