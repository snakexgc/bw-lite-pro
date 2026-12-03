import { b64, clearKey, unlock } from './bw.js';
import { errorText, t } from './i18n/messages.js';
import { makeVaultFile, readVaultFile } from './vault-transfer.js';
import { destinationFolders, importVault, reviewImport } from './transfer/import.js';

const maxFileSize = 32 * 1024 * 1024;

function download(text, format) {
  const csv = format === 'csv', extension = csv ? 'csv' : 'json';
  const suffix = ['account', 'password'].includes(format) ? '_encrypted' : '';
  const date = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const url = URL.createObjectURL(new Blob([text], { type: csv ? 'text/csv;charset=utf-8' : 'application/json' }));
  const anchor = Object.assign(document.createElement('a'), { href: url, download: `bitwarden_export_${date}${suffix}.${extension}` });
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function vaultTransferForm(action, { h, available, accountContext }) {
  const importing = action === 'import';
  const field = (id, label, element) => {
    element.id = `transfer-${id}`;
    return h('div', { className: 'transfer-input' }, h('label', { htmlFor: element.id }, label), element);
  };
  const hint = message => h('p', { className: 'settings-description' }, t(message));
  const password = autocomplete => h('input', { type: 'password', autocomplete, required: true });
  const label = t(importing ? 'transferImport' : 'transferExport');
  const option = (value, message) => h('option', { value }, t(message));
  const accountLabel = a => [a.email, available.some(other => other !== a && other.email.toLowerCase() === a.email.toLowerCase())
    ? a.server : a.label !== a.email && a.label].filter(Boolean).join(' · ');
  const account = h('select', { required: true },
    available.length > 1 && h('option', { value: '', disabled: true, selected: true }, t('transferSelectAccount')),
    available.map(a => h('option', { value: a.id }, accountLabel(a))));
  const format = h('select', {}, !importing && option('password', 'transferPasswordJson'),
    !importing && option('account', 'transferAccountJson'), option('json', importing ? 'transferBitwardenJson' : 'transferPlainJson'),
    option('csv', 'transferBitwardenCsv'));
  const actionText = t(importing ? 'transferReview' : 'transferExport');
  const submit = h('button', { className: 'primary', type: 'submit' }, actionText);
  const err = h('div', { className: 'err', role: 'alert' });
  const message = h('p', { className: 'transfer-result', role: 'status' });
  const form = h('form', { className: 'vault-transfer-form' });
  const inputs = h('fieldset', { className: 'transfer-fields' }, field('account', t(importing ? 'transferDestination' : 'transferSource'), account),
    field('format', t('transferFormat'), format));
  const actions = h('div', { className: 'inline transfer-actions' }, submit);
  const contextFor = () => accountContext(account.value, () => form.isConnected);
  function resetFeedback() {
    err.textContent = message.textContent = '';
  }
  async function busy(text, work, disabledAfter = () => false) {
    if (submit.disabled) return;
    resetFeedback();
    inputs.disabled = submit.disabled = true;
    const prior = submit.textContent;
    submit.textContent = text;
    try { await work(); }
    catch (error) {
      err.textContent = errorText(error);
      if (error.validationMessages) err.append(h('ul', {}, error.validationMessages.map(text => h('li', {}, text))));
    }
    finally {
      if (submit.textContent === text) submit.textContent = prior;
      inputs.disabled = disabledAfter();
      submit.disabled = false;
    }
  }

  if (importing) {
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
            const draft = await readVaultFile(selected ? await selected.text() : text, format.value, { password: filePassword.value, userKey: context.key });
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
        try {
          await context.sync();
          message.textContent = t('transferImported', result.items, result.folders);
        } catch {
          message.textContent = t('transferImportedSyncError', result.items, result.folders);
        }
      }, () => !!prepared || confirmed || attempted).finally(() => {
        reset.disabled = false;
        if (confirmed) reset.focus();
        if (!prepared && !confirmed && !attempted && !passField.hidden) filePassword.focus();
      });
    });
  } else {
    const filePassword = password('new-password'), confirmation = password('new-password');
    const masterPassword = password('current-password');
    const protectedFields = h('div', { className: 'transfer-fields' }, field('password', t('transferFilePassword'), filePassword),
      field('confirmation', t('transferConfirmPassword'), confirmation));
    const formatHint = h('p', { className: 'settings-description', id: 'transfer-format-hint' });
    const formatNotes = { password: 'transferPasswordHint', account: 'transferAccountHint', json: 'transferPlainHint', csv: 'transferCsvHint' };
    format.setAttribute('aria-describedby', formatHint.id);
    function updateFormat() {
      const protectedFile = format.value === 'password';
      filePassword.value = confirmation.value = '';
      protectedFields.hidden = filePassword.disabled = confirmation.disabled = !protectedFile;
      formatHint.textContent = t(formatNotes[format.value]);
      resetFeedback();
    }
    format.addEventListener('change', updateFormat);
    account.addEventListener('change', () => { masterPassword.value = ''; resetFeedback(); });
    updateFormat();
    inputs.append(formatHint, protectedFields, field('master-password', t('masterPassword'), masterPassword), hint('transferExportScope'));
    form.append(inputs, actions, err, message);
    form.addEventListener('submit', event => {
      event.preventDefault();
      void busy(t('transferExporting'), async () => {
        if (format.value === 'password' && filePassword.value !== confirmation.value) throw new Error(t('transferPasswordMismatch'));
        const context = contextFor();
        const { account, key } = context;
        const entered = masterPassword.value, exportPassword = filePassword.value;
        masterPassword.value = '';
        const verified = await unlock(entered, account.email, account.kdf, account.protectedKey);
        try {
          if (b64(verified) !== b64(key)) throw new Error(t('wrongMasterPassword'));
        } finally { clearKey(verified); }
        if (!await context.authorize()) throw new Error(t('transferUnlockFirst'));
        const text = await makeVaultFile(await context.snapshot(true), key, format.value, exportPassword);
        if (!await context.authorize()) return;
        download(text, format.value);
        filePassword.value = confirmation.value = '';
        message.textContent = t('transferExported');
      });
    });
  }
  return form;
}
