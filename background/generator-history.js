import { toolbarSender } from './platform.js';
import { accountId, local, requestId, session, td } from './platform.js';
import { withStateLock } from '../auth/account-state.js';
import { sessionKeyBytes } from './vault.js';
import * as bw from '../platform/bitwarden.js';

async function generatorHistory(request, sender) {
  if (!toolbarSender(sender)) return null;
  const { accountId: id, protectedKey, op, entry, id: entryId, status, source } = request;
  if (source != null && (op !== 'add' || !requestId(source.id))) return null;
  if (!accountId(id) || !['add', 'list', 'mark', 'clear'].includes(op)) return null;
  if (op === 'add' && (!requestId(entry?.id) || !['password', 'passphrase', 'username'].includes(entry.mode)
    || typeof entry.value !== 'string' || !entry.value.length || entry.value.length > 1024
    || !Number.isSafeInteger(entry.createdAt) || !Number.isFinite(new Date(entry.createdAt).getTime()))) return null;
  if (op === 'mark' && (!requestId(entryId) || (status !== true && status !== null))) return null;

  return withStateLock(async () => {
    const slot = `${id}:generatorHistory`, keySlot = `${id}:key`;
    const localKeys = op === 'clear' ? ['accounts'] : ['accounts', slot];
    const sourceSlot = source && id + ':c:' + source.id;
    if (sourceSlot) localKeys.push(sourceSlot);
    const [stored, open] = await Promise.all([local.get(localKeys), session.get(keySlot)]);
    const account = stored.accounts?.find(a => a?.id === id);
    const key = sessionKeyBytes(open[keySlot]);
    if (!account || account.protectedKey !== protectedKey || !key) return null;
    if (sourceSlot) {
      const raw = stored[sourceSlot];
      if (!raw || raw.type !== 1 || raw.id !== source.id || raw.deletedDate || raw.reprompt === 1 ||
          raw.viewPassword === false || raw.edit === false || raw.revisionDate !== source.rev) return null;
    }
    if (op === 'clear') {
      await local.remove(slot);
      return { ok: true };
    }
    const rows = stored[slot] ? JSON.parse(td.decode(await bw.decrypt(stored[slot], key))) : [];
    let changed = false;
    for (const [index, row] of rows.entries()) {
      // The earlier migration appended id and copied to the original three fields.
      // Native generation records have always written id first.
      const oldOrder = JSON.stringify(Object.keys(row)) === '["value","mode","createdAt","id","copied"]';
      if (row.id && row.copied !== undefined && !oldOrder) continue;
      const { id: rowId, copied, ...fields } = row;
      rows[index] = { id: rowId || crypto.randomUUID(), ...fields, copied: oldOrder && copied === true ? null : copied ?? null };
      changed = true;
    }
    if (op === 'add' && !rows.some(row => row.id === entry.id)) {
      rows.unshift({ id: entry.id, value: entry.value, mode: entry.mode, createdAt: entry.createdAt, copied: false });
      if (rows.length > 50) rows.length = 50;
      changed = true;
    } else if (op === 'mark') {
      const row = rows.find(row => row.id === entryId);
      if (row && row.copied !== status) { row.copied = status; changed = true; }
    }
    if (changed) await local.set({ [slot]: await bw.encrypt(JSON.stringify(rows), key) });
    return op === 'list' ? { ok: true, rows } : { ok: true };
  });
}

export { generatorHistory };
