import { errorText, t } from '../i18n/messages.js';
import { typeLabel } from '../vault/catalog-view.js';
import { allowedItemType } from '../vault/item-types.js';
import { acct, keyIsCurrent, unlocked } from './accounts.js';
import { field, h, run, status, title } from './dom.js';
import { editorActions, editorBody } from './editor-layout.js';
import { showEditorView } from './navigation.js';
import { app, local, popup } from './state.js';
import { editView } from './vault-editor.js';
import { vaultView } from './vault-list.js';
import { activeVault } from './vault-sync.js';
import { currentViewId, editorAccount } from './view-session.js';

export async function chooseNewItem(category) {
  const accounts = unlocked(), before = popup.viewVersion;
  const preferred = category?.accountId ?? activeVault()?.id;
  const stored = await local.get(accounts.map(a => a.id + ':transfer'));
  if (before !== popup.viewVersion || document.getElementById('vault-new-dialog')) return;
  const dialog = h('dialog', { id: 'vault-new-dialog', ariaLabel: t('vaultNewItem'),
    onclose: () => dialog.remove(), onclick: e => { if (e.target === dialog) dialog.close(); } });

  const choose = async (type, accountId) => {
    dialog.close();
    if (type === 'folder') return folderEditor(accountId);
    // Only preselect a placement belonging to this account and writable by it.
    const draft = accountId === category?.accountId && category.placement
      ? { draft: { review: category.placement } } : undefined;
    if (type === 1) return editView(null, accountId, draft);
    const { editTypedItem } = await import('./typed-editor.js');
    if (before === popup.viewVersion) return editTypedItem(null, null, type, accountId, draft);
  };
  const choices = [1, 3, 4, 2, 'folder'].map(type => {
    const available = accounts.filter(a => {
      const metadata = stored[a.id + ':transfer'];
      return type === 'folder' || (metadata ? allowedItemType(metadata, type) : type === 1);
    });
    const account = available.find(a => a.id === preferred) ?? (!category?.accountId && available[0]);
    if (!account) return null;
    const option = h('button', { type: 'button', className: 'vault-category',
      onclick: () => choose(type, account.id).catch(e => status(errorText(e))) },
    type === 'folder' ? t('rvFolder') : typeLabel(type));
    option.dataset.newType = String(type);
    return option;
  });
  dialog.append(h('div', { className: 'vault-new-options' },
    h('h2', { className: 'section-heading' }, t('vaultItemType')),
    h('div', { className: 'vault-category-list' }, choices),
    h('button', { type: 'button', onclick: () => dialog.close() }, t('cancel'))));
  app.append(dialog);
  dialog.showModal();
}

export function folderEditor(accountId, resume) {
  const accounts = unlocked();
  if (!accounts.some(a => a.id === accountId)) throw new Error(t('vaultClosedDuringSave'));
  const target = accounts.length > 1 && h('select', { id: 'save-account' }, accounts.map(a =>
    h('option', { value: a.id, selected: a.id === accountId }, a.label)));
  const owner = () => acct(target ? target.value : accountId);
  const name = h('input', { id: 'folder-name', required: true, spellcheck: false, value: resume?.draft?.name ?? '' });
  const error = h('p', { className: 'err', role: 'alert' });
  const save = h('button', { type: 'submit', className: 'primary' }, t('save'));
  const cancel = h('button', { type: 'button', onclick: vaultView }, t('cancel'));
  const fields = h('fieldset', { className: 'review-advanced' }, target && field(t('vault'), target),
    field(t('nameLabel'), name), h('small', { className: 'muted' }, t('vaultFolderHint')));
  const form = h('form', { className: 'vault-editor', id: 'add-folder', autocomplete: 'off' },
    editorBody(title(t('vaultNewFolder')), [fields]), editorActions(error, save, cancel));
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (save.disabled) return;
    if (!name.value.trim()) {
      error.textContent = t('folderNameRequired');
      name.focus();
      return;
    }
    let uncertain = false;
    run(save, error, async () => {
      const account = owner(), key = account && popup.keys[account.id];
      fields.disabled = cancel.disabled = true;
      try {
        if (!key || !await keyIsCurrent(account.id, key) || !form.isConnected) throw new Error(t('vaultClosedDuringSave'));
        const reply = await chrome.runtime.sendMessage({ bwliteCreateFolder: {
          accountId: account.id, server: account.server, protectedKey: account.protectedKey,
          name: name.value.trim(), viewId: currentViewId(),
        } }).catch(() => null);
        if (!reply?.ok) {
          uncertain = !reply || reply.savedFolder || reply.error?.messageId === 'folderSaveUnconfirmed';
          throw new Error(reply?.error ? errorText(reply.error) : t('folderSaveUnconfirmed'));
        }
        if (form.isConnected) await vaultView({ createdFolder: 'folder:' + account.id + ':' + reply.folderId });
      } finally { fields.disabled = cancel.disabled = false; }
    }).finally(() => { if (uncertain) save.disabled = true; });
  });
  showEditorView(form, () => ({ screen: 'folder', account: editorAccount(owner()), draft: { name: name.value } }), resume);
  name.focus();
}
