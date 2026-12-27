// BaseResponse accepts PascalCase, camelCase, and fully upper/lowercase API property names.
// Only compound names need a lookup to recover their word boundaries.
const compoundNames = `
  accessCount accessId accountKeys accountNumber accountType archivedDate authType autofillOnPageLoad avatarColor
  bankAccount bankContactPhone bankName birthPlace branchNumber cardholderName collectionIds collectionNames
  creationDate credentialId dateOfBirth defaultUserCollectionEmail deletedDate deletionDate driversLicense
  emailVerified encryptionVersion equivalentDomains expirationDate expMonth expYear externalId fido2Credentials
  fileName firstName folderId folderName forcePasswordReset givenName globalEquivalentDomains hasEnabledAccessRule
  hideEmail hidePasswords httpAuthenticationEnabled isMember isProviderUser issueDate issuingAuthority issuingCountry
  issuingState itemId keyAlgorithm keyConnectorEnabled keyConnectorUrl keyCurve keyFingerprint keyType keyValue
  lastName lastUsedDate licenseClass licenseNumber limitCollectionCreation limitCollectionDeletion limitItemDeletion
  linkedId masterPasswordUnlock maxAccessCount maxCollections maxStorageGb middleName nameOnAccount nationalIdentificationNumber
  organizationId organizationName organizationsNew organizationUserId organizationUseTotp partialData passportNumber
  passportType passwordHistory passwordRevisionDate policiesNew postalCode premiumFromOrganization privateKey
  premiumTrialEndDate providerId providerName providerOrganizations providerStatus providerType publicKey publicKeyEncryptionKeyPair
  readOnly resetPasswordEnrolled revisionDate routingNumber rpId rpName secureNote securityStamp securityState
  securityVersion sharedFolderIds signatureKeyPair signedPublicKey sizeName sshKey swiftCode twoFactorEnabled
  uriChecksum useKeyConnector useMyItems usePolicies userDecryption userDisplayName userHandle userId userKeyId
  userName usersGetPremium useTotp verifyDevices viewPassword wrappedPrivateKey wrappedSigningKey
`.trim().split(/\s+/);
const bySpelling = new Map(compoundNames.map(key => [key.toLowerCase(), key]));

function canonicalName(key, parent) {
  if (key.toLowerCase() === 'username') return parent === 'fido2Credentials' ? 'userName' : 'username';
  return bySpelling.get(key.toLowerCase()) ?? (key === key.toUpperCase() ? key.toLowerCase() : key.charAt(0).toLowerCase() + key.slice(1));
}

export function vaultResponse(value, parent) {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    let updated;
    value.forEach((row, index) => {
      const entry = vaultResponse(row, parent);
      if (entry !== row) { updated ??= value.slice(); updated[index] = entry; }
    });
    return updated ?? value;
  }
  let result;
  for (const [wire, original] of Object.entries(value)) {
    const key = canonicalName(wire, parent);
    // Policy data, cipher blobs, and restricted envelopes have their own formats.
    const opaque = key === 'partialData' || (key === 'metadata' && parent !== 'sendData') || (key === 'data' && parent !== 'sends');
    const field = opaque ? original : vaultResponse(original, key === 'data' && parent === 'sends' ? 'sendData' : key);
    if (key === wire && field === original) continue;
    result ??= { ...value };
    if (key !== wire) {
      if (Object.hasOwn(result, key) && result[key] !== original) throw new Error('Conflicting vault response field: ' + key);
      delete result[wire];
    }
    Object.defineProperty(result, key, { value: field, enumerable: true, configurable: true, writable: true });
  }
  return result ?? value;
}
