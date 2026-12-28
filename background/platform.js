import { popoutQuery, popupUrl } from '../platform/extension.js';

const local = chrome.storage.local, session = chrome.storage.session, td = new TextDecoder();

const http = (url) => /^https?:\/\//i.test(url || '');

const https = (url) => /^https:\/\//i.test(url || '');

const accountId = (id) => typeof id === 'string' && /^[\w-]{1,64}$/.test(id);

const requestId = (id) => typeof id === 'string' && id.length > 0 && id.length < 200;

function toolbarSender(sender) {
  if (sender.id !== chrome.runtime.id || (sender.frameId !== undefined && sender.frameId !== 0)) return false;
  const url = popupUrl();
  // Chromium keeps the document's initial URL on the sender after replaceState.
  // A scan window is another top-level instance of this exact extension popup.
  return sender.url === url || sender.url === url + popoutQuery ||
    (sender.url?.startsWith(url) && /^\?totpScan=[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(sender.url.slice(url.length)));
}

export { toolbarSender, accountId, http, https, local, requestId, session, td };
