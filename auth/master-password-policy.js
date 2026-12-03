import { responseValue } from '../platform/transport.js';
import { syncPolicies } from '../vault/policies.js';

export function passwordPolicyFromSync(sync) {
  const organizations = new Set((sync.profile.organizationsNew ?? sync.profile.organizations ?? [])
    .filter(org => [1, 2].includes(org.status) && org.enabled && org.usePolicies && !org.isProviderUser).map(org => org.id));
  const limits = {};
  for (const policy of syncPolicies(sync)) {
    if (policy.type !== 1 || !policy.enabled || !policy.data || !organizations.has(policy.organizationId)) continue;
    for (const field of ['minLength', 'minComplexity']) {
      const value = policy.data[field];
      if (value > (limits[field] ?? 0)) limits[field] = value;
    }
    for (const field of ['enforceOnLogin', 'requireUpper', 'requireLower', 'requireNumbers', 'requireSpecial']) {
      if (policy.data[field] === true) limits[field] = true;
    }
  }
  return limits.enforceOnLogin ? limits : null;
}

export async function requiresPasswordChange(password, email, response) {
  const policy = responseValue(response, 'MasterPasswordPolicy');
  if (responseValue(policy, 'EnforceOnLogin') !== true) return false;
  if (password.length < responseValue(policy, 'MinLength') ||
      (responseValue(policy, 'RequireUpper') && password.toLocaleLowerCase() === password) ||
      (responseValue(policy, 'RequireLower') && password.toLocaleUpperCase() === password) ||
      (responseValue(policy, 'RequireNumbers') && !/[0-9]/.test(password)) ||
      (responseValue(policy, 'RequireSpecial') && !/[!@#$%^&*]/.test(password))) return true;
  const minimum = responseValue(policy, 'MinComplexity');
  if (!(minimum > 0)) return false;
  const { default: strength } = await import('../vendor/zxcvbn.js');
  const at = email.indexOf('@'), words = at < 0 ? [] : email.slice(0, at).trim().toLowerCase().split(/[^a-z0-9]/);
  const inputs = [...new Set(['bitwarden', 'bit', 'warden', ...words])];
  return strength(password.slice(0, 256), inputs).score < minimum;
}
