export const types = ['', 'login', 'secureNote', 'card', 'identity', 'sshKey', 'bankAccount', 'driversLicense', 'passport'];

export const secretFields = {
  login: ['username', 'password', 'totp'],
  card: ['cardholderName', 'brand', 'number', 'expMonth', 'expYear', 'code'],
  identity: ['title', 'firstName', 'middleName', 'lastName', 'address1', 'address2', 'address3', 'city', 'state',
    'postalCode', 'country', 'company', 'email', 'phone', 'ssn', 'username', 'passportNumber', 'licenseNumber'],
  sshKey: ['privateKey', 'publicKey', 'keyFingerprint'],
  bankAccount: ['bankName', 'nameOnAccount', 'accountType', 'accountNumber', 'routingNumber', 'branchNumber',
    'pin', 'swiftCode', 'iban', 'bankContactPhone'],
  driversLicense: ['firstName', 'middleName', 'lastName', 'dateOfBirth', 'licenseNumber', 'issuingCountry',
    'issuingState', 'issueDate', 'expirationDate', 'issuingAuthority', 'licenseClass'],
  passport: ['surname', 'givenName', 'dateOfBirth', 'sex', 'birthPlace', 'nationality', 'issuingCountry',
    'passportNumber', 'passportType', 'nationalIdentificationNumber', 'issuingAuthority', 'issueDate', 'expirationDate'],
};

export const concealedFields = new Set(['number', 'code', 'privateKey', 'ssn', 'passportNumber', 'licenseNumber',
  'accountNumber', 'pin', 'swiftCode', 'iban', 'nationalIdentificationNumber']);
export const fieldLabel = key => ({
  code: 'securityCode', number: 'number', expMonth: 'expirationMonth', expYear: 'expirationYear',
  keyFingerprint: 'sshFingerprint', privateKey: 'sshPrivateKey', publicKey: 'sshPublicKey', postalCode: 'zip',
  title: 'identityTitle', accountType: 'bankAccountType', routingNumber: 'bankRoutingNumber',
  fullName: 'vaultFullName', givenName: 'firstName', surname: 'lastName',
})[key] ?? key;

export function linkedFields(type) {
  const options = {
    1: ['username', 'password'],
    3: ['cardholderName', 'expMonth', 'expYear', 'code', 'brand', 'number'],
    4: ['title', 'middleName', 'address1', 'address2', 'address3', 'city', 'state', 'postalCode', 'country', 'company',
      'email', 'phone', 'ssn', 'username', 'passportNumber', 'licenseNumber', 'firstName', 'lastName', 'fullName'],
  };
  return (options[type] ?? []).map((key, n) => [type * 100 + n, fieldLabel(key)]);
}

export function allowedItemType(metadata, type, organizationId) {
  if (!Array.isArray(metadata?.policies)) return false;
  const restricted = metadata.policies.filter(policy => policy.type === 15 && (Array.isArray(policy.data) ? policy.data : [3]).includes(type));
  return !restricted.length || !!organizationId && (!metadata.organizationIds || metadata.organizationIds.includes(organizationId))
    && !restricted.some(policy => policy.organizationId === organizationId);
}

export function loginTypeAllowed(profile, organizationId) {
  return !profile?.loginAllowedOrganizations || profile.loginAllowedOrganizations.includes(organizationId);
}

export const concealedItemField = (type, name) => concealedFields.has(name) && !(type === 4 && name === 'licenseNumber');
