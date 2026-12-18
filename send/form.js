import { errorText, t } from '../i18n/messages.js';
import { EMAIL } from './model.js';
import { sendCreationError } from './policy.js';
import { catalogFields } from '../vault/catalog-view.js';
const day = 86400000;

function localMinute(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function dateValue(input, original) {
  if (!input.value) return null;
  // Keep seconds, milliseconds and the original offset during unrelated edits.
  return input.value === localMinute(original) ? original : new Date(input.value).toISOString();
}

export function createSendForm({ h, btn, heading, row, checked, alert, status, display, confirmAction, showList,
  copyLink, showCreated, operations, policy, account }) {
  function showForm(type, item, mode = 'view') {
    const copying = mode === 'copy', editing = mode === 'edit', recovery = mode === 'policyCopy', original = item;
    const readOnly = !!item && !copying && !editing && !recovery;
    const permissions = policy();
    if (recovery) {
      const { name, text, hidden, notes, maxAccessCount, hideEmail } = original;
      item = { name, text, hidden, notes, maxAccessCount, hideEmail: !permissions.hideEmailDisabled && hideEmail };
    }
    const isFile = type === 'file', isItem = type === 'item';
    if (!item || copying || recovery) {
      const blocked = sendCreationError(permissions, type);
      if (blocked) return showList(t(blocked));
    }
    const title = t(readOnly ? 'sendView' : editing ? 'sendEdit' : copying || recovery ? 'sendNewLink' : isFile ? 'sendNewFileTitle' : 'sendNewTextTitle');
    const back = btn(t('genBack'), () => editing ? showForm(type, item) : showList(), 'link');
    const name = h('input', { type: 'text', name: 'name', value: item?.name || '', required: true });
    const text = h('textarea', { name: 'text', rows: 5, value: item?.text || '', required: true });
    const file = h('input', { type: 'file', name: 'file', required: true,
      onchange: () => { if (file.files[0]?.size > 500 * 1024 * 1024) { file.value = ''; alert.textContent = t('sendFileTooLarge'); return; }
        alert.textContent = ''; if (!name.value.trim() && file.files[0]) name.value = file.files[0].name; } });
    const hidden = checked('hidden', 'sendHideText', item?.hidden);
    const now = Date.now();
    const preset = !readOnly && !editing && permissions.deletionHours;
    const deletion = h('input', { type: 'datetime-local', name: 'deletionDate', required: true,
      value: localMinute(preset ? now + preset * 3600000 : item?.deletionDate || now + 7 * day), disabled: !!permissions.deletionHours, min: localMinute(now),
      max: localMinute(copying ? item.deletionDate : now + 31 * day) });
    const originalExpiry = copying && localMinute(item.expirationDate);
    const expiryMax = () => originalExpiry && originalExpiry < deletion.value ? originalExpiry : deletion.value;
    const expiry = h('input', { type: 'datetime-local', name: 'expirationDate', value: item && !recovery ? localMinute(item.expirationDate) : deletion.value,
      required: !!originalExpiry, max: expiryMax() });
    let sameExpiry = !item || item.deletionDate === item.expirationDate;
    deletion.addEventListener('input', () => { expiry.max = expiryMax(); if (sameExpiry) expiry.value = deletion.value; });
    expiry.addEventListener('input', () => { sameExpiry = expiry.value === deletion.value; });
    const limit = copying && item.maxAccessCount != null ? item.maxAccessCount - item.accessCount : item?.maxAccessCount;
    const maximum = h('input', { type: 'number', name: 'maxAccessCount', min: 1,
      max: copying && limit != null ? limit : 2147483647, step: 1, required: copying && limit != null,
      value: limit ?? '', placeholder: t('sendUnlimited') });
    const auth = sendAuthFields({ h, row, btn, item, copying, editing, readOnly, permissions, generatePassword: operations.generatePassword });
    const notes = h('textarea', { name: 'notes', rows: 2, value: item?.notes || '' });
    const hideEmail = checked('hideEmail', 'sendHideEmail', item?.hideEmail);
    const disabled = checked('disabled', 'sendDisable', item?.disabled);
    if (permissions.hideEmailDisabled) hideEmail.hidden = true;
    if (copying) {
      hidden.control.disabled = item.hidden;
      hideEmail.control.disabled = item.hideEmail;
      disabled.control.disabled = item.disabled;
    }
    const options = h('details', { className: 'send-options', open: copying }, h('summary', {}, t('sendOptions')),
      h('div', { className: 'send-fields' }, row(t('sendExpiration'), expiry), row(t('sendLimit'), maximum),
        row(t('sendPrivateNotes'), notes), hideEmail, disabled));
    const controls = h('fieldset', { className: 'send-fields', disabled: readOnly },
      !isItem && row(t('nameLabel'), name),
      isItem ? null :
        isFile ? (item ? h('div', { className: 'send-file-info' }, h('p', { className: 'send-filename' }, item.fileName),
          h('small', {}, item.fileSizeName || t('sendBytes', item.fileSize))) : row(t('sendFile'), file)) :
        [row(t('sendText'), text), hidden],
      row(t('sendDeletion'), deletion), auth.element, options);
    const actions = h('fieldset', { className: 'send-actions' });
    const submit = h('button', { type: 'submit', className: 'primary' }, t(editing ? 'save' : 'sendCreate'));
    const form = h('form', { className: 'send-form', onsubmit: event => {
      event.preventDefault();
      if (readOnly) return;
      run(async () => {
        const draft = { type, name: name.value.trim(), notes: notes.value,
          text: isFile ? undefined : text.value, file: isFile && !item ? file.files[0] : undefined,
          hidden: !isFile && hidden.control.checked, deletionDate: preset ? new Date(Date.now() + preset * 3600000).toISOString() :
            dateValue(deletion, item?.deletionDate),
          expirationDate: dateValue(expiry, item?.expirationDate), maxAccessCount: maximum.value ? maximum.valueAsNumber : null,
          ...auth.value(), disabled: disabled.control.checked, hideEmail: !permissions.hideEmailDisabled && hideEmail.control.checked };
        if (sameExpiry) draft.expirationDate = draft.deletionDate;
        const saved = editing ? await operations.edit(draft, item) : await operations.create(draft, copying || recovery ? original : undefined, recovery);
        if (form.isConnected) {
          if (editing) { showForm(type, saved); status.textContent = t('sendUpdated'); }
          else showCreated(saved);
        }
      });
    } }, ...(isItem ? [h('h3', {}, item.sharedItem.data.name), catalogFields(h, { hidden: false }, item.sharedItem,
      { folders: [], organizations: [], collections: [] }),
      h('p', { className: 'send-account' }, [item.sharedItem.organization, ...item.sharedItem.collections, item.sharedItem.folder].filter(Boolean).join(' · '))] : []),
      controls, alert, status, actions);
    form.addEventListener('invalid', event => { if (options.contains(event.target)) options.open = true; }, true);

    async function run(job) {
      if (actions.disabled) return;
      actions.disabled = controls.disabled = back.disabled = true;
      alert.textContent = '';
      status.textContent = isFile && !item ? t('sendUploading') : t('sendSaving');
      try { await job(); } catch (error) { if (form.isConnected) alert.textContent = errorText(error); }
      finally {
        if (form.isConnected) {
          status.textContent = '';
          controls.disabled = readOnly;
          actions.disabled = back.disabled = false;
        }
      }
    }

    if (!readOnly) actions.append(submit);
    if (readOnly) {
      if (isItem) actions.append(btn(t('sendOpenOriginal'), async () => {
        try { await operations.openOriginal(item.itemId); }
        catch (error) { if (form.isConnected) alert.textContent = errorText(error); }
      }));
      if (!permissions.disabled && !item.readOnly && !item.disabled && (!isItem || permissions.premium))
        actions.append(btn(t('edit'), () => showForm(type, item, 'edit'), 'primary'));
      if (type === 'text' && item.disabled && !item.readOnly && !sendCreationError(permissions, type)) {
        actions.append(btn(t('sendNewLink'), () => showForm(type, item, 'policyCopy')));
      } else if (type === 'text' && !item.disabled && !item.readOnly && item.authType !== EMAIL && !sendCreationError(permissions, type) &&
          !(item.hideEmail && permissions.hideEmailDisabled) && Date.parse(item.deletionDate) > now &&
          (!item.expirationDate || Date.parse(item.expirationDate) > now) &&
          (item.maxAccessCount == null || item.accessCount < item.maxAccessCount)) {
        actions.append(btn(t('sendNewLink'), () => showForm(type, item, 'copy')));
      }
      const secondary = h('div', { className: 'send-secondary' });
      secondary.append(btn(t('sendWebVault'), async () => {
        try { await operations.openWebVault(); }
        catch (error) { if (form.isConnected) alert.textContent = errorText(error); }
      }, 'link'));
      secondary.append(btn(t('deleteButton'), () => confirmAction(actions, t('sendConfirmDelete', item.name), 'deleteButton', () => run(async () => {
        await operations.remove(item);
        if (form.isConnected) await showList(t('sendDeleted'));
      })), 'danger'));
      actions.append(secondary);
    }
    display(heading(title, back), ...(account ? [h('p', { className: 'send-account' }, account.label)] : []),
      ...(readOnly && item.disabled ? [h('p', { className: 'send-account' },
        t(type === 'text' && !sendCreationError(permissions, type) ? 'sendDisabledCopyInfo' : 'sendDisabledExpiryInfo'))] : []),
      ...(item?.readOnly || copying ? [h('p', { className: 'send-account' }, t(copying ? 'sendNewLinkHint' : 'sendUnsupportedAuth'))] : []), form);
    if (readOnly && !item.disabled) {
      const link = h('input', { type: 'text', readOnly: true });
      form.prepend(h('div', { className: 'send-control-action' }, row(t('sendShareLink'), link), copyLink(item)));
      operations.link(item).then(url => { if (form.isConnected) link.value = url; })
        .catch(error => { if (form.isConnected) alert.textContent = errorText(error); });
    }
    (readOnly ? back : name).focus();
  }

  return showForm;
}
function sendAuthFields({ h, row, btn, item, copying, editing, readOnly, permissions, generatePassword }) {
  const labels = ['sendEmailProtected', 'sendPasswordProtected', 'sendAnyone'];
  const policyAuth = permissions.whoCanAccess === 2 ? EMAIL : permissions.whoCanAccess === 1 ? 1 : 2;
  const allowed = [2, 1, EMAIL].filter(auth => (item?.type !== 'item' || auth === EMAIL) && (auth !== EMAIL || permissions.premium) &&
    (!permissions.whoCanAccess || auth === policyAuth || (editing && auth === item.authType)) &&
    (!copying || !item.hasPassword || auth === 1));
  const initial = item && (readOnly || allowed.includes(item.authType)) ? item.authType : allowed[0];
  const select = h('select', { name: 'authType' }, (readOnly ? [initial] : allowed).map(auth =>
    h('option', { value: String(auth), selected: auth === initial }, t(labels[auth] || 'sendUnsupportedAuth'))));
  const password = h('input', { type: 'password', name: 'password', autocomplete: 'new-password' });
  const emails = h('input', { type: 'text', name: 'emails', value: (item?.emails ?? []).join(', '), maxLength: 2499,
    autocomplete: 'off', placeholder: 'name@example.com' });
  const generate = btn(t('generate'), () => { password.value = generatePassword(); });
  const passwordRow = h('div', { className: 'send-control-action' }, row(t('sendAccessPassword'), password), generate);
  const emailRow = row(t('sendRecipients'), emails);
  const element = h('div', { className: 'send-fields' }, row(t('sendWhoCanAccess'), select), passwordRow, emailRow);
  function update() {
    const auth = Number(select.value);
    const preservePassword = editing && item.hasPassword;
    passwordRow.hidden = auth !== 1 || readOnly || preservePassword;
    emailRow.hidden = auth !== EMAIL;
    password.disabled = passwordRow.hidden;
    emails.disabled = emailRow.hidden || readOnly;
    password.required = !password.disabled;
    emails.required = !emails.disabled;
  }
  select.addEventListener('change', update);
  update();
  return { element, value: () => ({ authType: Number(select.value), password: password.disabled ? '' : password.value,
    emails: emails.disabled ? [] : emails.value.split(',').map(email => email.trim()).filter(Boolean) }) };
}
