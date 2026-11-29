# Generator

Unlock your vault and open **Generator** at the bottom of the popup. Each time you enter the tab, return from history or switch between **Password**, **Passphrase** and **Username**, the generator runs with that mode’s current settings. Choose **Regenerate** for another result or **Copy** to put the current one on your clipboard.

## Password

The default password has 15 characters, with at least one uppercase letter, one lowercase letter, one digit and one symbol from `!@#$%^&*`. **Avoid ambiguous characters** is enabled by default and excludes uppercase `I` and `O`, lowercase `l`, and the digits `0` and `1`.

Set **Length** to 5–128 and choose the character groups the site accepts. **Minimum digits** and **Minimum special characters** each accept 0–9 when their group is enabled. The generator applies the owning vault's synced organization policies, including required character groups, minimum counts and any required password or passphrase mode.

## Passphrase

The default passphrase joins six lowercase words with hyphens. Choose 3–20 words. Enter a single separator character or leave **Word separator** empty to join the words directly. **Capitalize words** capitalizes the first letter of each word. **Include a number** appends one digit to a randomly chosen word. The words come from [EFF’s Long Wordlist](https://www.eff.org/dice).

## Username

| Username type | How it works |
| --- | --- |
| **Random word** (default) | Generates one lowercase word. You can capitalize it or append four digits. |
| **Plus-addressed email** | Adds a tag to your email address, such as `alex+shop.example@inbox.example`. |
| **Catch-all email** | Uses the tag as the address at your catch-all domain, such as `shop.example@inbox.example`. |

Both email options default to a random eight-character tag. Choose **Website name** to use the hostname instead. The **Website** field starts with the current host when available and can be edited. The extension remembers settings such as the alias type. The email address, domain and website fields are temporary. Each generated email alias is saved in encrypted history.

## Generator history

Open **Generator history** to see the last 50 passwords, passphrases and usernames you generated, newest first. Generating the same value twice creates two rows. The icon beside **Copy** shows the status of that row.

- A red cross marks a newly generated result you have yet to copy.
- A green check means you successfully copied the result from the preview or its history row.
- A gray circled question mark means the copy status is unknown. It appears after a failed copy or on an older entry saved without a copy status. Copy the result successfully to turn the question mark into a green check.

The Generator tab uses the first unlocked vault in your priority order. In the login editor, **Gen** uses the selected or existing login's vault for both its policy and its encrypted history. Switching the destination vault clears a generated password from the form. Credentials generated in an editor that required a master password re-prompt stay out of history. Locking a vault hides its history. To erase that vault’s history, select **Clear history** and confirm with **Clear**.
