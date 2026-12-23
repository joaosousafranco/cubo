# Automatic publishing

How an approved post goes out on its own, and the one-time setup it needs. Decided with the maintainer on 2026-12-23:
official APIs for LinkedIn and Instagram, the marketing Chrome window for Reddit (Reddit approves API access by hand
since November 2025 and often refuses personal scripts).

## How it works

1. The director writes the post (text, video, channel, time) as a draft in `drafts/`, and it shows in the Cubo app
   under *Waiting for your OK*.
2. The maintainer approves or rejects it in the app. The approval is tied to that exact text: any change after it
   needs a new approval.
3. On the proposed day, the director publishes exactly the approved text and video: LinkedIn and Instagram through
   their APIs, Reddit through the marketing Chrome window.
4. The post's link, time and channel go into `LOG.md` (*Published*) and the app; its numbers go into the scorecard.

## Where secrets live

Every token, key and secret is kept in the **macOS Keychain**, under the account `cubo-marketing`. None goes into this
repository, the Cubo app, a log or a chat. `scripts/keychain.mjs` reads and writes them without putting them on a
command line. To see or remove them: *Keychain Access* app, search `cubo-marketing`.

## One-time setup

### LinkedIn (about 10 minutes)

1. LinkedIn apps must belong to a LinkedIn Page you administer. If you have none, create a free one (for example
   "Cubo") from LinkedIn, *For Business* > *Create a Company Page*.
2. Go to <https://www.linkedin.com/developers/apps/new>. App name `Cubo publisher`, choose that Page, upload
   `docs/brand/cubo-icon.svg` as a PNG logo (or any logo), accept the terms, *Create app*. If LinkedIn asks to verify
   the app with the Page, approve it as the Page admin.
3. On the app's **Products** tab, request **Share on LinkedIn** and **Sign In with LinkedIn using OpenID Connect**
   (both are self-serve and free).
4. On the **Auth** tab, under *Authorized redirect URLs*, add `http://127.0.0.1:8788/callback`.
5. Still on the Auth tab, copy the *Client ID* and *Primary Client Secret* into the Keychain. In Terminal, run each
   line and paste the value when asked (nothing is shown as you paste):

   ```bash
   security add-generic-password -U -a cubo-marketing -s linkedin-client-id -w
   security add-generic-password -U -a cubo-marketing -s linkedin-client-secret -w
   ```

6. Tell the director. They run `node docs/marketing/scripts/linkedin-auth.mjs`, your browser opens LinkedIn's
   permission page, and you choose **Allow**. LinkedIn member tokens last about 60 days (to confirm on first sign-in:
   the script prints the date); the director asks you to sign in again before then.

### Instagram (about 10 minutes)

1. In the Instagram app: *Settings* > *Account type and tools* > *Switch to professional account* > **Creator**. It is
   free, and you can switch back.
2. Go to <https://developers.facebook.com/apps> > *Create app*. Pick the use case for managing messaging and content
   on Instagram, then **API setup with Instagram login**.
3. Under *Generate access tokens*, add your Instagram account and generate a token. It needs the
   `instagram_business_basic` and `instagram_business_content_publish` permissions. The app can stay in development
   mode: it only posts to your own account.
4. Put the token in the Keychain:

   ```bash
   security add-generic-password -U -a cubo-marketing -s instagram-access-token -w
   ```

5. Tell the director, who checks it and turns it into a long-lived token (about 60 days) that they refresh before it
   expires.

Meta changes its dashboard often: if a screen looks different, tell the director, who walks through it with you.

### Reddit (2 minutes)

The director opens the marketing Chrome window (`node docs/marketing/scripts/social-browser.mjs open`): the real
Google Chrome on this Mac, at full speed, with its own profile under
`~/Library/Application Support/cubo-marketing/`, separate from your everyday Chrome and from the floor browser. Sign
in to Reddit there once and close the window; the sign-in is kept for the next posts.

## Known limits

- Posting to Reddit through an automated browser may go against Reddit's rules on automation (not verified). The
  risk is low for a few hand-approved posts a month from a real account, and the maintainer chose it knowingly.
- Tokens expire (about 60 days for LinkedIn and Instagram). The daily run checks the dates and asks for a new
  sign-in a week before.
- Instagram publishes a Reel from a public video URL; the director uses the file from the repository's `main`
  branch or a release asset.
