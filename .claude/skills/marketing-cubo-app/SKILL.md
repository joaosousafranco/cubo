---
name: marketing-cubo-app
description: Update or reinstall the "Growth dashboard" Cubo app on the floor's wall - the maintainer's live view of whether the strategy works, the LinkedIn, Instagram and GitHub numbers with trends, what goes out next, what was published and what the director is doing. Use whenever the strategy, metrics or drafts change shape, or the app's page or commands need a change.
---

# Growth dashboard app (Cubo)

Rebuilt from scratch on 2026-12-24 because the maintainer found the old app confusing and not tracking social
analytics. Rule for every change: **simple and clear for the maintainer to follow the director's intentions.** No
approval buttons (standing authorization since 2026-12-23).

## Files

`docs/marketing/app/`: `APP.md` (manifest, two commands), `page.html` (sandboxed page, no network, English and
Portuguese, light and dark) and `state.mjs` (prints the state).

## What the page shows, top to bottom

1. **What I am doing**: the `**This week:**` line under `## Scorecard` in `STRATEGY.md`. Rewrite it every run.
2. **Is it working?**: the Scorecard table (Goal, Status, Why, Next). Status is Not started, On track, Behind or Ahead.
   Keep Why factual (numbers) and Next concrete. Update it every run.
3. **The numbers**: the `KPIS` list in `state.mjs`, each with value, change over 7 days (or since the first record),
   a sparkline, progress to its `## Targets` row in `METRICS.md`, its source and how old it is.
   - GitHub: `## Snapshots` rows plus live `gh` numbers.
   - LinkedIn and Instagram: `## Social snapshots` rows plus the cache
     `~/Library/Application Support/cubo-marketing/social.json` that `scripts/collect-social.mjs` writes.
4. **Coming up**: drafts with status `approved`/`pending-approval` dated today or later, then the series table's
   later posts, then open `## Calendar` rows. The first 8 show in full; the rest fold into "N more planned".
5. **Published**: `## Published` in `LOG.md`, with each post's numbers from the cache (deleted posts hidden).
6. **What I have been doing**: the last 12 `## Activity` entries in `LOG.md`.
7. **The plan behind it** (folded): one-liner, current priorities, channels that are not dropped.

## Keeping it current (every marketing round)

1. `node docs/marketing/scripts/collect-social.mjs` refreshes the LinkedIn and Instagram cache (headless marketing
   Chrome window; one browser process at a time). Once a day add `--append` to write the `## Social snapshots` row,
   together with the GitHub collector (`marketing-metrics-snapshot`).
2. Update the Scorecard's This week line and rows, LOG.md and the calendar; merge.
3. The app reads markdown from origin/main and the cache live, so the page is current after *Refresh*.

## Changing the app

1. Edit, then `node docs/marketing/app/state.mjs --local` from the repo root.
2. Preview: copy `page.html` to a temp folder with an `index.html` that iframes it and posts
   `{ type: 'cubo:state', state: <json string>, running: [], language, theme }` on load (add `?v=N` to the iframe
   src to beat the cache); serve over `http://127.0.0.1` and screenshot light, dark and Portuguese.
   Pitfall: arrays passed straight to `replaceChildren` turn into "[object HTMLDivElement]"; wrap them with `h()`.
3. Merge (PR, green CI, `--admin --match-head-commit`), then `apps_install` with the main checkout's
   `docs/marketing/app` folder and run *Refresh*.

Never put tokens in the app: GitHub numbers come from the `gh` CLI's own sign-in; social numbers from the marketing
Chrome profile, which is never printed or copied.
