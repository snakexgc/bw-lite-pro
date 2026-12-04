import { browserAutofillSettingsUrl, browserAutofillState, isFirefox, requestBrowserAutofillPermission } from '../autofill/browser-settings.js';
import { t } from '../i18n/messages.js';
import { h, run } from './dom.js';

export function defaultPasswordManagerSetting() {
  const id = 'setting-defaultPasswordManager';
  const err = h('p', { className: 'err settings-hint', role: 'alert' });
  let state = {};
  const refresh = async () => {
    state = await browserAutofillState();
    if (state.issue) err.textContent = t(state.issue);
  };
  const render = () => {
    input.checked = !!(state.enabled || state.partial);
    input.indeterminate = !!state.partial;
    input.disabled = state.issue === 'browserAutofillUnavailable';
  };
  const input = h('input', { id, type: 'checkbox', onchange: async () => {
    const enabled = input.checked;
    const focused = document.activeElement === input;
    await run(input, err, async () => {
      if (enabled && !state.granted && !await requestBrowserAutofillPermission()) {
        err.textContent = t('browserAutofillPermissionDenied');
        return;
      }
      const result = await chrome.runtime.sendMessage({ bwliteBrowserAutofill: enabled });
      await refresh();
      if (!result) err.textContent = t('browserAutofillUpdateFailed');
      else if (result.issue) err.textContent = t(result.issue);
    });
    render();
    if (focused && input.isConnected && document.activeElement === document.body) input.focus();
  } });
  const url = browserAutofillSettingsUrl();
  const hint = h('p', { id: `${id}-hint`, className: 'settings-hint' },
    t(isFirefox ? 'defaultPasswordManagerFirefoxHint' : 'defaultPasswordManagerHint'), ' ',
    h('a', { href: url, target: '_blank', rel: 'noreferrer', onclick: async (event) => {
      event.preventDefault();
      try { await chrome.tabs.create({ url }); }
      catch { err.textContent = t('browserAutofillSettingsOpenFailed'); }
    } }, t(isFirefox ? 'browserAutofillSettingsHelp' : 'manageBrowserAutofillSettings')));
  input.setAttribute('aria-describedby', hint.id);
  void run(input, err, refresh).then(render);
  return h('div', { className: 'settings-browser-autofill' },
    h('label', { className: 'check settings-check' }, input, t('defaultPasswordManager')), hint, err);
}
