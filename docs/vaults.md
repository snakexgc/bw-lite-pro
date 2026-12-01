# Vaults, passkeys and one-time codes

## Connect a vault

Open the extension and sign in with the same email and master password you use for your vault. For Bitwarden, enter `https://vault.bitwarden.com` or `https://vault.bitwarden.eu` in **Server**, depending on where your account is hosted. For Vaultwarden, enter your own server address.

Use the final HTTPS address of your self-hosted vault, including its path prefix if needed. The extension sends authenticated requests directly to that address and rejects redirects. A server running on your own device may use HTTP with `localhost`, a `127.x.x.x` address or `[::1]`. A previously added remote HTTP vault can still be unlocked offline or removed. To resume syncing, add its HTTPS address and sign in there.

If your account has two-step login, enter the code from your authenticator or email. When both methods are available, the popup starts with the authenticator. Choose **Switch method** to receive an email code. If Bitwarden asks you to verify a new device, enter the code it emails you.

Select **Remember this device for two-step login** to reuse the server’s trust token on this browser. The checkbox starts off. To remove a saved token locally, choose **Forget two-step login on this device** in **Manage vaults**.

To add another account, open **Manage vaults** at the bottom of **Vault** and choose **Add vault**. Give each account a label so you can tell entries apart when a list includes several vaults. Use the arrows in vault management to change their autofill priority.

## Find and manage logins

**Autofill suggestions** lists matches for the current page. **All items** lists logins from every unlocked vault. Search by name, username or saved website. Each card shows the entry name when present, followed by its websites and usernames. Click the arrow beside a website to open it in a new tab.

Use **new** to add a login or **edit** beside a username to update it. The popup lists login items only. The editor includes website match rules, favorite and master-password re-prompt settings, passkey details, folders and collections, and custom fields. When automatic filling is enabled, you can set a page-load preference for each login. If a login contains a TOTP secret, its current code and remaining time appear beside the account. Click the code to copy it. You can add a secret or an `otpauth://` URI in the editor.

Reassigning an existing organization item requires the server's `shared-folders_v2` endpoint. Vaultwarden 1.37.4 returns 404 for this endpoint. Login field changes can still save separately.

Opening or unlocking the popup refreshes unlocked vaults last synced more than five minutes ago. Click **sync** or press **Ctrl+S** (**Cmd+S** on macOS) in the vault view to fetch changes immediately.

Both Bitwarden's field-level encryption and Cipher Blob v1 work for existing login items. An edited blob login is saved in the same format.

When an organization hides passwords, the editor keeps the password and TOTP secret hidden and preserves both when you edit other fields. After upgrading an older offline cache, you can search and manually select entries immediately. For saved addresses without a URI checksum, matching resumes only if a sync confirms the account supports those legacy addresses.

## Use a website passkey

When a website offers to create a passkey, choose **Save here** beside a matching login or **Save as new login**. The passkey syncs through your vault and can also be used in Bitwarden’s official apps. The next time the site asks for it, select the account in the extension. Choose **Use device or security key** to use your browser’s passkey options, including a phone or hardware key.

Enter the selected vault’s master password when the website requests or prefers user verification, including when it uses the default preference. Entries with master-password re-prompt also require this step. When the site discourages verification and the entry permits it, choosing the account confirms your presence.
