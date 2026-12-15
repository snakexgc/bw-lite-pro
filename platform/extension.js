export function popupUrl() {
  return chrome.runtime.getURL(chrome.runtime.getManifest().action.default_popup);
}

// Suggestions belong to the popup's window. A write must also target the
// foreground window, even if the original window still has an active tab.
export async function activeTab({ lastFocusedWindow = false } = {}) {
  try {
    const scope = lastFocusedWindow ? { lastFocusedWindow: true } : { currentWindow: true };
    const result = await chrome.tabs.query({ active: true, ...scope });
    let tabs = result.filter(tab => tab.active && Number.isInteger(tab.id));
    if (tabs.length > 1) {
      // Some browsers return one active tab per window despite the query scope.
      const { id } = await (lastFocusedWindow ? chrome.windows.getLastFocused() : chrome.windows.getCurrent());
      tabs = tabs.filter(tab => tab.windowId === id);
    }
    if (tabs.length === 1) return tabs[0];
  } catch { /* The window may have closed during the query. */ }
}

export const popupViewSlot = 'popupView';
export const popoutQuery = '?popout=1';
