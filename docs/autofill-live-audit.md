# Live website autofill audit

On December 2, 2026, Chromium 159.0.8154.6 filled the expected fields on **52 of 53** public login pages tested with the unpacked extension. **37 sites** exposed both username and password. On 36 of those, page-load autofill wrote both fields. Internet Archive filled both after a field-menu selection. The other 15 successful sites exposed the username step, which filled automatically on 14 sites and through the field menu on Bitwarden’s web vault. Instagram did not present a stable form. No login was submitted.

## Method

The two batches each used three disposable, signed-out Chromium profiles on Windows, an English browser locale, and one site per profile at a time. Each site received a different synthetic identity at `example.invalid` and a random test password. The extension stored an encrypted login with a verified HTTPS URI checksum for the observed login host. Page-load autofill and full-host matching were enabled. Username and password selectors came from an earlier inspection of the public pages.

The test waited for the expected editable controls, allowed 1.2 seconds for app initialization, then required every expected value to match for eight consecutive samples spaced 250 ms apart. When page-load filling did not produce a stable result, it clicked the extension’s suggestion. It observed input events, compared final values, checked open shadow roots and inspected frames. A test-only observer in the extension’s isolated world recorded the element and role of each synthetic value written by the extension. This let the test attribute values copied by page scripts. Form submission was canceled, navigation POSTs were blocked, and requests containing a literal or URL-encoded fixture value were blocked.

The first batch visited 37 public login pages from 15:45:29 through 15:47:14 UTC and produced `verified-live-final.json`. The second batch visited 16 additional two-field logins from 15:48:57 through 15:49:44 UTC and produced `verified-live-additional.json`. The combined JSON contains each site once.

The results establish field recognition and filling on the visible stage at the time of this run. Username-only rows end before the site’s next step. They provide no evidence about password entry on a later screen or about account authentication.

## Verified sites

