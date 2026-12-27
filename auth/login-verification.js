import { popupUrl } from '../platform/extension.js';

// Ordered by the browser client's default-provider priority.
const providers = new Map([['organizationDuo', '6'], ['webauthn', '7'], ['yubikey', '3'],
  ['duo', '2'], ['2fa', '0'], ['email', '1']]);

export const providerId = method => providers.get(method);
export const externalVerification = method => method === 'webauthn' || method === 'organizationDuo' || method === 'duo';
const failure = id => Object.assign(new Error(id), { messageId: id, messageArgs: [] });

function duoUrl(data) {
  try {
    const url = new URL(data?.AuthUrl);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port &&
      /^api-[a-z0-9]+\.(duosecurity|duofederal)\.com$/i.test(url.hostname) && url.pathname === '/oauth/v1/authorize') return url;
  } catch {}
}

export function availableLoginMethods(details) {
  const ids = Object.keys(details ?? {});
  return [...providers].filter(([method, id]) => {
    if (!ids.includes(id)) return false;
    if (method === 'webauthn') return (typeof window === 'undefined' || typeof PublicKeyCredential !== 'undefined') &&
      typeof details?.[id]?.challenge === 'string' && Array.isArray(details[id].allowCredentials);
    if (externalVerification(method)) return !!duoUrl(details?.[id]);
    return true;
  }).map(([method]) => method);
}

export function verificationConnector(server, method, data, parent, locale, t) {
  const base = server.replace(/\/$/, '');
  if (method === 'webauthn') {
    const url = new URL(base + '/webauthn-fallback-connector.html');
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    const encoded = btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
    url.search = new URLSearchParams({ data: encoded, parent: encodeURIComponent(parent),
      btnText: encodeURIComponent(t('readSecurityKey')), btnAwaitingInteractionText: encodeURIComponent(t('awaitingSecurityKey')),
      v: '1', locale: connectorLocale(locale) });
    return url;
  }
  const duo = duoUrl(data);
  if (!duo) throw failure('invalidVerificationMethod');
  const url = new URL(base + '/duo-redirect-connector.html');
  const handOffMessage = { title: t('verificationComplete'), message: t('closeVerificationTab'), isCountdown: false };
  url.search = '?duoFramelessUrl=' + encodeURIComponent(data.AuthUrl) + '&handOffMessage=' + encodeURIComponent(JSON.stringify(handOffMessage));
  return url;
}

export function connectorResult(method, data, launched, tabId, sender, message, remember) {
  if (sender.tab?.id !== tabId || sender.frameId !== 0 || !sender.url || !message) return;
  const actual = new URL(sender.url);
  if ((sender.origin && sender.origin !== launched.origin) || actual.origin !== launched.origin || actual.pathname !== launched.pathname) return;
  if (method === 'webauthn') {
    if (actual.search !== launched.search || message.command !== 'webAuthnResult' || typeof message.data !== 'string') return;
    try {
      const assertion = JSON.parse(message.data);
      const client = JSON.parse(atob(assertion.response.clientDataJson.replace(/-/g, '+').replace(/_/g, '/')));
      if (assertion.type === 'public-key' && client.type === 'webauthn.get' && client.origin === launched.origin &&
        client.challenge === data.challenge.replace(/=+$/, '')) {
        return { kind: method, value: message.data, remember: message.remember === true };
      }
    } catch {}
  } else {
    const { code, state } = message;
    if (message.command !== 'duoResult' || typeof code !== 'string' || !code || typeof state !== 'string' || !state) return;
    const expectedState = duoUrl(data)?.searchParams.get('state');
    if (actual.searchParams.get('client') === 'browser' && actual.searchParams.get('code') === code &&
        actual.searchParams.get('state') === state && (!expectedState || expectedState === state)) {
      return { kind: method, value: code + '|' + state, remember };
    }
  }
}

function isPendingConnector(method, url, tabId, sender) {
  if (sender.tab?.id !== tabId || sender.frameId !== 0 || !sender.url) return false;
  const page = new URL(sender.url);
  if ((sender.origin && sender.origin !== url.origin) || page.origin !== url.origin || page.pathname !== url.pathname) return false;
  return method === 'webauthn' ? page.search === url.search : page.searchParams.get('client') === 'browser';
}

