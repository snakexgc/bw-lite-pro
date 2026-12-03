import { api } from '../auth/session.js';
import { responseValue } from './transport.js';

const configs = new WeakMap();

export async function serverFeature(client, key, name, authorize, onVerified) {
  let record = configs.get(key);
  if (!record || record.server !== client.server || Date.now() >= record.expires) {
    record = { server: client.server, expires: Date.now() + 3600000 };
    record.features = api(client, '/config', 'GET', undefined, authorize)
      .then(row => responseValue(row, 'featureStates') ?? {})
      .catch(() => { if (configs.get(key) === record) configs.delete(key); return null; });
    configs.set(key, record);
  }
  const features = await record.features;
  const enabled = features?.[name] === true;
  if (features && onVerified) await onVerified(enabled, record.expires);
  return enabled;
}