| Public login page | Receiving host | Username selector | Password selector or stage | How it filled | Observation |
| --- | --- | --- | --- | --- | --- |
| [Amazon](https://www.amazon.com/gp/sign-in.html) | `www.amazon.com` | `#ap_email_login` | Username step | Page load |  |
| [AniList](https://anilist.co/login) | `anilist.co` | `input[placeholder="Email"]` | `input[placeholder="Password"]` | Page load |  |
| [AtCoder](https://atcoder.jp/login) | `atcoder.jp` | `#username` | `#password` | Page load |  |
| [Bandcamp](https://bandcamp.com/login) | `bandcamp.com` | `#username-field` | `#password-field` | Page load |  |
| [Bitbucket](https://bitbucket.org/account/signin/) | `id.atlassian.com` | `input[name=username]` | Username step | Page load | Redirect to Atlassian sign-in |
| [Bitwarden](https://vault.bitwarden.com/) | `vault.bitwarden.com` | `#email` | Username step | Field menu |  |
| [Box](https://account.box.com/login) | `account.box.com` | `#login-email` | Username step | Page load |  |
| [Chess.com](https://www.chess.com/login) | `www.chess.com` | `#login-username` | `#login-password` | Page load | Site copied email and password into secondary inputs |
| [Codeberg](https://codeberg.org/user/login) | `codeberg.org` | `#user_name` | `#password` | Page load |  |
| [Codecademy](https://www.codecademy.com/login) | `www.codecademy.com` | `#user_login` | `#login__user_password` | Page load |  |
| [DEV Community](https://dev.to/enter) | `dev.to` | `#user_email` | `#user_password` | Page load |  |
| [DigitalOcean](https://cloud.digitalocean.com/login) | `cloud.digitalocean.com` | `#email` | `#password` | Page load |  |
| [Discord](https://discord.com/login) | `discord.com` | `input[name=email]` | `input[name=password]` | Page load |  |
| [Docker](https://app.docker.com/login) | `login.docker.com` | `#username` | Username step | Page load | Redirect to Docker sign-in |
| [Dropbox](https://www.dropbox.com/login) | `www.dropbox.com` | `[name=susi_email]` | Username step | Page load |  |
| [Duolingo](https://www.duolingo.com/log-in) | `www.duolingo.com` | `input[placeholder="Email or username"]` | `input[placeholder="Password"]` | Page load |  |
| [Facebook](https://www.facebook.com/login/) | `www.facebook.com` | `input[name=email]` | `input[name=pass]` | Page load |  |
| [Figma](https://www.figma.com/login) | `www.figma.com` | `#email` | `input[type=password]` | Page load |  |
| [Gitea](https://gitea.com/user/login) | `gitea.com` | `#user_name` | `#password` | Page load |  |
| [Gitee](https://gitee.com/login) | `gitee.com` | `#user_login` | `#user_password` | Page load |  |
| [GitHub](https://github.com/login) | `github.com` | `#login_field` | `#password` | Page load |  |
| [Google](https://accounts.google.com/) | `accounts.google.com` | `#identifierId` | Username step | Page load |  |
| [Hacker News](https://news.ycombinator.com/login) | `news.ycombinator.com` | `form:first-of-type [name=acct]` | `form:first-of-type [name=pw]` | Page load |  |
| [Heroku](https://id.heroku.com/login) | `id.heroku.com` | `#email` | `#password` | Page load |  |
| [Inoreader](https://www.inoreader.com/login) | `www.inoreader.com` | `#username` | `#password` | Page load |  |
| [Internet Archive](https://archive.org/account/login) | `archive.org` | `#email-input` | `#password-input` | Field menu | Selected the extension suggestion on the email field |
| [LinkedIn](https://www.linkedin.com/login) | `www.linkedin.com` | `input[autocomplete~=username]` | `input[type=password]` | Page load | Site mirrored email and password to a second pair |
| [Microsoft](https://login.live.com/) | `login.live.com` | `#usernameEntry` | Username step | Page load |  |
| [MyAnimeList](https://myanimelist.net/login.php) | `myanimelist.net` | `#loginUserName` | `#login-password` | Page load |  |
| [Netflix](https://www.netflix.com/login) | `www.netflix.com` | `input[name=userLoginId]` | `input[name=password]` | Page load | Values remained after page hydration |
| [Notion](https://www.notion.so/login) | `app.notion.com` | `input[type=email]` | Username step | Page load | Ineligible password control received no fixture value |
| [OpenAI Community](https://community.openai.com/login) | `community.openai.com` | `#login-account-name` | `#login-account-password` | Page load |  |
| [OpenStreetMap](https://www.openstreetmap.org/login) | `www.openstreetmap.org` | `#username` | `#password` | Page load |  |
| [Overleaf](https://www.overleaf.com/login) | `www.overleaf.com` | `#email` | `#password` | Page load |  |
| [Packagist](https://packagist.org/login/) | `packagist.org` | `#username` | `#password` | Page load |  |
| [Pinterest](https://www.pinterest.com/login/) | `www.pinterest.com` | `#email` | `#password` | Page load |  |
| [Proton](https://account.proton.me/login) | `account.proton.me` | `#username` | Username step | Page load | Site mirrored username to its API frame |
| [PyPI](https://pypi.org/account/login/) | `pypi.org` | `#username` | `#password` | Page load |  |
| [Python.org](https://www.python.org/accounts/login/) | `www.python.org` | `#id_login` | `#id_password` | Page load |  |
| [Roblox](https://www.roblox.com/login) | `www.roblox.com` | `#login-username` | `#login-password` | Page load |  |
| [RubyGems](https://rubygems.org/sign_in) | `rubygems.org` | `#session_who` | `#session_password` | Page load |  |
| [Salesforce](https://login.salesforce.com/) | `login.salesforce.com` | `input[name=identifier]` | Username step | Page load | Email inside an open shadow root |
| [Scratch](https://scratch.mit.edu/accounts/login/) | `scratch.mit.edu` | `#id_username` | `#id_password` | Page load |  |
| [Slack](https://slack.com/signin) | `slack.com` | `#signup_email` | Username step | Page load | Hidden, read-only email mirror |
| [Spotify](https://accounts.spotify.com/en/login) | `accounts.spotify.com` | `#username` | Username step | Page load |  |
| [Stack Overflow](https://stackoverflow.com/users/login) | `stackoverflow.com` | `#email` | `#password` | Page load |  |
| [Steam](https://store.steampowered.com/login/) | `store.steampowered.com` | `input[type=text]:not([name=term])` | `input[type=password]` | Page load |  |
| [Twitch](https://www.twitch.tv/login) | `www.twitch.tv` | `#login-username` | Username step | Page load |  |
| [Ubuntu One](https://login.ubuntu.com/) | `login.ubuntu.com` | `#id_email` | `#id_password` | Page load |  |
| [Vercel](https://vercel.com/login) | `vercel.com` | `input[name=email]` | Username step | Page load |  |
| [Wikipedia](https://en.wikipedia.org/wiki/Special:UserLogin) | `auth.wikimedia.org` | `#wpName1` | `#wpPassword1` | Page load | Redirect to Wikimedia sign-in |
| [WordPress.org](https://login.wordpress.org/) | `login.wordpress.org` | `#user_login` | `#user_pass` | Page load |  |

The isolated-world observer recorded no writes to unexpected fields on the 52 passing sites. Four sites also managed their own copies of the entered values.

- **Chess.com** copied the values into inputs `#username` and `#password`. The extension wrote to `#login-username` and `#login-password`.
- **Slack** copied the email into a hidden, read-only control named `email`. The extension wrote only to `#signup_email`. The mirror received no input event.
- **LinkedIn** reflected the visible login state in a separate, ineligible email and password pair. The observer saw writes to the visible pair and no writes to the duplicate pair.
- **Proton** populated `#username` in its `account-api.proton.me` frame. The observer recorded the extension’s username write in the `account.proton.me` main page only.

On Notion the visible email input received the synthetic username. The page also contained an ineligible password input. It received neither fixture value.

## Failed and blocked attempts

**Final two batches.** No site with a stable tested form failed the write and persistence checks. Instagram returned HTTP 200, but its username and password controls disappeared during page initialization. The test recorded a blocked result. The earlier public-page inventory saw `input[name=email]` and `input[name=pass]` there.

**Earlier failed checks.** Preliminary runs found Slack’s field menu during a same-origin route change, a transient Netflix fill that did not persist, and inconsistent LinkedIn page-load filling. The verified 37-site batch confirmed page-load filling on all three. An earlier harness also treated Notion’s non-interactive password input as a target, missed Salesforce’s shadow-root field and flagged site-managed copies on LinkedIn and Proton. The final checks use interactive selectors and isolated-world write evidence. Results from those preliminary runs are excluded from the table.

**Other public pages considered.** During a separate discovery pass GitLab, WordPress.com, npm, eBay, PayPal, Canva, Cloudflare, Moodle and OpenAI returned HTTP 403. Mozilla showed a client challenge. The direct Atlassian entry point, Adobe, Zoom, Reddit, Shopify, Netlify and CSDN did not yield a verified editable login selector during that pass. These pages add no successful cases. Bitbucket’s redirect did yield a tested Atlassian-hosted field and appears once in the table.

Discovery for the second batch also encountered HTTP 403 on itch.io, Lichess, Codeforces, HackerRank, Discourse Meta, Hugging Face, Launchpad, Letterboxd, Pocket Casts, SourceForge, Postman, ResearchGate, Discogs, The StoryGraph, LibraryThing, Dreamwidth and Goodreads. Last.fm returned HTTP 406 with a rate-limit page. Khan Academy showed a client challenge. None of those discovery attempts is included in the 53 tested pages.

## Repeat the audit

After installing the Chromium test dependencies, run one of these commands from the repository root.

```sh
node test/test-autofill-live.mjs --live
node test/test-autofill-live.mjs --live --output=report.json Slack Netflix LinkedIn Notion
```

The runner prints the JSON report path and exits nonzero if a selected site fails or is blocked. The default output is in the system temporary directory. The report includes the observed hosts and paths, page-load or menu result, fixture-write destinations, page-managed copies, hidden fields and reasons for incomplete cases. This test is opt-in and runs independently of CI.
