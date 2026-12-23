---
name: marketing-cubo-app
description: Update or reinstall the "Marketing strategy" Cubo app on the floor's wall - the maintainer's live view of the strategy, metrics, pending approvals and activity. Use whenever the strategy, metrics or drafts change shape, or the app's page or commands need a change.
---

# Marketing strategy app (Cubo)

The app lives in `docs/marketing/app/`: `APP.md` (manifest), `page.html` (sandboxed page, no network),
`state.mjs` (state command) and `decide.mjs` (approve / reject commands). It is installed on the floor with the office
tool `apps_install` pointing at that folder.

## How it stays in sync

- Its commands run `git show origin/main:docs/marketing/app/<script> | node --input-type=module -`, and the state
  script reads every file with `git show origin/main:…` after a quiet `git fetch`. So **the app shows what is merged on
  origin/main**, whatever the floor's checkout holds. To change what it shows, change the markdown and merge it.
  Changes to the scripts themselves take effect one refresh after they are merged.
- `state.mjs` parses by convention, so keep these shapes:
  - `STRATEGY.md`: a `> ` blockquote one-liner and `**The problem.**` / `**Who it is for.**` bullets in `## Positioning`;
    tables in `## Audience segments` (Segment, Who, What they need to hear, Where they are), `## Channels` (Rank,
    Channel, Status, Why, Effort) and `## Calendar` (Date, What, Channel, Owner, Status); a numbered list in
    `## Current priorities`; `- <date> · <text>` bullets in `## Changelog`.
  - `METRICS.md`: `## Targets` table with a `Key` column; `## Snapshots` columns named as in `COLUMN` in `state.mjs`;
    `## Manual` (Date, Key, Value, Note); `## Referrers (latest 14 days)` bullets; "Targets are for YYYY-MM-DD".
  - `LOG.md`: `- <date> · <kind> · <text>` bullets under `## Activity` and `## Published`.
  - Drafts: frontmatter per the `marketing-social-post` skill; `status: pending-approval` shows under Pending approvals.
- Approve / Reject on the page send `<draft id>-<hash shown>` as `CUBO_INPUT`; `decide.mjs` refuses a draft that is not
  pending on origin/main or whose hash (channel, proposed, headline, link, media, the media's git blob id, flair and body) changed since it was shown, and
  records the decision under `~/Library/Application Support/cubo-marketing/approvals/` and prints a
  request with that hash for the app's lead (the Growth & Marketing Director type), who records the approval
  and publishes on the day with the `marketing-publish` skill. Keep the hash formula identical in `state.mjs`,
  `decide.mjs` and `scripts/publish.mjs`.

## Change procedure

1. Edit the files. Try the state locally: `node docs/marketing/app/state.mjs --local` (add `--no-live` offline).
2. Try the page: copy `page.html` to a temp folder with a harness page that iframes it and posts
   `{ type: 'cubo:state', state: <json string>, running: [], language: 'en'|'pt', theme: 'light'|'dark' }`;
   serve it over `http://127.0.0.1` (the test browser blocks `file:`), and check light, dark, English and Portuguese.
3. Call `apps_install` with the absolute path of `docs/marketing/app` in your worktree; fix what it reports.
4. Merge the change to `main` (the floor's rule: a PR per task, merged once CI is green), then run *Refresh* in the
   app and check the state shows `source: origin/main`.

Never put tokens in the app: live numbers come from the `gh` CLI's own sign-in.
