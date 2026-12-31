import { app, local, modeKey, popup, session } from './state.js';
import { h, run, title } from './dom.js';
import { acct, keyIsCurrent, locked, markUsed, unlocked } from './accounts.js';
import { createPasskeyLogin, itemIsCurrent, loadItem, saveItem } from './vault-actions.js';
import { repromptView } from './vault-editor.js';
import { t } from '../i18n/messages.js';
import * as bw from '../platform/bitwarden.js';
import { requestsPrf } from '../platform/passkey.js';
import { showView } from './navigation.js';
import { unlockView } from './account-views.js';
import { withStateLock } from '../auth/account-state.js';
import { syncAccount } from './vault-sync.js';

const CANCEL = { error: { name: 'NotAllowedError', message: 'Cancelled' } };

const TIMEOUT = { error: { name: 'NotAllowedError', message: 'Timed out' } };

// Sends the page its answer, once, and closes the window.
async function answer(res) {
  if (!popup.passkeyRequest) return;
  const { id, tabId, documentId, frameId = 0, contextId } = popup.passkeyRequest;
  popup.passkeyRequest = null;
  clearTimeout(popup.passkeyTimeout);
  // Cancel and timeout go out before any await: on pagehide (window closed) the document is gone after the first one.
  if (!res.error) {
    const handoff = await session.get(`pk:${modeKey}`).catch(() => ({}));
    if (handoff[`pk:${modeKey}`]?.id !== id) return window.close();
    // the page's own passkey UI needs its window focused
    if (res.fallback) {
      const t = await chrome.tabs.get(tabId).catch(() => null);
      if (t) await chrome.windows.update(t.windowId, { focused: true }).catch(() => {});
    }
  }
  chrome.tabs.sendMessage(tabId, { bwliteRes: id, contextId, ...res }, documentId ? { documentId } : { frameId }).catch(() => {});
  session.remove(`pk:${modeKey}`);
  window.close();
}

// The picker can be skipped, and unlocking or a verification error changes the content height.
async function watchPasskeyWindow() {
  try {
    const w = await chrome.windows.getCurrent();
    if (w.type !== 'popup' || !popup.passkeyRequest) return;
    const observer = new ResizeObserver(() => {
      if (!popup.passkeyRequest || !app.childElementCount) return;
      const height = Math.min(620, Math.ceil(outerHeight - innerHeight + app.getBoundingClientRect().height));
      if (height !== outerHeight) void chrome.windows.update(w.id, { height }).catch(() => {});
    });
    observer.observe(app);
    addEventListener('pagehide', () => observer.disconnect(), { once: true });
  } catch {}
}

