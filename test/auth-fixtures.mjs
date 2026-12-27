// Unsigned payloads for offline response models. Never valid at an identity server.
export const accessFixture = (email, sub = 'fixture-account', claims = {}) =>
  'a.' + Buffer.from(JSON.stringify({ ...claims, sub, email, client_id: 'browser', exp: Math.floor(Date.now() / 1000) + 3600 }))
    .toString('base64url') + '.b';

export const kdfFixture = ({ kdf = 0, kdfIterations = 5000, kdfMemory, kdfParallelism } = {}) => ({
  kdfType: kdf, iterations: kdfIterations, memory: kdfMemory, parallelism: kdfParallelism,
});

export function identityFixture(email, wrapped, config, salt = email) {
  const Kdf = kdfFixture(config);
  return {
    access_token: accessFixture(email), token_type: 'Bearer', expires_in: 3600,
    Key: wrapped, Kdf: Kdf.kdfType, KdfIterations: Kdf.iterations, KdfMemory: Kdf.memory, KdfParallelism: Kdf.parallelism,
    UserDecryptionOptions: { HasMasterPassword: true, MasterPasswordUnlock: {
      Kdf, Salt: salt, MasterKeyEncryptedUserKey: wrapped,
    } },
  };
}

export function routedResponse(input, response) {
  Object.defineProperty(response, 'url', { value: input.url ?? String(input) });
  return response;
}
