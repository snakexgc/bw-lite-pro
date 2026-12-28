import { findFillSites } from '../autofill/inject.js';
import { activeTab } from '../platform/extension.js';
import { app, popup } from './state.js';
import { vaultView } from './vault-list.js';

const pageUrl = tab => /^https?:\/\//i.test(tab?.url) && !tab.pendingUrl ? tab.url : null;

// A scan opens its own window. Its source is a matching hint for this draft
// only, never an autofill target. Manual setup uses the toolbar's current page.
export function totpPageUrl(draft = {}) {
  return Object.hasOwn(draft, 'pageUrl') ? draft.pageUrl : popup.pageUrl ?? null;
}

export function setTab(tab, sites = []) {
  const url = pageUrl(tab);
  const changed = popup.tab?.id !== tab?.id || popup.tab?.windowId !== tab?.windowId ||
    popup.pageUrl !== url || JSON.stringify(popup.tabSites) !== JSON.stringify(sites);
  popup.tab = tab;
  popup.pageUrl = url;
  popup.host = url && new URL(url).hostname;
  popup.tabSites = sites;
  if (changed && app.dataset.mainTab === 'vault') void vaultView();
}

export function watchActiveTab() {
  let revision = 0, windowId;
  const inWindow = id => windowId == null || id === windowId;
  // A switch during startup can finish before the original frame probe.
  // Only the newest read can publish suggestions or release startup.
  const firstRead = Promise.withResolvers();
  const refresh = async () => {
    const read = ++revision;
    const tab = await activeTab();
    if (read !== revision) return;
    windowId = tab?.windowId ?? windowId;
    if (pageUrl(tab)) {
      // Retire the old page's actions while the new document is being inspected.
      if (popup.pageUrl && (popup.tab.id !== tab.id || popup.pageUrl !== tab.url)) setTab(tab);
      const sites = await findFillSites(tab);
      if (read !== revision) return;
      setTab(tab, sites);
    } else setTab(tab);
    firstRead.resolve();
  };

  chrome.tabs.onActivated?.addListener(info => { if (inWindow(info.windowId)) void refresh(); });
  chrome.tabs.onUpdated?.addListener((_, change, tab) => {
    if (tab.active && inWindow(tab.windowId) && (change.url || change.status)) void refresh();
  });
  chrome.tabs.onReplaced?.addListener(refresh);
  chrome.tabs.onRemoved?.addListener(id => { if (id === popup.tab?.id) void refresh(); });
  chrome.windows?.onFocusChanged?.addListener(id => { if (id >= 0 && inWindow(id)) void refresh(); });
  void refresh();
  return firstRead.promise;
}
