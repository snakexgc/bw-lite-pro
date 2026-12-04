import { t } from '../i18n/messages.js';

export function showGeneratorOptions(controls, { h, mode, options, limits, update }) {
  const row = (label, control) => h('label', { className: 'generator-field' }, h('span', {}, label), control);
  const checkbox = (key, label, description) => h('label', { className: 'generator-check', title: description },
    h('input', { type: 'checkbox', name: key, checked: options[mode][key], disabled: limits[mode][key] === true, ariaDescription: description,
      onchange: e => update(key, e.target.checked) }), label);
  const number = (key, label, min, max, disabled = false) => row(t(label),
    h('input', { type: 'number', name: key, value: options[mode][key], min: Math.max(min, limits[mode][key] || 0), max, step: 1, disabled,
      oninput: e => update(key, e.target.valueAsNumber) }));
  const textField = (key, label, type = 'text') => row(t(label),
    h('input', { type, name: key, autocomplete: 'off', spellcheck: false, value: options[mode][key], maxLength: key === 'separator' ? 1 : null,
      oninput: e => update(key, e.target.value) }));
  const select = (key, label, choices) => row(t(label), h('select', { name: key, onchange: e => update(key, e.target.value) },
    choices.map(([value, message]) => h('option', { value, selected: options[mode][key] === value }, t(message)))));

  if (mode === 'password') {
    controls.replaceChildren(number('length', 'genLength', 5, 128),
      h('fieldset', { className: 'generator-characters' }, h('legend', {}, t('genInclude')),
        h('div', {}, checkbox('uppercase', 'A–Z', t('genUppercase')), checkbox('lowercase', 'a–z', t('genLowercase')),
          checkbox('digits', '0–9', t('genDigits')), checkbox('special', '!@#$%^&*', t('genSpecial')))),
      h('div', { className: 'generator-minimums' },
        number('minDigits', 'genMinDigits', 0, 9, !options.password.digits),
        number('minSpecial', 'genMinSpecial', 0, 9, !options.password.special)),
      checkbox('avoidAmbiguous', t('genAvoidAmbiguous')));
  } else if (mode === 'passphrase') {
    controls.replaceChildren(number('words', 'genWords', 3, 20), textField('separator', 'genSeparator'),
      checkbox('capitalize', t('genCapitalize')), checkbox('includeNumber', t('genIncludeNumber')));
  } else {
    const usernameType = select('type', 'genUsernameType', [
      ['word', 'genRandomWord'], ['plus', 'genPlusEmail'], ['catchall', 'genCatchall'],
    ]);
    if (options.username.type === 'word') {
      controls.replaceChildren(usernameType, checkbox('capitalize', t('genCapitalize')), checkbox('includeNumber', t('genIncludeNumber')));
    } else {
      const aliasType = select('aliasType', 'genAliasType', [['random', 'genRandom'], ['website', 'genWebsiteName']]);
      const address = options.username.type === 'plus' ? textField('email', 'genEmail', 'email') : textField('domain', 'genDomain');
      controls.replaceChildren(usernameType, address, aliasType);
      if (options.username.aliasType === 'website') controls.append(textField('website', 'genWebsite'));
    }
  }
}
