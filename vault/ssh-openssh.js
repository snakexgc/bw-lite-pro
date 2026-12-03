const errors = ['','vaultSshPassphraseRequired','vaultSshWrongPassphrase','vaultSshUnsupportedKey','vaultSshInvalidKey'];
const issue = id => Object.assign(new Error(id), { messageId: id, messageArgs: [] });
let reader;

async function loadReader() {
  const response = await fetch(new URL('../vendor/openssh-key.wasm', import.meta.url));
  if (!response.ok) throw new Error('OpenSSH decoder is unavailable');
  return WebAssembly.compile(await response.arrayBuffer());
}

export async function decodeOpenSsh(pem, passphrase, module) {
  const compiled = await (module ?? (reader ??= loadReader().catch(error => { reader = undefined; throw error; })));
  const { exports: wasm } = await WebAssembly.instantiate(compiled);
  const encoder = new TextEncoder();
  const input = encoder.encode(pem), password = encoder.encode(passphrase ?? '');
  try {
    const inputPtr = wasm.alloc(input.length), passwordPtr = wasm.alloc(password.length), outputPtr = wasm.alloc(8);
    const memory = new Uint8Array(wasm.memory.buffer);
    memory.set(input, inputPtr);
    memory.set(password, passwordPtr);
    const status = wasm.parse(inputPtr, input.length, passwordPtr, password.length, outputPtr);
    if (status) throw issue(errors[status] ?? 'vaultSshInvalidKey');
    // Decrypting and serializing can grow memory and detach its previous buffer.
    const result = new DataView(wasm.memory.buffer, outputPtr, 8);
    const text = new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, result.getUint32(0, true), result.getUint32(4, true)));
    const first = text.indexOf('\n'), second = text.indexOf('\n', first + 1);
    if (first < 0 || second < 0) throw issue('vaultSshInvalidKey');
    return { publicKey: text.slice(0, first), keyFingerprint: text.slice(first + 1, second), privateKey: text.slice(second + 1) };
  } finally { input.fill(0); password.fill(0); new Uint8Array(wasm.memory.buffer).fill(0); }
}
