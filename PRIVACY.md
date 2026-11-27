# Privacy

bw lite+ talks only to the Bitwarden or Vaultwarden server you sign in to. It sends that server your email, a hash derived from your master password, two-step login codes, and your encrypted vault items when you add or edit them. Your master password itself never leaves the extension.

Your vault key and the decrypted list are kept in the browser's memory-only session storage and are removed when you lock or close the browser, unless you pick Never lock. Encrypted vault data, account settings and login tokens are stored in your browser profile.

The developer receives nothing: there is no analytics, tracking, advertising or telemetry, and no data is sold or shared with anyone.

The extension checks the current page for login fields. On a saved HTTPS origin it can automatically fill one matching login from an unlocked vault. You can disable automatic filling in Vaults or pick a login manually. Submitting a login, registration or password change can produce a save offer. The extension also handles passkey requests from that site.

The fork’s [issue tracker for general questions](https://github.com/snakexgc/bw-lite-pro/issues) is currently disabled.
