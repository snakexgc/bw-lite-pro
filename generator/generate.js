import { applyMinimums, generatorDefaults, invalid, policyMinimums, requiredPasswordType } from './options.js';
import { password } from './password.js';
import { passphrase, username } from './word-based.js';

export { applyMinimums, generatorDefaults, policyMinimums, requiredPasswordType } from './options.js';

export function generate(mode, options = {}, policies = []) {
  if (!Object.hasOwn(generatorDefaults, mode) || !options || typeof options !== 'object') invalid();
  const defaults = generatorDefaults[mode];
  const forced = requiredPasswordType(policies);
  if (forced && mode !== 'username' && mode !== forced) invalid('generatorPolicy');
  const o = applyMinimums({ ...defaults, ...options }, policyMinimums(mode, policies));
  for (const [key, value] of Object.entries(defaults)) {
    if (typeof value === 'boolean' && typeof o[key] !== 'boolean') invalid();
  }
  if (mode === 'password') return password(o);
  if (mode === 'passphrase') return passphrase(o);
  return username(o);
}
