# Fill and save logins

## Automatic filling

Unlock your vault and open an HTTPS site. If exactly one login matches, bw lite+ can fill a recognized sign-in form in the main page. This also works when the form appears later or the site asks for the username and password on separate steps.

Choose **Default URI match detection** under **Settings → Autofill**.

| Option | What matches |
| --- | --- |
| Base domain | The registrable domain, including sibling subdomains and all ports |
| Hostname | The full hostname, including subdomains, on any port |
| Host (default) | The full hostname and port |
| Host and path | The full hostname, port, and exact path, ignoring query parameters and fragments |

The popup, toolbar count, field menu and keyboard shortcut use this setting for each saved address without its own URI rule. For example, with **Host** selected, a login saved for `https://mail.example.com` stays out of the suggestions on `https://admin.example.com` and `https://mail.example.com:8443`. A rule set on an individual address takes precedence for suggestions. Equivalent domains apply only to base-domain matches.

Autofill treats `http://` and `https://` at the start of an address as equivalent, including for **Starts with** and **Exact** rules. Regular expressions still run against the original URL. The popup and field menu show the address as saved.

On page load, automatic filling runs only on HTTPS pages. A login saved for `http://mail.example.com` can fill on `https://mail.example.com` if it matches both the selected setting and any rule stored with that address. Equivalent domains cannot expand the scope of automatic filling. New websites added in bw lite+ use the default rule.

Base-domain matching follows the Public Suffix List, which keeps sites such as `alice.github.io` and `bob.github.io` separate. It also follows Bitwarden’s exclusion for `script.google.com`. To use a login specifically on that host, set the **Host** or **Exact** URI rule in Bitwarden and sync bw lite+.

Automatic filling requires a same-origin form destination. It preserves existing input and leaves submission to you. Use **Automatically fill a single matching login on HTTPS pages** under **Settings → Autofill** to turn page-load filling on or off for bw lite+. Any per-entry page-load preference stored in the vault is preserved for other clients.

## Choose a login

- Click a username or password field and choose an account, or open the popup and click **Fill** under **Autofill suggestions**. Each card below a field shows the username and the saved address that best matched the current page. The menu ranks matches by the username shown on the form, then by how closely the saved address matches the page. Recent use breaks ties. For an entry that requires your master password again, use the popup.
- Press **Ctrl+Shift+L** (**Cmd+Shift+L** on macOS) to fill the top matching login. For an embedded sign-in form, click the intended field first. The extension matches the embedded page’s own URL and shows its host in the popup when it differs from the main page. If the shortcut cannot choose between providers, it opens the picker.
- On a recognized sign-up form, choose an account to fill its username, password and password confirmation. If you use the site’s **Show password** control, you can still fill a recognized password field manually. The site’s visibility setting stays in effect.

The popup, field menu and keyboard shortcut check the form’s submission destination before writing. The form and each submit button must send to the page’s own origin.

On an HTTP page, you can select a matching login saved for HTTPS in the popup or field menu. The popup shows the HTTP destination. For these logins, the keyboard shortcut opens the picker and the field menu hides verification codes until you choose an account.

## Assign login fields

If a matching login fills the wrong fields or the form goes unrecognized, you can choose the inputs yourself.

1. Right-click the username input and choose **bw lite+ → Set as username field**.
2. Right-click the masked password input and choose **Set as password field**. If the site is showing the password, hide it first.
3. Choose a suggested login in the field menu or the popup, or press **Ctrl+Shift+L** (**Cmd+Shift+L** on macOS).

Assigning just one input fills only that input. Assign both on the same form to fill them together. The extension waits for your choice on this page, even if page-load autofill is enabled. This fill leaves custom fields and verification codes alone. The normal site, form destination and unlock checks still apply.

Assignments belong to the page or embedded frame's origin and path. A different query string or regular anchor keeps them. Routes beginning with `#/` or `#!/` have separate assignments. If a site changes the form or several fields look identical, the extension may be unable to match the fields safely. Right-click an editable field, select **Clear field assignments for this page**, then assign the fields again.

The browser can sync assignments to the same extension in other profiles connected to the same browser account with extension sync enabled. Chrome and Firefox use separate sync services. The assignments apply across your vaults in that profile. Syncing your Bitwarden vault does not transfer them.

## Fill a website verification code

Focus the website’s authenticator code field to see the matching logins that have an authenticator key. Each suggestion shows the account, its current code and the seconds remaining. The code refreshes when the countdown ends. Click an account, or use the arrow keys and press **Enter**, to fill just the verification code. This works with one input or a row of six or eight digit boxes. For a login that requires your master password again, choose it from the extension popup.

## Use a login saved for another site

In **Vault**, browse **All items** or search by entry name, username or saved URL across unlocked vaults. Click **Fill** on the entry, check the saved websites and the receiving website in the popup, then choose **Fill once**. This applies to the current form on the main HTTPS page. The entry keeps its existing website settings. If the page or form changes during review, choose the entry again.

## Save or update a login

After you submit a login, registration or password change, the toolbar icon flashes yellow when a new entry needs review. Opening the extension stops the reminder. The **Vault** tab shows one card per pending login, with its name, website and username. Choose any card to open that entry. Click **Back** to return to the list and keep your edits. Saving or discarding also returns you to the list, where the other pending logins remain available.

If you submit the same username again on the same site, the card shows the latest submission, even if you use a different page or tab. The protocol, hostname and port must match. Usernames are case-sensitive. Submitting the same login again without changing the password or page keeps your draft edits. Retrying with the password already in your vault clears an unedited update for that login.

For a new login, the name comes from the sign-in page’s title, with the hostname as a fallback. The username and masked password come from the form. The website uses the page’s address and path, omitting URL credentials, query strings and fragments. You can edit the address, add other websites and choose a vault if several are available.

Expand the sections below the websites to edit the authenticator key, notes, favorite status, master-password re-prompt, owner, collections, folder or custom fields. For an update, check the existing entry and saved websites before choosing **Update**. A protected entry requires your master password to open additional fields or confirm an update.

Pending logins and draft edits survive redirects, closing the login tab and reopening the popup during the same unlocked browser session. On a two-step form, bw lite+ can remember the username for one minute within the same tab, frame and origin. Choose **Never save for this site** on a new entry to silence future offers for its original host.

When a change form asks for the old password, the extension checks it against the matching logins before offering an update. A reset form can supply just a new password and its confirmation. When several saved accounts could own that password, the extension leaves them alone. A site can reject a submission after the reminder appears, so confirm the site accepted the change before saving the update.

![Login review showing the captured name, username, masked password, website and additional vault fields](../screenshots/save.png)

[Back to the README](../README.md)
