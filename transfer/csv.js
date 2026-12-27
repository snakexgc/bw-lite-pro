import { fail } from './validation.js';

function csvRows(text) {
  const rows = [];
  let row = [], value = '', quoted = false, closed = false;
  const endCell = () => { row.push(value); value = ''; closed = false; };
  const endRow = () => { endCell(); if (row.some(Boolean)) rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') value += char;
      else if (text[i + 1] === '"') { value += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (char === ',') endCell();
    else if (char === '\r' || char === '\n') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      endRow();
    } else if (closed) throw fail('transferInvalidFile');
    else if (char === '"' && !value) quoted = true;
    else if (char === '"') throw fail('transferInvalidFile');
    else value += char;
  }
  if (quoted) throw fail('transferInvalidFile');
  endRow();
  return rows;
}

const csvColumns = ['folder', 'favorite', 'type', 'name', 'notes', 'fields', 'reprompt', 'archivedDate',
  'login_uri', 'login_username', 'login_password', 'login_totp'];

const csvCell = value => /[",\r\n]/.test(String(value ?? '')) ? `"${String(value).replaceAll('"', '""')}"` : String(value ?? '');

function readCsv(text) {
  const [header, ...rows] = csvRows(text.replace(/^\uFEFF/, ''));
  if (!header || !header.some(key => ['name', 'login_password', 'password'].includes(key)) || new Set(header).size !== header.length) throw fail('transferInvalidFile');
  const folders = new Map();
  const items = rows.map(row => {
    if (row.length > header.length) throw fail('transferInvalidFile');
    const c = Object.fromEntries(header.map((column, i) => [column, row[i] ?? '']));
    if (c.collections) throw fail('transferPersonalOnly');
    const type = String(c.type).toLowerCase();
    const folder = c.folder?.trim() && c.folder.replace(/\\/g, '/').replace(/^\/+/, '');
    // processFolder appends each missing parent after its child. Keep these
    // indexes stable even when a later row directly names a parent.
    for (let name = folder; name; name = name.slice(0, Math.max(0, name.lastIndexOf('/')))) {
      if (folders.has(name)) break;
      folders.set(name, { id: `csv-${folders.size}`, name });
    }
    const fields = (c.fields ?? '').split(/\r?\n/).flatMap(field => {
      if (!field) return [];
      const index = field.lastIndexOf(': ');
      if (index < 0) return [];
      return [{ name: field.slice(0, index), value: field.slice(index + 2) || null, type: 0 }];
    });
    const urls = type !== 'note' && csvRows(c.login_uri || c.uri || '')[0];
    const uris = (urls || []).map(uri => uri.trim()).filter(Boolean).map(uri =>
      ({ uri: (!uri.includes('://') && uri.includes('.') ? 'http://' + uri : uri).slice(0, 1000) }));
    const nonblank = value => value?.trim() ? value : null;
    return { type: type === 'note' ? 2 : 1, folderId: folders.get(folder)?.id, name: nonblank(c.name) ?? '--',
      notes: nonblank(c.notes), fields, favorite: (nonblank(c.favorite) ?? '0') !== '0', reprompt: parseInt(nonblank(c.reprompt) ?? '0', 10),
      archivedDate: nonblank(c.archivedDate), ...(type === 'note' ? { secureNote: { type: 0 } } : { login: {
        username: nonblank(c.login_username || c.username), password: nonblank(c.login_password || c.password), totp: nonblank(c.login_totp || c.totp), uris,
      } }) };
  });
  return { folders: [...folders.values()], items };
}

function writeCsv({ folders, items }) {
  const names = new Map(folders.map(folder => [folder.id, folder.name]));
  const rows = items.map(item => [names.get(item.folderId), item.favorite ? 1 : '', item.type === 1 ? 'login' : 'note',
    item.name, item.notes, item.fields.map(f => `${f.name ?? ''}: ${f.value ?? ''}`).join('\n'), item.reprompt, item.archivedDate,
    item.login?.uris.map(row => csvCell(row.uri)).join(','), item.login?.username, item.login?.password, item.login?.totp]);
  return [csvColumns, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n');
}

export { readCsv, writeCsv };
