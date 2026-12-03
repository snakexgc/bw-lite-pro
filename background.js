import { topLevelPasskeyPolicy } from './passkey-policy.js';
import { registerVaultSync } from './background/sync.js';
import { http, https, local, requestId, session, toolbarSender } from './background/platform.js';
import { clearOldSession, invalidateVault, markUsed, readSelected, replaceUsed, stateVersion, vault } from './background/vault.js';
import { setBrowserAutofillOverride } from './browser-autofill.js';
import { acknowledgeSaveReminder, badge, reconcileSaveReminder, refreshSaveReminder } from './background/toolbar.js';
import { clearPasskeys, passkey, passkeysEnabled } from './background/passkeys.js';
import { restorePendingSaves, revokePendingSaves, updatePendingDraft } from './pending-saves.js';
import { fillTab, findFillSites, loginsBySite } from './autofill.js';
import * as bw from './bw.js';
import { inTab, submitted } from './background/login-capture.js';
import { validPasskeyOptions } from './background/passkey-options.js';
import { generatorHistory } from './background/generator-history.js';
import { commitPendingSave, saveManualLogin } from './save-commit.js';
import { autoLogin, fillFromMenu, fillLocation, menu } from './background/autofill.js';

const documentPasskeyPolicy = chrome.runtime.getManifest?.().permissions.includes('webRequest')
  ? topLevelPasskeyPolicy(chrome) : () => null;

registerVaultSync();

// Only extension pages and the worker need access to the account and vault stores.
for (const store of [local, session]) {
  store.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' })?.catch(() => {});
}

// A vault read retries any transient storage failure.
void clearOldSession().catch(() => {});

chrome.runtime.onInstalled?.addListener(() => { void clearOldSession().catch(() => {}); });

chrome.permissions?.onAdded.addListener(({ permissions }) => {
  if (permissions?.includes('privacy')) void setBrowserAutofillOverride(true, true).catch(() => {});
});

let redraw;

chrome.windows?.onFocusChanged?.addListener(reconcileSaveReminder);

chrome.tabs.onActivated?.addListener(reconcileSaveReminder);

chrome.storage.onChanged.addListener((changes, area) => {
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
});

chrome.action.setBadgeBackgroundColor({ color: '#555' });

void restorePendingSaves(session, local).then(refreshSaveReminder).catch(() => {});

chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'autofill' || !http(tab?.url)) return;
  const v = await vault();
  const version = v.version;
  const sites = await findFillSites(tab);
  const found = loginsBySite(v.items.filter(i => !i.reprompt), sites, i => v.equiv.get(i.a), v.rank, v.used);
  const first = found.entries().next().value;
  if (!first) return chrome.action.openPopup().catch(() => {}); // locked or nothing saved: show why
  const [item, site] = first;
  const origin = new URL(site.href).origin;
  if (!site.focused && origin !== new URL(tab.url).origin && [...found.values()].some(s => new URL(s.href).origin !== origin)) {
    return chrome.action.openPopup().catch(() => {}); // let the user choose between different providers
  }
  const selected = await readSelected(item, 'fill', v).catch(() => null);
  if (!selected) return;
  const code = selected.data.totp ? (await bw.totp(selected.data.totp).catch(() => null))?.code || null : null;
  if (await fillTab(tab.id, selected.data, v.equiv.get(item.a), code, selected.current, site) && version === stateVersion) await markUsed(item, version);
});

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.url || info.status === 'complete') badge(tabId, tab.url);
  if (https(info.url)) chrome.tabs.sendMessage(tabId, { bwliteRecheck: true }, { frameId: 0 }).catch(() => {});
});

chrome.tabs.onRemoved.addListener(tabId => inTab(tabId, () => Promise.all([
  session.remove(`pending:${tabId}`), clearPasskeys(r => r.tabId === tabId),
])));

// A toolbar popup goes away as soon as it loses focus. Its messages enter the
// shared account lock here so an accepted write can finish after the popup closes.


chrome.runtime.onMessage.addListener((m, sender, reply) => {
  const senderOrigin = (() => {
    if (!sender?.tab || !Number.isInteger(sender.tab.id) || typeof sender.origin !== 'string' || typeof sender.url !== 'string') return false;
    try { return new URL(sender.url).origin === sender.origin; } catch { return false; }
  })();
  const webSender = Number.isInteger(sender?.tab?.id) && http(sender.url) && (sender.origin === undefined || senderOrigin);
  const job = m?.bwlitePolicyForNavigation && senderOrigin
    ? Promise.resolve(documentPasskeyPolicy(sender, m.bwlitePolicyForNavigation))
    : m?.bwlitePasskeysEnabled === true && senderOrigin ? vault().then(v => !!passkeysEnabled(v, sender.origin))
    : requestId(m?.bwliteAbort) && senderOrigin
    ? inTab(sender.tab.id, () => clearPasskeys(r => r.id === m.bwliteAbort && r.tabId === sender.tab.id &&
        r.origin === sender.origin && r.documentId === sender.documentId && (r.frameId || 0) === (sender.frameId || 0)))
    : m?.bwliteDiscover === true && senderOrigin && validPasskeyOptions('get', m.options)
    ? passkey({ ...m, kind: 'get' }, sender).catch(() => [])
    : m?.bwliteReq
    ? requestId(m.bwliteReq) && (m.kind === 'create' || m.kind === 'get') && validPasskeyOptions(m.kind, m.options)
      && senderOrigin
      ? inTab(sender.tab.id, () => passkey(m, sender)).catch(() => ({ bwliteRes: m.bwliteReq, fallback: true }))
      : Promise.resolve({ bwliteRes: m.bwliteReq, fallback: true })
    : m?.bwliteGeneratorHistory ? generatorHistory(m.bwliteGeneratorHistory, sender)
    : typeof m?.bwliteBrowserAutofill === 'boolean' && toolbarSender(sender)
      ? setBrowserAutofillOverride(m.bwliteBrowserAutofill).then(issue => ({ issue }))
    : m?.bwliteReviewOpened === true ? acknowledgeSaveReminder(sender)
    : m?.bwliteSaveLogin && toolbarSender(sender) ? saveManualLogin(local, session, m.bwliteSaveLogin)
    : m?.bwliteCommitPending && toolbarSender(sender) ? commitPendingSave(local, session, m.bwliteCommitPending)
    : m?.bwlitePendingDraft && toolbarSender(sender) ? updatePendingDraft(session, m.bwlitePendingDraft.id, m.bwlitePendingDraft.draft).then(ok => ({ ok }))
    : m?.bwliteAuto && webSender ? inTab(sender.tab.id, () => autoLogin(sender, m.bwliteAuto))
    : m?.bwliteMenu === true && webSender ? fillLocation(sender, m.href, m.documentToken).then(href => href ? menu({ ...sender, url: href }, m.username, m.otp) : [])
    : typeof m?.bwliteFillKey === 'string' && m.bwliteFillKey.length < 200 && webSender ? fillLocation(sender, m.href, m.documentToken).then(href => href ? fillFromMenu(m.bwliteFillKey, { ...sender, url: href }, m.otp) : null)
    : m?.bwliteSubmit && webSender ? inTab(sender.tab.id, () => submitted(sender, m.bwliteSubmit, m.href)).then(() => null)
    : m?.bwliteUsed && typeof m.bwliteUsed.a === 'string' && m.bwliteUsed.a.length < 65
      && typeof m.bwliteUsed.id === 'string' && m.bwliteUsed.id.length < 200 ? markUsed(m.bwliteUsed)
    : null;
  if (!job) return;
  job.then(reply, () => reply(null));
  return true;
});
