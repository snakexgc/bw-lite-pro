import { errorText, t } from './i18n/messages.js';

const day = 24 * 60 * 60 * 1000;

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

function availability(item) {
  if (item.disabled) return t('sendDisabled');
  if ([item.deletionDate, item.expirationDate].some(date => date && Date.parse(date) <= Date.now())) return t('sendExpired');
  if (item.maxAccessCount != null && item.accessCount >= item.maxAccessCount) return t('sendLimitReached');
  return '';
}

export function createSendView({ h, accounts, accountId, onSelectAccount, operations, openFileWindow, initialType,
  copyText = text => navigator.clipboard.writeText(text) }) {
  const root = h('section', { className: 'send-view' });
  const account = accounts.find(entry => entry.id === accountId);
  const fmtDate = new Intl.DateTimeFormat(document.documentElement.lang || undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const btn = (label, onclick, className = '') => h('button', { type: 'button', className, onclick }, label);
  const heading = (title, ...actions) => h('div', { className: 'send-heading' }, h('h2', {}, title), ...actions);
  const row = (label, control) => h('label', {}, h('span', {}, label), control);
  const checked = (name, key, value) => h('label', { className: 'check' },
    h('input', { type: 'checkbox', name, checked: !!value }), t(key));
  const alert = h('p', { role: 'alert', className: 'err' });
  const status = h('p', { role: 'status', className: 'send-status' });
  let query = '';

  function display(...nodes) {
    alert.textContent = status.textContent = '';
    root.replaceChildren(...nodes);
    const scroller = root.closest('.main-scroll');
    if (scroller) scroller.scrollTop = 0;
  }

  function copyLink(item, className = '') {
    const action = btn(t('sendCopyLink'), async () => {
      alert.textContent = status.textContent = '';
      try {
        await copyText(await operations.link(item));
        if (action.isConnected) status.textContent = t('sendLinkCopied');
      } catch (error) {
        if (action.isConnected) alert.textContent = errorText(error) || t('genCopyError');
      }
    }, className);
    return action;
  }

  function confirmAction(container, prompt, action, job) {
    const previous = [...container.childNodes];
    const cancel = btn(t('cancel'), () => { container.replaceChildren(...previous); previous.at(-1)?.focus(); });
    const confirm = btn(t(action), async () => {
      if (confirm.disabled) return;
      confirm.disabled = cancel.disabled = true;
      try { await job(); }
      finally { confirm.disabled = cancel.disabled = false; }
    }, 'danger');
    container.replaceChildren(h('span', { className: 'send-confirm' }, prompt), cancel, confirm);
    cancel.focus();
  }

  async function showList(message = '', refresh = false) {
    const newFile = btn(t('sendNewFile'), async () => {
      if (!openFileWindow) return showForm('file');
      newFile.disabled = true;
      try { await openFileWindow(); }
      catch (error) { if (newFile.isConnected) alert.textContent = errorText(error); }
      finally { newFile.disabled = false; }
    });
    const title = heading(t('navSend'), h('div', { className: 'send-actions' },
      btn(t('sendNewText'), () => showForm('text')), newFile));
    const content = h('div', {});
    const picker = accounts.length > 1 ? row(t('vault'), h('select', { onchange: event => onSelectAccount(event.target.value) },
      accounts.map(entry => h('option', { value: entry.id, selected: entry.id === accountId }, entry.label)))) : null;
    display(title, ...(picker ? [picker] : []), alert, status, content);
    status.textContent = t('sendLoading');
    let response;
    try {
      response = await operations.list(refresh);
    } catch (error) {
      if (content.isConnected) {
        status.textContent = '';
        alert.textContent = errorText(error);
        content.append(btn(t('genRetry'), () => showList('', true)));
      }
      return;
    }
    if (!content.isConnected) return;
    status.textContent = message;
    const refreshButton = btn(t('sendRefresh'), () => showList('', true), 'quiet');
    const items = response.sort((a, b) => (Date.parse(b.revisionDate) || 0) - (Date.parse(a.revisionDate) || 0) ||
      (a.name || a.id).localeCompare(b.name || b.id));
    const unreadable = items.filter(item => item.unreadable).length;
    if (unreadable) alert.textContent = t('sendUnreadable', unreadable);
    if (!items.length) {
      if (!response.length) content.append(h('p', { className: 'send-empty' }, t('sendEmpty')));
      content.append(refreshButton);
      return;
    }
    const list = h('ul', { className: 'send-list' });
    function filter() {
      const match = query.trim().toLocaleLowerCase();
      const rows = items.filter(item => [item.name, item.fileName, item.id].some(value => value?.toLocaleLowerCase().includes(match)));
      list.replaceChildren(...rows.map(item => {
        const label = item.unreadable ? item.id : item.name;
        const actions = h('div', { className: 'send-actions' });
        if (!item.unreadable) {
          const open = btn(t('sendView'), async () => {
            open.disabled = true;
            try {
              const details = await operations.get(item);
              if (open.isConnected) showForm(item.type, details);
            } catch (error) {
              if (open.isConnected) alert.textContent = errorText(error);
            } finally { open.disabled = false; }
          }, 'quiet');
          actions.append(copyLink(item, 'quiet'), open);
        }
        actions.append(btn(t('deleteButton'), () => confirmAction(actions, t('sendConfirmDelete', label), 'deleteButton', async () => {
          try {
            await operations.remove(item);
            if (content.isConnected) await showList(t('sendDeleted'));
          } catch (error) {
            if (content.isConnected) alert.textContent = errorText(error);
          }
        }), 'quiet'));
        if (item.unreadable) return h('li', { className: 'send-card' }, h('h3', {}, t('sendUnreadableItem')), h('p', {}, label), actions);
        const note = availability(item);
        const type = item.type === 'file' ? t('sendFile') : t('sendText');
        const details = [type, item.fileName, item.hasPassword ? t('sendPasswordProtected') : '', note].filter(Boolean);
        const accesses = item.maxAccessCount == null ? t('sendAccessCount', item.accessCount) :
          t('sendAccessLimitCount', item.accessCount, item.maxAccessCount);
        return h('li', { className: 'send-card' }, h('h3', {}, item.name),
          h('p', {}, details.join(' · ')),
          h('p', {}, [item.deletionDate && t('sendDeletesOn', fmtDate.format(new Date(item.deletionDate))), accesses].filter(Boolean).join(' · ')),
          actions);
      }));
      if (!rows.length) list.append(h('li', { className: 'send-empty' }, t('sendNoResults')));
    }
    const search = h('input', { type: 'search', value: query, ariaLabel: t('sendSearch'), placeholder: t('sendSearch'),
      oninput: event => { query = event.target.value; filter(); } });
    content.append(h('div', { className: 'send-search' }, search, refreshButton), list);
    filter();
  }

  function showCreated(item) {
    const copy = copyLink(item, 'primary');
    display(heading(t('sendCreated'), btn(t('genBack'), () => showList(), 'link')),
      h('div', { className: 'send-card' }, h('h3', {}, item.name),
        h('p', {}, t('sendDeletesOn', fmtDate.format(new Date(item.deletionDate)))), copy), alert, status);
    copy.focus();
  }

  function showForm(type, item, copying = false) {
    const isFile = type === 'file', readOnly = !!item && !copying;
    const title = t(readOnly ? 'sendView' : copying ? 'sendNewLink' : isFile ? 'sendNewFileTitle' : 'sendNewTextTitle');
    const back = btn(t('genBack'), () => showList(), 'link');
    const name = h('input', { type: 'text', name: 'name', value: item?.name || '', required: true });
    const text = h('textarea', { name: 'text', rows: 5, value: item?.text || '', required: true });
    const file = h('input', { type: 'file', name: 'file', required: true,
      onchange: () => { if (!name.value.trim() && file.files[0]) name.value = file.files[0].name; } });
    const hidden = checked('hidden', 'sendHideText', item?.hidden);
    const now = Date.now();
    const deletion = h('input', { type: 'datetime-local', name: 'deletionDate', required: true,
      value: localMinute(item?.deletionDate || now + 7 * day), min: localMinute(now),
      max: localMinute(copying ? item.deletionDate : now + 31 * day) });
    const originalExpiry = copying && localMinute(item.expirationDate);
    const expiryMax = () => originalExpiry && originalExpiry < deletion.value ? originalExpiry : deletion.value;
    const expiry = h('input', { type: 'datetime-local', name: 'expirationDate', value: localMinute(item?.expirationDate),
      required: !!originalExpiry, max: expiryMax() });
    deletion.addEventListener('input', () => { expiry.max = expiryMax(); });
    const limit = copying && item.maxAccessCount != null ? item.maxAccessCount - item.accessCount : item?.maxAccessCount;
    const maximum = h('input', { type: 'number', name: 'maxAccessCount', min: 1,
      max: copying && limit != null ? limit : 2147483647, step: 1, required: copying && limit != null,
      value: limit ?? '', placeholder: t('sendUnlimited') });
    const password = h('input', { type: 'password', name: 'password', autocomplete: 'new-password',
      required: copying && item.hasPassword });
    const notes = h('textarea', { name: 'notes', rows: 2, value: item?.notes || '' });
    const hideEmail = checked('hideEmail', 'sendHideEmail', item?.hideEmail);
    const disabled = checked('disabled', 'sendDisable', item?.disabled);
    if (copying) {
      hidden.control.disabled = item.hidden;
      hideEmail.control.disabled = item.hideEmail;
      disabled.control.disabled = item.disabled;
    }
    const options = h('details', { className: 'send-options', open: copying }, h('summary', {}, t('sendOptions')),
      h('div', { className: 'send-fields' }, row(t('sendExpiration'), expiry), row(t('sendLimit'), maximum),
        readOnly ? (item.hasPassword && h('span', {}, t('sendPasswordProtected'))) : row(t('sendAccessPassword'), password),
        row(t('sendPrivateNotes'), notes), hideEmail, disabled));
    const controls = h('fieldset', { className: 'send-fields', disabled: readOnly },
      row(t('nameLabel'), name),
      isFile ? (item ? h('p', { className: 'send-filename' }, item.fileName) : row(t('sendFile'), file)) :
        [row(t('sendText'), text), hidden],
      row(t('sendDeletion'), deletion), options);
    const actions = h('fieldset', { className: 'send-actions' });
    const submit = h('button', { type: 'submit', className: 'primary' }, t('sendCreate'));
    const form = h('form', { className: 'send-form', onsubmit: event => {
      event.preventDefault();
      if (readOnly) return;
      run(async () => {
        const draft = { type, name: name.value.trim(), notes: notes.value,
          text: isFile ? undefined : text.value, file: isFile && !item ? file.files[0] : undefined,
          hidden: !isFile && hidden.control.checked, deletionDate: dateValue(deletion, item?.deletionDate),
          expirationDate: dateValue(expiry, item?.expirationDate), maxAccessCount: maximum.value ? maximum.valueAsNumber : null,
          password: password.value, disabled: disabled.control.checked, hideEmail: hideEmail.control.checked };
        const created = await operations.create(draft, copying ? item : undefined);
        if (form.isConnected) showCreated(created);
      });
    } }, controls, alert, status, actions);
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
      if (!isFile && !item.readOnly && Date.parse(item.deletionDate) > now &&
          (!item.expirationDate || Date.parse(item.expirationDate) > now) &&
          (item.maxAccessCount == null || item.accessCount < item.maxAccessCount)) {
        actions.append(btn(t('sendNewLink'), () => showForm(type, item, true)));
      }
      actions.append(btn(t('sendWebVault'), async () => {
        try { await operations.openWebVault(); }
        catch (error) { if (form.isConnected) alert.textContent = errorText(error); }
      }));
      actions.append(copyLink(item), btn(t('deleteButton'), () => confirmAction(actions, t('sendConfirmDelete', item.name), 'deleteButton', () => run(async () => {
        await operations.remove(item);
        if (form.isConnected) await showList(t('sendDeleted'));
      })), 'danger'));
    }
    display(heading(title, back), ...(accounts.length > 1 ? [h('p', { className: 'send-account' }, account.label)] : []),
      ...(readOnly || copying ? [h('p', { className: 'send-account' }, t(copying ? 'sendNewLinkHint' : 'sendUnsupportedAuth'))] : []), form);
    (readOnly ? back : name).focus();
  }

  if (initialType === 'file') showForm('file');
  else showList();
  return root;
}
