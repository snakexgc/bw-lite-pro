import { withStateLock } from '../auth/account-state.js';
import { readSelected, sessionKeyBytes, stateVersion, vault } from './vault.js';
import { http, local, session } from './platform.js';
import * as bw from '../platform/bitwarden.js';
import { hasSavedOrigin } from './autofill.js';
import { clearPendingUpdate, enqueuePendingSave } from '../vault/pending-saves.js';

// Keep the username step across worker suspension and same-origin navigation.
// Messages from successive steps in one tab must see each other's completed storage writes.
const tabJobs = new Map();

function inTab(tabId, fn) {
  const job = (tabJobs.get(tabId) || Promise.resolve()).then(fn);
  const tail = job.catch(() => {});
  tabJobs.set(tabId, tail);
  tail.then(() => { if (tabJobs.get(tabId) === tail) tabJobs.delete(tabId); });
  return job;
}

// A lock may have finished in another window before its storage change event
// reaches the worker. Serialize the final check and the save handoff with it.
function storeOfferState(v, hostname, write, target) {
  return withStateLock(async () => {
    if (v.version !== stateVersion) return false;
    const accounts = target ? v.accounts.filter(a => a.id === target.a) : v.accounts;
    const cipher = target && `${target.a}:c:${target.id}`;
    const [current, open] = await Promise.all([
      local.get(cipher ? ['accounts', 'neverSave', cipher] : ['accounts', 'neverSave']), session.get(accounts.map(a => `${a.id}:key`)),
    ]);
    if (cipher && (!current[cipher] || current[cipher].edit === false || current[cipher].revisionDate !== target.rev)) return false;
    const eligible = accounts.filter(a => sessionKeyBytes(open[`${a.id}:key`]) &&
      current.accounts?.some(other => other.id === a.id && other.server === a.server && other.protectedKey === a.protectedKey));
    if (v.version !== stateVersion || !eligible.length || (Array.isArray(current.neverSave) && current.neverSave.includes(hostname))) return false;
    await write(eligible.map(a => a.id));
    return true;
  });
}

async function submitted(sender, credentials, submittedHref) {
  let { username, password, previousPassword } = credentials;
  const tabId = sender.tab.id, origin = new URL(sender.url).origin;
  const page = new URL(submittedHref ?? sender.url);
  if (page.origin !== origin) return;
  // A JavaScript submit handler can change history before the fallback sends.
  // Only the path can come from that snapshot. The browser supplies the origin.
  if (typeof credentials.loginPath === 'string' && credentials.loginPath.startsWith('/')) page.pathname = credentials.loginPath;
  if (typeof username !== 'string' || typeof password !== 'string' || (!password && !username)) return;
  const domain = bw.baseDomain(page.hostname);
  if (sender.frameId > 0 && (!http(sender.tab.url) || domain !== bw.baseDomain(new URL(sender.tab.url).hostname))) return;
  const slot = `pending:${tabId}`, now = Date.now();
  const { [slot]: old } = await session.get(slot);
  const previousStep = password && !username && !previousPassword && old && !old.key && old.origin === origin
    && old.frameId === sender.frameId && old.at <= now && now - old.at < 60e3 ? old : null;
  const registration = credentials.registration === true ||
    (credentials.ambiguousPasswordStep === true && previousStep?.registration === true);
  if (previousStep && !!previousStep.registration === registration) username = previousStep.username || '';
  if (old) await session.remove(slot);
  const v = await vault();
  if (!v.open || v.neverSave.includes(page.hostname)) return;
  if (!password) return storeOfferState(v, page.hostname, () => session.set({ [slot]: { at: now, username, origin, frameId: sender.frameId, registration } }));
  if (registration && previousPassword) return;

  // Save/update detection is independent of the autofill suggestion preference.
  const logins = v.items.filter(i => bw.matchesForSave(i, page.href, v.equiv.get(i.a)));
  // Filter by site and username before comparing passwords. Without an old
  // password, multiple matches cannot yield a safe update target.
  const candidates = registration ? logins.filter(i => (i.username || '') === username && hasSavedOrigin(i, page.href))
    : logins.filter(i => !username || i.username?.toLowerCase() === username.toLowerCase());
  if (candidates.some(item => item.viewPassword === false)) return;
  if (!registration && !previousPassword && candidates.length > 1) return;
  const fromLogin = !registration && !previousPassword && !credentials.passwordReset;
  let target;
  for (const item of candidates) {
    const selected = await readSelected(item, 'password', v);
    if (!selected) return;
    const saved = selected.data.password;
    if (!registration && previousPassword && previousPassword !== saved) continue;
    if (password === saved) {
      if (!fromLogin) return;
      return storeOfferState(v, page.hostname,
        () => clearPendingUpdate(session, item, origin, username || item.username || '', now), item);
    }
    if (registration) continue;
    if (target) return;
    target = item;
  }
  if (previousPassword && !target) return;
  const offer = target ? { kind: 'update', fromLogin, a: target.a, id: target.id, rev: target.rev, uriStamp: target.uriStamp } : { kind: 'add' };
  const title = typeof credentials.title === 'string' ? credentials.title.trim().slice(0, 512) : '';
  // Capture the submitting document, even if the tab has already navigated.
  // Query strings and fragments may carry one-time login tokens.
  const url = origin + page.pathname;
  await storeOfferState(v, page.hostname, accountIds => enqueuePendingSave(session, { ...offer, accountIds, at: now, tabId, origin, url,
    name: title || page.hostname, username: username || target?.username || '', password }), target);
}

export { inTab, submitted };
