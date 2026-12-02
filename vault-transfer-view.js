import { api, b64, clearKey, unlock } from './bw.js';
import { errorText, t } from './i18n/messages.js';
import { importVault, makeVaultFile, readVaultFile } from './vault-transfer.js';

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

async function freshVault(context) {
  return api(context.session, '/sync', 'GET', undefined, context.authorize);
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
  const err = h('p', { className: 'err', role: 'alert' });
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
    catch (error) { err.textContent = errorText(error); }
    finally {
      if (submit.textContent === text) submit.textContent = prior;
      inputs.disabled = disabledAfter();
      submit.disabled = false;
    }
  }

  if (importing) {
    let prepared, attempted = false, confirmed = false;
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
    account.addEventListener('change', resetFeedback);
    resetFile();
    inputs.append(field('file', t('transferImportFile'), file), paste, passField, hint('transferDuplicates'));
    actions.append(reset);
    form.append(inputs, review, actions, err, message);
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (submit.disabled || attempted || confirmed) return;
      const picking = !prepared;
      reset.disabled = true;
      void busy(t(picking ? 'transferReviewing' : 'transferImporting'), async () => {
        if (picking) {
          const selected = file.files[0];
          const text = selected ? '' : pasted.value;
          if (!selected && !text.trim()) throw new Error(t('transferChooseSource'));
          if (selected ? selected.size > maxFileSize : text.length > maxFileSize || new Blob([text]).size > maxFileSize)
            throw new Error(t('transferFileTooLarge'));
          const context = contextFor();
          try {
            const draft = await readVaultFile(selected ? await selected.text() : text, format.value, { password: filePassword.value, userKey: context.key });
            if (!await context.authorize()) return;
            prepared = { context, draft };
          } catch (error) {
            if (['transferPasswordRequired', 'transferWrongFilePassword'].includes(error.messageId)) {
              revealPassword(true);
              if (error.messageId === 'transferPasswordRequired') return;
            }
            throw error;
          } finally { filePassword.value = ''; }
          revealPassword(false);
          review.textContent = t('transferReviewText', selected?.name ?? t('transferPastedContents'), prepared.draft.items.length, prepared.draft.folders.length);
          review.hidden = reset.hidden = false;
          submit.textContent = label;
          review.focus();
          return;
        }
        const { context, draft } = prepared;
        try {
          await importVault(context.session, await freshVault(context), context.key, draft, context.authorize);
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
          message.textContent = t('transferImported', draft.items.length, draft.folders.length);
        } catch {
          message.textContent = t('transferImportedSyncError', draft.items.length, draft.folders.length);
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
        const text = await makeVaultFile(await freshVault(context), key, format.value, exportPassword);
        if (!await context.authorize()) return;
        download(text, format.value);
        filePassword.value = confirmation.value = '';
        message.textContent = t('transferExported');
      });
    });
  }
  return form;
}
