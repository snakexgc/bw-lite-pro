# Vaults, passkeys and one-time codes

## Connect a vault

Open the extension and sign in with the same email and master password you use for your vault. For Bitwarden, enter `https://vault.bitwarden.com` or `https://vault.bitwarden.eu` in **Server**, depending on where your account is hosted. For Vaultwarden, enter your own server address.

Use the HTTPS address of your self-hosted vault, including its path prefix if needed. Vault requests follow HTTP redirects. A server running on your own device may use HTTP with `localhost`, a `127.x.x.x` address or `[::1]`. A previously added remote HTTP vault can still be unlocked offline or removed. To resume syncing, add its HTTPS address and sign in there.

If your account has two-step login, enter the code from your authenticator or email. When both methods are available, the popup starts with the authenticator. Choose **Switch method** to receive an email code. If Bitwarden asks you to verify a new device, enter the code it emails you.

Select **Remember this device for two-step login** to reuse the server’s trust token on this browser. The checkbox starts off. To remove a saved token locally, choose **Forget device** beside the account in **Manage vaults**.

To add another account, go to **Settings → Vault options → Manage vaults** and choose **Add vault**. Accounts appear under their server domains.

To end an account session on this browser, choose **Log out** on the unlock screen or under **Settings → Account security**. When multiple accounts are available, choose which one to log out and confirm. Logging out clears that account’s local session and cache. Sign in again to reopen its vault.

## Import and export a personal vault

Under **Settings → Vault options**, choose **Import vault** or **Export vault**, then select an unlocked account. Import accepts a file or pasted file contents. Review the item and folder counts before confirming. Each import creates new items, so importing the same file twice can duplicate them. Restoring Bitwarden JSON to the same vault reuses folders whose IDs still exist there.

Bitwarden JSON supports folders, logins, secure notes, cards, identities, SSH keys, bank accounts, driver's licenses, passports and saved passkeys. Bitwarden CSV covers logins and secure notes. The transfer covers personal vault items. Organization data, attachments, trash and Sends are outside its scope.

Export starts with password-protected JSON selected. Use the file password to restore into another account. Account-restricted JSON requires the original account and the same vault encryption key. Plain JSON and CSV expose the contained secrets to anyone who can open the file. Export asks for the selected account’s master password, fetches current data from its server and creates the download locally.

## Find and manage logins

**Autofill suggestions** lists matches for the current page. **All items** lists logins from every unlocked vault. Search by name, username or saved website. Each card shows the entry name when present, followed by its websites and usernames. Click the arrow beside a website to open it in a new tab.

Use **new** to add a login or **edit** beside a username to update it. The popup lists login items only. The editor includes website match rules, favorite and master-password re-prompt settings, passkey details, folders and collections, and custom fields. When automatic filling is enabled, you can set a page-load preference for each login. If a login contains a TOTP secret, its current code and remaining time appear beside the account. Click the code to copy it. You can add a secret or an `otpauth://` URI in the editor.

You can change an organization login’s collections in the editor. The extension selects the collection endpoint from the server configuration, including the one supported by Vaultwarden servers that report API compatibility version `2026.6.0`. Login fields and collection assignments save separately. [Tested server versions and endpoints](bitwarden-request-audit.md)

Opening or unlocking the popup refreshes unlocked vaults last synced more than five minutes ago. Click **sync** in **Vault** or **Sync now** in **Settings → Vault options** to fetch changes immediately. You can also press **Ctrl+S** (**Cmd+S** on macOS) in either view.

Both Bitwarden's field-level encryption and Cipher Blob v1 work for existing login items. An edited blob login is saved in the same format.

When an organization hides passwords, the editor keeps the password and TOTP secret hidden and preserves both when you edit other fields. After upgrading an older offline cache, you can search and manually select entries immediately. For saved addresses without a URI checksum, matching resumes only if a sync confirms the account supports those legacy addresses.

## Use verification codes

Open **Codes** to see all active logins with an authenticator key across unlocked vaults. Search by login name, username or website. Archived and deleted logins stay out of this list. Each login has its own card, even when two accounts use the same website.

Click the card to copy the current code or click **Next** to copy the code for the next interval. Wait for the countdown to restart before using the next code. Spaces between digits are for readability and are omitted when copying. The timer and bar follow each login’s own period.

If a login requires a master password re-prompt, verify it to reveal that card. It hides again when you scroll it out of view, change the search or leave **Codes**. Codes are generated locally from the saved key. The display also supports imported Steam Guard keys and custom TOTP lengths from 1 to 10 digits.

## Use a website passkey

When a website offers to create a passkey, choose **Save here** beside a matching login or **Save as new login**. The passkey syncs through your vault and can also be used in Bitwarden’s official apps. The next time the site asks for it, select the account in the extension. Choose **Use device or security key** to use your browser’s passkey options, including a phone or hardware key.

On sites that offer passkey autofill, focus the account field and select a passkey suggestion. The extension window shows the selected account for confirmation. The browser can offer its own passkeys at the same time. To use only the browser, turn off **Ask bw lite+ to save and use passkeys** under **Settings → Autofill**.

Each login stores one passkey. Choose **Replace passkey** and confirm to overwrite it, or save a second login to retain both credentials. To remove a passkey, edit its login, expand **Authenticator, notes and security**, select **Remove the saved passkey when updating**, and save. Removing it from the vault leaves the website’s registered credential in place.

Embedded sign-in on Chromium requires the page’s effective Permissions Policy to allow WebAuthn. Firefox 159 was tested with its policy inspection API disabled. In that configuration the extension checks the HTTP response policy for top-level pages, and Firefox handles requests inside frames. Cross-origin registration and requests that require a hardware authenticator or the PRF extension also use the browser.

Enter the selected vault’s master password when the website requests or prefers user verification, including when it uses the default preference. Entries with master-password re-prompt also require this step. When the site discourages verification and the entry permits it, choosing the account confirms your presence.
