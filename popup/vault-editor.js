import { brand, field, h, run, status, title } from './dom.js';
import { errorText, t } from '../i18n/messages.js';
import { deleteItem, itemIsCurrent, loadItem, saveEditedLogin, saveItem } from './vault-actions.js';
import { local, mode, popup } from './state.js';
import { showEditorView, showRememberedView, showView } from './navigation.js';
import { parseTotpInput } from '../platform/totp-import.js';
import { editorAccount } from './view-session.js';
import { acct, keyIsCurrent, unlocked } from './accounts.js';
import * as bw from '../platform/bitwarden.js';
import { sha256 } from '../platform/crypto.js';
import { vaultTag } from './vault-rows.js';
import { vaultView } from './vault-list.js';
import { CANCEL, answer } from './passkeys.js';
import { readLoginOptions } from '../vault/login-options.js';
import { allowedItemType, types } from '../vault/item-types.js';
import { loginReviewFields } from './login-review-fields.js';
import { generatorHistory, generatorPolicies } from './generator.js';
import { canDeleteLogin } from '../vault/login-details.js';
import { loginHistoryView } from './login-history.js';
import { itemShareButton, prepareItemShares } from './item-share.js';
import { editorActions, editorBody, editorSection } from './editor-layout.js';

async function openEdit(i, confirmed, resume) {
  if (!i.reprompt || confirmed) return editView(await loadItem(i, 'review'), i.a, resume);
  const route = resume || { screen: 'editor', type: 1, itemId: i.id, account: editorAccount(acct(i.a)), rev: i.rev, uriStamp: i.uriStamp };
  return repromptView(i, () => openEdit(i, true, resume), undefined, route);
}

function passwordPrompt(label, verify, cancel, route) {
  const pw = h('input', { type: 'password', required: true });
  const btn = h('button', { className: 'primary' }, t('continueButton'));
  const err = h('p', { className: 'err', role: 'alert' });
  const form = h('form', {
    className: 'password-prompt',
    onsubmit: (e) => {
      e.preventDefault();
      if (btn.disabled) return;
      return run(btn, err, async () => {
        const before = popup.viewVersion;
        const password = pw.value;
        pw.value = '';
        await verify(password, () => popup.viewVersion === before);
      });
    },
  }, field(label, pw), h('div', { className: 'inline' }, btn, h('button', {
    type: 'button', onclick: cancel,
  }, t('cancel'))), err);
  showRememberedView(route, title(mode === 'pk' ? t('verifyPasskey') : brand()), form);
  pw.focus();
}

// Vault operations and passkey ceremonies verify the selected account locally.
function repromptView(i, next, label = t('masterPasswordFor', i.name || t('thisLogin')), route, cancel = vaultView) {
  const a = acct(i.a);
  passwordPrompt(label, async (password, current) => {
    const k = a && popup.keys[a.id] && await bw.unlock(password, a.email, a.kdf, a.protectedKey);
    try {
      if (!k || !await keyIsCurrent(a.id, popup.keys[a.id]) || bw.b64(k) !== bw.b64(popup.keys[a.id])) throw new Error(t('wrongMasterPassword'));
    } finally { if (k) bw.clearKey(k); }
    if (!current()) return;
    if (mode !== 'pk' && !route) vaultView();
    await next();
  }, mode === 'pk' ? () => answer(CANCEL) : cancel, route);
}

