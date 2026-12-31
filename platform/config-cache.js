import { urls } from './environment.js';
import { responseValue, vaultFetch } from './transport.js';

const globalConfigs = new Map();
const configKey = server => 'server-config:' + encodeURIComponent(urls(server).api);
export const sdkPreloginFlag = 'pm-27060-password-prelogin-from-sdk';
export const newItemTypesFlag = 'pm-32009-new-item-types';
const accountFlags = [newItemTypesFlag, 'pm-34203-temporary-item-sharing', 'ssh-ecdsa', 'post-quantum-ssh-keys'];

export function serverConfig(server, json, anonymous = false) {
  const states = responseValue(json, 'FeatureStates');
  const features = Object.fromEntries(accountFlags.map(name => [name, states?.[name] === true]));
  if (anonymous) features[sdkPreloginFlag] = Boolean(states?.[sdkPreloginFlag]);
  return { server, features, expires: Date.now() + 3600e3 };
}

// A slow refresh continues to populate the cache in the background.
export async function configOrFallback(pending, fallback) {
  let timer;
  const slow = new Promise(resolve => { timer = setTimeout(resolve, 800); });
  try { return await Promise.race([pending, slow]) ?? await fallback(); }
  finally { clearTimeout(timer); }
}

export async function previousGlobalConfig(server, storage) {
  const key = configKey(server);
  const cached = globalConfigs.get(key)?.record;
  if (!storage || cached?.expires >= Date.now()) return cached;
  const stored = (await storage.get(key).catch(() => ({})))[key];
  return stored?.features && Number.isFinite(stored.expires) && stored.expires > (cached?.expires ?? 0)
    ? stored : cached;
}

export async function anonymousConfig(server, deviceId, storage) {
  const key = configKey(server);
  let state = globalConfigs.get(key);
  if (!state) globalConfigs.set(key, state = {});
  if (state.record?.expires >= Date.now()) return state.record;
  state.pending ??= (async () => {
    state.record = await previousGlobalConfig(server, storage);
    if (state.record?.expires >= Date.now()) return state.record;
    const response = await vaultFetch(`${urls(server).api}/config`, { method: 'GET', headers: {
      Accept: 'application/json', ...(deviceId && { 'Device-Identifier': deviceId }),
    } });
    if (![200, 201, 204].includes(response.status)) return state.record;
    const json = response.status !== 204 && response.headers.get('content-type')?.includes('application/json')
      ? await response.json() : null;
    state.record = serverConfig(server, json, true);
    if (storage) await storage.set({ [key]: state.record }).catch(() => {});
    return state.record;
  })().catch(() => state.record).finally(() => { state.pending = undefined; });
  return configOrFallback(state.pending, () => state.record);
}
