import { t } from '../i18n/messages.js';
import { displayTotp } from '../platform/totp.js';
import { popup } from './state.js';
import { itemIsCurrent, loadItem } from './vault-actions.js';

const seconds = () => Math.floor(Date.now() / 1000);
const valid = (value, now = seconds()) => value && now >= value.expires - value.period && now < value.expires;

// Keep the seed inside this operation. A copy or render can cross a period
// boundary while the browser is reading storage or checking the session.
export async function readCodes(item, includeNext = false) {
  const key = popup.keys[item.a], view = popup.viewVersion;
  const { totp } = await loadItem(item, 'totp');
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = await displayTotp(totp, Date.now(), includeNext);
    if (!await itemIsCurrent(item, key) || view !== popup.viewVersion) throw new Error(t('loginUnavailable'));
    if (valid(result)) return result;
  }
  throw new Error(t('badTotp'));
}

// The vault's inline buttons and the Codes tab share one clock. Start it
// only for intersecting rows and align updates to the system clock.
const visible = new Set();
let observer, timer;

function schedule() {
  if (timer || !visible.size || document.hidden) return;
  timer = setTimeout(() => {
    timer = undefined;
    for (const row of visible) row._tick();
    schedule();
  }, 1000 - Date.now() % 1000);
}

document.addEventListener('visibilitychange', () => {
  for (const row of visible) document.hidden ? row._hide() : row._tick();
  schedule();
});

export function clearTotps() {
  clearTimeout(timer);
  timer = undefined;
  observer?.disconnect();
  observer = undefined;
  for (const row of visible) row._hide();
  visible.clear();
}

export function watchTotp(row, item, includeNext, render, conceal) {
  let value, pending, retryAt = 0, generation = 0;
  row._hide = () => {
    generation++;
    value = undefined;
    pending = false;
    retryAt = 0;
    render(null);
    if (conceal) {
      visible.delete(row);
      observer?.unobserve(row);
      conceal();
    }
  };
  row._tick = async () => {
    if (!visible.has(row) || document.hidden || Date.now() < retryAt) return;
    const now = seconds();
    if (!valid(value, now)) {
      if (value) {
        // The displayed preview is already valid for the adjacent interval.
        // Promote it while storage is read, but never after a skipped interval or clock rewind.
        const { next, period, expires } = value;
        value = next && now >= expires && now < expires + period
          ? { code: next, period, expires: expires + period } : undefined;
        render(value || null, value ? value.expires - now : 0, 'refresh');
      }
      if (pending) return;
      const before = generation;
      pending = true;
      try {
        const fresh = await readCodes(item, includeNext);
        if (before !== generation || !row.isConnected) return;
        value = fresh;
      } catch {
        if (before === generation && row.isConnected) {
          value = undefined;
          render(null, 0, 'error');
          retryAt = Date.now() + 30000;
        }
        return;
      } finally {
        if (before === generation) pending = false;
      }
    }
    render(value, value.expires - seconds());
  };
  observer ??= new IntersectionObserver((entries, source) => {
    if (observer !== source) return;
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting && target.isConnected) {
        visible.add(target);
        target._tick();
      } else if (visible.delete(target)) target._hide();
    }
    schedule();
  });
  observer.observe(row);
  return () => generation;
}
