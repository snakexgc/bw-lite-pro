export function popupUrl() {
  return chrome.runtime.getURL(chrome.runtime.getManifest().action.default_popup);
}

export const popupViewSlot = 'popupView';
export const popoutQuery = '?popout=1';
