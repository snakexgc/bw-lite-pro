const longUrl = 'https://accounts.example.test/sign-in/team/engineering/permissions?return_to=%2Fprojects%2Fcurrent#account';
const otherUrl = 'https://members.example.test/login?source=desktop#signin';
const portal = 'https://portal.example.test/login';
const login = { a: 'personal', name: 'Example Workspace', password: 'fixture-password', uris: [longUrl, otherUrl] };
const items = [
  { ...login, id: 'work', username: 'alex@example.test' },
  { ...login, id: 'admin', username: 'alex.admin@example.test' },
  { ...login, id: 'docs', name: '1Panel - docs.example.test/guide', username: 'reader', uris: ['docs.example.test/guide'] },
  { ...login, id: 'native', name: 'Native app', username: 'app-user',
    uris: ['androidapp://com.example.mobile', 'https://pattern.example.test/.*', './settings', '../signin'], m: [null, 4, null, null] },
  { ...login, id: 'contractor', username: 'contractor', uris: ['https://contractors.example.test/'] },
  { ...login, id: 'same-name', name: 'status.example.test', username: 'operator', uris: ['status.example.test'] },
  { ...login, id: 'unnamed', name: undefined, username: 'guest', uris: ['guest.example.test'] },
  { ...login, id: 'blank', name: '  ', username: 'auditor', uris: ['audit.example.test'] },
  { ...login, a: 'team', id: 'shared', username: 'teammate' },
  { ...login, a: 'team', id: 'offline', name: 'Offline account', username: '', uris: [] },
  { ...login, a: 'team', id: 'username-only', name: '', username: 'only-user', uris: [], viewPassword: false },
  { ...login, a: 'team', id: 'studio', name: 'Studio dashboard', username: 'studio-member',
    password: 'studio-fixture', uris: ['https://studio.sample.test/login'], rev: '2026-11-01T00:00:00Z' },
];

const region = (page, name) => page.getByRole('region', { name, exact: true });
async function openSitePopup(context, worker) {
  const opened = context.waitForEvent('page');
  await worker.evaluate(() => chrome.tabs.create({ active: false, url: chrome.runtime.getURL(chrome.runtime.getManifest().action.default_popup) }));
  const popup = await opened;
  await popup.locator('#search').waitFor();
  return popup;
}

// Exercise both the encrypted records used by fill and the lightweight list used by search.
async function seedLogins({ entries, legacy }) {
  const bw = await import('/platform/bitwarden.js');
  for (const id of ['personal', 'team']) {
    const items = entries.filter(item => item.a === id);
    const key = bw.unb64((await chrome.storage.session.get(id + ':key'))[id + ':key']);
    const enc = value => value ? bw.encrypt(value, key) : null;
    const raws = await Promise.all(items.map(async item => ({
      id: item.id, type: 1, revisionDate: item.rev, viewPassword: item.viewPassword,
      reprompt: item.reprompt ? 1 : 0, name: await enc(item.name),
      login: { username: await enc(item.username), password: await enc(item.password), totp: await enc(item.totp),
        uris: await Promise.all(item.uris.map(async (uri, i) => ({ uri: await enc(uri), match: item.m?.[i],
          uriChecksum: await enc(bw.b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(uri))))) }))) },
    })));
    const list = JSON.stringify(legacy ? items : items.map(bw.toVaultSummary));
    await chrome.storage.local.set({ [id + ':ids']: items.map(i => i.id), [id + ':profile']: { privateKey: '' },
      [id + (legacy ? ':index4' : ':index8')]: await bw.encrypt(list, key),
      ...Object.fromEntries(raws.map(raw => [id + ':c:' + raw.id, raw])) });
    await chrome.storage.session.set({ [id + (legacy ? ':list' : ':summary8')]: list });
  }
}

const loginFormHtml = '<form><input autocomplete="username"><input type="password" autocomplete="current-password"><button>Sign in</button></form>';

export { loginFormHtml, items, login, longUrl, openSitePopup, otherUrl, portal, region, seedLogins };
