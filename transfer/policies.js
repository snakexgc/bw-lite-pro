const organizationOwnership = 5, disableExport = 10, restrictItemTypes = 15;

import { applicablePolicies as policies } from '../vault/policies.js';

const restrictedItemTypes = active => new Set(active.filter(policy => policy.type === restrictItemTypes)
  .flatMap(policy => Array.isArray(policy.data) ? policy.data : [3]));

export { disableExport, organizationOwnership, policies, restrictedItemTypes };
