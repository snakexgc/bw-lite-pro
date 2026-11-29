# Vaults, passkeys and one-time codes

## Connect a vault

Open the extension and sign in with the same email and master password you use for your vault. For Bitwarden, enter `https://vault.bitwarden.com` or `https://vault.bitwarden.eu` in **Server**, depending on where your account is hosted. For Vaultwarden, enter your own server address.

If your account has two-step login, enter the code from your authenticator or email. When both methods are available, the popup starts with the authenticator. Choose **Switch method** to receive an email code. If Bitwarden asks you to verify a new device, enter the code it emails you.

To add another account, open **Manage vaults** at the bottom of **Vault** and choose **Add vault**. Give each account a label so you can tell entries apart when a list includes several vaults. Use the arrows in vault management to change their autofill priority.

## Find and manage logins

**Autofill suggestions** lists matches for the current page. **All items** lists logins from every unlocked vault. Search by name, username or saved website. Each card shows the entry name when present, followed by its websites and usernames. Click the arrow beside a website to open it in a new tab.

Use **new** to add a login or **edit** beside a username to update it. The popup lists login items only. If a login contains a TOTP secret, its current code and remaining time appear beside the account. Click the code to copy it. You can add a secret or an `otpauth://` URI in the editor.

Opening or unlocking the popup refreshes unlocked vaults last synced more than five minutes ago. Click **sync** or press **Ctrl+S** (**Cmd+S** on macOS) in the vault view to fetch changes immediately.

## Use a website passkey

When a website offers to create a passkey, choose **Save here** beside a matching login or **Save as new login**. The passkey syncs through your vault and can also be used in Bitwarden’s official apps. The next time the site asks for it, select the account in the extension. Choose **Use device or security key** to use your browser’s passkey options, including a phone or hardware key.