// Choosing a credential confirms presence. Only a fresh master-password check verifies its user.
function passkeyView() {
  const request = popup.passkeyRequest;
  const { kind, rpId, origin, options: o } = request;
  const err = h('p', { className: 'err' });
  const multi = unlocked().length > 1;
  const pkRow = (text, sub, btn) => h('div', { className: 'row' },
    h('div', { className: 'info' }, h('b', { title: text }, text), sub && h('small', {}, sub)), btn);
  const action = (text, primary, fn) => {
    const b = h('button', { type: 'button', className: primary ? 'primary' : '', onclick: () => run(b, err, fn) }, text);
    return b;
  };
  const authorized = async (id, key) => {
    if (!key || request !== popup.passkeyRequest || Date.now() >= request.expires) return false;
    const handoff = `pk:${modeKey}`;
    if (!await keyIsCurrent(id, key)) return false;
    const target = request.documentId ? { documentId: request.documentId } : { frameId: request.frameId || 0 };
    const [current, settings, active] = await Promise.all([session.get(handoff), local.get(['enablePasskeys', 'neverSave']),
      chrome.tabs.sendMessage(request.tabId, { bwlitePasskeyActive: request.id, contextId: request.contextId }, target).catch(() => false)]);
    return active === true && settings.enablePasskeys !== false &&
      (kind !== 'create' || !settings.neverSave?.includes(new URL(origin).hostname)) &&
      request === popup.passkeyRequest && Date.now() < request.expires && popup.keys[id] === key && current[handoff]?.id === request.id;
  };
  let working = false;
  const confirm = (a, item, use) => {
    if (!a || working) return;
    working = true;
    const key = popup.keys[a.id];
    const proceed = async verified => {
      try {
        if (!await authorized(a.id, key) || (item && !await itemIsCurrent(item, key))) return answer(CANCEL);
        await use(verified, key);
      } finally { working = false; }
    };
    const preference = kind === 'get' ? o.userVerification : o.authenticatorSelection?.userVerification;
    if (item?.reprompt || preference !== 'discouraged')
      return repromptView({ a: a.id }, () => proceed(true), t('verifyPasskeyVault', a.label || a.email, rpId));
    return proceed(false);
  };
  const ids = (list) => new Set((Array.isArray(list) ? list : [])
    .filter((c) => c && typeof c.id === 'string' && (c.type ?? 'public-key') === 'public-key').map((c) => c.id));
  const mine = popup.vault.flatMap((i) => (i.passkeys || []).filter((p) => typeof p.rpId === 'string' && p.rpId.toLowerCase() === rpId).map((p) => {
    try { return { i, p, id: bw.b64u(bw.credIdBytes(p.credentialId)) }; } catch { return null; }
  }).filter(Boolean));
  const others = h('div', { className: 'passkey-alternatives' },
    h('button', { type: 'button', onclick: () => answer({ fallback: true }) }, t('deviceOrKey')),
    h('button', { type: 'button', onclick: () => answer(CANCEL) }, t('cancel')));
  const show = (heading, text, rows, extra = '') =>
    showView(title(heading), h('p', { className: 'muted passkey-message' }, text,
      locked().length && h('button', { className: 'link', onclick: unlockView }, t('lockedCount', locked().length))),
    h('div', { className: 'passkey-list' }, rows, extra, others), err);

  if (kind === 'get') {
    const choice = request.selection;
    const matches = mine.filter(m => (!choice || (choice.account === m.i.a && choice.cipher === m.i.id && choice.credential === m.p.credentialId)) &&
      bw.passkeyMatches(m.p, rpId, o));
    const use = ({ i, p }) => confirm(acct(i.a), i, (verified, key) => withStateLock(async () => {
      const selected = await loadItem(i, 'passkey');
      const index = selected.passkeys?.findIndex(c => c.credentialId === p.credentialId && c.rpId?.toLowerCase() === rpId);
      const credential = selected.passkeys?.[index];
      if (!credential || !await itemIsCurrent(i, key) || !await authorized(i.a, key)) return answer(CANCEL);
      if ((choice || !o.allowCredentials?.length) && credential.discoverable !== 'true') return answer(CANCEL);
      const counter = Number(credential.counter || 0);
      if (!Number.isSafeInteger(counter) || counter < 0 || counter >= 0xffffffff) throw new Error(t('passkeyCounterInvalid'));
      if (counter) {
        if (!request.checkedAccounts?.has(i.a)) await syncAccount(acct(i.a), { force: false });
        if (!await itemIsCurrent(i, key) || !await authorized(i.a, key)) throw new Error(t('loginChanged'));
        credential.counter = String(counter + 1);
        // The authenticator persists a positive counter before signing.
        const item = await loadItem(i, 'edit');
        if (!await saveItem(acct(i.a), item, { ...item, passkeyCounter: { index, value: counter + 1 } },
          () => authorized(i.a, key))) return answer(CANCEL);
        if (!await authorized(i.a, key)) return answer(CANCEL);
      }
      const result = await bw.passkeyGet(credential, o, origin, verified, request);
      if (!counter && !await itemIsCurrent(i, key)) return answer(CANCEL);
      await markUsed(i);
      if (!await authorized(i.a, key)) return answer(CANCEL);
      await answer({ result });
    }, 'bwlite:manual:' + i.a));
    if (choice?.userPresent && !request.frameId && request.contextId) {
      if (matches.length !== 1) return answer(CANCEL);
      if (request.usingSelection) return;
      request.usingSelection = true;
      return Promise.resolve(use(matches[0])).catch(() => answer(CANCEL));
    }
    const rows = matches.map(m => pkRow(m.p.userName || m.i.username || t('noUsername'),
      `${m.i.name}${multi ? ` · ${acct(m.i.a)?.label}` : ''}`, action(t('use'), true, () => use(m))));
    const message = rows.length ? 'passkeysFor' : request.syncFailed ? 'passkeySyncFailed' : 'noPasskeys';
    const notice = matches.some(m => requestsPrf(o, m.id)) ? [h('br'), t('passkeyPrfNotice')] : [];
    return show(t('signInWithPasskey'), [t(message, rpId), ...notice], rows);
  }

  const exclude = ids(o.excludeCredentials);
  // no auto-answer: the user may still want to add a security key next to it
  if (mine.some((m) => exclude.has(m.id))) return show(t('savePasskey'), t('passkeyExists'), []);
  const save = (a, summary) => confirm(a, summary, async (verified, key) => {
    if (!summary) {
      // A failed or lost POST/PUT can still have committed. Do not repeat
      // creation from the same ceremony. The saved login stays in the vault.
      if (request.createDispatched) throw new Error(t('loginSaveUnconfirmed'));
      summary = await createPasskeyLogin(a, { name: o.rp.name || rpId, username: o.user.name || '',
        password: '', totp: '', notes: '', uris: [request.loginUrl || origin] }, async dispatch => {
        if (!await authorized(a.id, key)) return false;
        if (dispatch) {
          if (request.createDispatched) return false;
          request.createDispatched = true;
        }
        return true;
      });
      if (!summary || !await authorized(a.id, key)) return answer(CANCEL);
    }
    const item = await loadItem(summary, 'edit');
    const { passkey, result } = await bw.passkeyCreate(o, origin, rpId, verified);
    const canSave = async () => await authorized(a.id, key) && await itemIsCurrent(summary, key);
    if (!await canSave()) return answer(CANCEL);
    const v = { ...item, username: item.username || o.user.name, passkey };
    if (!await saveItem(a, item, v, canSave) || !await authorized(a.id, key)) return answer(CANCEL);
    await answer({ result });
  });
  const rows = popup.vault.filter(i => bw.matchesForSave(i, popup.pageUrl, popup.equiv.get(i.a)) && i.viewPassword !== false).map((i) =>
    pkRow(i.username || t('noUsername'), `${i.name}${multi ? ` · ${acct(i.a)?.label}` : ''}`,
      action(t(i.passkeys?.length ? 'replacePasskey' : 'saveHere'), false, () => {
        if (!i.passkeys?.length) return save(acct(i.a), i);
        show(t('replacePasskey'), t('confirmReplacePasskey', i.name),
          [action(t('replacePasskey'), true, () => save(acct(i.a), i))]);
      })));
  const target = multi && h('select', { ariaLabel: t('vault') }, unlocked().map((a) => h('option', { value: a.id }, a.label)));
  const create = h('div', { className: 'row' }, target,
    action(t('saveAsNew'), true, () => save(target ? acct(target.value) : unlocked()[0])));
  show(t('savePasskey'), t(rows.length ? 'choosePasskeyLogin' : 'askSavePasskey', o.user.name || t('thisAccount'), rpId), rows, create);
}

export { CANCEL, TIMEOUT, answer, passkeyView, watchPasskeyWindow };
