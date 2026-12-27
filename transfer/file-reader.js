import { sdkImportSshKey } from '../platform/sdk.js';
import { array, fail, inRange, nullableString, object, validDate } from './validation.js';
import { clearKey, decStr, makeMasterKey, stretch } from '../platform/bitwarden.js';
import { readCsv } from './csv.js';
import { mapContent, readItem } from './cipher-codec.js';

// Match Bitwarden's import bounds before doing any password derivation on file-supplied parameters.
async function fileKey(password, { salt, kdfType, kdfIterations, kdfMemory, kdfParallelism }) {
  if (typeof salt !== 'string' || !/^[A-Za-z0-9+/]{22}==$/.test(salt) ||
      !(kdfType === 0 && inRange(kdfIterations, 5000, 2_000_000)) &&
      !(kdfType === 1 && inRange(kdfIterations, 2, 10) && inRange(kdfMemory, 16, 1024) && inRange(kdfParallelism, 1, 16)))
    throw fail('transferInvalidFile');
  const master = await makeMasterKey(password, '', { unlockSalt: salt, kdf: kdfType, kdfIterations, kdfMemory, kdfParallelism });
  try { return await stretch(master); }
  finally { clearKey(master); }
}

function parseJson(text) {
  try { return JSON.parse(text.replace(/^\uFEFF/, '')); }
  catch { throw fail('transferInvalidFile'); }
}

async function importSsh(pem, ecdsaEnabled) {
  const allowEcdsa = await ecdsaEnabled?.();
  if (typeof pem !== 'string' || pem.length > 256 * 1024) return;
  let key;
  try {
    key = await sdkImportSshKey(pem);
  } catch (error) {
    if (error.messageId?.startsWith('vaultSsh')) return;
    throw error;
  }
  if (key.publicKey.startsWith('ecdsa-sha2-') && !allowEcdsa) return;
  return key;
}

async function readVaultFile(text, format, { password, userKey, ecdsaEnabled } = {}) {
  let source = format === 'csv' ? readCsv(text) : parseJson(text);
  if (!object(source)) throw fail('transferInvalidFile');
  if (format !== 'csv' && source.encrypted === true) {
    if (source.passwordProtected === true) {
      if (!password) throw fail('transferPasswordRequired');
      if (typeof source.encKeyValidation_DO_NOT_EDIT !== 'string' || !source.encKeyValidation_DO_NOT_EDIT ||
          typeof source.data !== 'string' || !source.data) throw fail('transferInvalidFile');
      const key = await fileKey(password, source);
      try {
        try { await decStr(source.encKeyValidation_DO_NOT_EDIT, key); }
        catch { throw fail('transferWrongFilePassword'); }
        try { source = parseJson(await decStr(source.data, key)); }
        catch { throw fail('transferInvalidFile'); }
      } finally { clearKey(key); }
      if (!object(source) || source.encrypted !== false) throw fail('transferInvalidFile');
    } else {
      if (!userKey || typeof source.encKeyValidation_DO_NOT_EDIT !== 'string' || !source.encKeyValidation_DO_NOT_EDIT)
        throw fail('transferInvalidFile');
      try { await decStr(source.encKeyValidation_DO_NOT_EDIT, userKey); }
      catch { throw fail('transferWrongAccount'); }
    }
  } else if (source.encrypted != null && source.encrypted !== false) throw fail('transferInvalidFile');
  if (!Array.isArray(source.items) || !source.items.every(object)) throw fail('transferInvalidFile');
  if (source.collections != null || source.items.some(item => item.organizationId != null || item.collectionIds?.length))
    throw fail('transferPersonalOnly');
  const restricted = source.encrypted === true;
  const folders = [], folderIds = new Set();
  for (const folder of array(source.folders)) {
    if (object(folder) && [null, undefined, ''].includes(folder.id) && [null, undefined, ''].includes(folder.name)) continue;
    if (!object(folder) || typeof folder.id !== 'string' || !folder.id || folderIds.has(folder.id) ||
        typeof folder.name !== 'string' || !folder.name) throw fail('transferInvalidFile');
    folderIds.add(folder.id);
    folders.push({ id: folder.id, name: restricted ? await decStr(folder.name, userKey) : folder.name });
  }
  const items = [];
  let skippedSsh = 0;
  for (const row of source.items) {
    if (row.deletedDate != null) continue;
    if (!nullableString(row.folderId) || !validDate(row.archivedDate) || !validDate(row.revisionDate) || (row.reprompt != null && !inRange(row.reprompt, 0, 1)) ||
        (row.favorite != null && typeof row.favorite !== 'boolean')) throw fail('transferInvalidFile');
    let sourceItem = row;
    if (row.type === 5 && !restricted) {
      const sshKey = await importSsh(row.sshKey?.privateKey, ecdsaEnabled);
      if (!sshKey) { skippedSsh++; continue; }
      sourceItem = { ...row, sshKey };
    }
    const item = restricted ? await readItem(row, userKey) : await mapContent(sourceItem, value => value);
    if (row.type === 5 && restricted) {
      item.sshKey = await importSsh(item.sshKey.privateKey, ecdsaEnabled);
      if (!item.sshKey) { skippedSsh++; continue; }
    }
    if (item.login && !(restricted && row.data != null)) {
      item.login.autofillOnPageLoad = null;
      item.login.passwordRevisionDate = null;
    }
    if (!item.notes?.trim()) item.notes = null;
    items.push({ ...item, name: item.name?.trim() ? item.name : '--', type: row.type, folderId: row.folderId ?? null, favorite: row.favorite === true,
      reprompt: row.reprompt ?? 0, archivedDate: row.archivedDate ?? null, ...(row.revisionDate && { revisionDate: row.revisionDate }),
      passwordHistory: item.passwordHistory.slice(0, 5) });
  }
  if (!items.length && skippedSsh) throw fail('vaultSshInvalidKey');
  if (!items.length && !folders.length) throw fail('transferEmptyFile');
  if (items.length && [items[0], items[Math.floor(items.length / 2)], items.at(-1)].every(item =>
    item.name === '--' && item.type === 1 && !item.login?.password?.trim())) throw fail('transferInvalidFile');
  return { items, folders, ...(skippedSsh && { skippedSsh }) };
}

export { fileKey, readVaultFile };
