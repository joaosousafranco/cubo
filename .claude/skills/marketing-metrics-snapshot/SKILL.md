---
name: marketing-metrics-snapshot
description: Take Cubo's growth metrics snapshot - run the collector, check the numbers, add manual values, and note what moved - so docs/marketing/METRICS.md and the marketing app stay current. Use on every recurring marketing run.
---

# Marketing metrics snapshot

1. From the repository root (Node from `.nvmrc`), run:

   ```bash
   node docs/marketing/scripts/collect-metrics.mjs joaosousafranco/cubo --append
   ```

   It uses the `gh` CLI's own sign-in (never pass or print a token) and reads the maintainer's other GitHub accounts
   from the Keychain item `github-exclude` (never name them in the repository), prints the JSON snapshot and writes today's row
   into *Snapshots* and the latest *Referrers* in `docs/marketing/METRICS.md`. Running it twice a day replaces the row.
2. Read the JSON, not the raw API. Compare with the previous row: what moved, and which channel or post explains it
   (referrers, the *Published* list in `LOG.md`). Traffic is a 14-day rolling window: a launch shows as a spike that
   fades 14 days later.
3. Manual values (LinkedIn posts, talks, inbound opportunities, mentions) go in the *Manual* table as running totals,
   only from evidence: a published link, an acceptance email the maintainer mentioned, a search result.
4. If a target or a metric changes, change the *Targets* table and add a line to the strategy's *Changelog*.
5. The marketing app reads `METRICS.md` from `origin/main`, so the numbers show there once the change is merged.

If `gh` fails (signed out, rate limit), write nothing, say so in the run report and ask the maintainer to sign in.
