import { linkedFields } from '../vault/item-types.js';
import { savedSites } from '../vault/login-review-draft.js';
import { loginReviewPlacement } from './login-review-placement.js';
import { editorSection } from './editor-layout.js';

// The captured form and the vault item have different lifetimes. Return only
// changed vault fields so an unrelated edit never copies a saved secret to a draft.
export function loginReviewFields({ h, field: wrapField, t, item, values, capturedUrl, options,
  remember = () => {}, manual = false, cipherType = 1, requireTotp = false }) {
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
      restore: values => { rows.splice(0, rows.length, ...values.map(make)); draw(); },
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
    // Keep an existing Bitwarden rule with its row when the address moves or changes.
    return { first: uri, index: i => { uri.id = i === 0 ? 'save-url' : 'save-url-' + (i + 1); },
      node: field(t('loginWebsite'), uri),
      read: () => ({ uri: uri.value, match: data.match ?? null, sourceIndex: data.sourceIndex ?? null }) };
  }, blankUri, 1);

  const hidden = item?.viewPassword === false;
  const filingOnly = manual && item?.raw?.edit === false;
  const totp = input('save-totp', saved('totp', ''), 'password');
  totp.disabled = hidden;
  totp.required = requireTotp;
  totp.placeholder = t(hidden ? 'orgHidden' : 'totpPlaceholder');
  const showTotp = action(t('show'), () => {
    totp.type = totp.type === 'password' ? 'text' : 'password';
    showTotp.textContent = t(totp.type === 'password' ? 'show' : 'hidePassword');
  }, { ariaControls: totp.id, className: 'reveal' });
  const notes = h('textarea', { id: 'save-notes', rows: 3, value: saved('notes', '') });
  const favorite = check('save-favorite', saved('favorite', false));
  const reprompt = check('save-reprompt', saved('reprompt', false));
  const removePasskey = check('save-remove-passkey', values.removePasskey);
  const links = linkedFields(cipherType).map(([id, label]) => [id, t(label)]);
  const fieldTypes = ['rvText', 'rvHidden', 'rvBoolean', ...(links.length ? ['rvLinked'] : [])].map((key, i) => [i, t(key)]);
  const freshField = () => ({ name: '', type: 0, value: '', linkedId: null });
  const fields = repeat(t('rvCustom'), t('rvAddField'), manual ? item?.fields || [] : saved('fields', []), data => {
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

  const placement = loginReviewPlacement({
    h, t, field, select, check, checkedField, item, options, hidden, filingOnly, remember,
    hideSinglePersonalOwner: manual,
    selection: { organizationId: saved('organizationId', undefined), folderId: saved('folderId', null),
      collectionIds: saved('collectionIds', []), restored: manual && Object.hasOwn(values, 'collectionIds') },
  });
  const initialCustom = item?.fields || [];
  // A legacy boolean or empty field may have a different wire representation.
  // Only replace the custom fields if the user actually changes the controls.
  const initialControls = fields.read();
  if (manual && values.fields) fields.restore(values.fields);
  const favoriteField = checkedField(t('rvFavorite'), favorite);
  notes.ariaLabel = t('notes');
  const notesField = cipherType !== 2 && wrapField(t('notes'), notes);
  const repromptField = checkedField(t('rvReprompt'), reprompt);
  const passkeyFields = [
    ...(item?.passkeyDetails || []).flatMap(p => [
      field(t('passkeyWebsite'), h('input', { readOnly: true, value: p.rpId })),
      field(t('passkeyUsername'), h('input', { readOnly: true, value: p.userName })),
    ]),
    item?.passkeyCreatedAt && field(t('rvPasskeyCreated'), h('input', { readOnly: true,
      value: new Date(item.passkeyCreatedAt).toLocaleString(document.documentElement.lang || undefined) })),
    item?.hasPasskey && !hidden && checkedField(t('rvRemovePasskey'), removePasskey),
  ];
  return {
    websites: websites.node,
    editor: manual ? {
      favorite: !filingOnly && favoriteField,
      placement: placement.node,
      personalFiling: filingOnly && editorSection(t('vaultPersonalFiling'), favoriteField, placement.folderField()),
      credentials: cipherType === 1 && [h('div', { className: 'review-password' },
        h('label', { htmlFor: totp.id }, t('editorAuthenticatorKey')), h('div', { className: 'inline' }, totp, !hidden && showTotp)),
        ...passkeyFields],
      sections: [
        cipherType === 1 && editorSection(t('editorWebsites'), null, websites.node),
        editorSection(t(cipherType === 2 ? 'notes' : 'editorAdditionalOptions'), null,
          cipherType === 2 ? notes : notesField, repromptField),
        editorSection(t('rvCustom'), null, fields.node),
      ],
    } : null,
    sections: !manual && [
      section(t('rvDetails'), h('div', { className: 'inline' }, field(t('totpLabel'), totp), !hidden && showTotp),
        notesField, favoriteField, repromptField, ...passkeyFields),
      section(t('rvFiling'), placement.node),
      section(t('rvCustom'), fields.node),
    ],
    setOptions: placement.setOptions,
    readPlacement: placement.read,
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
      const { folderId, organizationId, collectionIds } = placement.read();
      changed('folderId', folderId, item?.folderId ?? null);
      changed('organizationId', organizationId, item?.organizationId ?? null);
      changed('collectionIds', collectionIds, [...(item?.collectionIds || [])].sort());
      return result;
    },
  };
}
