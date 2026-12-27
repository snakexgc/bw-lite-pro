// SHA-256 of the browser artifacts in the two SHA-512 lock-verified npm packages.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const binaries = {
  '@bitwarden/sdk-internal': {
    js: '5FC3292762BB89E575D77C4E5D9CE31EDD24E0A35D8BDDBD6928EED647B8724F',
    simd: 'E266AECAFFA1C3934FF90A1C7E56E842C48FA6148DD5F996F1893ED88BE8A7FA',
    mvp: 'C39A891952BC064A9A27D87FBE19A64F3DB9A8E69C4C53ABCB740025DA26C3AC',
  },
  '@bitwarden/commercial-sdk-internal': {
    js: '6103949FA254F8560C93CD4CDE22DCC4AC929720E1F4FD6197497476FEC9D2AC',
    simd: '7256D3561221822CE7921394841A600BF110B9C78B55E6BB2D12741157134F98',
    mvp: '0B2289695520660C10C759A30CA5C01745C8DA6B81330260D4560E26E9E49815',
  },
};

export async function loadSdk(dir, variant = process.env.SDK_VARIANT || 'simd') {
  const { name, version } = JSON.parse(readFileSync(resolve(dir, 'package.json')));
  if (version !== '0.2.0-main.1389' || !Object.hasOwn(binaries, name) || !['simd', 'mvp'].includes(variant))
    throw Error('Unexpected SDK package or variant');
  const checked = (file, key) => {
    const bytes = readFileSync(file);
    if (createHash('sha256').update(bytes).digest('hex').toUpperCase() !== binaries[name][key])
      throw Error('Unexpected SDK artifact: ' + key);
    return bytes;
  };
  const base = resolve(dir, 'bitwarden_wasm_internal_bg');
  checked(base + '.js', 'js');
  const wasm = new WebAssembly.Module(checked(base + (variant === 'mvp' ? '.mvp.wasm' : '.wasm'), variant));
  const glue = await import(pathToFileURL(base + '.js'));
  glue.__wbg_set_wasm(new WebAssembly.Instance(wasm, { './bitwarden_wasm_internal_bg.js': glue }).exports);
  return glue;
}
