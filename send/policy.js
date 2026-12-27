import { applicablePolicies } from '../vault/policies.js';

const sendTypes = ['text', 'file', 'item'];

// The browser's preset is computed in hours and passed through Date.toString()
// before serialization. Keep seconds even though the picker shows minutes.
export function deletionPreset(hours, now = Date.now()) {
  return new Date(new Date(now + hours * 3600000).toString()).toISOString();
}

export const hasSendPremium = policy => policy?.premium === true &&
  (policy.premiumTrialEnds == null || policy.premiumTrialEnds > Date.now());

export function sendPolicyFromSync(sync) {
  const profile = sync.profile ?? {};
  const policies = applicablePolicies(sync);
  const controls = policies.filter(policy => policy.type === 21).map(policy => policy.data ?? {});
  const types = sendTypes.filter((_, index) => controls.every(data =>
    data.allowedSendTypes == null || (Array.isArray(data.allowedSendTypes) && data.allowedSendTypes.includes(index))));
  const rawDomains = controls.find(data => data.allowedDomains)?.allowedDomains;
  const paid = profile.premium === true || profile.premiumFromOrganization === true;
  const premiumTrialEnds = !paid && typeof profile.premiumTrialEndDate === 'string'
    ? Date.parse(profile.premiumTrialEndDate) : NaN;
  const premium = paid || premiumTrialEnds > Date.now();
  const itemSharing = premium && !controls.some(data => data.disableSend || data.whoCanAccess === 1 ||
    (Array.isArray(data.allowedSendTypes) && !data.allowedSendTypes.includes(2)));
  return {
    premium,
    ...(premium && !paid && { premiumTrialEnds }),
    ...(itemSharing && { itemSharing: {
      organizations: (profile.organizationsNew ?? profile.organizations ?? []).filter(org => org.enabled !== false &&
        org.isMember !== false && (org.status == null || org.status === 2) &&
        ((org.type === 4 && org.permissions?.editAnyCollection) || (org.type <= 1 && org.allowAdminAccessToAllCollectionItems))).map(org => org.id),
      collections: (sync.collections ?? []).filter(col => !col.readOnly && !col.hidePasswords).map(col => col.id),
    } }),
    disabled: !types.length || policies.some(policy => policy.type === 6) || controls.some(data => data.disableSend === true),
    hideEmailDisabled: policies.some(policy => policy.type === 7 && policy.data?.disableHideEmail) ||
      controls.some(data => data.disableHideEmail === true),
    types,
    whoCanAccess: controls.find(data => data.whoCanAccess != null)?.whoCanAccess ?? 0,
    domains: rawDomains ? rawDomains.split(',').map(d => d.trim().toLowerCase()).filter(Boolean) : [],
    deletionHours: controls.find(data => data.deletionHours != null)?.deletionHours ?? null,
  };
}

export function sendCreationError(policy, type) {
  if (!policy || policy.disabled || !policy.types.includes(type)) return 'sendPolicyRestricted';
  if (type === 'file' && !hasSendPremium(policy)) return 'sendFilePremium';
  if (policy.whoCanAccess === 2 && !hasSendPremium(policy)) return 'sendEmailPremium';
  return '';
}

export function canRemoveSendAuth(policy, item) {
  return policy && !policy.disabled && !policy.whoCanAccess && !item.disabled && !item.readOnly &&
    !item.unreadable && item.type !== 'item' && [0, 1].includes(item.authType);
}

export function sendDraftError(policy, draft, original) {
  if (!original) {
    const blocked = sendCreationError(policy, draft.type);
    if (blocked) return blocked;
  } else if (!policy || policy.disabled || original.disabled || original.readOnly) {
    return 'sendPolicyRestricted';
  }
  if (policy.hideEmailDisabled && draft.hideEmail) return 'sendPolicyRestricted';
  const auth = draft.authType ?? (draft.password ? 1 : 2);
  const grandfathered = original?.authType === auth;
  if ((!grandfathered && policy.whoCanAccess === 1 && auth !== 1) ||
      (!grandfathered && policy.whoCanAccess === 2 && auth !== 0)) return 'sendPolicyRestricted';
  if (auth === 0) {
    if (!hasSendPremium(policy)) return 'sendEmailPremium';
    if (policy.domains.length && draft.emails?.some(email => !policy.domains.includes(email.split('@')[1]?.toLowerCase())))
      return 'sendEmailDomains';
  }
  return '';
}
