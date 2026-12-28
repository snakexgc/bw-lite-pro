# bw lite+

[![CI](https://github.com/snakexgc/bw-lite-pro/actions/workflows/ci.yml/badge.svg)](https://github.com/snakexgc/bw-lite-pro/actions/workflows/ci.yml)

A lightweight Chrome and Firefox extension for Bitwarden and Vaultwarden. Add your accounts and search their logins together. The popup follows your browser language and supports English and Simplified Chinese.

<p>
  <img src="screenshots/popup.png" width="360" alt="Vault tab with two accounts grouped in one card in Autofill suggestions and All items">
  <img src="screenshots/generator.png" width="360" alt="Generator tab showing a sample password, character options and access to generator history">
</p>

Open **Vault** to see suggestions for the site you’re on. If the account you want is saved under another address, search for it and review the destination before filling. On an HTTPS page with one matching login, bw lite+ can fill the sign-in form as you open it. It also handles website passkeys.

Logins in the same vault with the same name and saved website addresses share one card, with a divider between accounts.

If the site matches but the form is missed, right-click each login field and use **bw lite+ → Set as username field** or **Set as password field**. Then choose the account in the popup or press **Ctrl+Shift+L**. [How field assignments work](docs/autofill.md#assign-login-fields)

The toolbar icon flashes yellow when there’s a new login to review. Open the extension to stop the reminder, then choose a bubble under **Pending logins** at the top of the vault. You can edit, save or discard each login in any order, even after the site redirects you.

Open **Codes** to see the current and next verification codes for logins across your unlocked vaults. Click either code to copy it. Choose **Add TOTP** to enter a setup key or import a QR image. You can also right-click a QR code on a website and choose **Scan QR code to add TOTP**. Confirm the suggested login, search your unlocked vaults, or choose **New login** to open the full editor with the setup key and website prefilled when available. [Add verification codes](docs/vaults.md#add-a-verification-code)

**Codes** loads website icons from each vault’s icon service. To keep website hostnames local, turn off **Show website icons in Codes** under **Settings → Appearance**.

Open **Generator** to create a password, passphrase or username. Its history keeps the last 50 generated values and shows each result’s copy status.

Open **Send** to share encrypted text or a file, copy its link, and manage access. [Using Send](docs/send.md)

[Vaults, passkeys and one-time codes](docs/vaults.md) · [Filling and saving logins](docs/autofill.md) · [Generator options and history](docs/generator.md)

## Install

[Install bw lite+ from the Chrome Web Store](https://chromewebstore.google.com/detail/bw-lite+/akifnpgnbmfnngelhaafammlncemhdeg).

For manual installation, download the package for your browser from [GitHub Releases](https://github.com/snakexgc/bw-lite-pro/releases).

- **Chrome, Edge or Brave.** Extract `bw-lite-pro-<version>.zip` somewhere permanent. On the browser’s extensions page, turn on **Developer mode**, click **Load unpacked** and select the folder containing `manifest.json`. To try the current source, select this repository’s root folder.
- **Firefox 140 or later.** Download `bw-lite-pro-<version>-firefox.zip`. Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and select the ZIP. Firefox unloads this temporary installation when you restart the browser.

## Security

Your master password stays in the extension. Your browser profile stores encrypted vault data, account details and login tokens. By default, locking the vault or quitting the browser clears its key and searchable login summaries from session memory. **Never lock** keeps the key in your profile across restarts. The extension has not had an independent security review. [Privacy](PRIVACY.md) · [Security policy](SECURITY.md)

## Development

The browser runs the JavaScript in this repository directly. Run the offline checks from the repository root with `node test/test.mjs`. For browser tests, packaging, releases and third-party licenses, see the [development guide](docs/development.md).

bw lite+ is an independent fork of Ben Adrian Sarmiento’s BW Lite and is distributed under the MIT license. [Upstream project](https://github.com/yowmamasita/bw-lite) · [License](LICENSE)
