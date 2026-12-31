import { local, popup } from './state.js';
import { acct, keyIsCurrent } from './accounts.js';
import { catalogDetail, catalogItems } from '../vault/item-catalog.js';
import { t } from '../i18n/messages.js';
import { generatorView } from './generator.js';
import { codesView } from './codes.js';
import { openPendingSave } from './pending-saves.js';
import { sendView } from './send.js';
import { restoreSettings } from './settings.js';
import { editView, openEdit, repromptView } from './vault-editor.js';
import { openCatalogItem, vaultView } from './vault-list.js';
import { folderEditor } from './vault-create.js';

async function restoreEditor(view) {
  const account = acct(view.account.id);
  const key = account && popup.keys[account.id];
  if (!key || account.server !== view.account.server || account.protectedKey !== view.account.protectedKey ||
      !await keyIsCurrent(account.id, key)) throw new Error(t('vaultClosedDuringSave'));
  if (view.screen === 'folder') return folderEditor(account.id, view);
  if (view.type === 1) {
    if (!view.itemId) return editView(null, account.id, view);
    const item = popup.vault.find(i => i.a === account.id && i.id === view.itemId);
    if (!item || item.rev !== view.rev || item.uriStamp !== view.uriStamp) throw new Error(t('loginChanged'));
    return openEdit(item, false, view);
  }
  const { editTypedItem } = await import('./typed-editor.js');
  if (!view.itemId) return editTypedItem(null, null, view.type, account.id, view);
  const item = (await catalogItems(local, account.id, key)).find(i => i.id === view.itemId && i.type === view.type && i.group === 'active' && !i.restricted);
  if (!item) throw new Error(t('loginChanged'));
  const edit = async () => {
    const detail = await catalogDetail(local, item, key);
    if (!detail) throw new Error(t('loginChanged'));
    return editTypedItem(item, detail, view.type, account.id, view);
  };
  return item.reprompt ? repromptView(item, edit, undefined, view) : edit();
}

export async function restoreView(view) {
  if (view?.submitting) return vaultView(view);
  switch (view?.screen) {
    case 'folder':
    case 'editor': return restoreEditor(view);
    case 'catalog': {
      const key = popup.keys[view.accountId];
      const item = key && (await catalogItems(local, view.accountId, key)).find(i => i.id === view.itemId);
      return item ? openCatalogItem(item) : vaultView();
    }
    case 'codes': return codesView(view);
    case 'generator': return generatorView(view);
    case 'send': return sendView(view.accountId, view.sendType);
    case 'settings': return restoreSettings(view.page);
    case 'pending-login': return openPendingSave(view.offerId);
    default: return vaultView(view);
  }
}
