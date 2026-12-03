import { api } from '../auth/session.js';
import { responseValue } from './transport.js';

const configs = new WeakMap();

export async function serverFeature(client, key, name, authorize) {
  let record = configs.get(key);
  if (!record || record.server !== client.server || Date.now() >= record.expires) {
    record = { server: client.server, expires: Date.now() + 3600000 };
    record.features = api(client, '/config', 'GET', undefined, authorize)
      .then(row => responseValue(row, 'featureStates') ?? {})
      .catch(() => { if (configs.get(key) === record) configs.delete(key); return {}; });
    configs.set(key, record);
  }
  const features = await record.features;
  return features[name] === true;
}
