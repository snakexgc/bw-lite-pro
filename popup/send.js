import { local, mode, popup, session } from './state.js';
import { acct, sess, unlocked } from './accounts.js';
import { h } from './dom.js';
import { showMainTab } from './navigation.js';
import * as bw from '../platform/bitwarden.js';
import { withStateLock } from '../auth/account-state.js';
import { syncAccount } from './vault-sync.js';
import { canRemoveSendAuth, sendDraftError } from '../send/policy.js';
import { errorText, t } from '../i18n/messages.js';
import { openEdit } from './vault-editor.js';
import { catalogItems } from '../vault/item-catalog.js';
import { openCatalogItem } from './vault-list.js';
import { popupUrl } from '../platform/extension.js';

export function updateCachedSend({ id, server, protectedKey }, sendId, row) {
  const slot = id + ':sends';
  return withStateLock(async () => {
    const stored = await local.get([slot, 'accounts']);
    if (!stored.accounts?.some(a => a.id === id && a.server === server && a.protectedKey === protectedKey)) return;
    if (stored[slot] !== undefined && !Array.isArray(stored[slot])) return;
    const next = (stored[slot] ?? []).filter(entry => entry?.id !== sendId);
    if (row) next.push(row);
    await local.set({ [slot]: next });
  }, 'bwlite:sync:' + id);
}

async function sendView(accountId = popup.sendAccountId, initialType) {
  const available = unlocked();
  const account = available.find(a => a.id === accountId) || available[0];
  if (mode || !account) return;
  popup.sendAccountId = account.id;
  const { id, server, protectedKey } = account;
  const key = popup.keys[id], keySlot = `${id}:key`, sendsSlot = `${id}:sends`;
  const cachedSends = async () => (await local.get(sendsSlot))[sendsSlot];
  const panel = h('div', { className: 'main-scroll' });
  showMainTab('send', [], () => ({ screen: 'send', accountId: id, sendType: initialType }), panel);

  const current = () => panel.isConnected && popup.keys[id] === key && acct(id)?.server === server && acct(id)?.protectedKey === protectedKey;
  const authorize = async () => {
    const [stored, open] = await Promise.all([local.get('accounts'), session.get(keySlot)]);
    return current() && open[keySlot] === bw.b64(key) &&
      stored.accounts?.some(a => a.id === id && a.server === server && a.protectedKey === protectedKey);
  };
  const updateSends = (sendId, row) => updateCachedSend({ id, server, protectedKey }, sendId, row).catch(() => {});
  try {
    const [api, { createSendView }, generator] = await Promise.all([import('../send/operations.js'), import('../send/view.js'), import('../generator/generate.js')]);
    if (!acct(id)?.sendPolicy && current()) await syncAccount(account);
    if (!panel.isConnected || !current()) return;
    const policy = () => acct(id)?.sendPolicy;
    const latestPolicy = async () => (await local.get('accounts')).accounts?.find(a => a.id === id && a.server === server)?.sendPolicy;
    const onSaved = row => updateSends(row.id, row);
    const guardDraft = async (draft, original) => {
      const reason = sendDraftError(await latestPolicy(), draft, original);
      if (reason) throw new Error(t(reason));
    };
    const link = async item => {
      const result = await api.sendLink(server, item, key);
      if (!await authorize()) throw new Error(t('vaultClosedDuringSave'));
      return result;
    };
    const toolbar = chrome.extension.getViews({ type: 'popup' }).includes(window);
    panel.append(createSendView({
      h, accountId: id, accounts: available.map(({ id, label }) => ({ id, label })),
      onSelectAccount: sendView, initialType, policy,
      openFileWindow: toolbar ? () => {
        const url = new URL(popupUrl());
        url.searchParams.set('sendFile', id);
        // Keep the file picker and upload alive when the toolbar popup loses focus.
        if (!chrome.windows?.create) return chrome.tabs.create({ url: url.href });
        return chrome.windows.create({ url: url.href, type: 'popup', width: 400, height: 640 });
      } : undefined,
      operations: {
        generatePassword: () => generator.generate(generator.requiredPasswordType(account.generatorPolicies) || 'password', {}, account.generatorPolicies ?? []),
        list: async refresh => {
          let rows = await cachedSends();
          if (refresh || rows === undefined) {
            if (!await authorize()) throw new Error(t('vaultClosedDuringSave'));
            await syncAccount(account);
            rows = await cachedSends();
          }
          const items = await api.listSends(rows, key, server);
          if (!await authorize()) throw new Error(t('vaultClosedDuringSave'));
          return items;
        },
        get: async item => api.readCachedSend(await cachedSends(), key, item, authorize),
        search: async (items, query) => api.searchSends(await cachedSends(), items, key, query, authorize),
        openOriginal: async itemId => {
          const login = popup.vault.find(entry => entry.a === id && entry.id === itemId);
          if (login && await authorize()) return openEdit(login);
          const original = (await catalogItems(local, id, key)).find(entry => entry.id === itemId);
          if (!original || !await authorize()) throw new Error(t('loginChanged'));
          return openCatalogItem(original);
        },
        create: async (draft, source, copyDisabled = false) => {
          let leaving = false;
          const onLeave = () => { leaving = true; };
          window.addEventListener('pagehide', onLeave);
          const allowed = () => !leaving && authorize();
          try {
            const sendSession = sess(account);
            await guardDraft(draft);
            if (!source) return await api.createSend(sendSession, key, draft, allowed, onSaved);
            const copy = copyDisabled ? api.copyDisabledSend : api.copyTextSend;
            return await copy(sendSession, key, await cachedSends(), source, draft, allowed, onSaved);
          }
          finally { window.removeEventListener('pagehide', onLeave); }
        },
        edit: async (draft, item) => {
          await guardDraft(draft, item);
          return api.editSend(sess(account), key, await cachedSends(), item, draft, authorize, onSaved);
        },
        removeAuth: async item => {
          const currentItem = await api.readCachedSend(await cachedSends(), key, item, authorize);
          if (!canRemoveSendAuth(await latestPolicy(), currentItem)) throw new Error(t('sendPolicyRestricted'));
          return api.removeSendAuth(sess(account), key, currentItem, authorize, onSaved);
        },
        remove: async item => {
          await api.deleteSend(sess(account), item.id, authorize);
          await updateSends(item.id);
        },
        openWebVault: () => chrome.tabs.create({ url: api.sendManagementUrl(server) }),
        link,
      },
    }));
  } catch (error) {
    if (panel.isConnected) panel.replaceChildren(h('p', { className: 'err', role: 'alert' }, errorText(error)),
      h('button', { type: 'button', onclick: () => sendView(id, initialType) }, t('genRetry')));
  }
}

export { sendView };
