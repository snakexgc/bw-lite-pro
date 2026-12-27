import { fail } from './model.js';
import { responseValue } from '../platform/transport.js';

// Mutation responses are parsed by the generated SDK models. The later
// GET /sends/{id} uses the TypeScript BaseResponse rules instead.
const invalid = () => fail('sendInvalidResponse');
const string = value => typeof value === 'string';
const boolean = value => typeof value === 'boolean';
const nested = value => typeof value === 'object' && !Array.isArray(value);
const integer = value => Number.isInteger(value) && value >= -2147483648 && value <= 2147483647;
const date = value => string(value) && Number.isFinite(Date.parse(value));
const uuid = value => string(value) && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(value);
const kind = value => [0, 1, 2].includes(value);

function fields(value, validators) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  const record = {};
  for (const [name, check] of Object.entries(validators)) {
    const alias = name === 'type' ? 'R#type' : name[0].toUpperCase() + name.slice(1);
    if (Object.hasOwn(value, alias) && Object.hasOwn(value, name)) invalid();
    const field = Object.hasOwn(value, name) ? value[name] : value[alias];
    if (field != null && !check(field)) invalid();
    if (field !== undefined) record[name] = field;
  }
  return record;
}

export function sdkSendResponse(value) {
  const row = fields(value, {
    object: string, id: uuid, accessId: string, type: kind, authType: kind, name: string, notes: string, key: string,
    maxAccessCount: integer, accessCount: integer, password: string, emails: string, disabled: boolean,
    revisionDate: date, expirationDate: date, deletionDate: date, hideEmail: boolean,
  });
  if (!row.id || !row.key || !row.name || row.type == null || row.accessCount == null ||
      !row.revisionDate || !row.deletionDate) invalid();
  const { text, file, data } = fields(value, { text: nested, file: nested, data: nested });
  if (text != null) row.text = fields(text, { text: string, hidden: boolean });
  if (file != null) {
    row.file = fields(file, { id: string, fileName: string, size: string, sizeName: string });
    if (!row.file.fileName) invalid();
  }
  if (data != null) {
    row.data = fields(data, { encryptionVersion: v => v === 1, data: string, metadata: nested });
    row.data.metadata = fields(row.data.metadata, {
      itemId: uuid, folderName: string, collectionNames: v => Array.isArray(v) && v.every(string),
      organizationName: string, creationDate: date, revisionDate: date,
    });
    if (!row.data.data || !row.data.metadata.itemId) invalid();
    row.data.encryptionVersion ??= 1;
  }
  return row;
}

export function uploadResponse(value) {
  const result = fields(value, { object: string, url: string, fileUploadType: integer, sendResponse: nested });
  if (result.url == null) invalid();
  if (![0, 1].includes(result.fileUploadType)) invalid();
  result.sendResponse = sdkSendResponse(result.sendResponse);
  if (result.sendResponse.file?.id == null) invalid();
  return result;
}

// The follow-up GET goes through SendResponse -> SendData, not the SDK's
// generated model. Look up each property with its actual PascalCase key.
function readFields(value, names) {
  const data = {};
  for (const name of names) {
    const field = responseValue(value, name);
    if (field !== undefined) data[name[0].toLowerCase() + name.slice(1)] = field;
  }
  return data;
}

export function sendReadbackResponse(value) {
  const row = readFields(value, ['Id', 'AccessId', 'Type', 'AuthType', 'Name', 'Notes', 'Key',
    'MaxAccessCount', 'AccessCount', 'RevisionDate', 'ExpirationDate', 'DeletionDate',
    'Password', 'Emails', 'Disabled', 'HideEmail']);
  row.disabled ||= false;
  row.hideEmail ||= false;
  if (row.type === 0) {
    row.text = readFields(responseValue(value, 'Text'), ['Text', 'Hidden']);
    row.text.hidden ||= false;
  } else if (row.type === 1) {
    row.file = readFields(responseValue(value, 'File'), ['Id', 'FileName', 'Size', 'SizeName']);
  } else if (row.type === 2) {
    const data = responseValue(value, 'Data');
    row.data = readFields(data, ['EncryptionVersion', 'Data']);
    row.data.metadata = readFields(responseValue(data, 'Metadata'), ['ItemId', 'FolderName',
      'CollectionNames', 'OrganizationName', 'CreationDate', 'RevisionDate']);
  }
  return row;
}
