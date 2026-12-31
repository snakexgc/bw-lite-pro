import { t } from '../i18n/messages.js';
import { newItemTypesFlag } from '../platform/config-cache.js';
import { cachedServerFeature } from '../platform/server-features.js';
import { hasSendPremium } from '../send/policy.js';
import { typeLabel } from '../vault/catalog-view.js';
import { catalogItems } from '../vault/item-catalog.js';
import { allowedItemType, types } from '../vault/item-types.js';
import { readLoginOptions } from '../vault/login-options.js';
import { byName, unlocked } from './accounts.js';
import { collator, local, popup } from './state.js';

// A slash only creates a level when the parent exists in the same vault
// (and, for shared folders, the same organization). Keep missing levels literal.
function folderTree(locations, kind, categories) {
  const roots = [];
  for (const { account, options } of locations) {
    const shared = kind === 'collection';
    const records = (shared ? options.collections : options.folders) ?? [];
    const owners = new Map(options.organizations?.map(org => [org.id, org.name]));
    const paths = new Map();
    const folders = records.map(record => {
      const org = record.organizationId;
      if (!paths.has(org)) paths.set(org, new Map());
      const names = paths.get(org);
      const name = record.myItems ? t('vaultMyItems') : record.name || t('noName');
      const key = kind + ':' + account.id + ':' + record.id;
      const placement = shared ? !record.readOnly && { organizationId: org, collectionIds: [record.id] }
        : { folderId: record.id };
      const row = { key, name, icon: kind, items: [], children: [], personal: record.type === 1,
        accountId: account.id, placement,
        source: [locations.length > 1 && account.label, owners.get(org)].filter(Boolean).join(' · ') };
      categories.set(key, row);
      if (!names.has(name)) names.set(name, row);
      return { row, name, names };
    });
    for (const { row, name, names } of folders) {
      let split = name.lastIndexOf('/');
      while (split > 0 && !names.has(name.slice(0, split))) split = name.lastIndexOf('/', split - 1);
      if (split > 0) {
        const parent = names.get(name.slice(0, split));
        row.parent = parent.key;
        row.name = name.slice(split + 1);
        parent.children.push(row);
      } else roots.push(row);
    }
  }
  const sort = (a, b) => b.personal - a.personal || (a.personal && collator.compare(a.source, b.source))
    || collator.compare(a.name, b.name) || collator.compare(a.source, b.source) || collator.compare(a.key, b.key);
  for (const row of categories.values()) if (row.icon === kind) row.children.sort(sort);
  return roots.sort(sort);
}

export async function readVaultCategories(onError) {
  const accounts = unlocked();
  const read = async account => {
    const id = account.id, key = popup.keys[id];
    const [options, catalog, stored] = await Promise.all([
      readLoginOptions(local, id, key).catch(error => { onError(error); return { folders: [], collections: [], organizations: [] }; }),
      catalogItems(local, id, key).catch(error => { onError(error); return []; }),
      local.get([id + ':serverConfig', id + ':transfer']),
    ]);
    return { account, options, catalog, metadata: stored[id + ':transfer'],
      newTypes: cachedServerFeature(stored[id + ':serverConfig'], account, newItemTypesFlag) };
  };
  const locations = await Promise.all(accounts.map(read));
  const catalog = locations.flatMap(location => location.catalog);
  const extra = catalog.filter(item => item.group === 'active');
  const active = extra.length ? popup.vault.concat(extra).sort(byName) : popup.vault;
  const categories = new Map();
  const category = (key, name, icon, items = []) => {
    const row = { key, name, icon, items };
    categories.set(key, row);
    return row;
  };
  category('all', t('allItems'), null, active);
  const folders = folderTree(locations, 'folder', categories);
  const collections = folderTree(locations, 'collection', categories);
  const unfiled = category('unfiled', t('rvNoFolder'), 'folder');
  const favorites = [];
  const typeOrder = [1, 3, 6, 4, 7, 8, 2, 5];
  const typeRows = new Map(typeOrder.map(type => [type, category('type-' + type, typeLabel(type), types[type])]));
  // Keep references to the original summaries for autofill and permission checks.
  for (const item of active) {
    if (item.favorite) favorites.push(item);
    typeRows.get(item.type ?? 1).items.push(item);
    if (item.folderId?.trim()) categories.get('folder:' + item.a + ':' + item.folderId)?.items.push(item);
    else unfiled.items.push(item);
    for (const id of new Set(item.collectionIds)) categories.get('collection:' + item.a + ':' + id)?.items.push(item);
  }
  // Android counts all SDK types in the header even when some rows are gated.
  const newTypes = locations.some(l => l.newTypes);
  const showCards = locations.some(l => !l.metadata?.policies || allowedItemType(l.metadata, 3));
  const visibleTypes = typeOrder.filter(type => typeRows.get(type).items.length ||
    (type === 3 ? showCards : type <= 5 || newTypes)).map(type => typeRows.get(type));
  const inline = !collections.length && unfiled.items.length < 100;
  if (!inline) folders.push(unfiled);
  const archive = category('archive', t('archivedItems'), 'archive', catalog.filter(i => i.group === 'archive').sort(byName));
  const trash = category('trash', t('trash'), 'trash', catalog.filter(i => i.group === 'trash').sort(byName));
  archive.locked = !archive.items.length && accounts.every(a => a.sendPolicy && !hasSendPremium(a.sendPolicy));
  const sections = [
    { id: 'favorites', name: t('vaultFavorites'), items: favorites },
    { id: 'types', name: t('vaultTypes'), rows: visibleTypes, count: types.length - 1 },
    { id: 'folders', name: t('vaultFolders'), rows: folders },
    { id: 'unfiled', name: unfiled.name, items: inline ? unfiled.items : [] },
    { id: 'collections', name: t('vaultSharedFolders'), rows: collections },
    { id: 'hidden', name: t('vaultHiddenItems'), rows: [archive, trash] },
  ];
  return { categories, active, sections: active.length || catalog.length || folders.length || collections.length
    ? sections.filter(section => (section.rows ?? section.items).length) : [] };
}
