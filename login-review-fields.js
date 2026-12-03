import { linkedFields } from './vault/item-types.js';
const savedSites = (item, capturedUrl) => item ? (item.uris ?? []).map((uri, i) => ({ uri, match: item.m?.[i] ?? null, sourceIndex: i }))
  : [{ uri: capturedUrl, match: null, sourceIndex: null }];

export function normalizeLoginReviewDraft(values, item, capturedUrl) {
  const { autofillOnPageLoad, httpAuthenticationEnabled, ...result } = values || {};
  if (!Array.isArray(result.uris)) return result;
  const saved = item ? savedSites(item, capturedUrl) : [];
  const remaining = new Set(saved.map(site => site.sourceIndex));
  const rows = result.uris.map(site => ({ uri: site.uri, match: null, sourceIndex: null }));
  const assign = (i, index) => {
    if (remaining.delete(index)) Object.assign(rows[i], { match: saved[index].match, sourceIndex: index });
  };
  // New drafts identify the original row even when it moves, is renamed, or
  // takes another row's URL. A newly added website uses the default rule.
  const legacy = [];
  result.uris.forEach((site, i) => {
    if (Object.hasOwn(site, 'sourceIndex')) assign(i, site.sourceIndex);
    else legacy.push(i);
  });
  // Old drafts had no row identity. Reserve surviving URLs first, then pair
  // renamed rows by their prior rule and position. Never import a draft rule.
  for (const i of legacy) {
    const site = result.uris[i], same = [...remaining].filter(n => saved[n].uri === site.uri);
    assign(i, same.find(n => saved[n].match === site.match) ?? same[0]);
  }
  for (const i of legacy) {
    if (rows[i].sourceIndex !== null) continue;
    const sameRule = [...remaining].filter(n => saved[n].match === result.uris[i].match);
    assign(i, sameRule.includes(i) ? i : sameRule[0]);
  }
  for (const i of legacy) if (rows[i].sourceIndex === null) assign(i, remaining.has(i) ? i : remaining.values().next().value);
  result.uris = rows;
  return result;
}

