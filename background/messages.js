import { topLevelPasskeyPolicy } from '../passkeys/policy.js';
import { setBrowserAutofillOverride } from '../autofill/browser-settings.js';
import { updatePendingDraft } from '../vault/pending-saves.js';
import { commitPendingSave } from '../vault/pending-login-save.js';
import { saveManualLogin } from '../vault/manual-login-save.js';
import { createFolder } from '../vault/folder-save.js';
import { http, local, requestId, session, toolbarSender } from './platform.js';
import { markUsed, vault } from './vault.js';
import { acknowledgeSaveReminder } from './toolbar.js';
import { clearPasskeys, passkey, passkeysEnabled } from './passkeys.js';
import { inTab, submitted } from './login-capture.js';
import { validPasskeyOptions } from './passkey-options.js';
import { generatorHistory } from './generator-history.js';
import { getFieldRule } from './field-menus.js';
import { deliverTotpScan } from './totp-scan.js';
import { autoLogin, fillFromMenu, fillLocation, menu } from './autofill.js';
import { saveWithPopupView, storePopupView } from './popup-view.js';

const documentPasskeyPolicy = chrome.runtime.getManifest?.().permissions.includes('webRequest')
  ? topLevelPasskeyPolicy(chrome) : () => null;

// A toolbar popup goes away as soon as it loses focus. Its messages enter the
// shared account lock here so an accepted write can finish after the popup closes.
export function handleMessage(m, sender, reply) {
  if (m?.bwliteTakeTotpScan) {
    deliverTotpScan(m, sender, reply);
    return false;
  }
  const senderOrigin = (() => {
    if (!sender?.tab || !Number.isInteger(sender.tab.id) || typeof sender.origin !== 'string' || typeof sender.url !== 'string') return false;
    try {
      const page = new URL(sender.url);
      if (page.protocol !== 'about:') return page.origin === sender.origin;
      // Only Chromium-supplied HTTPS origins inherited from the same top-level site can sign in.
      return (page.pathname === 'blank' || page.pathname === 'srcdoc') && sender.frameId > 0 &&
        sender.origin.startsWith('https://') && new URL(sender.tab.url).origin === sender.origin &&
        !m?.crossOrigin && (m?.kind === 'get' || m?.bwliteDiscover || m?.bwliteAbort || m?.bwlitePasskeysEnabled);
    } catch { return false; }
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
    : m?.bwliteSaveLogin && toolbarSender(sender) ? saveWithPopupView(m.bwliteSaveLogin, () => saveManualLogin(local, session, m.bwliteSaveLogin))
    : m?.bwliteCreateFolder && toolbarSender(sender) ? saveWithPopupView(m.bwliteCreateFolder, () => createFolder(local, session, m.bwliteCreateFolder))
    : m && Object.hasOwn(m, 'bwlitePopupView') && toolbarSender(sender) ? storePopupView(m.bwlitePopupView).then(() => ({ ok: true }))
    : m?.bwliteCommitPending && toolbarSender(sender) ? commitPendingSave(local, session, m.bwliteCommitPending)
    : m?.bwlitePendingDraft && toolbarSender(sender) ? updatePendingDraft(session, m.bwlitePendingDraft.id, m.bwlitePendingDraft.draft).then(ok => ({ ok }))
    : m?.bwliteAuto && webSender ? inTab(sender.tab.id, () => autoLogin(sender, m.bwliteAuto))
    : (m?.bwliteFields === true || Array.isArray(m?.bwliteFields)) && webSender && typeof m.href === 'string'
      ? fillLocation(sender, m.href, m.documentToken).then(href => href ? getFieldRule(href, m.bwliteFields) : { username: -1 })
    : m?.bwliteMenu === true && webSender ? fillLocation(sender, m.href, m.documentToken).then(href => href ? menu({ ...sender, url: href }, m.username, m.otp) : [])
    : typeof m?.bwliteFillKey === 'string' && m.bwliteFillKey.length < 200 && webSender ? fillLocation(sender, m.href, m.documentToken).then(href => href ? fillFromMenu(m.bwliteFillKey, { ...sender, url: href }, m.otp, m.marked) : null)
    : m?.bwliteSubmit && webSender ? inTab(sender.tab.id, () => submitted(sender, m.bwliteSubmit, m.href)).then(() => null)
    : m?.bwliteUsed && typeof m.bwliteUsed.a === 'string' && m.bwliteUsed.a.length < 65
      && typeof m.bwliteUsed.id === 'string' && m.bwliteUsed.id.length < 200 ? markUsed(m.bwliteUsed)
    : null;
  if (!job) return;
  job.then(reply, () => reply(null));
  return true;
}
