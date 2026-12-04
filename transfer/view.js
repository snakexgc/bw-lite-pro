import { errorText, t } from '../i18n/messages.js';
import { buildImportForm } from './import-view.js';
import { buildExportForm } from './export-view.js';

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

  const build = importing ? buildImportForm : buildExportForm;
  build({ h, field, hint, password, option, form, inputs, actions, account, format, submit,
    err, message, label, actionText, contextFor, resetFeedback, busy });
  return form;
}
