export function syncPolicies(sync) {
  return sync.policiesNew?.length ? sync.policiesNew : sync.policies ?? [];
}

export function applicablePolicies(sync) {
  const profile = sync.profile ?? {};
  const memberships = new Map((profile.organizationsNew ?? profile.organizations ?? [])
    .filter(org => [1, 2].includes(org.status)).map(org => [org.id, org]));
  const providers = new Set((profile.providerOrganizations ?? []).map(org => org.id));
  return syncPolicies(sync).filter(policy => {
    if (!policy?.enabled || providers.has(policy.organizationId)) return false;
    const org = memberships.get(policy.organizationId);
    if (!org) return true;
    if (!org.enabled || !org.usePolicies || org.isProviderUser) return false;
    return [2, 15].includes(policy.type) || ![0, 1].includes(org.type);
  });
}
