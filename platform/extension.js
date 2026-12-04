export function popupUrl() {
  return chrome.runtime.getURL(chrome.runtime.getManifest().action.default_popup);
}