async function editView(item, accountId, resume, totpSetup) {
  const target = !item && unlocked().length > 1 && h('select', { id: 'save-account' }, unlocked().map(a => h('option', { value: a.id }, a.label)));
  if (target && accountId) target.value = accountId;
  const owner = () => acct(item?.a || (target ? target.value : unlocked()[0]?.id));
  const account = owner(), initialKey = account && popup.keys[account.id], before = popup.viewVersion;
  if (item?.key && item.key !== initialKey) bw.clearKey(item.key);
  if (item) delete item.key;
  if (!initialKey) throw new Error(t('vaultClosedDuringSave'));
  const metadataSlot = account.id + ':transfer';
  const [options, stored, shares] = await Promise.all([readLoginOptions(local, account.id, initialKey),
    item ? {} : local.get(metadataSlot), item && prepareItemShares([item])]);
  const metadata = stored[metadataSlot];
  const stamp = item && bw.b64(await sha256(JSON.stringify(item.raw)));
  if (resume?.stamp !== undefined && resume.stamp !== stamp) throw new Error(t('loginChanged'));
  if (item && !await itemIsCurrent(item, initialKey)) throw new Error(t('loginChanged'));
  if (!await keyIsCurrent(account.id, initialKey) || before !== popup.viewVersion) return;
  const blocked = !item && metadata && !allowedItemType(metadata, 1);
  if (blocked && !totpSetup) {
    const alternate = types.findIndex((_, type) => type > 1 && allowedItemType(metadata, type));
    if (alternate < 0) throw new Error(t('vaultTypeUnavailable'));
    return (await import('./typed-editor.js')).editTypedItem(null, null, alternate, account.id);
  }
  const initial = { name: item ? item.name : resume?.host ?? (popup.host || ''), username: item?.username || '', password: item?.password || '' };
  const draft = totpSetup ? { name: totpSetup.name, username: totpSetup.username, review: { totp: totpSetup.totp } } : resume?.draft || {};
  const name = h('input', { id: 'save-name', value: draft.name ?? initial.name, required: true });
  const user = h('input', { id: 'save-username', value: draft.username ?? initial.username, spellcheck: false });
  const hidden = item?.viewPassword === false;
  const pass = h('input', { id: 'save-password', type: 'password', disabled: hidden, value: draft.password ?? initial.password, placeholder: hidden ? t('orgHidden') : null });
  const readOnly = item?.raw.edit === false;
  const site = totpSetup?.site ?? resume?.site ?? (popup.host ? new URL(popup.tab.url).origin : '');
  const remember = () => form.dispatchEvent(new Event('draftchange'));
  const extra = loginReviewFields({ h, field, t, item, values: draft.review || {}, capturedUrl: site, options,
    manual: true, requireTotp: !!totpSetup, remember });
  const { credentials, favorite, personalFiling, placement, sections } = extra.editor;
  let generatedFor = draft.generatedFor, unconfirmed = false;
  let selection = 0;
  if (target) target.addEventListener('change', async () => {
    const order = ++selection, a = owner(), key = a && popup.keys[a.id];
    btn.disabled = true;
    err.textContent = '';
    extra.setOptions({ organizations: [], collections: [], folders: [], allowPersonal: true });
    if (generatedFor && generatedFor !== target.value) {
      pass.value = '';
      pass.type = 'password';
      show.textContent = t('show');
      generatedFor = undefined;
    }
    remember();
    try {
      if (!key) throw new Error(t('vaultClosedDuringSave'));
      const slot = a.id + ':transfer';
      const [options, state] = await Promise.all([readLoginOptions(local, a.id, key), local.get(slot)]);
      if (!target.isConnected || order !== selection || owner() !== a || popup.keys[a.id] !== key) return;
      const metadata = state[slot];
      if (metadata && !allowedItemType(metadata, 1)) {
        if (totpSetup) throw new Error(t('vaultTypeUnavailable'));
        return editView(null, a.id);
      }
      if (!totpSetup) {
        const next = (await import('./typed-editor.js')).itemTypePicker(1, () => owner()?.id, metadata, message => { err.textContent = message; });
        form.querySelector('#save-type')?.closest('label')?.replaceWith(next);
      }
      extra.setOptions(options);
      btn.disabled = unconfirmed;
      remember();
    } catch (error) { if (order === selection) err.textContent = errorText(error); }
  });
  const btn = h('button', { type: 'submit', className: 'primary' }, t('save'));
  const err = h('p', { id: 'edit-login-error', className: 'err', role: 'alert' });
  if (blocked) {
    btn.disabled = true;
    err.textContent = t('vaultTypeUnavailable');
  }
  // second click confirms; the item goes to the server's trash
  const del = h('button', {
    type: 'button', className: 'danger', title: t('deleteHint'),
    onclick: () => (del.textContent === t('confirmAction') ? run(del, err, () => deleteItem(item)) : (del.textContent = t('confirmAction'))),
  }, t('deleteButton'));
  const controls = h('fieldset', { className: 'review-advanced' });
  const cancel = h('button', { type: 'button', onclick: totpSetup?.onCancel ?? vaultView }, t('cancel'));
  const form = h('form', { id: 'edit-login', className: 'vault-editor', autocomplete: 'off',
    onsubmit: (e) => {
      e.preventDefault();
      if (btn.disabled) return;
      return run(btn, err, async () => {
        const a = owner();
        if (!a || (generatedFor && generatedFor !== a.id)) throw new Error(t('vaultClosedDuringSave'));
        const review = extra.read();
        if (readOnly) {
          const filing = { favorite: review.favorite ?? item.favorite,
            folderId: Object.hasOwn(review, 'folderId') ? review.folderId : item.folderId };
          if (!await saveEditedLogin(a, item, { partial: true, review: filing }, initialKey)) throw new Error(t('vaultClosedDuringSave'));
          if (form.isConnected) await vaultView();
          return;
        }
        const value = { name: name.value.trim(), username: user.value, password: pass.value,
          notes: review.notes ?? item?.notes ?? '', totp: review.totp?.trim() ?? item?.totp ?? '', review };
        if (!value.name) throw new Error(t('nameRequired'));
        if (totpSetup) value.totp = review.totp = parseTotpInput(value.totp).totp;
        if (review.uris) review.uris = review.uris.map(row => ({ ...row, uri: row.uri.trim() })).filter(row => row.uri);
        value.uris = review.uris?.map(row => row.uri) ?? item?.uris ?? (site ? [site] : []);
        controls.disabled = cancel.disabled = del.disabled = true;
        try {
          if (!await saveItem(a, item, value)) throw new Error(t('vaultClosedDuringSave'));
          if (form.isConnected) await (totpSetup?.onSaved ?? vaultView)();
        } catch (error) {
          if (error.unconfirmed) unconfirmed = true;
          if (!error.savedLogin) throw error;
          if (form.isConnected) await vaultView();
          status(errorText(error));
        } finally { controls.disabled = cancel.disabled = del.disabled = false; }
      }).finally(() => { if (unconfirmed) btn.disabled = true; });
    },
  });
  const show = h('button', { type: 'button', className: 'reveal', ariaControls: pass.id, onclick: () => {
    pass.type = pass.type === 'password' ? 'text' : 'password';
    show.textContent = t(pass.type === 'password' ? 'show' : 'hidePassword');
  } }, t('show'));
  // Only login items can store an authenticator key.
  const typePicker = totpSetup
    ? field(t('vaultItemType'), h('select', { id: 'save-type', disabled: true }, h('option', { value: '1' }, t('loginItem'))))
    : !item && (await import('./typed-editor.js')).itemTypePicker(1, () => owner()?.id, metadata, message => { err.textContent = message; });
  if (popup.viewVersion !== before) return;
  const itemDetails = editorSection(t('editorItemDetails'), favorite, typePicker, field(t('nameLabel'), name),
    target && field(t('vault'), target), placement);
  const loginDetails = editorSection(t('editorLoginCredentials'), null, field(t('username'), user),
    h('div', { className: 'review-password' }, h('label', { htmlFor: pass.id }, t('password')), h('div', { className: 'inline' }, pass, !hidden && show,
      !hidden && !readOnly && h('button', { type: 'button', onclick: e => run(e.currentTarget, err, async () => {
        const account = owner();
        if (!account) throw new Error(t('vaultClosedDuringSave'));
        const key = popup.keys[account.id];
        const previous = pass.value;
        const { generate, requiredPasswordType } = await import('../generator/generate.js');
        const policies = await generatorPolicies(account);
        if (item && !await itemIsCurrent(item, key)) throw new Error(t('loginChanged'));
        if (!pass.isConnected || owner() !== account || popup.keys[account.id] !== key || pass.value !== previous) return;
        const mode = requiredPasswordType(policies) || 'password';
        const value = generate(mode, popup.settings.generatorPreferences?.[mode], policies);
        const entry = { id: crypto.randomUUID(), value, mode, createdAt: Date.now(), copied: false };
        const source = item && { id: item.id, rev: item.rev };
        if (!item?.reprompt) generatorHistory(account, key).addHistory(entry, source).catch(() => {
          if (pass.isConnected) err.textContent = t('genHistoryWriteError');
        });
        generatedFor = account.id;
        pass.value = value;
        pass.type = 'text';
        show.textContent = t('hidePassword');
        remember();
      }) }, t('generate')))),
    ...credentials);
  controls.append(itemDetails, loginDetails, ...sections.filter(Boolean));
  if (readOnly) {
    for (const el of controls.querySelectorAll('input, textarea, select, button')) {
      if (el.matches('textarea, input:not([type=checkbox])')) el.readOnly = true;
      else if (!el.classList.contains('reveal')) el.disabled = true;
    }
  }
  const history = item ? loginHistoryView(item, async () => (await loadItem(item, 'history')).history) : [];
  const accountTag = item && popup.accounts.length > 1 && h('p', { className: 'muted' }, vaultTag(item.a));
  form.append(editorBody(title(item ? t('editLogin') : t('addLogin'), !totpSetup), [personalFiling, controls, ...history], accountTag),
    editorActions(err, btn, cancel, item && itemShareButton(item, shares?.get(item), true), item && canDeleteLogin(item.raw) && del));
  // A setup key passed in from Codes must never enter the resumable editor cache.
  if (totpSetup) showView(form);
  else showEditorView(form, () => {
    const values = { name: name.value, username: user.value, password: pass.value };
    const draft = Object.fromEntries(Object.entries(values).filter(([key, value]) => value !== initial[key]));
    return { screen: 'editor', type: 1, account: editorAccount(owner()), itemId: item?.id, rev: item?.rev, uriStamp: item?.uriStamp, stamp,
      host: item ? undefined : initial.name, site, scroll: form.querySelector('.main-scroll').scrollTop,
      draft: { ...draft, generatedFor, review: { ...extra.read(), ...extra.readPlacement() } } };
  }, resume);
  popup.editingItem = item;
  name.focus({ preventScroll: true });
}

export { editView, openEdit, passwordPrompt, repromptView };