// The captured form and the vault item have different lifetimes. Return only
// changed vault fields so an unrelated edit never copies a saved secret to a draft.
export function loginReviewFields({ h, field: wrapField, t, item, values, capturedUrl, options,
  remember = () => {}, manual = false, showAutofill = false, cipherType = 1 }) {
  const field = (label, control) => {
    control.ariaLabel = label;
    return wrapField(label, control);
  };
  const input = (id, value, type = 'text') => h('input', { id, type, value: value ?? '', spellcheck: false });
  const select = (id, choices, value) => {
    const el = h('select', { id }, choices.map(([v, label]) => h('option', { value: String(v) }, label)));
    el.value = String(value ?? '');
    return el;
  };
  const check = (id, checked) => h('input', { id, type: 'checkbox', checked: !!checked });
  const checkedField = (label, el) => h('label', { className: 'check' }, el, label);
  const section = (label, ...body) => h('details', { className: 'review-section' },
    h('summary', {}, label), h('div', { className: 'review-fields' }, ...body));
  const action = (label, fn, props = {}) => h('button', { type: 'button', onclick: fn, ...props }, label);
  const saved = (key, fallback) => Object.hasOwn(values, key) ? values[key] : item?.[key] ?? fallback;

  // Keep the nodes, including unsaved input, when a row moves.
  function repeat(label, addLabel, initial, make, makeEmpty, minimum = 0) {
    const list = h('div', { className: 'review-rows' });
    const rows = initial.map(make);
    function draw(focus) {
      list.replaceChildren(...rows.map((row, i) => {
        row.index?.(i);
        const move = delta => {
          const j = i + delta;
          [rows[i], rows[j]] = [rows[j], rows[i]];
          draw(row); remember();
        };
        return h('div', { className: 'review-row' }, row.node,
          h('div', { className: 'review-row-actions' },
            !row.locked && rows.length > 1 && action(t('rvUp'), () => move(-1), { disabled: i === 0 }),
            !row.locked && rows.length > 1 && action(t('rvDown'), () => move(1), { disabled: i === rows.length - 1 }),
            !row.locked && rows.length > minimum && action(t('rvRemove'), () => {
              rows.splice(i, 1); draw(rows[i] || rows[i - 1]); remember();
            })));
      }));
      focus?.first.focus();
    }
    const add = action(addLabel, () => { const row = make(makeEmpty()); rows.push(row); draw(row); remember(); });
    draw();
    return { node: h('div', { className: 'review-list', role: 'group', ariaLabel: label }, list, add),
      read: () => rows.map(row => row.read()) };
  }

  const originalUris = savedSites(item, capturedUrl);
  // Old queued four-field drafts can already contain a corrected website.
  let startingUris = values.uris || originalUris;
  if (!values.uris && values.url && values.url !== capturedUrl) {
    const existing = originalUris.findIndex(row => row.uri === capturedUrl);
    if (existing >= 0) startingUris = originalUris.map((row, i) => i === existing ? { ...row, uri: values.url } : row);
    else if (!originalUris.some(row => row.uri === values.url)) startingUris = [...originalUris, { uri: values.url, match: null, sourceIndex: null }];
  }
  const blankUri = () => ({ uri: '', match: null, sourceIndex: null });
  const websites = repeat(t('loginWebsite'), t('rvAddWebsite'), startingUris.length ? startingUris : [blankUri()], data => {
    const uri = input('', data.uri);
    const match = manual && select('', [['', t('matchDefault')], ...['matchDomain', 'matchHost', 'matchStartsWith',
      'matchExact', 'matchRegex', 'matchNever'].map((label, i) => [i, t(label)])], data.match);
    return { first: uri, index: i => { uri.id = i === 0 ? 'save-url' : 'save-url-' + (i + 1); },
      node: h('div', { className: 'review-fields' }, field(t('loginWebsite'), uri), match && field(t('uriMatchDetection'), match)),
      read: () => ({ uri: uri.value, match: match ? (match.value === '' ? null : Number(match.value)) : data.match ?? null,
        sourceIndex: data.sourceIndex ?? null }) };
  }, blankUri, 1);

  const hidden = item?.viewPassword === false;
  const filingOnly = manual && item?.raw?.edit === false;
  const totp = input('save-totp', saved('totp', ''), 'password');
  totp.disabled = hidden;
  totp.placeholder = t(hidden ? 'orgHidden' : 'totpPlaceholder');
  const showTotp = action(t('show'), () => {
    totp.type = totp.type === 'password' ? 'text' : 'password';
    showTotp.textContent = t(totp.type === 'password' ? 'show' : 'hidePassword');
  }, { ariaControls: totp.id, className: 'reveal' });
  const notes = h('textarea', { id: 'save-notes', rows: 3, value: saved('notes', '') });
  const favorite = check('save-favorite', saved('favorite', false));
  const reprompt = check('save-reprompt', saved('reprompt', false));
  const removePasskey = check('save-remove-passkey', values.removePasskey);
  const autofill = manual && showAutofill && select('save-autofill', [['', t('matchDefault')],
    ['true', t('autofillYes')], ['false', t('autofillNo')]], item?.autofillOnPageLoad);
  const links = linkedFields(cipherType).map(([id, label]) => [id, t(label)]);
  const fieldTypes = ['rvText', 'rvHidden', 'rvBoolean', ...(links.length ? ['rvLinked'] : [])].map((key, i) => [i, t(key)]);
  const freshField = () => ({ name: '', type: 0, value: '', linkedId: null });
  const fields = repeat(t('rvCustom'), t('rvAddField'), saved('fields', []), data => {
    const name = input('', data.name);
    if (hidden && data.type === 1) {
      name.readOnly = true;
      return { first: name, locked: true, node: h('div', { className: 'review-fields' },
        field(t('rvFieldName'), name), h('p', { className: 'muted' }, t('orgHidden'))), read: () => data };
    }
    const type = select('', hidden ? fieldTypes.filter(([id]) => id !== 1) : fieldTypes, data.type ?? 0);
    const value = input('', data.value);
    const checkbox = check('', data.value === 'true');
    const link = select('', links, data.linkedId ?? links[0]?.[0]);
    const container = h('div', {});
    const show = action(t('show'), () => {
      value.type = value.type === 'password' ? 'text' : 'password';
      show.textContent = t(value.type === 'password' ? 'show' : 'hidePassword');
    }, { className: 'reveal' });
    const draw = () => {
      value.type = type.value === '1' ? 'password' : 'text';
      show.textContent = t('show');
      container.replaceChildren(type.value === '2' ? checkedField(t('rvTrue'), checkbox)
        : type.value === '3' ? field(t('rvLinkedTo'), link)
        : h('div', { className: 'inline' }, field(t('rvValue'), value), type.value === '1' && show));
    };
    type.addEventListener('change', () => { draw(); remember(); });
    draw();
    return { first: name, node: h('div', { className: 'review-fields' }, field(t('rvFieldName'), name), field(t('rvFieldType'), type), container),
      read: () => ({ name: name.value, type: Number(type.value),
        value: type.value === '2' ? String(checkbox.checked) : type.value === '3' ? null : value.value,
        linkedId: type.value === '3' ? Number(link.value) : null }) };
  }, freshField);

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
    function drawCollections(selectedIds) {
      transferLabel.hidden = !(item && !existingOwner && owner.value);
      confirmTransfer.required = !transferLabel.hidden;
      confirmTransfer.checked = false;
      const collections = destinations.collections.filter(c => c.organizationId === owner.value);
      const sharedOnly = !!item?.collectionIds?.length && item.collectionIds.every(id => collections.some(c => c.id === id && c.type === 0));
      const visible = collections.filter(c => selectedIds.includes(c.id) || (!c.readOnly && !(sharedOnly && c.type === 1)))
        .sort((a, b) => Number(b.type === 1) - Number(a.type === 1));
      if (!selectedIds.length && !existingOwner) {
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
    drawCollections(selected.collectionIds || []);
    placement.replaceChildren(...[field(t('rvOwner'), owner), box, transferLabel, !filingOnly && field(t('rvFolder'), folder)].filter(Boolean));
  }
  drawPlacement({ organizationId: saved('organizationId', undefined), folderId: saved('folderId', null), collectionIds: saved('collectionIds', []) });
  const initialCustom = item?.fields || [];
  // A legacy boolean or empty field may have a different wire representation.
  // Only replace the custom fields if the user actually changes the controls.
  const initialControls = fields.read();
  return {
    websites: websites.node,
    personalFiling: filingOnly && section(t('vaultPersonalFiling'), field(t('rvFolder'), folder), checkedField(t('rvFavorite'), favorite)),
    sections: [
      section(t('rvDetails'), cipherType === 1 && h('div', { className: 'inline' }, field(t('totpLabel'), totp), !hidden && showTotp),
        field(t('notes'), notes), !filingOnly && checkedField(t('rvFavorite'), favorite), checkedField(t('rvReprompt'), reprompt),
        autofill && field(t('loginPageAutofill'), autofill),
        ...(item?.passkeyDetails || []).flatMap(p => [
          field(t('passkeyWebsite'), h('input', { readOnly: true, value: p.rpId })),
          field(t('passkeyUsername'), h('input', { readOnly: true, value: p.userName })),
        ]),
        item?.passkeyCreatedAt && field(t('rvPasskeyCreated'), h('input', { readOnly: true,
          value: new Date(item.passkeyCreatedAt).toLocaleString(document.documentElement.lang || undefined) })),
        item?.hasPasskey && !hidden && checkedField(t('rvRemovePasskey'), removePasskey)),
      section(t('rvFiling'), placement),
      section(t('rvCustom'), fields.node),
    ],
    setOptions(next) { destinations = next; drawPlacement({}); },
    read() {
      const result = {};
      function changed(key, value, original) {
        if (JSON.stringify(value) !== JSON.stringify(original)) result[key] = value;
      }
      changed('uris', websites.read(), originalUris);
      changed('fields', fields.read(), manual ? initialControls :
        initialCustom.map(f => ({ name: f.name, type: f.type, value: f.value, linkedId: f.linkedId ?? null })));
      changed('favorite', favorite.checked, !!item?.favorite);
      changed('reprompt', reprompt.checked, !!item?.reprompt);
      changed('totp', totp.value, item?.totp || '');
      changed('notes', notes.value, item?.notes || '');
      changed('removePasskey', removePasskey.checked, false);
      if (autofill) changed('autofillOnPageLoad', autofill.value === '' ? null : autofill.value === 'true', item?.autofillOnPageLoad ?? null);
      changed('folderId', folder.value || null, item?.folderId ?? null);
      changed('organizationId', owner.value || null, item?.organizationId ?? null);
      changed('collectionIds', selectedCollections.filter(c => c.el.checked).map(c => c.id).sort(), [...(item?.collectionIds || [])].sort());
      return result;
    },
  };
}
