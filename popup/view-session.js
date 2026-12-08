import { popoutQuery, popupUrl, popupViewSlot } from '../platform/extension.js';
import { t } from '../i18n/messages.js';
import { detached, session, toolbar } from './state.js';

let viewId, lastWrite;

export function cacheView(read, id) {
  if (!toolbar && !detached) return;
  const snapshot = read?.();
  viewId = snapshot ? id ?? crypto.randomUUID() : undefined;
  // Send before yielding so the background can finish after the toolbar closes.
  lastWrite = chrome.runtime.sendMessage({ bwlitePopupView: snapshot ? { ...snapshot, id: viewId } : null }).catch(() => null);
  return viewId;
}

export async function cachedView() {
  if (toolbar || detached) return (await session.get(popupViewSlot))[popupViewSlot];
}

export function currentViewId() { return viewId; }

export function cacheEditor(form, read, restoredId) {
  const id = cacheView(read, restoredId);
  if (!id) return;
  const update = event => {
    if (event.type === 'input' && event.target.id === 'save-account') return;
    if (event.type === 'scrollend' && form.querySelector('[type=submit]').disabled) return;
    if (form.isConnected && viewId === id) cacheView(read, id);
  };
  for (const event of ['input', 'change', 'draftchange']) form.addEventListener(event, update);
  form.querySelector('.main-scroll').addEventListener('scrollend', update);
}

export function openInWindowButton(h) {
  if (!toolbar) return null;
  const label = t('openInWindow');
  const err = h('span', { className: 'err popout-error', role: 'alert' });
  const button = h('button', { type: 'button', className: 'quiet open-in-window', onclick: async () => {
    button.disabled = true;
    err.textContent = '';
    try {
      await lastWrite;
      const url = popupUrl() + popoutQuery;
      if (chrome.windows?.create) await chrome.windows.create({ url, type: 'popup', width: 560, height: 740 });
      else await chrome.tabs.create({ url });
      window.close();
    } catch {
      err.textContent = t('openInWindowFailed');
      button.disabled = false;
    }
  } }, label);
  return h('span', { className: 'popout-action' }, button, err);
}

export function editorAccount(account) {
  const { id, server, protectedKey } = account;
  return { id, server, protectedKey };
}
