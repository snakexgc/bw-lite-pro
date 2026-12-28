import { errorText, t } from '../i18n/messages.js';
import { parseTotpInput } from '../platform/totp-import.js';
import { displayTotp } from '../platform/totp.js';
import { totpTarget } from '../vault/cache.js';
import { acct, keyIsCurrent } from './accounts.js';
import { totpPageUrl } from './active-tab.js';
import { totpLoginPicker } from './totp-login-picker.js';
import { codesView } from './codes.js';
import { h } from './dom.js';
import { showView } from './navigation.js';
import { local, popup } from './state.js';
import { saveEditedLogin } from './vault-actions.js';
import { editView, repromptView } from './vault-editor.js';
import { activeVault } from './vault-sync.js';

// The setup key stays in memory until Save, including in the full login editor.
export function addTotpView(draft = {}, back) {
  const pageUrl = totpPageUrl(draft);
  const key = h('input', { id: 'totp-key', type: 'password', required: true, maxLength: 8192,
    autocomplete: 'off', spellcheck: false, placeholder: t('codesKeyHint'), value: draft.totp || '' });
  const file = h('input', { id: 'totp-image', type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true });
  const choose = h('button', { type: 'button', className: 'link', onclick: () => file.click() }, t('codesChooseQr'));
  const preview = h('div', { className: 'totp-preview', hidden: true });
  const source = h('small', { className: 'totp-source', dir: 'auto' });
  const error = h('p', { className: 'err', id: 'totp-error', role: 'alert' }, draft.error && t(draft.error));
  const cancel = h('button', { type: 'button', id: 'totp-cancel', onclick: () => {
    key.value = '';
    codesView(back);
  } }, t('cancel'));
  const save = h('button', { type: 'submit', className: 'primary' }, t('codesBind'));
  const picker = totpLoginPicker(pageUrl, item => {
    if (key.value) error.textContent = '';
    save.hidden = !item;
  }, createLogin);
  const controls = h('fieldset', { className: 'totp-fields' },
    h('div', { className: 'totp-key-header' }, h('label', { htmlFor: key.id }, t('codesKey')), choose), file, key, preview,
    source, picker.element);
  const form = h('form', { id: 'totp-add-form', autocomplete: 'off' }, controls, error,
    h('div', { className: 'inline' }, cancel, save));

  let tick, revision = 0, readingImage = false;
  let name, username;
  function suggest({ name: service = '', username: account = '' } = {}) {
    name = service;
    if (username !== account) picker.recommend(account);
    username = account;
    source.textContent = [service, account].filter(Boolean).join(' · ');
    source.hidden = !source.textContent;
  }
  function refreshPreview(keyChanged = false) {
    const version = ++revision;
    clearTimeout(tick);
    preview.hidden = true;
    preview.replaceChildren();
    let input;
    try { if (key.value) input = parseTotpInput(key.value); }
    catch { /* Show validation errors on submit. */ }
    if (keyChanged) suggest(input);
    if (!input) return;
    const update = async () => {
      if (!form.isConnected || version !== revision) return;
      if (document.hidden) {
        preview.hidden = true;
        preview.replaceChildren();
      } else {
        const now = Date.now();
        const result = await displayTotp(input.totp, now, false).catch(() => null);
        if (!result || !form.isConnected || version !== revision) return;
        const remaining = result.expires - Math.floor(now / 1000);
        preview.replaceChildren(h('span', {}, t('codesCurrent')), h('b', { dir: 'ltr' }, result.code),
          h('span', {}, remaining + 's'));
        preview.hidden = false;
      }
      tick = setTimeout(update, 1000 - Date.now() % 1000);
    };
    void update();
  }
  key.oninput = () => { error.textContent = ''; refreshPreview(true); };
  const readImage = async image => {
    if (!image || readingImage || controls.disabled) return;
    readingImage = save.disabled = choose.disabled = true;
    error.textContent = '';
    key.value = '';
    refreshPreview(true);
    const version = revision;
    try {
      const { readTotpImage } = await import('../platform/qr-image.js');
      const scan = await readTotpImage(image);
      if (!form.isConnected || version !== revision) return;
      if (!scan) throw new Error();
      key.value = scan.totp;
      suggest(scan);
      refreshPreview();
    } catch {
      if (version === revision) error.textContent = t('codesQrFailed');
    } finally { readingImage = save.disabled = choose.disabled = false; }
  };
  file.onchange = () => { void readImage(file.files[0]); file.value = ''; };
  form.onpaste = e => {
    const image = e.clipboardData?.files[0];
    if (image) { e.preventDefault(); void readImage(image); }
  };

  function mount() {
    showView(h('h1', {}, t('codesAdd')), form);
    picker.resume();
    refreshPreview();
  }
  function saved() {
    key.value = '';
    codesView(undefined, undefined, t('codesAdded'));
  }
  function readKey() {
    error.textContent = '';
    try { return parseTotpInput(key.value).totp; }
    catch { error.textContent = t('invalidTotpSecret'); key.focus(); }
  }
  async function createLogin() {
    if (readingImage || controls.disabled) return;
    const totp = key.value.trim() ? readKey() : '';
    if (totp == null) return;
    controls.disabled = cancel.disabled = true;
    try {
      // Mirror captured logins. Keep the path, but never copy URL credentials,
      // query parameters or fragments into a vault item.
      const page = pageUrl && new URL(pageUrl);
      await editView(null, activeVault()?.id, undefined, {
        name: name || page?.hostname || '', username, totp,
        site: page ? page.origin + page.pathname : '',
        onCancel: mount, onSaved: saved,
      });
    } catch (e) { error.textContent = errorText(e); }
    finally { controls.disabled = cancel.disabled = false; }
  }
  form.onsubmit = event => {
    event.preventDefault();
    if (save.disabled || readingImage) return;
    const totp = readKey();
    if (!totp) return;
    const item = picker.item;
    if (!item) {
      error.textContent = t('codesPickLogin');
      return;
    }
    const account = acct(item.a), accountKey = popup.keys[item.a];
    const commit = async () => {
      controls.disabled = cancel.disabled = save.disabled = true;
      let retry = true;
      try {
        const target = await totpTarget(local, item);
        if (!account || !await keyIsCurrent(account.id, accountKey) || !form.isConnected) throw new Error(t('vaultClosedDuringSave'));
        const value = { addTotp: true, totp };
        if (!await saveEditedLogin(account, target, value, accountKey)) throw new Error(t('vaultClosedDuringSave'));
        if (form.isConnected) saved();
      } catch (e) {
        retry = !e.unconfirmed && !e.savedLogin;
        error.textContent = errorText(e);
      } finally {
        controls.disabled = save.disabled = !retry;
        cancel.disabled = false;
      }
    };
    if (item.reprompt) {
      repromptView(item, () => { mount(); return commit(); }, undefined, { screen: 'codes' }, mount);
    } else void commit();
  };
  mount();
  suggest(draft);
  if (!key.value) key.focus();
}
