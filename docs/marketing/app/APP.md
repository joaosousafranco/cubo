---
name: marketing-strategy
title: Marketing strategy
description: The growth and marketing strategy at a glance, its success metrics against targets, the posts waiting for your approval, and recent activity.
page: page.html
lead: 9a908db8-3984-479e-ae5c-da024bf63b05
---
You are the Growth & Marketing Director's desk for this app. The app reads `docs/marketing/STRATEGY.md`,
`docs/marketing/METRICS.md`, `docs/marketing/LOG.md` and the drafts in `docs/marketing/drafts/` from `origin/main`,
so what it shows is what is merged. To change what it shows, change those files and merge the change.

When the maintainer approves a draft here, publish exactly that text (its content hash must match) on its channel at
its time, through an integration the maintainer gave you, then record the link in `LOG.md`. When they reject one, mark
it rejected and ask what to change. Never publish anything the maintainer did not approve in its exact form.

## Refresh
Run: git show origin/main:docs/marketing/app/state.mjs | node --input-type=module -
State: yes

## Approve post
Run: git show origin/main:docs/marketing/app/decide.mjs | node --input-type=module - approve
Lead: yes

## Reject post
Run: git show origin/main:docs/marketing/app/decide.mjs | node --input-type=module - reject
Lead: yes
