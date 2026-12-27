import { errorText, t } from '../i18n/messages.js';
import { EMAIL } from './model.js';
import { deletionPreset, hasSendPremium, sendCreationError } from './policy.js';
import { catalogFields } from '../vault/catalog-view.js';
const day = 86400000;

function localMinute(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function dateValue(input, original) {
  if (!input.value) return null;
  return input.value === localMinute(original) ? deletionPreset(0, Date.parse(original)) : new Date(input.value).toISOString();
}

export function createSendForm({ h, btn, heading, row, checked, alert, status, display, confirmAction, showList,
  copyLink, showCreated, operations, policy, account }) {
  function showForm(type, item, mode = 'view') {
    const editing = mode === 'edit', recovery = mode === 'policyCopy', original = item;
    const readOnly = !!item && !editing && !recovery;
    const permissions = policy();
    if (recovery) {
      const { name, text, hidden, notes, hasNotes, maxAccessCount, hideEmail } = original;
      item = { name, text, hidden, notes, hasNotes, maxAccessCount, hideEmail: !permissions.hideEmailDisabled && hideEmail };
    }
    const isFile = type === 'file', isItem = type === 'item';
    if (!item || recovery) {
      const blocked = sendCreationError(permissions, type);
      if (blocked) return showList(t(blocked));
    }
    const title = t(readOnly ? 'sendView' : editing ? 'sendEdit' : recovery ? 'sendNewLink' : isFile ? 'sendNewFileTitle' : 'sendNewTextTitle');
    const back = btn(t('genBack'), () => editing ? showForm(type, item) : showList(), 'link');
    const name = h('input', { type: 'text', name: 'name', value: item?.name || '', required: true });
    const text = h('textarea', { name: 'text', rows: 5, value: item?.text || '', required: true });
    const file = h('input', { type: 'file', name: 'file', required: true,
      onchange: () => { if (file.files[0]?.size > 500 * 1024 * 1024) { file.value = ''; alert.textContent = t('sendFileTooLarge'); return; }
        alert.textContent = ''; if (!name.value.trim() && file.files[0]) name.value = file.files[0].name; } });
    const hidden = checked('hidden', 'sendHideText', item?.hidden);
    const now = Date.now();
    const preset = !readOnly && !editing && (permissions.deletionHours || 168);
    let presetDate = preset ? deletionPreset(preset, now) : undefined;
    const deletion = h('input', { type: 'datetime-local', name: 'deletionDate', required: true,
      value: localMinute(presetDate ?? item?.deletionDate), disabled: !!permissions.deletionHours, min: localMinute(now),
      max: localMinute(now + 31 * day) });
    // Existing independent expiries can be shorter than the deletion date.
    // Make extending one explicit before applying the browser's single date.
    const confirmExpiry = checked('confirmExpiry', 'sendConfirmLinkedExpiry', false);
    function updateExpiryNotice() {
      const previous = editing && item.expirationDate;
      const extended = !!previous && Date.parse(previous) < Date.parse(dateValue(deletion, item.deletionDate));
      confirmExpiry.hidden = !extended;
      confirmExpiry.control.required = extended;
      confirmExpiry.control.checked = false;
    }
    updateExpiryNotice();
    deletion.addEventListener('input', () => { presetDate = undefined; updateExpiryNotice(); });
    const maximum = h('input', { type: 'number', name: 'maxAccessCount', min: 1,
      max: 2147483647, step: 1, value: item?.maxAccessCount ?? '', placeholder: t('sendUnlimited') });
    const auth = sendAuthFields({ h, row, btn, item, editing, readOnly, permissions, generatePassword: operations.generatePassword });
    const notes = h('textarea', { name: 'notes', rows: 2, value: item?.notes || '' });
    let notesPresent = item?.hasNotes ?? !!item?.notes;
    notes.addEventListener('input', () => { notesPresent = true; });
    const hideEmail = checked('hideEmail', 'sendHideEmail', item?.hideEmail);
    const disabled = checked('disabled', 'sendDisable', item?.disabled);
    if (permissions.hideEmailDisabled) hideEmail.hidden = true;
    const options = h('details', { className: 'send-options' }, h('summary', {}, t('sendOptions')),
      h('div', { className: 'send-fields' },
        readOnly && row(t('sendExpiration'), h('input', { type: 'datetime-local', value: localMinute(item.expirationDate) })),
        row(t('sendLimit'), maximum),
        row(t('sendPrivateNotes'), notes), hideEmail, disabled));
    const controls = h('fieldset', { className: 'send-fields', disabled: readOnly },
      !isItem && row(t('nameLabel'), name),
      isItem ? null :
        isFile ? (item ? h('div', { className: 'send-file-info' }, h('p', { className: 'send-filename' }, item.fileName),
          h('small', {}, item.fileSizeName || t('sendBytes', item.fileSize))) : row(t('sendFile'), file)) :
        [row(t('sendText'), text), hidden],
      row(t('sendDeletion'), deletion), confirmExpiry, auth.element, options);
    const actions = h('fieldset', { className: 'send-actions' });
    const submit = h('button', { type: 'submit', className: 'primary' }, t(editing ? 'save' : 'sendCreate'));
    const form = h('form', { className: 'send-form', onsubmit: event => {
      event.preventDefault();
      if (readOnly || (confirmExpiry.control.required && !confirmExpiry.control.checked)) return;
      run(async () => {
        const draft = { type, name: name.value, notes: notesPresent || notes.value ? notes.value : undefined,
          text: isFile ? undefined : text.value, file: isFile && !item ? file.files[0] : undefined,
          hidden: !isFile && hidden.control.checked, deletionDate: dateValue(deletion, presetDate ?? item?.deletionDate),
          maxAccessCount: maximum.value ? maximum.valueAsNumber : null,
          ...auth.value(), disabled: disabled.control.checked, hideEmail: !permissions.hideEmailDisabled && hideEmail.control.checked };
        draft.expirationDate = draft.deletionDate;
        const saved = editing ? await operations.edit(draft, item) : await operations.create(draft, recovery ? original : undefined);
        if (form.isConnected) {
          if (editing) { showForm(type, saved); status.textContent = t('sendUpdated'); }
          else showCreated(saved);
        }
      });
    } }, ...(isItem ? [h('h3', {}, item.sharedItem.data.name), catalogFields(h, { hidden: false }, item.sharedItem,
      { folders: [], organizations: [], collections: [] }),
      h('p', { className: 'send-account' }, [item.sharedItem.organization, ...(item.sharedItem.collections ?? []), item.sharedItem.folder].filter(Boolean).join(' · '))] : []),
      controls, alert, status, actions);
    form.addEventListener('invalid', event => { if (options.contains(event.target)) options.open = true; }, true);
    controls.addEventListener('input', event => {
      if (!presetDate || options.contains(event.target)) return;
      presetDate = deletionPreset(preset);
      deletion.value = localMinute(presetDate);
    });

    async function run(job) {
      if (actions.disabled) return;
      actions.disabled = controls.disabled = back.disabled = true;
      alert.textContent = '';
      status.textContent = isFile && !item ? t('sendUploading') : t('sendSaving');
      try { await job(); } catch (error) {
        if (form.isConnected) alert.textContent = error?.sendCleanupFailed ? t('sendCleanupFailed') : errorText(error);
      }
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
      if (!permissions.disabled && !item.readOnly && !item.disabled && (!isItem || hasSendPremium(permissions)))
        actions.append(btn(t('edit'), () => showForm(type, item, 'edit'), 'primary'));
      if (type === 'text' && item.disabled && !item.readOnly && !sendCreationError(permissions, type)) {
        actions.append(btn(t('sendNewLink'), () => showForm(type, item, 'policyCopy')));
      }
      const secondary = h('div', { className: 'send-secondary' });
      secondary.append(btn(t('deleteButton'), () => confirmAction(actions, t('sendConfirmDelete', item.name), 'deleteButton', () => run(async () => {
        await operations.remove(item);
        if (form.isConnected) await showList(t('sendDeleted'));
      })), 'danger'));
      actions.append(secondary);
    }
    display(heading(title, back), ...(account ? [h('p', { className: 'send-account' }, account.label)] : []),
      ...(readOnly && item.disabled ? [h('p', { className: 'send-account' },
        t(type === 'text' && !sendCreationError(permissions, type) ? 'sendDisabledCopyInfo' : 'sendDisabledExpiryInfo'))] : []),
      ...(item?.readOnly ? [h('p', { className: 'send-account' }, t('sendUnsupportedAuth'))] : []), form);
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
function sendAuthFields({ h, row, btn, item, editing, readOnly, permissions, generatePassword }) {
  const labels = ['sendEmailProtected', 'sendPasswordProtected', 'sendAnyone'];
  const policyAuth = permissions.whoCanAccess === 2 ? EMAIL : permissions.whoCanAccess === 1 ? 1 : 2;
  const allowed = [2, 1, EMAIL].filter(auth => (item?.type !== 'item' || auth === EMAIL) && (auth !== EMAIL || hasSendPremium(permissions)) &&
    (!permissions.whoCanAccess || auth === policyAuth || (editing && auth === item.authType)));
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
