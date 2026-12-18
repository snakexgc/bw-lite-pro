import { errorText, t } from '../i18n/messages.js';
import { concealedFields, fieldLabel, linkedFields, types } from './item-types.js';
import { loginHistoryView } from '../popup/login-history.js';

export function typeLabel(type) {
  const name = types[type];
  return t('type' + name[0].toUpperCase() + name.slice(1));
}

export function catalogRow(h, item, open, accountTag, share) {
  return h('section', { className: 'login-card' }, accountTag, h('h2', { className: 'login-name' }, item.name || t('noName'),
    item.favorite && h('span', { title: t('rvFavorite'), ariaLabel: t('rvFavorite') }, ' ★')),
    h('div', { className: 'row' }, h('span', { className: 'info' }, h('span', { className: 'login-username' }, typeLabel(item.type)), item.restricted && h('small', {}, t('vaultRestrictedItem'))),
      h('div', { className: 'actions' },
        h('button', { className: 'quiet', type: 'button', onclick: () => open(item) }, t('view')), share)));
}

export function catalogFields(h, summary, detail, locations, current = async () => true) {
  const { data, raw } = detail;
  const status = h('p', { className: 'muted', role: 'status', hidden: true });
  function notify(message, failed = false) {
    status.className = failed ? 'err' : 'muted';
    status.textContent = message;
    status.hidden = false;
  }
  async function act(button, job) {
    try {
      if (!await current() || !button.isConnected) throw new Error(t('loginChanged'));
      await job();
    } catch (error) { if (button.isConnected) notify(errorText(error), true); }
  }
  const field = (label, value, masked = false) => {
    if (value == null || value === '' || (masked && summary.hidden)) return null;
    const input = masked ? h('input', { type: 'password', value: String(value), readOnly: true, ariaLabel: label }) :
      h('div', { className: 'catalog-value' }, String(value));
    const toggle = masked && h('button', { type: 'button', className: 'quiet', onclick: () => act(toggle, () => {
      input.type = input.type === 'password' ? 'text' : 'password';
      toggle.textContent = t(input.type === 'password' ? 'show' : 'hideValue');
    }) }, t('show'));
    const copy = h('button', { type: 'button', className: 'quiet', ariaLabel: t('vaultCopyField', label), onclick: () => act(copy, async () => {
      await navigator.clipboard.writeText(String(value));
      if (copy.isConnected) notify(t('copied'));
    }) }, t('genCopy'));
    return h('div', { className: 'catalog-field' }, h('div', { className: 'review-label' }, label),
      h('div', { className: 'inline' }, input, toggle, copy));
  };
  const values = data[types[raw.type]] ?? {};
  const fields = Object.entries(values).filter(([key, value]) =>
    typeof value === 'string' && !['passwordRevisionDate', 'type'].includes(key)).map(([key, value]) => {
    const masked = concealedFields.has(key) || key === 'password' || key === 'totp';
    if (masked && summary.hidden) return null;
    return field(t(key === 'totp' ? 'authenticatorKey' : fieldLabel(key)), value, masked && !(raw.type === 4 && key === 'licenseNumber'));
  });
  for (const u of values.uris ?? []) fields.push(field(t('savedWebsites'), u.uri));
  for (const passkey of values.fido2Credentials ?? []) fields.push(field(t('passkey'), [passkey.rpId, passkey.userName].filter(Boolean).join(' · ')));
  const collections = new Set(raw.sharedFolderIds ?? raw.collectionIds ?? []);
  fields.push(field(t('rvFolder'), locations.folders.find(f => f.id === raw.folderId)?.name),
    field(t('rvOrganization'), locations.organizations.find(o => o.id === raw.organizationId)?.name),
    field(t('rvCollections'), locations.collections.filter(c => collections.has(c.id)).map(c => c.myItems ? t('vaultMyItems') : c.name).join(', ')),
    field(t('notes'), data.notes));
  const linked = new Map(linkedFields(raw.type));
  for (const custom of data.fields ?? []) {
    const label = custom.name || t('rvCustomFields');
    if (custom.type === 2) {
      fields.push(h('label', { className: 'check' }, h('input', { type: 'checkbox', disabled: true, checked: custom.value === 'true' }), label));
    } else if (custom.type === 3) {
      fields.push(field(label, t(linked.get(custom.linkedId) ?? 'rvLinked')));
    } else fields.push(field(label, custom.value, custom.type === 1));
  }
  fields.push(...loginHistoryView({
    raw, rev: raw.revisionDate, passwordRevisionDate: values.passwordRevisionDate, attachments: detail.attachments,
    passwordHistoryDates: !summary.hidden && Array.isArray(data.passwordHistory) ? data.passwordHistory.map(row => row?.lastUsedDate) : [],
  }, async () => {
    if (!await current()) throw new Error(t('loginChanged'));
    return data.passwordHistory ?? [];
  }));
  return h('section', { className: 'review-fields' }, h('div', { className: 'muted' }, typeLabel(raw.type)),
    summary.restricted && h('div', { className: 'muted' }, t('vaultRestrictedItem')), ...fields, status);
}
