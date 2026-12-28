import * as bw from '../platform/bitwarden.js';
import { fillTab, findFillSites, loginsBySite } from '../autofill/inject.js';
import { http, https, local, session } from './platform.js';
import { autoFillSettings, forSite, markUsed, readSelected, sameAutoFillPolicy, stateVersion, vault } from './vault.js';
import { vaultItemIsCurrent } from '../vault/cache.js';
import { getFieldRule } from './field-menus.js';

function hasSavedOrigin(item, url) {
  const origin = new URL(url).origin;
  return item.uris.some((uri, n) => {
    try {
      const saved = new URL(/^[a-z][\w+.-]*:\/\//i.test(uri) ? uri : `https://${uri}`);
      return saved.origin === origin && bw.matchesForSave({ uris: [uri], m: [item.m?.[n]] }, url);
    } catch { return false; }
  });
}

// Chromium keeps the document's original URL on MessageSender after pushState,
// replaceState and fragment changes. Match the live URL only after binding it
// to the same document, including on Firefox versions without documentId.
async function fillLocation(sender, href = sender.url, token) {
  if (!http(href) || (sender.documentLifecycle && sender.documentLifecycle !== 'active') ||
      new URL(href).origin !== new URL(sender.url).origin ||
      (sender.frameId === 0 && sender.tab.url && sender.tab.url !== href)) return null;
  if (href === sender.url) return href;
  if (!sender.documentId && !token) return null;
  const target = sender.documentId ? { tabId: sender.tab.id, documentIds: [sender.documentId] }
    : { tabId: sender.tab.id, frameIds: [sender.frameId] };
  const [document] = await chrome.scripting.executeScript({ target, args: [sender.documentId ? null : token],
    func: token => (!token || globalThis.bwliteFillDocument === token) ? location.href : null,
  }).catch(() => []);
  return document?.frameId === sender.frameId && (!sender.documentId || document.documentId === sender.documentId) &&
    document.result === href ? href : null;
}

// Unattended fill is limited to the top HTTPS document and the selected saved URI scope.
async function autoLogin(sender, request) {
  if (sender.frameId !== 0 || !https(sender.url) || !request.href
    || !['login', 'username'].includes(request.kind)) return null;
  const href = await fillLocation(sender, request.href, request.documentToken);
  if (!href) return null;
  const v = await vault(), version = v.version;
  if (!v.autoFill || await getFieldRule(href, true)) return null;
  const page = new URL(href);
  const candidates = v.items.filter(item => bw.matchesAutoFill(item, page, v.autoFillMatch));
  if (candidates.length !== 1 || candidates[0].reprompt) return null;
  const item = candidates[0];
  const tab = await chrome.tabs.get(sender.tab.id).catch(() => null);
  const key = `${item.a}:key`, slot = `pending:${sender.tab.id}`;
  const passwordStep = request.kind === 'login' && request.passwordOnly === true;
  const stored = await session.get(passwordStep ? [key, slot] : key);
  if (!stored[key] || version !== stateVersion || tab?.url !== href || tab.pendingUrl) return null;
  const step = stored[slot];
  if (passwordStep && step && !step.key && step.frameId === sender.frameId && step.origin === page.origin
    && typeof step.username === 'string' && step.username && step.at <= Date.now() && Date.now() - step.at < 60e3
    && (step.registration || step.username !== item.username)) return null;
  if (request.kind === 'username') {
    if (!await vaultItemIsCurrent(local, item)) return null;
    const [open, preferences] = await Promise.all([session.get(key), local.get(autoFillSettings)]);
    if (open[key] !== stored[key] || !sameAutoFillPolicy(preferences, v) || version !== stateVersion) return null;
    return { username: item.username, password: '' };
  }
  const selected = await readSelected(item, 'password', v, true);
  if (!selected) return null;
  const currentTab = await chrome.tabs.get(sender.tab.id).catch(() => null);
  if (currentTab?.url !== href || currentTab.pendingUrl || !await selected.current()) return null;
  return { username: item.username, password: selected.data.password };
}

// An OTP menu receives only short-lived codes from matching entries. Never send the seed to a frame.
async function selectedOtp(item, vault, length) {
  const selected = await readSelected(item, 'totp', vault);
  if (!selected) return null;
  const now = Date.now();
  const otp = await bw.totp(selected.data.totp, now).catch(() => null);
  if (!otp || (length !== true && otp.code.length !== length)) return null;
  return { code: otp.code, period: otp.period, expires: Math.floor(now / 1000) + otp.remaining, current: selected.current };
}

async function menu(sender, username, otp) {
  if (!http(sender.url)) return [];
  const v = await vault();
  const page = new URL(sender.url);
  const multi = v.accounts.length > 1;
  const typed = typeof username === 'string' && username.length <= 512 ? username.trim() : '';
  const query = typed.toLowerCase();
  const usernameStrength = saved => {
    if (!query || !saved) return 0;
    const normalized = saved.toLowerCase();
    return saved === typed ? 3 : normalized === query ? 2 : normalized.startsWith(query) ? 1 : 0;
  };
  const matches = forSite(v, sender.url).filter(i => !i.reprompt && (!otp || i.hasTotp))
    .map(item => ({ item, user: usernameStrength(item.username), match: bw.bestMatchingUri(item, page, v.equiv.get(item.a), v.autoFillMatch) }))
    .sort((a, b) => b.user - a.user || (b.match?.strength ?? 0) - (a.match?.strength ?? 0));
  const display = ({ item: i, match }) => ({
      k: `${i.a}:${i.id}`, username: i.username, uri: match?.uri, name: multi ? `${i.name} · ${v.accounts.find(a => a.id === i.a)?.label}` : i.name,
  });
  if (!otp) return matches.slice(0, 8).map(display);
  const rows = [];
  for (let i = 0; i < matches.length && rows.length < 8; i += 8) {
    const previews = await Promise.all(matches.slice(i, i + 8).map(async match => {
      const value = await selectedOtp(match.item, v, otp).catch(() => null);
      if (!value || !await value.current()) return null;
      const preview = match.item.viewPassword !== false && bw.allowsFillTransport(match.item, sender.url, v.equiv.get(match.item.a));
      return { ...display(match), code: preview ? value.code : null, period: value.period, expires: value.expires };
    }));
    if (v.version !== stateVersion) return [];
    rows.push(...previews.filter(Boolean));
  }
  return rows.slice(0, 8);
}

async function fillFromMenu(k, sender, otp, marked) {
  const v = await vault();
  const version = v.version;
  const item = v.items.find((i) => `${i.a}:${i.id}` === k);
  if (!item || item.reprompt || version !== stateVersion || !http(sender.url)
    || !bw.matches(item, sender.url, v.equiv.get(item.a), v.autoFillMatch)) return null;
  if (otp) {
    if (!item.hasTotp) return null;
    const value = await selectedOtp(item, v, otp);
    if (!value || !await markUsed(item, version) || !await value.current()) return null;
    return { code: value.code };
  }
  if (marked) {
    const selected = marked.password ? await readSelected(item, 'password', v) : null;
    if ((marked.password && !selected) || !await markUsed(item, version)) return null;
    if (selected ? !await selected.current() : !await vaultItemIsCurrent(local, item)) return null;
    if (version !== stateVersion) return null;
    return { username: marked.username ? item.username : '', password: selected?.data.password || '' };
  }
  const selected = await readSelected(item, 'fill', v);
  if (!selected) return null;
  const { username, password, totp, fields } = selected.data;
  const code = totp ? (await bw.totp(totp).catch(() => null))?.code || null : null;
  if (!await markUsed(item, version) || !await selected.current()) return null;
  return { username, password, code, fields };
}

async function handleAutofillCommand(command, tab) {
  if (command !== 'autofill' || !http(tab?.url) || tab.pendingUrl) return;
  const v = await vault();
  const version = v.version;
  const sites = await findFillSites(tab);
  const found = loginsBySite(v.items.filter(i => !i.reprompt), sites, i => v.equiv.get(i.a), v.rank, v.used, v.autoFillMatch);
  const first = found.entries().next().value;
  if (!first) return chrome.action.openPopup().catch(() => {}); // locked or nothing saved: show why
  const [item, site] = first;
  const origin = new URL(site.href).origin;
  if (!bw.allowsFillTransport(item, site.href, v.equiv.get(item.a)) ||
    (!site.focused && origin !== new URL(tab.url).origin && [...found.values()].some(s => new URL(s.href).origin !== origin))) {
    return chrome.action.openPopup().catch(() => {}); // require an explicit choice for a downgrade or multiple providers
  }
  const selected = await readSelected(item, 'fill', v).catch(() => null);
  if (!selected) return;
  const code = selected.data.totp ? (await bw.totp(selected.data.totp).catch(() => null))?.code || null : null;
  if (await fillTab(tab, selected.data, v.equiv.get(item.a), code, selected.current, site, v.autoFillMatch)
    && version === stateVersion) await markUsed(item, version);
}

export { autoLogin, handleAutofillCommand, fillFromMenu, fillLocation, hasSavedOrigin, menu };
