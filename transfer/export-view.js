import { b64, clearKey, unlock } from '../platform/bitwarden.js';
import { t } from '../i18n/messages.js';
import { makeVaultFile } from './export.js';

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

export function buildExportForm({ h, field, hint, password, form, inputs, actions, account, format,
  err, message, contextFor, resetFeedback, busy }) {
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
