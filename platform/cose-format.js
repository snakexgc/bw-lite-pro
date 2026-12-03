const aesGcm = 3, xchacha = -70000, xaesGcm = -70010, cbcHmac = -70011;
const objectNamespace = -80002, contentNamespace = -80001;
const paddedCbor = 'application/x.bitwarden.cbor-padded';
const paddedUtf8 = 'application/x.bitwarden.utf8-padded';
const legacyKey = 'application/x.bitwarden.legacy-key';
const cborKey = 101, octetStream = 42, pkcs8 = 284;
const utf8 = new TextEncoder();
const decodeOptions = { strict: true, allowIndefinite: false, allowUndefined: false, rejectDuplicateMapKeys: true };
const mapOptions = { ...decodeOptions, useMaps: true };
const bytesOfLength = (bytes, length) => bytes instanceof Uint8Array && bytes.length === length;
const random = length => crypto.getRandomValues(new Uint8Array(length));

function invalidBlob() {
  return Object.assign(new Error('The encrypted login could not be opened'), { messageId: 'invalidLoginBlob', messageArgs: [] });
}

function pad(data, minimum) {
  const result = new Uint8Array(Math.max(minimum, data.length + 1));
  result.set(data);
  result.fill(result.length - data.length, data.length);
  return result;
}

function unpad(data) {
  const length = data.at(-1), end = data.length - length;
  if (!length || end < 0 || data.subarray(end).some(byte => byte !== length)) throw invalidBlob();
  return data.subarray(0, end);
}

const keyIdMatches = (left, right) => bytesOfLength(left, right.length) && right.every((byte, index) => byte === left[index]);

export { aesGcm, xchacha, xaesGcm, cbcHmac, objectNamespace, contentNamespace, paddedCbor, paddedUtf8, legacyKey, cborKey, octetStream, pkcs8, utf8, decodeOptions, mapOptions, bytesOfLength, random, invalidBlob, pad, unpad, keyIdMatches };
