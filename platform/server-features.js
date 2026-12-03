import { api } from '../auth/session.js';
import { responseValue } from './transport.js';

const answers = new Map();

// Read an authenticated endpoint once per unlocked key, then reuse the answer for an hour. Resolves
// { row, expires } only when the server answered. A failed read is forgotten so the next call retries.
async function serverCheck(client, key, path, authorize) {
  let records = answers.get(path);
  if (!records) answers.set(path, records = new WeakMap());
  let record = records.get(key);
  if (!record || record.server !== client.server || Date.now() >= record.expires) {
    record = { server: client.server, expires: Date.now() + 3600000 };
    record.answer = api(client, path, 'GET', undefined, authorize)
      .then(row => ({ row, expires: record.expires }))
      .catch(() => { if (records.get(key) === record) records.delete(key); return undefined; });
    records.set(key, record);
  }
  return record.answer;
}

// One /config read serves every flag asked for the same unlocked key. A denied flag and an unreachable
// server both resolve false; onVerified runs only for a server answer.
export async function serverFeature(client, key, name, authorize, onVerified) {
  const answer = await serverCheck(client, key, '/config', authorize);
  const features = answer && (responseValue(answer.row, 'featureStates') ?? {});
  const enabled = features?.[name] === true;
  if (features && onVerified) await onVerified(enabled, answer.expires);
  return enabled;
}

export { serverCheck };
