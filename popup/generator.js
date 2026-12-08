import { local, mode, popup } from './state.js';
import { errorText, t } from '../i18n/messages.js';
import { syncAccount } from './vault-sync.js';
import { unlocked } from './accounts.js';
import { h } from './dom.js';
import { showMainTab } from './navigation.js';
import { cacheView } from './view-session.js';

// Hand each request to the background before returning to the UI so an
// accepted history write can finish even if the toolbar popup closes.
function generatorHistory(account, key) {
  const { id: accountId, protectedKey } = account;
  const request = async (op, data) => {
    if (popup.keys[accountId] !== key) throw new Error(t('vaultClosedDuringSave'));
    const reply = await chrome.runtime.sendMessage({ bwliteGeneratorHistory: { accountId, protectedKey, op, ...data } });
    if (!reply?.ok || popup.keys[accountId] !== key) throw new Error(t('genHistoryWriteError'));
    return reply.rows;
  };
  return {
    getHistory: () => request('list'),
    addHistory: (entry, source) => request('add', { entry, source }),
    markCopied: (id, status) => request('mark', { id, status }),
    clearHistory: () => request('clear'),
  };
}

async function generatorPolicies(account) {
  const read = async () => (await local.get('accounts')).accounts?.find(a =>
    a.id === account.id && a.server === account.server && a.protectedKey === account.protectedKey)?.generatorPolicies;
  let policies = await read();
  if (!Array.isArray(policies)) {
    // Upgrades need one sync before the generator can use the account's policies offline.
    await syncAccount(account);
    policies = await read();
    if (!Array.isArray(policies)) throw new Error(t('genPolicyUnavailable'));
  }
  return policies;
}

async function generatorView({ historyOpen = false } = {}) {
  const account = unlocked()[0];
  if (mode || !account) return;
  const key = popup.keys[account.id];
  if (popup.generatorState?.accountId !== account.id) {
    popup.generatorState = { accountId: account.id, preferences: structuredClone(popup.settings.generatorPreferences || {}) };
  }
  const state = popup.generatorState;
  const panel = h('div', { className: 'main-scroll' });
  const read = () => ({ screen: 'generator', historyOpen });
  const viewId = showMainTab('generator', [], read, panel);
  try {
    const [{ createGeneratorView }, policies] = await Promise.all([import('../generator/view.js'), generatorPolicies(account)]);
    if (!panel.isConnected || popup.generatorState !== state) return;
    panel.append(createGeneratorView({ h, state, policies, website: popup.host || '', ...generatorHistory(account, key),
      historyOpen, onHistoryChange(open) {
        if (open === historyOpen) return;
        historyOpen = open;
        if (panel.isConnected && viewId) cacheView(read, viewId);
      },
      savePreferences: async preferences => {
        popup.settings.generatorPreferences = structuredClone(preferences);
        await local.set({ generatorPreferences: popup.settings.generatorPreferences });
      },
    }));
  } catch (e) {
    panel.replaceChildren(h('p', { className: 'err', role: 'alert' }, errorText(e)));
  }
}

export { generatorHistory, generatorPolicies, generatorView };
