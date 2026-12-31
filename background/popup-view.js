import { withStateLock } from '../auth/account-state.js';
import { popupViewSlot } from '../platform/extension.js';
import { local, session } from './platform.js';

const read = async () => (await session.get(popupViewSlot))[popupViewSlot];

export function storePopupView(view) {
  return withStateLock(async () => {
    if (!view) return session.remove(popupViewSlot);
    const current = await read();
    if (current?.id === view.id && current.submitting) return;
    if (view.account) {
      const { id, server, protectedKey } = view.account;
      const slot = `${id}:key`;
      const [open, stored] = await Promise.all([session.get(slot), local.get('accounts')]);
      if (!open[slot] || !stored.accounts?.some(a => a.id === id && a.server === server && a.protectedKey === protectedKey)) return;
    }
    await session.set({ [popupViewSlot]: view });
  });
}

export function revokePopupView(accounts) {
  return withStateLock(async () => {
    if (accounts.has((await read())?.account?.id)) await session.remove(popupViewSlot);
  });
}

export async function saveWithPopupView(request, save) {
  const routeId = request.viewId;
  if (!routeId) return save();
  const update = fn => withStateLock(async () => {
    const view = await read();
    if (view?.id === routeId && view.account?.id === request.accountId) await fn(view);
  });
  await update(view => session.set({ [popupViewSlot]: { ...view, submitting: true } })).catch(() => {});
  try {
    const reply = await save();
    await update(view => (reply?.ok || reply?.savedLogin || reply?.savedFolder ||
      ['loginSaveUnconfirmed', 'folderSaveUnconfirmed'].includes(reply?.error?.messageId))
      ? session.remove(popupViewSlot) : session.set({ [popupViewSlot]: { ...view, submitting: false } })).catch(() => {});
    return reply;
  } catch (error) {
    await update(() => session.remove(popupViewSlot)).catch(() => {});
    throw error;
  }
}
