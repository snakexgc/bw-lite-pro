import { errorText, t } from '../i18n/messages.js';
import { readVaultFile } from './file-reader.js';
import { serverFeature } from '../platform/server-features.js';
import { destinationFolders, importVault, reviewImport } from './import.js';

const maxFileSize = 32 * 1024 * 1024;

export function buildImportForm({ h, field, hint, password, option, form, inputs, actions, account, format, submit,
  err, message, label, actionText, contextFor, resetFeedback, busy }) {
  let prepared, attempted = false, confirmed = false;
  const rootOption = () => option('', 'transferNoTargetFolder');
  const folder = h('select', {}, rootOption());
  const target = field('folder', t('transferTargetFolder'), folder);
  let folderLoad = 0, folderChoices, folderVersions = new Map();
  async function loadFolders(restoreId) {
    const load = ++folderLoad;
    folderVersions = new Map();
    folder.disabled = true;
    folder.replaceChildren(rootOption());
    if (!account.value) return;
    try {
      const context = contextFor();
      const snapshot = await context.snapshot(false);
      const choices = await destinationFolders(snapshot, context.key);
      if (load !== folderLoad || !await context.authorize() || load !== folderLoad) return;
      folder.replaceChildren(rootOption(), ...choices.map(item => h('option', { value: item.id }, item.name)));
      folderVersions = new Map((snapshot.folders ?? []).map(item => [item.id, item.name]));
      if (restoreId && choices.some(item => item.id === restoreId)) folder.value = restoreId;
      folder.disabled = !choices.length;
    } catch (error) { if (load === folderLoad && form.isConnected) err.textContent = errorText(error); }
  }
  const file = h('input', { type: 'file' });
  const pasted = h('textarea', { rows: 4, autocomplete: 'off', autocapitalize: 'off' });
  pasted.spellcheck = false;
  const paste = h('details', { className: 'transfer-paste' }, h('summary', {}, t('transferPaste')),
    field('contents', t('transferFileContents'), pasted));
  const filePassword = password('off');
  const passField = field('password', t('transferFilePassword'), filePassword);
  const review = h('p', { className: 'transfer-review', tabIndex: -1, hidden: true });
  const reset = h('button', { type: 'button', hidden: true, onclick: () => {
    prepared = undefined;
    if (confirmed || attempted) file.value = pasted.value = '';
    confirmed = attempted = false;
    review.hidden = reset.hidden = true;
    submit.hidden = inputs.disabled = false;
    reset.textContent = t('transferChangeFile');
    submit.textContent = actionText;
    resetFeedback();
    folderChoices = loadFolders(folder.value);
    (paste.open ? pasted : file).focus();
  } }, t('transferChangeFile'));
  const revealPassword = value => {
    passField.hidden = !value;
    filePassword.disabled = !value;
    if (!value) filePassword.value = '';
  };
  const resetFile = () => {
    file.accept = format.value === 'csv' ? '.csv,text/csv' : '.json,application/json';
    revealPassword(false);
    resetFeedback();
  };
  format.addEventListener('change', () => { file.value = pasted.value = ''; resetFile(); });
  file.addEventListener('change', () => {
    if (file.files.length) { pasted.value = ''; paste.open = false; }
    resetFile();
  });
  pasted.addEventListener('input', () => {
    if (pasted.value) file.value = '';
    revealPassword(false);
    resetFeedback();
  });
  account.addEventListener('change', () => { resetFeedback(); folderChoices = loadFolders(); });
  resetFile();
  inputs.append(target, field('file', t('transferImportFile'), file), paste, passField, hint('transferDuplicates'));
  actions.append(reset);
  form.append(inputs, review, actions, err, message);
  folderChoices = Promise.resolve().then(loadFolders);
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (submit.disabled || attempted || confirmed) return;
    const picking = !prepared;
    reset.disabled = true;
    void busy(t(picking ? 'transferReviewing' : 'transferImporting'), async () => {
      if (picking) {
        await folderChoices;
        const selected = file.files[0];
        const text = selected ? '' : pasted.value;
        if (!selected && !text.trim()) throw new Error(t('transferChooseSource'));
        if (selected ? selected.size > maxFileSize : text.length > maxFileSize || new Blob([text]).size > maxFileSize)
          throw new Error(t('transferFileTooLarge'));
        const context = contextFor();
        try {
          let sshFlag;
          const draft = await readVaultFile(selected ? await selected.text() : text, format.value, {
            password: filePassword.value, userKey: context.key,
            ecdsaEnabled: () => sshFlag ??= serverFeature(context.session, context.key, 'ssh-ecdsa', context.authorize),
          });
          const snapshot = await context.snapshot(false);
          const reviewed = reviewImport(snapshot, draft);
          if (!await context.authorize()) return;
          const targetId = folder.value, targetVersion = folderVersions.get(targetId);
          if (targetId && !snapshot.folders?.some(row => row.id === targetId && row.name === targetVersion)) {
            folderChoices = loadFolders();
            throw new Error(t('transferFolderChanged'));
          }
          prepared = { context, draft, reviewed, targetId, targetVersion };
        } catch (error) {
          if (['transferPasswordRequired', 'transferWrongFilePassword'].includes(error.messageId)) {
            revealPassword(true);
            if (error.messageId === 'transferPasswordRequired') return;
          }
          throw error;
        } finally { filePassword.value = ''; }
        revealPassword(false);
        review.textContent = t('transferReviewText', selected?.name ?? t('transferPastedContents'), prepared.draft.items.length, prepared.draft.folders.length);
        if (prepared.reviewed.skipped) review.textContent += ' ' + t('transferSkippedItems', prepared.reviewed.skipped);
        if (prepared.draft.skippedSsh) review.textContent += ' ' + t('transferSkippedSsh', prepared.draft.skippedSsh);
        review.hidden = reset.hidden = false;
        submit.textContent = label;
        review.focus();
        return;
      }
      const { context, draft, targetId, targetVersion, reviewed } = prepared;
      let result;
      try {
        const snapshot = await context.snapshot(false);
        const checkPolicy = state => {
          const current = reviewImport(state, draft);
          if (current.items.length !== reviewed.items.length || current.items.some((item, i) => item !== reviewed.items[i]))
            throw new Error(t('transferPolicyChanged'));
        };
        checkPolicy(snapshot);
        const hasTarget = state => state.folders?.some(row => row.id === targetId && row.name === targetVersion);
        if (targetId && !hasTarget(snapshot)) throw new Error(t('transferFolderChanged'));
        const authorize = async () => {
          if (!await context.authorize()) return false;
          const live = await context.snapshot(false);
          checkPolicy(live);
          if (targetId && !hasTarget(live)) throw new Error(t('transferFolderChanged'));
          return context.authorize();
        };
        result = await importVault(context.session, snapshot, context.key, draft, authorize, targetId);
      } catch (error) {
        if (error.messageId === 'transferImportUnconfirmed') {
          attempted = true;
          prepared = undefined;
          pasted.value = '';
          submit.hidden = true;
        }
        throw error;
      }
      confirmed = true;
      prepared = undefined;
      pasted.value = '';
      review.hidden = submit.hidden = true;
      reset.textContent = t('transferImportAnother');
      message.textContent = t('transferImported', result.items, result.folders);
      void context.sync().catch(() => {
        if (confirmed && !prepared) message.textContent = t('transferImportedSyncError', result.items, result.folders);
      });
    }, () => !!prepared || confirmed || attempted).finally(() => {
      reset.disabled = false;
      if (confirmed) reset.focus();
      if (!prepared && !confirmed && !attempted && !passField.hidden) filePassword.focus();
    });
  });
}
