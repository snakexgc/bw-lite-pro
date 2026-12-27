import { boundedErrorJson } from '../platform/http-errors.js';
import { fail, pick, vaultFolderId } from './validation.js';
import { api, b64, checkSyncKey, clearKey, decStr, encrypt, syncSecurityVersion, wrapVaultKey } from '../platform/bitwarden.js';
import { sealCipherBlob } from '../vault/cipher-blob.js';
import { vaultKeyId } from '../platform/cose.js';
import { mapContent, toBlob, types } from './cipher-codec.js';
import { organizationOwnership, policies, restrictedItemTypes } from './policies.js';

// The browser's TS CipherRequest serializes its nested BaseResponse instances
// with response:null. SDK create/edit payloads do not use these models.
function importContent(item, content) {
  const detail = content[types[item.type]];
  detail.response = null;
  for (const row of content.fields) {
    row.response = null;
    if (row.linkedId == null) delete row.linkedId;
  }
  for (const row of content.passwordHistory) row.lastUsedDate = new Date(row.lastUsedDate).toISOString();
  if (content.login) {
    if (detail.autofillOnPageLoad == null) delete detail.autofillOnPageLoad;
    if (item.login.httpAuthenticationEnabled == null) delete detail.httpAuthenticationEnabled;
    if (detail.passwordRevisionDate) detail.passwordRevisionDate = new Date(detail.passwordRevisionDate).toISOString();
    detail.uris = detail.uris.filter(row => row.uri != null);
    for (const row of detail.uris) row.response = null;
    if (!detail.fido2Credentials.length) delete detail.fido2Credentials;
    else for (const credential of detail.fido2Credentials) {
      credential.response = null;
      credential.creationDate = new Date(credential.creationDate).toISOString();
    }
  }
  return content;
}

async function encryptedItem(item, userKey, version, encryptedFor, encryptedByKeyId) {
  const key = crypto.getRandomValues(new Uint8Array(64));
  try {
    const metadata = { ...pick(item, ['type', 'favorite', 'reprompt']),
      archivedDate: item.archivedDate ? new Date(item.archivedDate).toISOString() : undefined, attachments: {}, attachments2: {},
      folderId: vaultFolderId(item.folderId), lastKnownRevisionDate: new Date(item.revisionDate ?? Date.now()).toISOString(),
      encryptedFor, encryptedByKeyId, key: await wrapVaultKey(key, userKey) };
    if (version >= 2) return { ...metadata, name: null, notes: null, data: await sealCipherBlob(toBlob(item, types[item.type]), key, wrapVaultKey, b64) };
    const content = await mapContent(item, value => encrypt(value, key), 'encrypt');
    return { ...metadata, ...importContent(item, content) };
  } finally { clearKey(key); }
}

export function reviewImport(sync, draft) {
  const active = policies(sync), restrictedTypes = restrictedItemTypes(active);
  if (active.some(policy => policy.type === organizationOwnership)) throw fail('transferImportBlocked');
  const items = draft.items.filter(item => !restrictedTypes.has(item.type));
  if (!items.length && !draft.folders.length) throw fail('transferImportBlocked');
  return { items, folders: draft.folders, skipped: draft.items.length - items.length };
}

export async function destinationFolders(sync, key) {
  const choices = await Promise.all((sync.folders ?? []).map(async folder => {
    if (!vaultFolderId(folder.id)) return;
    try { return { id: folder.id, name: await decStr(folder.name, key) }; } catch {}
  }));
  return choices.filter(folder => folder?.name).sort((a, b) => a.name.localeCompare(b.name));
}

function filePlacement(items, sourceFolders, target) {
  const indexById = new Map(sourceFolders.map((folder, index) => [folder.id, index]));
  const folders = target ? [target, ...sourceFolders.map(folder => ({ name: target.name + '/' + folder.name }))] : sourceFolders;
  const assigned = [], unassigned = [];
  const placed = items.map((item, index) => {
    const source = indexById.get(item.folderId);
    if (source !== undefined) assigned.push({ key: index, value: source + (target ? 1 : 0) });
    else if (target) {
      unassigned.push({ key: index, value: 0 });
      return { ...item, folderId: target.id };
    }
    return item;
  });
  return { items: placed, folders, folderRelationships: [...unassigned, ...assigned] };
}

async function importError(response, plan) {
  if (response.status >= 500) return fail('transferImportUnconfirmed');
  if (response.status === 413) return fail('transferFileTooLarge');
  const error = fail('transferImportRejected');
  const json = await boundedErrorJson(response);
  const fields = json?.validationErrors ?? json?.ValidationErrors ?? json?.errors;
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return error;
  const rows = [];
  let length = 0;
  for (const [field, messages] of Object.entries(fields)) {
    const match = /^(Ciphers|Folders)\[(\d+)\](?:\.|$)/i.exec(field);
    if (!match || !Array.isArray(messages)) continue;
    const index = Number(match[2]), cipher = match[1].toLowerCase() === 'ciphers';
    const item = (cipher ? plan.items : plan.folders)[index];
    if (!item) continue;
    const text = messages.filter(message => typeof message === 'string' && message.trim())
      .slice(0, 8).map(message => message.slice(0, 512)).join(' · ');
    if (!text) continue;
    const type = cipher ? types[item.type][0].toUpperCase() + types[item.type].slice(1) : 'Folder';
    const line = (cipher ? '[' + (index + 1) + '] ' : '') + '[' + type + '] ' + item.name.slice(0, 128) + ' — ' + text;
    if (length + line.length > 16384 || rows.length >= 100) { rows.push('…'); break; }
    rows.push(line);
    length += line.length;
  }
  if (rows.length) error.validationMessages = rows;
  return error;
}

async function importVault(s, sync, userKey, draft, authorize, targetId) {
  await checkSyncKey(sync, userKey);
  const reviewed = reviewImport(sync, draft);
  const target = targetId && (await destinationFolders(sync, userKey)).find(folder => folder.id === targetId);
  if (targetId && !target) throw fail('transferFolderChanged');
  const plan = filePlacement(reviewed.items, reviewed.folders, target);
  const version = await syncSecurityVersion(sync.profile, userKey);
  const encryptedByKeyId = await vaultKeyId(userKey);
  const encryptedFor = sync.profile?.id;
  if (typeof encryptedFor !== 'string' || !encryptedFor) throw fail('transferInvalidVault');
  const encryptedFolders = [];
  for (const folder of plan.folders) {
    encryptedFolders.push({ id: vaultFolderId(folder.id), name: await encrypt(folder.name, userKey) });
  }
  const ciphers = [];
  for (const item of plan.items) {
    ciphers.push(await encryptedItem(item, userKey, version, encryptedFor, encryptedByKeyId));
  }
  let dispatched = false;
  try {
    await api(s, '/ciphers/import', 'POST', { ciphers, folders: encryptedFolders, folderRelationships: plan.folderRelationships }, async writing => {
      if (!await authorize()) return false;
      if (writing) dispatched = true;
      return true;
    }, { expectJson: false, readError: response => importError(response, plan) });
  } catch (error) {
    if (!dispatched || error.messageId?.startsWith('transfer')) throw error;
    const status = error.messageId === 'apiFailed' && error.messageArgs[2];
    // A lost or server-error response may follow a successful write. Never retry a bulk import automatically.
    if (!status || status >= 500) throw fail('transferImportUnconfirmed');
    throw fail(status === 413 ? 'transferFileTooLarge' : 'transferImportRejected');
  }
  return { items: reviewed.items.length, folders: reviewed.folders.length, skipped: reviewed.skipped };
}

export { importVault };
