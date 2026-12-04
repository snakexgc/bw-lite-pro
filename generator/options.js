export const generatorDefaults = Object.freeze({
  password: Object.freeze({ length: 15, uppercase: true, lowercase: true, digits: true, special: true,
    avoidAmbiguous: true, minDigits: 1, minSpecial: 1 }),
  passphrase: Object.freeze({ words: 6, separator: '-', capitalize: false, includeNumber: false }),
  username: Object.freeze({ type: 'word', capitalize: false, includeNumber: false,
    email: '', domain: '', aliasType: 'random', website: '' }),
});

export function invalid(code = 'invalidOptions') {
  throw Object.assign(new RangeError(code), { code });
}

export function integer(value, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) invalid();
  return value;
}

function activePolicies(policies) {
  return policies.filter(p => p?.type === 2 && p.enabled === true).map(p => p.data || {});
}

export function requiredPasswordType(policies) {
  const types = activePolicies(policies).map(p => p.overridePasswordType);
  return types.includes('password') ? 'password' : types.includes('passphrase') ? 'passphrase' : null;
}

export function policyMinimums(mode, policies) {
  const rows = activePolicies(policies);
  if (mode === 'username' || !rows.length) return {};
  const minimum = key => Math.max(0, ...rows.map(p => p[key] ?? 0));
  const required = key => rows.some(p => p[key] === true);
  if (mode === 'passphrase') return { words: minimum('minNumberWords'),
    capitalize: required('capitalize'), includeNumber: required('includeNumber') };
  const minDigits = Math.max(minimum('minNumbers'), Number(required('useNumbers')));
  const minSpecial = Math.max(minimum('minSpecial'), Number(required('useSpecial')));
  const uppercase = required('useUpper'), lowercase = required('useLower');
  return { length: Math.max(minimum('minLength'), minDigits + minSpecial + Number(uppercase) + Number(lowercase)),
    uppercase, lowercase, digits: minDigits > 0, special: minSpecial > 0, minDigits, minSpecial };
}

export function applyMinimums(options, limits) {
  const result = { ...options };
  for (const [key, value] of Object.entries(limits)) {
    if (typeof value === 'number' && value > 0) result[key] = Math.max(result[key], value);
    if (value === true) result[key] = true;
  }
  if (limits.length > 0) {
    const requiredCharacters = Number(result.uppercase) + Number(result.lowercase)
      + (result.digits ? result.minDigits : 0) + (result.special ? result.minSpecial : 0);
    result.length = Math.max(result.length, requiredCharacters);
  }
  return result;
}
