---
name: write-and-structure-shipped-docs
description: "Write and structure the documentation shipped with a product, including an in-app docs section in its menu, keeping its structure and tone and embedding videos where they help."
---

# Write and structure shipped docs

Shipped documentation lives with the product and is read while using it. Keep it short, task-first and in the
product's own words.

## 1. Fit what is there

- Read the existing documentation and its structure first. Follow it; do not restructure what the change does not
  need.
- Find where the docs live and how they are built or served (a README, a docs folder, a docs page in the app menu).

## 2. Write it

- Lead with what the reader needs to do, then the details. Short sentences, concrete steps, commands that run.
- One page per task or feature, with a clear title and a one-line summary at the top. Link related pages instead of
  repeating them.
- Cover the common path first, then the edges and the errors, with what to do about each.
- Follow every rule the project has for its docs: its languages, its tone, its formatting.

## 3. An in-app docs section

When the docs are a section in the app menu:
- Put the pages where the app reads its docs from, in the structure the menu expects. A new menu entry or route is a
  code change: make it yourself when it is small and your work, else hand it to a software engineer
  (`delegate-work`) with exactly where it goes.
- Embed a feature video where it helps, next to the feature it shows, referencing the rendered file produced earlier
  (`script-and-produce-feature-videos`); never hotlink anything the product would fetch from outside.
- Keep it working with no network: the images and videos ship with the app.

## Report

List the pages written or changed with their paths, what the menu section now holds, which videos are embedded, and
what you checked in the running app (`verify-before-claiming-done`).
