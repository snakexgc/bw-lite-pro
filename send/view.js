import { errorText, t } from '../i18n/messages.js';

import { createSendForm } from './form.js';
import { canRemoveSendAuth, sendCreationError } from './policy.js';

function availability(item) {
  return [item.disabled && t('sendDisabled'), Date.parse(item.expirationDate) <= Date.now() && t('sendExpired'),
    item.maxAccessCount != null && item.accessCount >= item.maxAccessCount && t('sendLimitReached'),
    Date.parse(item.deletionDate) <= Date.now() && t('sendPendingDeletion')].filter(Boolean).join(' · ');
}

export function createSendView({ h, accounts, accountId, onSelectAccount, operations, openFileWindow, initialType, policy,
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
  let typeFilter = '';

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
    const trigger = document.activeElement;
    const cancel = btn(t('cancel'), () => { container.replaceChildren(...previous); trigger?.focus(); });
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
    const actions = h('div', { className: 'send-actions' });
    const notice = h('p', { className: 'send-account' });
    const newFile = btn(t('sendNewFile'), async () => {
      const blocked = sendCreationError(policy(), 'file');
      if (blocked) { alert.textContent = t(blocked); return; }
      if (!openFileWindow) return showForm('file');
      newFile.disabled = true;
      try { await openFileWindow(); }
      catch (error) { if (newFile.isConnected) alert.textContent = errorText(error); }
      finally { newFile.disabled = false; }
    });
    function showCreationActions() {
      const permissions = policy();
      actions.replaceChildren();
      notice.textContent = permissions?.disabled ? t('sendPolicyRestricted') : '';
      if (!permissions || permissions.disabled) return;
      if (permissions.types.includes('text')) actions.append(btn(t('sendNewText'), () => showForm('text')));
      if (permissions.types.includes('file')) actions.append(newFile);
    }
    const title = heading(t('navSend'), actions);
    showCreationActions();
    const content = h('div', {});
    const picker = accounts.length > 1 ? row(t('vault'), h('select', { onchange: event => onSelectAccount(event.target.value) },
      accounts.map(entry => h('option', { value: entry.id, selected: entry.id === accountId }, entry.label)))) : null;
    display(title, ...(picker ? [picker] : []), notice, alert, status, content);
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
    showCreationActions();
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
    let searchVersion = 0;
    async function filter() {
      const version = ++searchVersion;
      const match = query.trim().toLocaleLowerCase();
      let rows = items;
      if (match) {
        try { rows = await operations.search(items, match); }
        catch (error) { if (version === searchVersion && list.isConnected) alert.textContent = errorText(error); return; }
      }
      if (version !== searchVersion || !list.isConnected) return;
      if (typeFilter) rows = rows.filter(item => item.type === typeFilter);
      list.replaceChildren(...rows.map(item => {
        const label = item.unreadable ? item.id : item.name;
        const actions = h('div', { className: 'send-actions' });
        const secondary = h('div', { className: 'send-secondary' });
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
          if (canRemoveSendAuth(policy(), item)) {
            const label = item.hasPassword ? 'sendRemovePassword' : 'sendRemoveEmails';
            secondary.append(btn(t(label), () => confirmAction(actions, t('sendRemoveAuthConfirm'), label, async () => {
              try {
                await operations.removeAuth(item);
                if (content.isConnected) await showList(t('sendAuthRemoved'));
              } catch (error) { if (content.isConnected) alert.textContent = errorText(error); }
            }), 'quiet'));
          }
        }
        secondary.append(btn(t('deleteButton'), () => confirmAction(actions, t('sendConfirmDelete', label), 'deleteButton', async () => {
          try {
            await operations.remove(item);
            if (content.isConnected) await showList(t('sendDeleted'));
          } catch (error) {
            if (content.isConnected) alert.textContent = errorText(error);
          }
        }), 'quiet send-delete'));
        actions.append(secondary);
        if (item.unreadable) return h('li', { className: 'send-card' }, h('h3', {}, t('sendUnreadableItem')), h('p', {}, label), actions);
        const note = availability(item);
        const type = t({ file: 'sendFile', item: 'sendItem', text: 'sendText' }[item.type]);
        const details = [type, item.hasPassword ? t('sendPasswordProtected') : item.authType === 0 ? t('sendEmailProtected') : '', note].filter(Boolean);
        const accesses = item.maxAccessCount == null ? t('sendAccessCount', item.accessCount) :
          t('sendAccessLimitCount', item.accessCount, item.maxAccessCount);
        return h('li', { className: 'send-card' }, h('h3', {}, item.name),
          h('p', {}, details.join(' · ')),
          item.fileName && h('p', { className: 'send-filename' }, item.fileName),
          h('p', { className: 'send-meta' },
            item.deletionDate && h('span', {}, t('sendDeletesOn', fmtDate.format(new Date(item.deletionDate)))),
            h('span', {}, accesses)),
          actions);
      }));
      if (!rows.length) list.append(h('li', { className: 'send-empty' }, t('sendNoResults')));
    }
    const search = h('input', { type: 'search', value: query, ariaLabel: t('sendSearch'), placeholder: t('sendSearch'),
      oninput: event => { query = event.target.value; filter(); } });
    const type = h('select', { ariaLabel: t('sendFilterType'), onchange: event => { typeFilter = event.target.value; filter(); } },
      [['', 'sendAllTypes'], ['text', 'sendText'], ['file', 'sendFile'], ['item', 'sendItem']].map(([value, key]) =>
        h('option', { value, selected: value === typeFilter }, t(key))));
    content.append(h('div', { className: 'send-search' }, search, type, refreshButton), list);
    filter();
  }

  function showCreated(item) {
    const copy = copyLink(item, 'primary');
    display(heading(t('sendCreated'), btn(t('genBack'), () => showList(), 'link')),
      h('div', { className: 'send-card' }, h('h3', {}, item.name),
        h('p', {}, t('sendDeletesOn', fmtDate.format(new Date(item.deletionDate)))), copy), alert, status);
    copy.focus();
  }

  const showForm = createSendForm({ h, btn, heading, row, checked, alert, status, display, confirmAction, showList,
    copyLink, showCreated, operations, policy, account: accounts.length > 1 ? account : null });

  if (initialType === 'file') showForm('file');
  else showList();
  return root;
}
