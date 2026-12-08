import { h, field, run, status, title } from './dom.js';
import { errorText, t } from '../i18n/messages.js';
import { acct, keyIsCurrent, sess, unlocked } from './accounts.js';
import { local, popup } from './state.js';
import { showEditorView } from './navigation.js';
import { currentViewId, editorAccount } from './view-session.js';
import { vaultView } from './vault-list.js';
import { editView } from './vault-editor.js';
import { loginReviewFields } from './login-review-fields.js';
import { readLoginOptions } from '../vault/login-options.js';
import { allowedItemType, concealedItemField, fieldLabel, secretFields, types } from '../vault/item-types.js';
import { cipherCollectionIds } from '../vault/profile.js';
import { b64, sha256 } from '../platform/crypto.js';
import { generateVaultSshKey } from '../vault/ssh-key.js';
import { typeLabel } from '../vault/catalog-view.js';
import { sshImportControls } from './ssh-import.js';
import { serverFeature } from '../platform/server-features.js';
import { editorActions, editorBody, editorSection } from './editor-layout.js';

const bankTypes = ['checking', 'savings', 'certificateOfDeposit', 'lineOfCredit', 'investmentBrokerage', 'moneyMarket', 'other'];
const cardBrands = ['Visa', 'Mastercard', 'Amex', 'Discover', 'Diners Club', 'JCB', 'Maestro', 'UnionPay', 'RuPay', 'Other'];
const identitySections = [
  ['editorPersonalDetails', ['title', 'firstName', 'middleName', 'lastName', 'username', 'company']],
  ['editorIdentification', ['ssn', 'passportNumber', 'licenseNumber']],
  ['editorContact', ['email', 'phone']],
  ['editorAddress', ['address1', 'address2', 'address3', 'city', 'state', 'postalCode', 'country']],
];

export function itemTypePicker(type, accountId, metadata, showError) {
  const selectable = types.map((_, i) => i).filter(i => i > 0 && (allowedItemType(metadata, i) || (!metadata && i === 1)));
  const select = h('select', { id: 'save-type', ariaLabel: t('vaultItemType') }, selectable.map(i =>
    h('option', { value: String(i), selected: i === type }, typeLabel(i))));
  select.addEventListener('change', async () => {
    try {
      if (select.value === '1') await editView(null, accountId());
      else await editTypedItem(null, null, Number(select.value), accountId());
    } catch (error) { select.value = String(type); (showError ?? status)(errorText(error)); }
  });
  return field(t('vaultItemType'), select);
}

function typedField(type, name, value, required) {
  const label = t(fieldLabel(name)), id = 'typed-' + name;
  const secret = concealedItemField(type, name);
  const original = value ?? '';
  const choices = name === 'brand' ? cardBrands : name === 'accountType' ? bankTypes : null;
  let control;
  if (choices) {
    const options = original && !choices.includes(original) ? [...choices, original] : choices;
    control = h('select', { id }, ['', ...options].map(v => h('option', { value: v, selected: v === original },
      name === 'accountType' && bankTypes.includes(v) ? t('bankAccountType' + v[0].toUpperCase() + v.slice(1)) : v)));
  } else if (name === 'privateKey') control = h('textarea', { id, rows: 3, value: original, spellcheck: false });
  else {
    const date = ['dateOfBirth', 'issueDate', 'expirationDate'].includes(name) && (!original || /^\d{4}-\d\d-\d\d$/.test(original));
    control = h('input', { id, type: secret ? 'password' : date ? 'date' : 'text', value: original, spellcheck: false });
  }
  control.ariaLabel = label;
  control.required = required;
  if (name === 'privateKey') control.style.webkitTextSecurity = 'disc';
  const reveal = secret && h('button', { type: 'button', className: 'reveal', ariaControls: id, onclick: () => {
    const show = name === 'privateKey' ? control.style.webkitTextSecurity === 'disc' : control.type === 'password';
    if (name === 'privateKey') control.style.webkitTextSecurity = show ? 'none' : 'disc';
    else control.type = show ? 'text' : 'password';
    reveal.textContent = t(show ? 'hideValue' : 'show');
  } }, t('show'));
  const node = reveal ? h('div', { className: 'review-password' }, h('label', { htmlFor: id }, label),
    h('div', { className: 'inline' }, control, reveal)) : field(label, control);
  return { name, control, original, node };
}

