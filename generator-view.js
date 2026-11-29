import { generate, generatorDefaults, requiredPasswordType, policyMinimums, applyMinimums } from './generator.js';
import { t } from './i18n/messages.js';

const modes = { password: 'password', passphrase: 'genPassphrase', username: 'username' };
const privateInputs = new Set(['email', 'domain', 'website']);
const errors = {
  noCharacters: 'genNoCharacters', passwordTooShort: 'genTooShort', invalidEmail: 'genInvalidEmail',
  invalidDomain: 'genInvalidDomain', invalidWebsite: 'genInvalidWebsite', invalidOptions: 'genInvalidOptions',
};

function initialOptions(preferences, website) {
  const options = {};
  for (const [mode, defaults] of Object.entries(generatorDefaults)) {
    options[mode] = { ...defaults };
    for (const [key, value] of Object.entries(defaults)) {
      const saved = preferences?.[mode]?.[key];
      if (!privateInputs.has(key) && typeof saved === typeof value) options[mode][key] = saved;
    }
  }
  options.username.website = website || '';
  return options;
}

export function createGeneratorView({ h, state, website, policies, savePreferences, getHistory, addHistory, markCopied, clearHistory,
  copyText = value => navigator.clipboard.writeText(value) }) {
  const options = state.options ??= initialOptions(state.preferences, website);
  let mode = Object.hasOwn(modes, state.preferences?.mode) ? state.preferences.mode : 'password';
  const forced = requiredPasswordType(policies);
  if (forced && mode !== 'username') mode = forced;
  const limits = Object.fromEntries(Object.keys(modes).map(m => [m, policyMinimums(m, policies)]));
  for (const m of Object.keys(modes)) options[m] = applyMinimums(options[m], limits[m]);
  let preview;
  const historyIcons = new Map();
  const root = h('div', { className: 'generator' });
  const controls = h('div', { className: 'generator-controls' });
  const result = h('output', { className: 'generator-result', ariaLabel: t('genValue'), ariaLive: 'off' });
  const feedback = h('div', { role: 'status', className: 'generator-feedback' });
  const alert = h('div', { role: 'alert', className: 'generator-alert' });
  const button = (text, onclick, className = '') => h('button', { type: 'button', className, onclick }, text);
  const copyButton = button(t('genCopy'), () => copy(preview, copyButton), 'primary');

  function saveOptions() {
    const prefs = { ...state.preferences, mode };
    if (mode === 'username') {
      // Keep the address fields out of saved preferences.
      const { type, capitalize, includeNumber, aliasType } = options.username;
      prefs.username = { type, capitalize, includeNumber, aliasType };
    } else if (preview) {
      // An unfinished number or invalid combination stays in this popup's draft.
      prefs[mode] = { ...options[mode] };
    }
    state.preferences = prefs;
    if (savePreferences) Promise.resolve(savePreferences(prefs)).catch(() => {
      if (root.isConnected) alert.textContent = t('genPreferencesError');
    });
  }

  function regenerate() {
    feedback.textContent = '';
    alert.textContent = '';
    try {
      const belowMinimum = [...controls.querySelectorAll('input[type=number]')].find(el => !el.disabled && el.validity.rangeUnderflow);
      if (belowMinimum) throw new RangeError('invalidOptions');
      const entry = { id: crypto.randomUUID(), value: generate(mode, options[mode], policies), mode, createdAt: Date.now() };
      preview = entry;
      addHistory(entry).catch(() => {
        if (preview === entry && root.contains(result)) alert.textContent = t('genHistoryWriteError');
      });
    } catch (error) {
      preview = null;
      const number = [...controls.querySelectorAll('input[type=number]')].find(el => !el.disabled && (!el.value || !el.validity.valid));
      alert.textContent = number ? t('genNumberRange', number.min, number.max) : t(errors[error?.code] || 'genInvalidOptions');
    }
    result.textContent = preview?.value || '';
    copyButton.disabled = !preview;
  }

  function setCopyStatus(icon, copied) {
    icon.className = 'generator-history-status';
    let label = 'genHistoryNotCopied';
    if (copied === true) {
      icon.classList.add('is-copied');
      label = 'genHistoryCopied';
    } else if (copied !== false) {
      icon.classList.add('is-unknown');
      label = 'genHistoryUnknown';
    }
    icon.title = icon.ariaLabel = t(label);
  }

  async function copy(entry, action) {
    if (!entry || action.disabled) return;
    action.disabled = true;
    feedback.textContent = '';
    alert.textContent = '';
    let copied = true;
    try {
      await copyText(entry.value);
    } catch {
      copied = null;
    }
    const isCurrent = () => root.contains(action) && (action !== copyButton || preview === entry);
    if (isCurrent()) {
      if (copied) feedback.textContent = t('copied');
      else alert.textContent = t('genCopyError');
    }
    try {
      await markCopied(entry.id, copied);
    } catch {
      if (copied && isCurrent()) alert.textContent = t('genHistoryCopyStatusError');
      copied = null;
    }
    const icon = historyIcons.get(entry.id);
    if (icon) setCopyStatus(icon, copied);
    if (isCurrent()) action.disabled = false;
  }

  const row = (label, control) => h('label', { className: 'generator-field' }, h('span', {}, label), control);
  function update(key, value) {
    options[mode][key] = value;
    if (key === 'digits' || key === 'special') {
      const minimum = key === 'digits' ? 'minDigits' : 'minSpecial';
      const input = controls.querySelector(`[name="${minimum}"]`);
      if (!value && (!input.value || !input.validity.valid)) {
        options.password[minimum] = state.preferences?.password?.[minimum] ?? generatorDefaults.password[minimum];
        input.value = options.password[minimum];
      }
      input.disabled = !value;
    }
    if (key === 'type' || key === 'aliasType') {
      showOptions();
      controls.querySelector(`[name="${key}"]`).focus();
    }
    regenerate();
    if (!privateInputs.has(key)) saveOptions();
  }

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

  function showOptions() {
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

  function chooseMode(next) {
    mode = next;
    showOptions();
    regenerate();
    saveOptions();
  }

  function showGenerator(focusHistory = false) {
    historyIcons.clear();
    const historyButton = button(t('genHistory'), () => showHistory(true), 'link generator-history-link');
    const modePicker = h('div', { role: 'group', className: 'generator-modes', ariaLabel: t('genType') },
      Object.entries(modes).map(([value, message]) => h('label', {},
        h('input', { type: 'radio', name: 'generator-mode', value, checked: mode === value, disabled: !!forced && value !== 'username' && value !== forced, onchange: () => chooseMode(value) }),
        h('span', {}, t(message)))));
    root.replaceChildren(h('h2', { className: 'generator-title' }, t('navGenerator')), modePicker,
      h('div', { className: 'generator-preview' }, result,
        h('div', { className: 'generator-actions' }, copyButton, button(t('genRegenerate'), regenerate))),
      alert, feedback, controls, historyButton);
    showOptions();
    regenerate();
    if (focusHistory) historyButton.focus();
  }

  async function showHistory(focusBack = false) {
    historyIcons.clear();
    const back = button(t('genBack'), () => showGenerator(true), 'link');
    const list = h('ul', { className: 'generator-history-list' });
    const empty = h('p', { className: 'muted' }, t('genLoadingHistory'));
    const actions = h('div', { className: 'generator-history-actions' });
    feedback.textContent = '';
    alert.textContent = '';
    root.replaceChildren(h('div', { className: 'generator-history-heading' }, h('h2', {}, t('genHistory')), back),
      empty, list, actions, alert, feedback);
    if (focusBack) back.focus();

    let entries;
    try { entries = await getHistory(); } catch {
      if (list.isConnected) {
        empty.hidden = true;
        alert.textContent = t('genHistoryReadError');
        actions.append(button(t('genRetry'), () => showHistory(true)));
      }
      return;
    }
    if (!list.isConnected) return;
    empty.hidden = entries.length > 0;
    empty.textContent = t('genEmptyHistory');
    const date = new Intl.DateTimeFormat(document.documentElement.lang || undefined, { dateStyle: 'medium', timeStyle: 'short' });
    for (const entry of entries) {
      const icon = h('span', { role: 'img' });
      setCopyStatus(icon, entry.copied);
      historyIcons.set(entry.id, icon);
      const action = button(t('genCopy'), () => copy(entry, action), 'quiet');
      list.append(h('li', {}, h('div', {}, h('span', { className: 'generator-history-value' }, entry.value),
        h('small', {}, date.format(entry.createdAt))), h('span', { className: 'generator-history-copy' }, icon, action)));
    }
    if (entries.length) {
      const clear = button(t('genClearHistory'), () => {
        const confirm = button(t('genClear'), async () => {
          confirm.disabled = cancel.disabled = true;
          try {
            await clearHistory();
            preview = undefined;
            if (list.isConnected) await showHistory(true);
          } catch {
            if (list.isConnected) {
              alert.textContent = t('genHistoryClearError');
              confirm.disabled = cancel.disabled = false;
            }
          }
        }, 'danger');
        const cancel = button(t('cancel'), () => { actions.replaceChildren(clear); clear.focus(); });
        actions.replaceChildren(h('span', {}, t('genConfirmClear')), cancel, confirm);
        cancel.focus();
      });
      actions.append(clear);
    }
  }

  showGenerator();
  return root;
}
