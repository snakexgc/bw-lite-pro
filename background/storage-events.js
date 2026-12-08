import { revokePendingSaves } from '../vault/pending-saves.js';
import { http, session } from './platform.js';
import { invalidateVault, replaceUsed } from './vault.js';
import { badge, reconcileSaveReminder } from './toolbar.js';
import { clearPasskeys } from './passkeys.js';
import { revokePopupView } from './popup-view.js';

let redraw;

export function handleStorageChange(changes, area) {
  if (area === 'local' && changes.enablePasskeys?.newValue === false) {
    void clearPasskeys(() => true).catch(() => {});
  }
  if (area === 'session' && (changes.saveQueue || changes.seenSaveIds)) reconcileSaveReminder();
  // Signing out or replacing an account also revokes its outstanding reviews.
  const revoked = new Set(), blockedHosts = new Set();
  if (area === 'local' && changes.accounts) {
    const { oldValue, newValue } = changes.accounts;
    for (const a of Array.isArray(oldValue) ? oldValue : []) {
      if (a?.id && !(Array.isArray(newValue) && newValue.some(b => b?.id === a.id && b.server === a.server && b.protectedKey === a.protectedKey))) revoked.add(a.id);
    }
  } else if (area === 'session') {
    for (const [slot, change] of Object.entries(changes)) {
      if (slot.endsWith(':key') && change.oldValue && change.oldValue !== change.newValue) revoked.add(slot.slice(0, -4));
    }
  }
  if (area === 'local' && Array.isArray(changes.neverSave?.newValue)) {
    for (const host of changes.neverSave.newValue) blockedHosts.add(host);
  }
  if (revoked.size || blockedHosts.size) void revokePendingSaves(session, revoked, blockedHosts).catch(() => {});
  if (revoked.size) void revokePopupView(revoked).catch(() => {});
  if (area === 'local' && Object.keys(changes).every(k => k === 'generatorPreferences' || k.endsWith(':generatorHistory'))) return;
  const relevant = area === 'local' || Object.keys(changes).some((k) => /:key$|:summary8$/.test(k));
  if (!relevant) return; // save/passkey hand-off records do not change the cached vault
  if (area === 'local' && Object.keys(changes).join() === 'used') { // a fill's timestamp only reorders: no rebuild, no redraw
    const used = changes.used.newValue;
    replaceUsed(used);
    return;
  }
  invalidateVault();
  clearTimeout(redraw);
  redraw = setTimeout(async () => (await chrome.tabs.query({})).forEach((t) => {
    badge(t.id, t.url);
    if (http(t.url)) chrome.tabs.sendMessage(t.id, { bwliteRecheck: true }).catch(() => {});
  }), 300);
}