function typeSections(tag, rows, sshImport) {
  if (tag === 'secureNote') return [];
  if (tag === 'identity' || tag === 'card') {
    const nodes = Object.fromEntries(rows.map(row => [row.name, row.node]));
    if (tag === 'card') return [editorSection(t('editorCardDetails'), null, nodes.cardholderName, nodes.number,
      nodes.brand, h('div', { className: 'editor-field-pair' }, nodes.expMonth, nodes.expYear), nodes.code)];
    return identitySections.flatMap(([label, names]) => {
      const fields = names.map(name => nodes[name]).filter(Boolean);
      return fields.length ? [editorSection(t(label), null, ...fields)] : [];
    });
  }
  return [editorSection(t('editorTypeDetails'), null, ...rows.map(row => row.node), sshImport)];
}

export async function editTypedItem(summary, detail, type = summary?.type, accountId = summary?.a, resume) {
  const before = popup.viewVersion, account = acct(accountId) ?? unlocked()[0], key = account && popup.keys[account.id];
  if (!key || !Number.isInteger(type) || type < 2 || !types[type]) throw new Error(t('loginUnavailable'));
  const p = account.id + ':', [options, stored] = await Promise.all([readLoginOptions(local, account.id, key), local.get(p + 'transfer')]);
  const metadata = stored[p + 'transfer'], raw = detail?.raw, data = detail?.data;
  const canChoose = id => allowedItemType(metadata, type, id);
  if (!canChoose(raw?.organizationId))
    throw new Error(t('vaultTypeUnavailable'));
  const live = async () => await keyIsCurrent(account.id, key) && (detail ? await detail.current()
    : allowedItemType((await local.get(p + 'transfer'))[p + 'transfer'], type));
  const stamp = raw && b64(await sha256(JSON.stringify(raw)));
  if (resume?.stamp !== undefined && resume.stamp !== stamp) throw new Error(t('loginChanged'));
  if (before !== popup.viewVersion || !await live()) return;
  const tag = types[type], hidden = raw?.viewPassword === false, filing = raw?.edit === false;
  const item = raw && { ...summary, raw, name: data.name, notes: data.notes, fields: (data.fields ?? []).map(row =>
    ({ ...row, value: hidden && row.type === 1 ? '' : row.value })), organizationId: raw.organizationId,
    folderId: raw.folderId, collectionIds: cipherCollectionIds(raw) ?? [], viewPassword: !hidden };
  const draft = resume?.draft || {};
  const name = h('input', { id: 'save-name', required: true, value: draft.name ?? data?.name ?? '', readOnly: filing });
  const error = h('p', { className: 'err', role: 'alert' });
  const form = h('form', { className: 'vault-editor', autocomplete: 'off' });
  const remember = () => form.dispatchEvent(new Event('draftchange'));
  const extra = loginReviewFields({ h, field, t, item, values: draft.review || {}, capturedUrl: '', options: { ...options,
    allowPersonal: options.allowPersonal && canChoose(null), organizations: options.organizations.filter(o => canChoose(o.id)) },
    manual: true, cipherType: type, remember });
  const rows = (secretFields[tag] ?? []).filter(name => !(hidden && concealedItemField(type, name)))
    .map(name => typedField(type, name, data?.[tag]?.[name], tag === 'sshKey'));
  const save = h('button', { type: 'submit', className: 'primary' }, t('save'));
  if (tag === 'sshKey') for (const row of rows) row.control.readOnly = true;
  const sshImport = tag === 'sshKey' && !filing && !hidden && sshImportControls({ rows, live, save, remember,
    ecdsaEnabled: () => serverFeature(sess(account), key, 'ssh-ecdsa', live) });
  const cancel = h('button', { type: 'button', onclick: vaultView }, t('cancel'));
  const target = !raw && unlocked().length > 1 && h('select', { id: 'save-account', onchange: () =>
    editTypedItem(null, null, type, target.value).catch(e => { target.value = account.id; error.textContent = errorText(e); }) },
    unlocked().map(a => h('option', { value: a.id, selected: a.id === account.id }, a.label)));
  const { favorite, personalFiling, placement, sections } = extra.editor;
  const itemDetails = editorSection(t('editorItemDetails'), favorite,
    !raw && itemTypePicker(type, () => account.id, metadata, message => { error.textContent = message; }), field(t('nameLabel'), name),
    target && field(t('vault'), target), placement);
  const controls = h('fieldset', { className: 'review-advanced', disabled: filing },
    itemDetails, ...typeSections(tag, rows, sshImport), ...sections);
  const trash = raw && (raw.permissions?.delete ?? !raw.organizationId) && h('button', { type: 'button', className: 'danger',
    title: t('deleteHint'), onclick: () => {
      if (trash.textContent !== t('confirmAction')) { trash.textContent = t('confirmAction'); return; }
      run(trash, error, async () => {
        if (!await live() || !form.isConnected) throw new Error(t('loginChanged'));
        const reply = await chrome.runtime.sendMessage({ bwliteSaveLogin: { accountId: account.id, server: account.server, viewId: currentViewId(),
          protectedKey: account.protectedKey, item: { id: raw.id, stamp }, value: { type, trash: true } } });
        if (!reply?.ok) throw new Error(reply?.error ? errorText(reply.error) : t('loginSaveUnconfirmed'));
        if (form.isConnected) await vaultView();
      });
    } }, t('deleteButton'));
  form.append(editorBody(title(typeLabel(type)), [personalFiling, controls]), editorActions(error, save, cancel, trash));
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (save.disabled) return;
    let ambiguous = false;
    run(save, error, async () => {
      if (!await live() || !form.isConnected) throw new Error(t('loginChanged'));
      const changes = Object.fromEntries(rows.filter(row => row.control.value !== row.original).map(row => [row.name, row.control.value]));
      const review = extra.read();
      delete review.uris;
      const value = filing ? { partial: true, type, review: { folderId: Object.hasOwn(review, 'folderId') ? review.folderId : item.folderId ?? null,
        favorite: review.favorite ?? !!raw.favorite } } : { type, name: name.value, changes, review };
      controls.disabled = cancel.disabled = true;
      try {
        const reply = await chrome.runtime.sendMessage({ bwliteSaveLogin: { accountId: account.id, server: account.server, protectedKey: account.protectedKey, viewId: currentViewId(),
          ...(raw && { item: { id: raw.id, stamp } }), value } }).catch(() => null);
        if (!reply?.ok) {
          ambiguous = !reply || reply.savedLogin || reply.error?.messageId === 'loginSaveUnconfirmed';
          throw new Error(reply?.error ? errorText(reply.error) : t('loginSaveUnconfirmed'));
        }
        if (form.isConnected) await vaultView();
      } finally { controls.disabled = filing; cancel.disabled = false; }
    }).finally(() => { if (ambiguous) save.disabled = true; });
  });
  if (!raw && tag === 'sshKey' && !draft.changes?.privateKey) {
    const generated = await generateVaultSshKey();
    if (!await live() || before !== popup.viewVersion) return;
    for (const row of rows) row.control.value = generated[row.name];
  }
  for (const row of rows) if (Object.hasOwn(draft.changes || {}, row.name)) row.control.value = draft.changes[row.name];
  showEditorView(form, () => ({ screen: 'editor', type, account: editorAccount(account), itemId: raw?.id, stamp,
    scroll: form.querySelector('.main-scroll').scrollTop,
    draft: { name: name.value, review: { ...extra.read(), ...extra.readPlacement() }, changes: Object.fromEntries(rows.filter(row => row.control.value !== row.original)
      .map(row => [row.name, row.control.value])) } }), resume);
  popup.editingItem = item;
  name.focus({ preventScroll: true });
}
