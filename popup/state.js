import { popoutQuery } from '../platform/extension.js';

const app = document.getElementById('app');

const local = chrome.storage.local, session = chrome.storage.session;

const collator = new Intl.Collator();
const [mode, modeKey] = location.hash.slice(1).split('=');
const detached = !mode && location.search === popoutQuery;
const toolbar = !mode && !location.search && !!chrome.extension?.getViews?.({ type: 'popup' })?.includes(window);

const popup = {
  settings: undefined,
  accounts: [],
  keys: Object.create(null),
  lists: Object.create(null),
  vault: [],
  equiv: new Map(),
  tab: undefined,
  host: undefined,
  pageUrl: undefined,
  query: '',
  searchModes: { matchCase: false, wholeWord: false, regex: false },
  codesSearchModes: { matchCase: false, wholeWord: false, regex: false },
  cancelSearch: undefined,
  fileSendRequest: !mode && location.search && new URLSearchParams(location.search).get('sendFile'),
  passkeyRequest: undefined,
  totpScan: undefined,
  saveOffer: undefined,
  tabSites: [],
  reviewRead: 0,
  pendingBarRead: 0,
  generatorState: undefined,
  editingItem: undefined,
  sendAccountId: undefined,
  renderTimer: undefined,
  viewVersion: 0,
  passkeyTimeout: undefined,
};

const replacingSessionKeys = new Map();

const signingOut = new Set();

export { app, collator, detached, local, mode, modeKey, popup, replacingSessionKeys, session, signingOut, toolbar };
