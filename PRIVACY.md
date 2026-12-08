# Privacy

bw lite+ connects to the Bitwarden or Vaultwarden server you sign in to for authentication and vault sync. It sends that server your email, a hash derived from your master password, two-step login codes, and your encrypted vault items when you add or edit them. Your master password itself never leaves the extension.

When a passkey request requires a WebAuthn related-origin check, bw lite+ reads the public `/.well-known/webauthn` document from the domain for which the passkey was requested. The extension uses the document to verify that the requesting site is allowed to use a passkey for that domain. The HTTPS request omits cookies and the page referrer.

The Firefox package uses the webRequest permission to check whether a top-level page allows passkey registration and sign-in when Firefox does not expose that information to content scripts. The extension keeps the recent document addresses, response times and the two passkey permissions in memory for the tab. Closing the tab clears this record.

While a vault is unlocked, extension session memory holds its key and a searchable list of names, usernames, saved URLs, and indicators such as whether a login has a password or an authenticator code. Passwords, authenticator seeds, custom field values, notes and passkey private keys are decrypted from individual vault items as needed. Locking clears the key and list from extension storage. Your browser profile stores encrypted vault items, an encrypted search index, an encrypted list of available folders, organizations and collections, account settings and login tokens. Choosing **Never lock** also stores a usable vault key in your profile so the vault can reopen after a browser restart.

The generator runs locally. Each vault can keep 50 generated passwords, passphrases and usernames in this browser profile, encrypted with that vault's key. The Generator tab uses the first unlocked vault in your priority order. The login editor uses the vault that owns the login and skips history for entries requiring a master password re-prompt. The extension records each result’s copy status as copied, not copied or unknown. Clearing the history or removing that vault deletes its local history. The email address, domain and website you enter as generator settings stay in popup memory. Generated aliases can include those details.

Send encrypts the share name, text, file name, file contents and private notes in the extension. Your selected vault server receives encrypted data, a vault-encrypted copy of the Send key, and the access settings needed to enforce the link's restrictions. The server may direct file uploads to its storage provider. The recipient's decryption key is in the link fragment. Copying the link places that key on your clipboard.

The extension has no analytics, tracking, advertising, or telemetry. The developer does not collect, sell, or share user data from the extension.

The extension checks the current page for login fields. On HTTPS pages it can automatically fill one matching login from an unlocked vault. You can choose how the page matches a saved address or turn off automatic filling in **Settings → Autofill**. The field menu uses the username shown on the form to rank suggestions locally. The extension handles passkey requests from the site.

**Make bw lite+ your default password manager** requests the optional `privacy` permission. It can turn off the browser’s password saving prompts and, on Chromium, its address and payment autofill. Clearing the checkbox releases the extension’s control of those settings. The extension reads only those settings through this permission and handles them locally.

Submitting a login, registration or password change can create a pending login in the toolbar popup. Extension session memory holds the submitted username, password, page title, website and draft edits, including any authenticator key, notes or custom values you enter. The stored website omits URL credentials, query strings and fragments from the submitted page. Each pending bubble shows the name, username and site. Opening the toolbar acknowledges the reminder. Saving or discarding removes the review. It also clears when its eligible vaults are locked or removed, or the browser session ends.

Extension session memory also remembers the current toolbar view and unfinished vault item edits so they can reopen in the toolbar or an independent window. The draft may contain credentials or other private fields you enter. Saving, cancelling, locking or removing its vault, or ending the browser session clears the draft.

The fork’s [issue tracker for general questions](https://github.com/snakexgc/bw-lite-pro/issues) is currently disabled.
