# Send

Open **Send** after unlocking your vault. If you use several accounts, select the vault that will own the share. Its list includes text and file Sends created on other Bitwarden clients. Search by share name, file name or ID. Send requires HTTPS for remote servers. HTTP is available for a server on the local loopback interface.

## Share text or a file

1. Choose **New text** or **New file**. From the toolbar popup, file creation opens in a separate extension window so the file picker and upload can stay open.
2. Enter a name and the text, or select a file. Choose a deletion date. The default is seven days from creation.
3. Under **Options**, you can set an earlier expiry, a maximum access count or a password. Private notes are for the sender. For text Sends, you can also require the recipient to reveal the text.
4. Choose **Create Send**, then **Copy link**. Share the entire link, including everything after the `#`. If you set a password, give that to the recipient separately.

File availability and upload limits depend on the selected account and its server. Keep the file window open until you see **Send created**.

## Manage access

Choose **View Send** to inspect the content and settings. **Open web vault** opens the server’s Send management page, where you can change an existing link’s access settings, password, content or deletion date. Bitwarden and Vaultwarden accept unconditional updates to existing links, so submitting a stale form can overwrite another client’s changes.

For a text Send, **Create with a new link** opens a draft with the original text and access restrictions. Enter a password if the source was password protected. You can tighten the settings. When there is an access limit, the new link starts with at most the original’s remaining accesses. Each link has its own key and counter, so both links can grant access until you delete them or they expire. For a file, choose **New file** and select the file again. Manage email-verified Sends in the web vault.

**Delete** revokes a link. If a Send cannot be decrypted, the list shows its ID and still offers deletion. Verify the ID before confirming.
