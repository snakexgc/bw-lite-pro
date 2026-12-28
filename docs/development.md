# Development

bw lite+ runs directly from the JavaScript in this repository. To try a change in Chromium, enable **Developer mode** on `chrome://extensions`, click **Load unpacked**, and select the repository root. Reload the extension after editing its files.

## Source layout

| Directory | Responsibility |
| --- | --- |
| `popup/` | Toolbar popup, extension tabs, views, navigation and shared styles. The page starts at `popup/index.html`. |
| `background/` | Browser event registration, message routing, vault sync and toolbar state. The entry point is `background/index.js`. |
| `autofill/`, `passkeys/` | Form matching, script injection and WebAuthn. The manifest sets the execution worlds and order for page scripts. |
| `auth/`, `platform/` | Account state, sign-in, verification, cryptography and server requests. |
| `vault/`, `transfer/` | Vault records, editing, search, and import and export. |
| `generator/`, `send/` | Generation algorithms and policies, and Send forms, encryption and uploads. |

The root manifest is the source for the popup URL. Both packers use `package-files.txt` to copy runtime directories and selected vendor assets.

## Tests

Run these commands from the repository root. CI uses Node.js 24. The offline checks cover vault operations, form capture, the popup and the generator.

```sh
node test/test.mjs
```

The integration suite creates test accounts and vault entries in a disposable Vaultwarden instance. Start the same server version as CI, wait for `/alive` to respond, then run the suite. The tests use `http://localhost:8099` by default. Set `SERVER` to use a different test instance.

```sh
docker run --rm -d --name bwlite-vw -p 127.0.0.1:8099:80 \
  -e I_REALLY_WANT_VOLATILE_STORAGE=true \
  -e LOGIN_RATELIMIT_MAX_BURST=100 -e LOGIN_RATELIMIT_SECONDS=1 \
  vaultwarden/server:1.37.4
node test/test.mjs --integration
```

For the full Chromium suite, keep the test server running and install Playwright. On Linux, add `--with-deps` to the Chromium install command if browser system libraries are missing.

```sh
npm install --no-save --no-package-lock playwright@1.65.1
npx playwright install chromium
node test/test.mjs --integration --browser
```

This exercises embedded login forms, split registration, protected updates and the credentials saved in Vaultwarden. Send tests cover new-link copies, file selection, switching vaults, revocation and recipient decryption. The form, language, vault list and generator browser suites also run independently with the same Playwright installation.

```sh
node test/test-forms-browser.mjs
node test/test-locales-browser.mjs
node test/test-vault-browser.mjs
node test/test-generator-browser.mjs
```

The opt-in [live website audit](autofill-live-audit.md) exercises page-load and field-menu filling in a temporary Chromium profile. Run `node test/test-autofill-live.mjs --live` to test the listed public sites and write a JSON report to the system temporary directory.

When editing translations, check controls in the 380 px popup. Keep labels close to the rendered width of their English equivalents and use familiar abbreviations where space is tight.

## Packaging and releases

Run `./pack.sh` in a POSIX shell with Node.js and `zip` available. It rebuilds the release packages in `dist/` using the version from `manifest.json`.

On Windows, run `powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\pack-chrome.ps1` to build the local Chromium ZIP and unpack it under `dist/`. Both scripts take their package contents from `package-files.txt`.

| Output in `dist/` | Use |
| --- | --- |
| `bw-lite-pro-<version>.zip` | Unpack the enclosed folder and load it in Chromium. Its manifest keeps the key for a stable extension ID. |
| `bw-lite-pro-<version>-chrome.zip` | Chrome Web Store upload, with the manifest at the archive root. |
| `bw-lite-pro-<version>-firefox.zip` | Unsigned Firefox package, with background scripts in the Firefox manifest. |

The unpacked Chromium extension keeps the ID `akifnpgnbmfnngelhaafammlncemhdeg` across releases. It is the ID of the Chrome Web Store listing: `manifest.json` carries that item's public key, so the two builds share an identity and cannot be installed side by side in one Chrome profile.

CI runs the full test suite on pushes to `main` and on pull requests. It packages the extension and runs `npx --yes web-ext@10.8.0 lint --source-dir dist/firefox`. [CI workflow](../.github/workflows/ci.yml)

To publish a release, commit the new version in `manifest.json` and push a matching annotated tag, such as `v0.0.1` for version `0.0.1`. The Release workflow runs CI, checks the tag against the manifest, and publishes the three ZIPs plus a source archive of the tagged commit. The tag annotation supplies the release notes. The same run then uploads the Chrome package to the Chrome Web Store and submits it for review. Firefox Add-ons submissions, and Chrome re-submissions, run by hand: **Actions → Stores → Run workflow**, enter its tag, and select the stores. [Release workflow](../.github/workflows/release.yml) · [Stores workflow](../.github/workflows/store.yml)

## Source and licenses

`snakexgc/bw-lite-pro` is a fork of Ben Adrian Sarmiento’s BW Lite. The project is independent of Bitwarden, Inc. and retains the upstream MIT license. [Fork](https://github.com/snakexgc/bw-lite-pro) · [Original project](https://github.com/yowmamasita/bw-lite) · [MIT license](../LICENSE)

- **Argon2.** `vendor/argon2.umd.min.js` is the unmodified `dist/argon2.umd.min.js` from the hash-wasm 4.12.0 npm package. [hash-wasm 4.12.0](https://www.npmjs.com/package/hash-wasm/v/4.12.0) · [Included license](../vendor/hash-wasm.LICENSE)
- **QR decoding.** `vendor/jsqr.js` comes from `dist/jsQR.js` in [jsqr 1.4.0](https://www.npmjs.com/package/jsqr/v/1.4.0). The bundled file replaces the UMD wrapper with a static ES module export. The npm tarball integrity is `sha512-dxLob7q65Xg2DvstYkRpkYtmKm2sPJ9oFhrhmudT1dZvNFFTlroai3AWSpLey/w5vMcLBXRgOJsbXpdN9HzU/A==`. [Included Apache 2.0 license](../vendor/jsqr.LICENSE)
- **Account security-state signatures.** `vendor/bitwarden-signature-deps.js` bundles the Ed25519 and ML-DSA-44 exports from `@noble/curves` 2.0.1 and `@noble/post-quantum` 0.5.4, with `@noble/hashes` 2.0.1. [noble-curves](https://github.com/paulmillr/noble-curves) · [noble-post-quantum](https://github.com/paulmillr/noble-post-quantum) · [Included licenses](../vendor/bitwarden-signature-deps.LICENSE)
- **Domain matching.** `vendor/public_suffix_list.dat` is the Public Suffix List dated 2026-10-20, under MPL 2.0. To update it, replace the data file, run `vendor/psl.sh <list-date>`, and commit both the data file and the generated `vendor/public_suffix_list.js`. The extension ships the generated file. [Public Suffix List](https://publicsuffix.org/list/) · [MPL 2.0](https://mozilla.org/MPL/2.0/)
- **Passphrases and usernames.** `vendor/eff-wordlist.js` contains the Electronic Frontier Foundation’s 7,776-word Long Wordlist under CC BY 4.0. The bundled copy keeps the original order and omits the dice indices. The offline generator test reconstructs the published file and checks its SHA-256 digest. [EFF’s original wordlist](https://www.eff.org/files/2016/07/18/eff_large_wordlist.txt) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
