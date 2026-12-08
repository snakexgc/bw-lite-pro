import { local, mode, popup, session } from './state.js';
import { acct, keyIsCurrent, unlocked } from './accounts.js';
import { vaultTag } from './vault-rows.js';
import { vaultView } from './vault-list.js';
import { field, h, run, title } from './dom.js';
import { removePendingSave } from '../vault/pending-saves.js';
import { withStateLock } from '../auth/account-state.js';
import { errorText, t } from '../i18n/messages.js';
import { openPendingSave } from './pending-saves.js';
import { showRememberedView } from './navigation.js';
import { normalizeLoginReviewDraft } from '../vault/login-review-draft.js';
import { loginReviewFields } from './login-review-fields.js';
import { loadItem } from './vault-actions.js';
import { readLoginOptions } from '../vault/login-options.js';
import * as bw from '../platform/bitwarden.js';
import { vaultItemIsCurrent } from '../vault/cache.js';
import { passwordPrompt } from './vault-editor.js';

async function saveView(proof) {
  const offer = popup.saveOffer;
  if (!offer || mode) return;
  const { key, kind, origin } = offer;
  const route = { screen: 'pending-login', offerId: key };
  const slot = `save:${key}`, lock = `bwlite:save:${key}`;
  const available = unlocked().filter(a => offer.accountIds.includes(a.id));
  if (!available.length) return vaultView();
  const entry = kind === 'update' && popup.vault.find(i => i.a === offer.a && i.id === offer.id);
  const err = h('p', { className: 'err', role: 'alert' });
  const finish = () => removePendingSave(session, key);
  const discard = h('button', { type: 'button', onclick: () =>
    run(discard, err, () => withStateLock(finish, lock)) }, t('discardLogin'));
  let lastWrite = Promise.resolve(true);
  const back = h('button', { type: 'button', title: t('rvBack'), onclick: async () => {
    if (await lastWrite && popup.saveOffer === offer) return vaultView();
  } }, t('genBack'));
  const heading = title(t(kind === 'update' ? 'updateLogin' : 'saveLogin'));
  const sendCommit = async request => {
    offer.submitting = true;
    try {
      const reply = await chrome.runtime.sendMessage({ bwliteCommitPending: request }).catch(() => null);
      if (reply?.ok) return;
      const accepted = (await session.get(slot))[slot]?.commit;
      if (accepted && popup.saveOffer === offer && !offer.commit) {
        await openPendingSave(offer.key);
        return;
      }
      const error = reply?.error;
      throw new Error(error?.messageId ? t(error.messageId, ...(error.messageArgs || [])) : error?.message || t('pendingCommitFailed'));
    } finally { offer.submitting = false; }
  };
  if (offer.commit) {
    const { accountId, raw } = offer.commit;
    const a = acct(accountId);
    const retry = raw && a && h('button', { type: 'button', className: 'primary', onclick: () =>
      run(retry, err, () => sendCommit({ id: key, draft: offer.draft, server: a.server, protectedKey: a.protectedKey })) }, t('finishPendingSave'));
    return showRememberedView(route, heading, h('p', {}, offer.draft?.name || offer.name),
      h('p', { role: 'status' }, t(raw ? 'pendingCacheRetry' : 'pendingSaveUnconfirmed')),
      h('div', { className: 'inline' }, retry, discard, back), err);
  }
  if (kind === 'update' && (!entry || offer.readOnly || entry.viewPassword === false || !offer.uriStamp ||
    entry.rev !== offer.rev || entry.uriStamp !== offer.uriStamp)) {
    return showRememberedView(route, heading, h('p', {}, t(offer.readOnly ? 'readOnlyLogin' : 'loginChanged')),
      h('div', { className: 'inline' }, discard, back), err);
  }
  const values = normalizeLoginReviewDraft(offer.draft || {}, entry, offer.url);
  const name = h('input', { id: 'save-name', required: true, value: values.name ?? (entry?.name || offer.name) });
  const user = h('input', { id: 'save-username', value: values.username ?? offer.username, spellcheck: false });
  const pass = h('input', { id: 'save-password', type: 'password', value: values.password ?? offer.password, spellcheck: false });
  const protectedDetails = entry?.reprompt && typeof proof !== 'string';
  const url = protectedDetails && h('input', { id: 'save-url', type: 'url', value: values.url ?? offer.url, spellcheck: false });
  const show = h('button', { type: 'button', ariaControls: pass.id, onclick: () => {
    pass.type = pass.type === 'password' ? 'text' : 'password';
    show.textContent = t(pass.type === 'password' ? 'show' : 'hidePassword');
  } }, t('show'));
  const target = !entry && available.length > 1 && h('select', { id: 'save-account' }, available.map(a => h('option', { value: a.id }, a.label)));
  if (target) target.value = available.find(a => a.id === values.accountId)?.id || available[0].id;
  const selectedAccount = () => entry ? entry.a : target ? target.value : available[0].id;
  let extra, accountSelection = 0;
  const snapshot = () => {
    const extended = extra ? extra.read() : { ...values };
    if (protectedDetails && extended.uris && url.value !== values.url) {
      extended.uris = [{ ...extended.uris[0], uri: url.value, match: extended.uris[0]?.match ?? null }, ...extended.uris.slice(1)];
    }
    const first = extended.uris?.[0]?.uri;
    return { ...extended, name: name.value, username: user.value, password: pass.value,
      url: protectedDetails ? url.value : /^https?:\/\//i.test(first || '') ? first : offer.url, accountId: selectedAccount() };
  };
  function remember() {
    if (popup.saveOffer !== offer || offer.submitting) return lastWrite;
    const draft = snapshot();
    offer.draft = draft;
    // Dispatch before yielding: a toolbar popup may disappear at the next click.
    lastWrite = chrome.runtime.sendMessage({ bwlitePendingDraft: { id: key, draft } }).then(reply => {
      if (!reply?.ok) throw new Error();
      return true;
    }).catch(() => {
      if (popup.saveOffer === offer) err.textContent = t('pendingDraftFailed');
      return false;
    });
    return lastWrite;
  }
  if (!protectedDetails) {
    const id = selectedAccount(), liveKey = popup.keys[id];
    try {
      const [item, options] = await Promise.all([entry ? loadItem(entry, 'review') : null, readLoginOptions(local, id, liveKey)]);
      if (item) {
        item.canShare = item.raw?.permissions?.share !== false;
        if (item.key !== liveKey) bw.clearKey(item.key);
        delete item.key;
        delete item.raw;
        delete item.password;
      }
      if (popup.saveOffer !== offer || popup.keys[id] !== liveKey) return;
      extra = loginReviewFields({ h, field, t, item, values, options, capturedUrl: offer.url, remember });
    } catch (error) {
      if (popup.saveOffer === offer) showRememberedView(route, heading, h('p', { className: 'err' }, errorText(error)), back, discard);
      return;
    }
  }
  const save = h('button', { type: 'submit', className: 'primary' }, t(kind === 'update' ? 'update' : 'save'));
  if (target) target.addEventListener('input', async () => {
    const selection = ++accountSelection, id = selectedAccount(), liveKey = popup.keys[id];
    save.disabled = true;
    extra.setOptions({ folders: [], organizations: [], collections: [], allowPersonal: true });
    // Persist the account change before loading its folder and organization names.
    // Closing the popup during that lookup must not put it back in the old vault.
    remember();
    try {
      const options = await readLoginOptions(local, id, liveKey);
      if (popup.saveOffer !== offer || selection !== accountSelection || popup.keys[id] !== liveKey) return;
      extra.setOptions(options);
      save.disabled = false;
      remember();
    } catch (error) { if (popup.saveOffer === offer && selection === accountSelection) err.textContent = errorText(error); }
  });
  const hostname = new URL(origin).hostname;
  const never = !entry && h('button', { type: 'button', className: 'link', title: t('neverSaveHint', hostname),
    onclick: () => run(never, err, () => withStateLock(async () => {
      if (popup.saveOffer !== offer || !(await session.get(slot))[slot]) return;
      await withStateLock(async () => {
        const { neverSave = [] } = await local.get('neverSave');
        await local.set({ neverSave: [...new Set([...(Array.isArray(neverSave) ? neverSave : []), hostname])] });
      });
      await finish();
    }, lock)) }, t('neverSaveSite'));
  const form = h('form', { id: 'pending-login', autocomplete: 'off', oninput: e => {
    if (!target || e?.target !== target) return remember();
  }, onsubmit: e => {
    e.preventDefault();
    if (save.disabled) return;
    return run(save, err, async () => {
      const draft = snapshot();
      if (!draft.name.trim()) throw new Error(t('nameRequired'));
      if (protectedDetails) {
        let address;
        try { address = new URL(draft.url); } catch {}
        if (!address || !/^https?:$/.test(address.protocol) || address.username || address.password) throw new Error(t('invalidLoginUrls'));
      }
      const a = acct(draft.accountId);
      if (!a || !popup.keys[a.id]) throw new Error(t('vaultClosedDuringSave'));
      const commit = async verificationKey => {
        const before = popup.viewVersion;
        if ((entry && !await vaultItemIsCurrent(local, entry)) || popup.saveOffer !== offer || !popup.keys[a.id] || before !== popup.viewVersion) throw new Error(t('loginChanged'));
        const request = { id: key, draft, server: a.server, protectedKey: a.protectedKey, verificationKey };
        const controls = [name, user, pass, url, show, target, discard, back, never, advanced].filter(Boolean);
        for (const control of controls) control.disabled = true;
        try {
          await sendCommit(request);
        } finally {
          for (const control of controls) control.disabled = false;
        }
      };
      if (protectedDetails) {
        offer.draft = draft;
        return passwordPrompt(t('masterPasswordFor', entry.name || t('thisLogin')), async (password, current) => {
          let master, wrapping;
          try {
            master = await bw.makeMasterKey(password, a.email, a.kdf);
            wrapping = await bw.stretch(master);
            if (current() && await keyIsCurrent(a.id, popup.keys[a.id]) && current()) await commit(bw.b64(wrapping));
          } finally {
            bw.clearKey(master);
            bw.clearKey(wrapping);
          }
        }, () => saveView(), route);
      }
      await commit(typeof proof === 'string' ? proof : undefined);
    });
  } },
  target && field(t('vault'), target),
  field(t('nameLabel'), name), field(t('username'), user),
  h('div', { className: 'review-password' }, h('label', { htmlFor: pass.id }, t('password')), h('div', { className: 'inline' }, pass, show)),
  protectedDetails ? field(t('loginWebsite'), url) : extra.websites);
  const advanced = h('fieldset', { className: 'review-advanced' });
  if (protectedDetails) {
    const unlock = h('button', { type: 'button', onclick: () => {
      const a = acct(entry.a), liveKey = popup.keys[a.id];
      offer.draft = snapshot();
      passwordPrompt(t('masterPasswordFor', entry.name), async (password, current) => {
        let master, wrapping, unlocked;
        try {
          master = await bw.makeMasterKey(password, a.email, a.kdf);
          wrapping = await bw.stretch(master);
          try { unlocked = await bw.decrypt(a.protectedKey, wrapping); } catch { throw new Error(t('wrongMasterPassword')); }
          if (bw.b64(unlocked) !== bw.b64(liveKey)) throw new Error(t('wrongMasterPassword'));
          if (current() && await keyIsCurrent(a.id, liveKey) && current() && popup.saveOffer === offer) await saveView(bw.b64(wrapping));
        } finally { bw.clearKey(master); bw.clearKey(wrapping); bw.clearKey(unlocked); }
      }, () => saveView(), route);
    } }, t('rvUnlockDetails'));
    advanced.append(unlock);
  } else advanced.append(...extra.sections);
  form.append(advanced, err, h('div', { className: 'inline review-actions' }, save, discard, back));
  showRememberedView(route, heading,
    ...(entry ? [h('div', { className: 'row' }, h('div', { className: 'info' },
      h('b', {}, entry.name), entry.uris.map(uri => h('small', {}, uri))), vaultTag(entry.a))] : []),
    form, ...(!entry ? [h('footer', { className: 'review-footer' }, never)] : []));
  name.focus();
}

export { saveView };
