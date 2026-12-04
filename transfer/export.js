import { b64, checkSyncKey, clearKey, decStr, encrypt } from '../platform/bitwarden.js';
import { disableExport, organizationOwnership, policies, restrictedItemTypes } from './policies.js';
import { fail, pick } from './validation.js';
import { exportMetadata, mapContent, readItem, types } from './cipher-codec.js';
import { cipherBlob } from '../vault/cipher-blob.js';
import { writeCsv } from './csv.js';
import { fileKey } from './file-reader.js';

async function makeVaultFile(sync, userKey, format, password) {
  await checkSyncKey(sync, userKey);
  const active = policies(sync);
  if (active.some(policy => [organizationOwnership, disableExport].includes(policy.type))) throw fail('transferExportBlocked');
  const restrictedTypes = restrictedItemTypes(active);
  if (!Array.isArray(sync.ciphers) || !Array.isArray(sync.folders)) throw fail('transferInvalidVault');
  const raw = sync.ciphers.filter(row => row.organizationId == null && !row.deletedDate && row.partialData == null && row.viewPassword !== false &&
    !restrictedTypes.has(row.type) && (format !== 'csv' || row.type === 1 || row.type === 2));
  const accountRestricted = format === 'account';
  const folders = await Promise.all(sync.folders.filter(folder => folder.id).map(async ({ id, name }) => ({
    id, name: accountRestricted ? name : await decStr(name, userKey),
  })));
  const items = [];
  for (const row of raw) {
    let content;
    if (accountRestricted) {
      const type = Number.isInteger(row.type) && types[row.type];
      if (!type) throw fail('transferUnsupportedItem');
      content = cipherBlob(row, type) ? { data: row.data } : await mapContent(row, value => value, 'restricted');
      if (row.key) content.key = row.key;
    } else content = await readItem(row, userKey);
    items.push({ ...pick(row, exportMetadata), organizationId: null, collectionIds: null, ...content });
  }
  if (format === 'csv') return writeCsv({ folders, items });
  if (accountRestricted) return JSON.stringify({ encrypted: true,
    encKeyValidation_DO_NOT_EDIT: await encrypt(crypto.randomUUID(), userKey), folders, items }, null, 2);
  const clear = JSON.stringify({ encrypted: false, folders, items }, null, 2);
  if (format !== 'password') return clear;
  if (!password) throw fail('transferPasswordRequired');
  const config = { salt: b64(crypto.getRandomValues(new Uint8Array(16))), kdfType: 0, kdfIterations: 600_000 };
  const key = await fileKey(password, config);
  try {
    return JSON.stringify({ encrypted: true, passwordProtected: true, ...config,
      encKeyValidation_DO_NOT_EDIT: await encrypt(crypto.randomUUID(), key), data: await encrypt(clear, key) }, null, 2);
  } finally { clearKey(key); }
}

export { makeVaultFile };
