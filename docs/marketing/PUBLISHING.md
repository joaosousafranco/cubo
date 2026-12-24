# Automatic publishing

**Since 2026-12-23 (later that day) the maintainer gave a standing authorization: the director publishes posts and replies to comments without asking.** Drafts then carry `approved-by: standing` with `approved: <hash>`, and `publish.mjs` accepts that in place of an app approval record. The app-approval flow below stays available for anything the maintainer wants to see first.

How an approved post goes out on its own, and the one-time setup it needs. Decided with the maintainer on 2026-12-23:
every channel goes through the marketing Chrome window: the real Google Chrome on this Mac, with a profile of its own
under `~/Library/Application Support/cubo-marketing/`, separate from the maintainer's everyday Chrome and from the
floor browser.

## How it works

1. The director writes the post (text, video, channel, time) as a draft in `drafts/`, and it shows in the Cubo app
   under *Waiting for your OK*.
2. The maintainer approves or rejects it in the app. The approval is tied to that exact text: any change after it
   needs a new approval.
3. The director records the approval (`status: approved`, `approved: <hash>` in the draft). On the proposed day,
   `scripts/publish.mjs` publishes exactly the approved text and video through the marketing Chrome window; it refuses
   a draft whose hash (text, video bytes, channel, time) no longer matches the approval the app's Approve button
   recorded under `~/Library/Application Support/cubo-marketing/approvals/` (outside the repository), after the maintainer confirms in a native macOS dialog (Cancel by default, gives up after
   five minutes). Each approval is used once: the publisher consumes it before posting. Procedure: the `marketing-publish` skill.
4. The post's link, time and channel go into `LOG.md` (*Published*) and the app; its numbers go into the scorecard.

## Where secrets live

Every token, key and secret is kept in the **macOS Keychain**, under the account `cubo-marketing`. None goes into this
repository, the Cubo app, a log or a chat. `scripts/keychain.mjs` reads and writes them without putting them on a
command line. To see or remove them: *Keychain Access* app, search `cubo-marketing`.

Account names that would tie the maintainer's identities together are kept there too, not in the repository:
`instagram-profile` (the Instagram handle the collector reads Reels from) and `github-exclude` (the maintainer's other
GitHub logins, comma-separated). Add one with `node -e "import('./docs/marketing/scripts/keychain.mjs').then((k) =>
k.writeSecret('instagram-profile', process.argv[1]))" <value>`.

## One-time setup

Sign in once, in the marketing Chrome window, to LinkedIn, Instagram, Reddit and GitHub. The director opens it with
`node docs/marketing/scripts/social-browser.mjs open <urls>`. Close the window (or tell the director) when done; the
sign-ins are kept for the next posts. Sign in again only when a site logs you out.

The API route (a LinkedIn developer app, an Instagram Creator account with a Meta app) was offered and set aside by
the maintainer on 2026-12-23 in favour of the browser for everything. `scripts/linkedin-auth.mjs` and
`scripts/keychain.mjs` stay in case we move to the APIs later.

## Known limits

- LinkedIn, Instagram and Reddit do not allow automated posting in their terms. The risk is low for a few
  hand-approved posts a month from real accounts, but not zero (a warning, a captcha or a temporary restriction). The
  maintainer accepted it on 2026-12-23.
- A site redesign can break a publishing step; the director fixes it before the next post and never posts a changed
  text.
- Sign-in cookies live in the window's profile on this Mac only; nothing from it is printed or committed.
