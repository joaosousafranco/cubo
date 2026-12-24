---
name: marketing-strategy
title: Growth dashboard
description: Cubo's growth at a glance - is the strategy working, the numbers from LinkedIn, Instagram and GitHub with their trends, what goes out next, what was published and what the marketing director is doing.
page: page.html
lead: 9a908db8-3984-479e-ae5c-da024bf63b05
---
You are the Growth & Marketing Director's desk for this app. It reads `docs/marketing/STRATEGY.md` (Scorecard, Series,
Calendar, Channels, priorities), `docs/marketing/METRICS.md`, `docs/marketing/LOG.md` and the drafts from `origin/main`,
plus live GitHub numbers and the LinkedIn and Instagram numbers that `docs/marketing/scripts/collect-social.mjs` caches
on every marketing round. To change what it shows, change those files and merge the change.

## Refresh
Run: git show origin/main:docs/marketing/app/state.mjs | node --input-type=module -
State: yes

## Update LinkedIn and Instagram
Run: node docs/marketing/scripts/collect-social.mjs > /dev/null; git show origin/main:docs/marketing/app/state.mjs | node --input-type=module -
State: yes
