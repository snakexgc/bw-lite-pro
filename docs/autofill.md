# Fill and save logins

## Automatic filling

Unlock your vault and open a saved HTTPS site. If exactly one login matches and the entry includes that exact origin (scheme, host and port), bw lite+ can fill a recognized sign-in form in the main page. This also works when the form appears later or the site asks for the username and password on separate steps.

Automatic filling requires a same-origin form destination. It preserves existing input and leaves submission to you. To turn it off, open vault management from the **Vault** tab and clear **Automatically fill a single matching login on HTTPS pages**.

## Choose a login

- Click a username or password field and choose an account, or open the popup and click **Fill** under **Autofill suggestions**. Suggestions use the entry’s Bitwarden URI match settings and equivalent domains. For an entry that requires your master password again, use the popup.
- Press **Ctrl+Shift+L** (**Cmd+Shift+L** on macOS) to fill the top matching login. For an embedded sign-in form, click the intended field first. The extension matches the embedded page’s own URL and shows its host in the popup when it differs from the main page. If the shortcut cannot choose between providers, it opens the picker.
- On a recognized sign-up form, choose an account to fill its username, password and password confirmation. If you use the site’s **Show password** control, you can still fill a recognized password field manually. The site’s visibility setting stays in effect.

The popup, field menu and keyboard shortcut check the form’s submission destination before writing. The form and each submit button must send to the page’s own origin. Open the HTTPS page when a login saved for HTTPS matches an HTTP page.

## Use a login saved for another site

In **Vault**, browse **All items** or search by entry name, username or saved URL across unlocked vaults. Click **Fill** on the entry, check the saved websites and the receiving website in the popup, then choose **Fill once**. This applies to the current form on the main HTTPS page. The entry keeps its existing website settings. If the page or form changes during review, choose the entry again.

## Save or update a login

After you submit a login, registration or password change, choose **Review save** when the bar appears. It can appear even if the page stays at the same URL. On a two-step form, bw lite+ can remember the username for one minute within the same tab, frame and origin.

For a new login, choose the destination vault if several are unlocked, then click **Save**. A registration creates a new entry unless the same username and password are already saved for that origin. For an update, check the vault, entry name and saved URLs, then click **Update**. A protected entry requires your master password. **Not now** dismisses the offer. **Never** on a new-login offer turns off future save prompts for that host.

[Back to the README](../README.md)
