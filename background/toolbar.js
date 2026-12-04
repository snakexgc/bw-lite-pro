import { http, session } from './platform.js';
import { forSite, vault } from './vault.js';
import { setSaveReminder } from './save-reminder-icons.js';
import { toolbarSender } from './platform.js';
import { withStateLock } from '../auth/account-state.js';

async function badge(tabId, url) {
  const n = http(url) ? forSite(await vault(), url).length : 0;
  await chrome.action.setBadgeText({ tabId, text: n ? String(n) : '' }).catch(() => {});
}

let reminderRevision = 0;

async function refreshSaveReminder() {
  const revision = ++reminderRevision;
  const { saveQueue = [], seenSaveIds = [] } = await session.get(['saveQueue', 'seenSaveIds']);
  const seen = new Set(seenSaveIds);
  const unseen = saveQueue.some(id => !seen.has(id));
  if (revision === reminderRevision) await setSaveReminder(unseen);
}

// Focus and tab events can wake a suspended background context. A toolbar
// remains visible in an unfocused window, so neither event acknowledges it.
const reconcileSaveReminder = () => { void refreshSaveReminder().catch(() => {}); };

async function acknowledgeSaveReminder(sender) {
  if (!toolbarSender(sender) || sender.tab?.id >= 0) return null;
  if (chrome.runtime.getContexts && sender.documentId) {
    const views = await chrome.runtime.getContexts({ contextTypes: ['POPUP'], documentIds: [sender.documentId] });
    if (!views.length) return null;
  }
  // Snapshot under the queue's lock; a subsequent submission gets a fresh ID
  // and can start its own alert without removing anything the user is reviewing.
  await withStateLock(async () => {
    const { saveQueue = [], seenSaveIds = [] } = await session.get(['saveQueue', 'seenSaveIds']);
    const seen = new Set(seenSaveIds);
    if (saveQueue.some(id => !seen.has(id))) await session.set({ seenSaveIds: saveQueue });
  });
  return { ok: true };
}

export { acknowledgeSaveReminder, badge, reconcileSaveReminder, refreshSaveReminder };
