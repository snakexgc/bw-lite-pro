import { t } from '../i18n/messages.js';
import { h } from './dom.js';

export function categoryRows(rows, open) {
  return h('div', { className: 'vault-category-list' }, rows.map(row => {
    const label = row.name || t('noName');
    const button = h('button', { className: 'vault-category', type: 'button',
      title: [label, row.source].filter(Boolean).join(' · '), disabled: row.locked,
      onclick: () => open(row.key) },
    h('span', { className: 'category-icon category-' + row.icon, ariaHidden: 'true' }),
    h('span', { className: 'category-text' }, h('span', {}, label),
      row.source && h('small', {}, row.source), row.locked && h('small', {}, t('vaultPremiumRequired'))),
    row.locked ? h('span', { className: 'category-icon category-locked', ariaHidden: 'true' })
      : h('span', { className: 'category-count' }, String(row.items.length)));
    button.dataset.category = row.key;
    return button;
  }));
}

// Only the expanded/collapsed section IDs are preferences. Never store names
// or the contents of a folder in localStorage.
export function vaultHome(accountId, revealFolder) {
  const key = 'vault-collapsed:' + accountId;
  let collapsed;
  try { collapsed = new Set(JSON.parse(localStorage[key] || '[]')); }
  catch { collapsed = new Set(); }
  if (revealFolder) collapsed.delete('folders');

  return (sections, list, open, redraw) => sections.map(({ id, name, rows, items, count }) => {
    const expanded = !collapsed.has(id);
    const toggle = h('button', { type: 'button', className: 'vault-toggle', id: 'vault-toggle-' + id,
      ariaExpanded: String(expanded), onclick: () => {
        if (expanded) collapsed.add(id);
        else collapsed.delete(id);
        try { localStorage[key] = JSON.stringify([...collapsed]); } catch {}
        redraw();
        document.getElementById(toggle.id)?.focus({ preventScroll: true });
      } }, name, h('span', { className: 'section-count' }, String(count ?? (rows ?? items).length)));
    return h('section', { className: 'vault-section vault-group', ariaLabel: name },
      h('h2', { className: 'section-heading' }, toggle),
      expanded && (rows ? categoryRows(rows, open) : list(items)));
  });
}
