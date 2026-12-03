import { decode, encode } from '../vendor/bitwarden-blob-deps.js';
import { bytesOfLength, decodeOptions, invalidBlob, keyIdMatches, mapOptions, unpad } from '../platform/cose-format.js';

// The security version comes from a signed COSE message. The signing key is
// authenticated by the vault key, so the API's separate version field cannot choose the format.
async function verifySecurityState(state, key, decrypt, unb64) {
  const signingBytes = await decrypt(state.signingKey, key);
  let seed, expanded;
  try {
    const signing = decode(unpad(signingBytes), mapOptions);
    const keyId = signing.get(2), algorithm = signing.get(3);
    seed = signing.get(algorithm === -8 ? -4 : -2);
    if (!bytesOfLength(keyId, 16) || !bytesOfLength(seed, 32)) throw invalidBlob();
    const { ed25519, ml_dsa44 } = await import('../vendor/bitwarden-signature-deps.js');
    let signer, publicKey;
    if (algorithm === -8 && signing.get(1) === 1 && signing.get(-1) === 6) {
      signer = ed25519;
      publicKey = signer.getPublicKey(seed);
    } else if (algorithm === -48 && signing.get(1) === 7) {
      signer = ml_dsa44;
      const pair = signer.keygen(seed);
      expanded = pair.secretKey;
      publicKey = pair.publicKey;
    } else throw invalidBlob();

    function verify(message, namespace) {
      const [protectedBytes, unprotected, payload, signature] = decode(unb64(message), mapOptions);
      const headers = decode(protectedBytes, mapOptions);
      if (!(unprotected instanceof Map) || !(payload instanceof Uint8Array) || !(signature instanceof Uint8Array) ||
          headers.get(1) !== algorithm || headers.get(3) !== 60 || headers.get(-80000) !== namespace ||
          !keyIdMatches(headers.get(4), keyId) ||
          !signer.verify(signature, encode(['Signature1', protectedBytes, new Uint8Array(), payload]), publicKey)) throw invalidBlob();
      return payload;
    }

    verify(state.signedPublicKey, 1);
    const { version } = decode(verify(state.signedState, 2), decodeOptions);
    if (!Number.isSafeInteger(version) || version < 1) throw invalidBlob();
    return version;
  } finally {
    signingBytes.fill(0);
    seed?.fill(0);
    expanded?.fill(0);
  }
}

export { verifySecurityState };
