import { withStateLock } from '../auth/account-state.js';

const api = globalThis.browser ?? chrome;
const permission = { permissions: ['privacy'] };
const pendingKey = 'browserAutofillPermissionRequest';
const overrideKey = 'browserAutofillOverride';
const lock = 'bwlite:browser-autofill';
export const isFirefox = api.runtime.getURL('').startsWith('moz-extension:');

function settings() {
  const services = api.privacy?.services;
  const supported = [services?.passwordSavingEnabled];
  if (!isFirefox) supported.push(services?.autofillAddressEnabled, services?.autofillCreditCardEnabled);
  return supported.every(Boolean) ? supported : [];
}

const owned = ({ levelOfControl }) => levelOfControl === 'controlled_by_this_extension';
const canSet = details => owned(details) || details.levelOfControl === 'controllable_by_this_extension';
const overridden = details => owned(details) && details.value === false;

export function browserAutofillState() {
  return withStateLock(async () => {
    const granted = await api.permissions.contains(permission);
    if (!granted) return { granted };
    const controls = settings();
    if (!controls.length) return { granted, issue: 'browserAutofillUnavailable' };
    const details = await Promise.all(controls.map(control => control.get({})));
    const { [overrideKey]: applied } = await api.storage.local.get(overrideKey);
    const enabled = details.every(overridden);
    // A newer extension can temporarily hide even an override we still hold.
    const partial = !enabled && (!!applied || details.some(owned));
    const issue = details.every(canSet) ? undefined : 'browserAutofillControlledElsewhere';
    return { granted, enabled, partial, issue };
  }, lock);
}

export async function requestBrowserAutofillPermission() {
  // Start the write and the permission request in the same user gesture. The
  // background can finish the change even if Firefox closes the toolbar popup.
  const expires = Date.now() + 5 * 60_000;
  const queued = api.storage.session.set({ [pendingKey]: expires });
  let granted = false;
  try {
    [granted] = await Promise.all([api.permissions.request(permission), queued]);
    return granted;
  } finally {
    if (!granted) {
      const { [pendingKey]: current } = await api.storage.session.get(pendingKey);
      if (current === expires) await api.storage.session.remove(pendingKey);
    }
  }
}

export function setBrowserAutofillOverride(enabled, fromPermissionEvent = false) {
  return withStateLock(async () => {
    if (fromPermissionEvent) {
      const { [pendingKey]: expires } = await api.storage.session.get(pendingKey);
      if (!(expires > Date.now())) return;
    }
    await api.storage.session.remove(pendingKey);
    if (!await api.permissions.contains(permission)) return 'browserAutofillPermissionDenied';
    const controls = settings();
    if (!controls.length) return 'browserAutofillUnavailable';
    if (!enabled) {
      for (const control of controls) await control.clear({});
      await api.storage.local.remove(overrideKey);
      return;
    }

    const before = await Promise.all(controls.map(control => control.get({})));
    if (!before.every(canSet)) return 'browserAutofillControlledElsewhere';
    if (before.every(overridden)) return;
    const { [overrideKey]: alreadyManaged } = await api.storage.local.get(overrideKey);
    await api.storage.local.set({ [overrideKey]: true });
    const changed = [];
    let applied = false;
    try {
      for (const [index, control] of controls.entries()) {
        if (overridden(before[index])) continue;
        await control.set({ value: false });
        changed.push([control, before[index]]);
      }
      const after = await Promise.all(controls.map(control => control.get({})));
      applied = after.every(overridden);
      if (!applied) return 'browserAutofillControlledElsewhere';
    } finally {
      if (!applied) {
        for (const [control, previous] of changed) {
          if (owned(previous)) await control.set({ value: previous.value });
          else await control.clear({});
        }
        if (!alreadyManaged) await api.storage.local.remove(overrideKey);
      }
    }
  }, lock);
}

export function browserAutofillSettingsUrl() {
  if (isFirefox) return 'https://bitwarden.com/help/disable-browser-autofill/#manually-from-your-browser-settings';
  const userAgent = navigator.userAgent;
  if (userAgent.includes('Edg/')) return 'edge://settings/autofill/passwords/settings';
  if (userAgent.includes('OPR/')) return 'opera://settings/autofill';
  if (userAgent.includes('Vivaldi/')) return 'vivaldi://settings/autofill';
  return 'chrome://password-manager/settings';
}
