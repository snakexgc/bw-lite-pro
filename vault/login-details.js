export const activeLogin = raw => raw?.type === 1 && raw.deletedDate == null && raw.archivedDate == null && raw.partialData == null;

export function canDeleteLogin(raw) {
  return activeLogin(raw) && (raw.permissions?.delete ?? !raw.organizationId) === true;
}

export function hiddenFieldHistory(previous, next) {
  const values = fields => new Map((fields || []).filter(field => field.type === 1 && field.name && field.value)
    .map(field => [field.name, field.value]));
  const current = values(next);
  return [...values(previous)].filter(([name, value]) => current.get(name) !== value)
    .map(([name, value]) => name + ': ' + value).reverse();
}

export async function attachmentDetails(attachments, decode) {
  return Promise.all((attachments || []).map(async file => {
    try { return { name: await decode(file.fileName), size: file.sizeName ?? (file.size != null ? String(file.size) : '') }; }
    catch { return { name: '', size: '' }; }
  }));
}

export function loginHistoryView({ item, h, t, loadHistory, errorText }) {
  const date = value => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString(document.documentElement.lang || undefined) : '';
  const rows = [
    [t('vaultLastEdited'), date(item.rev)], [t('vaultDateCreated'), date(item.raw.creationDate)],
    [t('vaultPasswordUpdated'), date(item.passwordRevisionDate)],
  ].filter(([, value]) => value);
  const section = (label, ...content) => h('details', { className: 'review-section' },
    h('summary', {}, label), h('div', { className: 'review-fields' }, ...content));
  const list = pairs => h('dl', { className: 'fill-destination' }, ...pairs.flatMap(([label, value]) => [
    h('dt', {}, label), h('dd', {}, value),
  ]));
  const history = h('div', { className: 'review-fields', role: 'status', hidden: true });
  const toggle = item.historyCount && h('button', { type: 'button', className: 'quiet', ariaExpanded: 'false', onclick: async () => {
    if (toggle.ariaExpanded === 'true') {
      history.replaceChildren();
      history.hidden = true;
      toggle.ariaExpanded = 'false';
      return;
    }
    toggle.disabled = true;
    try {
      const entries = await loadHistory();
      if (toggle.isConnected) {
        history.hidden = false;
        history.replaceChildren(list(entries.map(row => [date(row.lastUsedDate), row.password])));
        toggle.ariaExpanded = 'true';
      }
    } catch (error) {
      if (toggle.isConnected) { history.hidden = false; history.textContent = errorText(error); }
    }
    finally { toggle.disabled = false; }
  } }, t('vaultPasswordHistory') + ' (' + item.historyCount + ')');
  const files = item.attachments || [];
  return [
    files.length && section(t('vaultAttachments'), list(files.map(file => [file.name || t('vaultAttachmentUnavailable'), file.size]))),
    (rows.length || toggle) && section(t('vaultItemHistory'), rows.length && list(rows), toggle && h('div', { className: 'inline' }, toggle), history),
  ].filter(Boolean);
}
