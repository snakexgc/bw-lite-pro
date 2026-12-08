export function loginReviewPlacement({ h, t, field, select, check, checkedField, item, options, selection,
  hidden, filingOnly, remember, hideSinglePersonalOwner }) {
  let destinations = options;
  const placement = h('div', { className: 'review-fields' });
  let folder, owner, selectedCollections = [];
  const confirmTransfer = check('save-confirm-transfer', false);
  const transferLabel = checkedField(t('rvConfirmTransfer'), confirmTransfer);
  function drawPlacement(selected) {
    const existingOwner = item?.organizationId;
    const available = destinations.organizations.filter(org => existingOwner ? org.id === existingOwner :
      org.member !== false && item?.canShare !== false && item?.raw?.permissions?.share !== false);
    const choices = available.map(org => [org.id, org.name]);
    if (!existingOwner && destinations.allowPersonal) choices.unshift(['', t('rvPersonal')]);
    if (existingOwner && !choices.length) choices.push([existingOwner, t('rvOrganization')]);
    const ownerId = selected.organizationId === undefined ? (existingOwner ?? choices[0]?.[0]) : selected.organizationId;
    owner = select('save-owner', choices, ownerId || (destinations.allowPersonal ? '' : choices[0]?.[0]));
    owner.disabled = !!existingOwner;
    const folders = [['', t('rvNoFolder')], ...destinations.folders.map(f => [f.id, f.name])];
    if (selected.folderId && !folders.some(([id]) => id === selected.folderId)) folders.push([selected.folderId, t('rvCurrentFolder')]);
    folder = select('save-folder', folders, selected.folderId);
    const box = h('div', { className: 'review-collections', role: 'group', ariaLabel: t('rvCollections') });
    function drawCollections(selectedIds, useDefault = true) {
      transferLabel.hidden = !(item && !existingOwner && owner.value);
      confirmTransfer.required = !transferLabel.hidden;
      confirmTransfer.checked = false;
      const collections = destinations.collections.filter(c => c.organizationId === owner.value);
      const sharedOnly = !!item?.collectionIds?.length && item.collectionIds.every(id => collections.some(c => c.id === id && c.type === 0));
      const visible = collections.filter(c => selectedIds.includes(c.id) || (!c.readOnly && !(sharedOnly && c.type === 1)))
        .sort((a, b) => Number(b.type === 1) - Number(a.type === 1));
      if (useDefault && !selectedIds.length && !existingOwner) {
        const writable = visible.filter(c => !c.readOnly);
        const defaultCollection = writable.length === 1 ? writable[0] : !destinations.allowPersonal &&
          available.find(org => org.id === owner.value)?.requiresOwnership && writable.find(c => c.myItems);
        if (defaultCollection) selectedIds = [defaultCollection.id];
      }
      selectedCollections = visible.map(c => {
        const el = check('', selectedIds.includes(c.id));
        el.disabled = c.readOnly || hidden;
        return { id: c.id, el, label: checkedField(c.myItems ? t('vaultMyItems') : c.name, el) };
      });
      // A cached item may reference a collection absent from this user's sync.
      for (const id of selectedIds.filter(id => !visible.some(c => c.id === id))) {
        const el = check('', true); el.disabled = true;
        selectedCollections.push({ id, el, label: checkedField(t('rvRestrictedCollection'), el) });
      }
      box.hidden = !owner.value;
      box.replaceChildren(h('span', { className: 'review-label' }, t('rvCollections')),
        ...selectedCollections.map(c => c.label), ...(!selectedCollections.length && owner.value ? [h('p', { className: 'muted' }, t('rvNoCollections'))] : []));
    }
    owner.addEventListener('change', () => { drawCollections([]); remember(); });
    drawCollections(selected.collectionIds || [], !selected.restored);
    const showOwner = !hideSinglePersonalOwner || existingOwner || !destinations.allowPersonal || choices.length > 1;
    placement.hidden = !showOwner && filingOnly;
    placement.replaceChildren(...[showOwner && field(t('rvOwner'), owner), box, transferLabel,
      !filingOnly && field(t('rvFolder'), folder)].filter(Boolean));
  }
  drawPlacement(selection);
  return {
    node: placement,
    folderField: () => field(t('rvFolder'), folder),
    setOptions(next) { destinations = next; drawPlacement({}); },
    read() {
      return {
        folderId: folder.value || null,
        organizationId: owner.value || null,
        collectionIds: selectedCollections.filter(c => c.el.checked).map(c => c.id).sort(),
      };
    },
  };
}
