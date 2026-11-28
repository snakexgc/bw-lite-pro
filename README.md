# bw-lite-pro

[![CI](https://github.com/snakexgc/bw-lite-pro/actions/workflows/ci.yml/badge.svg)](https://github.com/snakexgc/bw-lite-pro/actions/workflows/ci.yml)

bw lite+ is a Chrome and Firefox extension for Bitwarden and Vaultwarden, written in plain JavaScript with no build step.

bw lite+ follows the browser’s display language. It supports English and Simplified Chinese (zh-CN), with English as the fallback for other languages.

<p>
  <img src="screenshots/popup.png" width="300" alt="Popup with logins for github.com from two vaults">
  <img src="screenshots/menu.png" width="300" alt="Login menu under the username field on github.com">
</p>

It searches your logins, fills them, shows TOTP codes, saves passkeys and signs in with them, and offers to save or update a login after you sign in. Add as many accounts as you like on bitwarden.com, bitwarden.eu or your own Vaultwarden and they show up as one list with a colored tag for each vault.

With the vault unlocked, opening a saved HTTPS origin automatically fills a recognized login form when exactly one login matches. Forms that appear later on the page are checked too. Automatic filling runs in the top document, respects existing input and leaves submission to you. You can turn it off under **Vaults**.

The popup shows **Autofill suggestions** for the current page above **All items**. Search by name, username or website across all unlocked vaults. To use a login saved for another site, click **Fill**, review the receiving website, then choose **Fill once** to fill the current page's top-level form.

On a registration form, click **Fill** in the popup or choose a login from the email or password field. This fills the account fields and any recognized password confirmation. Registration forms wait for your selection.

When several accounts match, click a login field to choose one. Ctrl+Shift+L (Cmd+Shift+L on a Mac) fills the top matching account. The toolbar and shortcut also find login forms inside iframes using each frame's own URL. The toolbar shows the host for embedded logins. When several providers match and the intended embedded form is unclear, the shortcut opens the picker. Suggestions use Bitwarden's URI match settings and equivalent domains. Logins that require a master-password re-prompt can be filled from the popup after verification.

Passkeys are stored the same way Bitwarden stores them, so the official apps can use the ones you make here and the other way round. If you'd rather use your phone or a security key, one button hands the request back to the browser.

Submitting a new login, registration or password change can show a **Review save** bar, including when the page stays at the same URL. Matching confirmation fields identify the new password. A username from the preceding step can be carried forward within the same tab, frame and origin for one minute. Registrations create a new login. An identical login already saved for that origin produces no prompt. For updates, the extension's confirmation window shows the target vault, entry and saved URLs. Updating a protected login requires your master password.

<img src="screenshots/save.png" width="380" alt="Save prompt asking which vault to save a new login to">

Opening or unlocking the popup syncs any vault last synced more than 5 minutes ago, in the background, so changes from the other Bitwarden apps show up on their own. The sync button (Ctrl+S) does it right away.

## Install

To install a release in Chrome, Edge or Brave, use the unpacked extension ZIP.

1. Open [Releases](https://github.com/snakexgc/bw-lite-pro/releases) and download `bw-lite-pro-<version>.zip`.
2. Unzip the file somewhere permanent, then open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the extracted folder that contains `manifest.json`.

The unpacked extension keeps the ID `edggmjogcnhnppgfidekhhdjpdjcpdmk` across releases. The Firefox ZIP is an unsigned extension for temporary loading via `about:debugging`.

## Security

Your master password never leaves the popup. The vault key and the decrypted list live in the browser's memory-only session storage and are gone when you lock or quit the browser. Never lock keeps the key on disk instead, exactly like Bitwarden's own Never timeout. Cached vault contents on disk are encrypted. Account metadata and login tokens are stored in the browser profile. Unattended filling requires an explicitly saved HTTPS origin, a same-origin form destination and an entry eligible for filling without a master-password re-prompt. This code hasn't had an independent security review. To report a vulnerability, see [SECURITY.md](SECURITY.md).

Secure notes, cards and identities aren't supported and stay hidden. Vault login supports authenticator apps and email codes for two-step login. You can switch methods when your account has both enabled. Bitwarden's emailed new device codes are also supported.

## Development

Keep translated controls close to the rendered width of their English labels. Check narrow button rows in the 380 px popup and use familiar abbreviations where space is tight.

```sh
node test/test.mjs
docker run -d --name bwlite-vw -p 127.0.0.1:8099:80 -e I_REALLY_WANT_VOLATILE_STORAGE=true \
  -e LOGIN_RATELIMIT_MAX_BURST=100 -e LOGIN_RATELIMIT_SECONDS=1 vaultwarden/server
node test/test.mjs --integration
./pack.sh
```

`node test/test.mjs` runs the offline checks. Add `--integration` to test against the disposable local Vaultwarden above. CI also runs the browser suite on pushes to `main` and on pull requests, then builds and lints the extension for Firefox.

To exercise the unpacked extension in Chromium against that same disposable server, run `npm install --no-save --no-package-lock playwright@1.65.1`, `npx playwright install chromium`, then `node test/test.mjs --integration --browser`. This checks embedded logins, split registration, protected updates and the resulting credentials in Vaultwarden. It also runs the form recognition and language regression suites. You can run those independently with `node test/test-forms-browser.mjs` and `node test/test-locales-browser.mjs`.

To publish a [GitHub Release](https://github.com/snakexgc/bw-lite-pro/releases), set the version in `manifest.json`, commit it and push a matching annotated tag (for example, `v0.0.1` for version `0.0.1`). The Release workflow runs CI and publishes the three extension ZIPs and a source archive. The tag message supplies the release notes. Store submission requires manually running the separate Stores workflow.

bw lite+ is a fork of Ben Adrian Sarmiento’s [BW Lite](https://github.com/yowmamasita/bw-lite), distributed under the [MIT License](LICENSE). The project is independent of Bitwarden, Inc.

`vendor/argon2.umd.min.js` is [hash-wasm](https://github.com/Daninet/hash-wasm), also MIT. `vendor/public_suffix_list.dat` and the generated `vendor/public_suffix_list.js` are the [Public Suffix List](https://publicsuffix.org/list/) from 2026-10-20, licensed under the [Mozilla Public License 2.0](https://mozilla.org/MPL/2.0/). Keep both files together when updating the list, and regenerate the .js with `vendor/psl.sh <list date>`. `vendor/argon2.umd.min.js` is `dist/argon2.umd.min.js` from hash-wasm 4.12.0, unmodified.