export async function verifyInTab(server, method, data, remember, expires, t) {
  const url = verificationConnector(server, method, data, location.href, chrome.i18n.getUILanguage(), t);
  const tab = await chrome.tabs.create({ active: false, url: 'about:blank' });
  let onMessage, onRemoved, timer;
  try {
    const result = new Promise((resolve, reject) => {
      onMessage = (msg, sender, reply) => {
        if (msg?.bwliteVerifyConnector && isPendingConnector(method, url, tab.id, sender)) {
          reply(true);
          return;
        }
        const token = connectorResult(method, data, url, tab.id, sender, msg?.bwliteLoginResult, remember);
        if (token) resolve(token);
      };
      onRemoved = id => { if (id === tab.id) reject(failure('verificationCancelled')); };
      chrome.runtime.onMessage.addListener(onMessage);
      chrome.tabs.onRemoved.addListener(onRemoved);
      timer = setTimeout(() => reject(failure('loginChallengeExpired')), Math.max(0, expires - Date.now()));
    });
    const [token] = await Promise.all([result, chrome.tabs.update(tab.id, { url: url.href, active: true })]);
    return token;
  } finally {
    chrome.runtime.onMessage.removeListener(onMessage);
    chrome.tabs.onRemoved.removeListener(onRemoved);
    clearTimeout(timer);
    await chrome.tabs.remove(tab.id).catch(() => {});
  }
}

// A toolbar popup closes when focus leaves it. Hand the live form to the specific
// extension tab we opened using a private port before activating the connector.
export async function moveLoginToTab(draft) {
  const name = crypto.randomUUID();
  const url = `${popupUrl()}?login=${name}`;
  const tab = await chrome.tabs.create({ url: 'about:blank', active: false });
  let listener, timer;
  try {
    const received = new Promise((resolve, reject) => {
      listener = port => {
        if (port.name !== name || port.sender?.tab?.id !== tab.id || port.sender.url !== url || port.sender.frameId !== 0) return;
        port.onMessage.addListener(message => { if (message === 'received') resolve(); });
        port.postMessage(draft);
      };
      chrome.runtime.onConnect.addListener(listener);
      timer = setTimeout(() => reject(failure('verificationCancelled')), 15000);
    });
    await Promise.all([received, chrome.tabs.update(tab.id, { url })]);
  } catch (error) {
    await chrome.tabs.remove(tab.id).catch(() => {});
    throw error;
  } finally {
    clearTimeout(timer);
    chrome.runtime.onConnect.removeListener(listener);
  }
}

export async function receiveLoginDraft(name) {
  if (!/^[\da-f-]{36}$/i.test(name)) throw failure('verificationCancelled');
  const port = chrome.runtime.connect({ name });
  let timer;
  try {
    const draft = await new Promise((resolve, reject) => {
      port.onMessage.addListener(resolve);
      port.onDisconnect.addListener(() => reject(failure('verificationCancelled')));
      timer = setTimeout(() => reject(failure('verificationCancelled')), 15000);
    });
    port.postMessage('received');
    const tab = await chrome.tabs.getCurrent();
    await chrome.tabs.update(tab.id, { active: true });
    return draft;
  } finally { clearTimeout(timer); port.disconnect(); }
}

// The Web Vault connector uses the browser client's translation locale. Its
// accepted languages are independent of the catalogs bundled with this popup.
const connectorLanguages = new Set((
  'en ar az be bg bn bs ca cs cy da de el en-GB en-IN es et eu fa fi fil fr gl he hi hr hu id it ja ka km kn ko ' +
  'lt lv ml mr my nb ne nl nn or pl pt-BR pt-PT ro ru si sk sl sr sv ta te th tr uk vi zh-CN zh-TW'
).split(' '));
function connectorLocale(locale) {
  if (connectorLanguages.has(locale)) return locale;
  const language = locale.slice(0, 2);
  return connectorLanguages.has(language) ? language : 'en';
}
