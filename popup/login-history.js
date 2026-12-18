import { errorText, t } from '../i18n/messages.js';
import { h } from './dom.js';
import { editorSection } from './editor-layout.js';

const date = value => value && Number.isFinite(Date.parse(value))
  ? new Date(value).toLocaleString(document.documentElement.lang || undefined) : '';

const rows = pairs => pairs.flatMap(([label, value]) => [h('dt', {}, label), h('dd', {}, value)]);
const list = pairs => h('dl', { className: 'fill-destination' }, rows(pairs));

function passwordHistory(dates, loadHistory) {
  const label = value => date(value) || t('vaultHistoryDateUnavailable');
  const maskedRows = () => rows(dates.map(value => [label(value), h('span', { ariaHidden: 'true' }, '••••••••')]));
  const history = h('dl', { className: 'fill-destination', id: 'vault-password-history' }, maskedRows());
  const status = h('p', { className: 'err', role: 'alert' });
  let revealed = false;
  const toggle = h('button', { type: 'button', className: 'quiet', ariaControls: history.id, onclick: async () => {
    status.textContent = '';
    if (revealed) {
      history.replaceChildren(...maskedRows());
      toggle.textContent = t('vaultShowOldPasswords');
      revealed = false;
      return;
    }
    toggle.disabled = true;
    try {
      const entries = await loadHistory();
      if (!toggle.isConnected) return;
      history.replaceChildren(...rows(entries.map(entry => [label(entry.lastUsedDate), entry.password])));
      toggle.textContent = t('vaultHideOldPasswords');
      revealed = true;
    } catch (error) {
      if (toggle.isConnected) status.textContent = errorText(error);
    } finally { toggle.disabled = false; }
  } }, t('vaultShowOldPasswords'));
  return editorSection(t('vaultPasswordHistory') + ' (' + dates.length + ')', toggle, history, status);
}

export function loginHistoryView(item, loadHistory) {
  const changes = [
    [t('vaultLastEdited'), date(item.rev)], [t('vaultDateCreated'), date(item.raw.creationDate)],
    [t('vaultPasswordUpdated'), date(item.passwordRevisionDate)],
  ].filter(([, value]) => value);
  const files = item.attachments || [];
  return [
    files.length && h('details', { className: 'review-section' }, h('summary', {}, t('vaultAttachments')),
      h('dl', { className: 'review-attachments' }, rows(files.map(file => [file.name || t('vaultAttachmentUnavailable'), file.size])))),
    changes.length && editorSection(t('vaultItemHistory'), null, list(changes)),
    item.passwordHistoryDates?.length && passwordHistory(item.passwordHistoryDates, loadHistory),
  ].filter(Boolean);
}
