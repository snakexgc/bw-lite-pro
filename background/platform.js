import { popoutQuery, popupUrl } from '../platform/extension.js';

const local = chrome.storage.local, session = chrome.storage.session, td = new TextDecoder();

const http = (url) => /^https?:\/\//i.test(url || '');

const https = (url) => /^https:\/\//i.test(url || '');

const accountId = (id) => typeof id === 'string' && /^[\w-]{1,64}$/.test(id);

const requestId = (id) => typeof id === 'string' && id.length > 0 && id.length < 200;

const toolbarSender = sender => sender.id === chrome.runtime.id
  && (sender.url === popupUrl() || sender.url === popupUrl() + popoutQuery)
  && (sender.frameId === undefined || sender.frameId === 0);

export { toolbarSender, accountId, http, https, local, requestId, session, td };
