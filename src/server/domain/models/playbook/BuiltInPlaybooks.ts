/** The playbooks the office comes with, each a PLAYBOOK.md; the user can change or remove them like their own. */
export const BUILT_IN_PLAYBOOKS: readonly { readonly id: string; readonly text: string }[] = [
  {
    id: 'bug-fix',
    text: `---
name: bug-fix
title: Bug fix
description: Shows the bug with a failing test, fixes it until the checks pass, and has the change reviewed.
floors: git
send-back: 2
---

## Reproduce
Who: automation-qa

Find the smallest way to make the bug happen and write an automated test that fails because of it. Do not fix the bug.
Say which test fails and why.

## Fix
Who: software-engineer
Gate: checks

Make the failing test pass with the smallest change that fixes the cause, not the symptom. Keep the other tests green.

## Review
Who: code-reviewer

Read the change as a reviewer: is the cause fixed, is the test meaningful, is anything else touched that should not be?
Do not edit it: say what must change before it goes in, and what you would still change.
`,
  },
  {
    id: 'feature',
    text: `---
name: feature
title: Feature
description: Plans the change, builds it test first until the checks pass, automates its tests, tests it as a user would, and reviews it.
floors: git
send-back: 2
---

## Plan
Who: tech-lead

Read the request and the code it touches. Write a short plan: what changes where, what stays, and the tests that will
show it works. Ask the user only what the code cannot answer.

## Build
Who: software-engineer
Gate: checks

Build the plan test first, in small steps. Keep every check of the floor passing.

## Automate
Who: automation-qa
Gate: checks

Add the automated tests the plan names that are still missing, end to end where a user clicks through it, and run them.

## Test
Who: functional-qa

Use the feature as its user would, against each acceptance criterion and the edges the plan names. Report each criterion
as met or not met, and each bug with its steps.

## Review
Who: code-reviewer

Review the whole change against the plan. Do not edit it: say what must change before it goes in, and what you would
still change.
`,
  },
  {
    id: 'fix-broken-pipeline',
    text: `---
name: fix-broken-pipeline
title: Fix a broken pipeline
description: Finds why the build or a check fails, fixes it until every check passes, and has the fix reviewed.
floors: git
send-back: 3
---

## Diagnose and fix
Who: software-engineer
Gate: checks

Run the failing check, read its output and find the first real cause. Fix that cause; do not silence the check or skip
tests.

## Review
Who: code-reviewer

Check the fix is about the cause and nothing was switched off to get green.
`,
  },
  {
    id: 'dependency-bump',
    text: `---
name: dependency-bump
title: Dependency bump
description: Moves dependencies to their latest versions, pinned exactly, fixes what breaks, and has it reviewed.
floors: git
send-back: 2
---

## Bump
Who: software-engineer
Gate: checks

Update the dependencies the task names (or all of them) to their latest versions, pinned exactly. Read their release
notes for breaking changes and fix the code they break.

## Review
Who: code-reviewer

Check the versions, the lock file and the code changed for them. Say which upgrades carry risk.
`,
  },
  {
    id: 'competitor-analysis',
    text: `---
name: competitor-analysis
title: Competitor analysis
description: Researches the competitors, writes the analysis as a document, and leaves it for you to approve.
floors: folder
send-back: 1
---

## Research
Who: business-analyst

Find who competes, what they offer, at what price, for whom, and what their users say. Keep every source with its link
in a notes file in the folder.

## Write
Who: product-owner

Turn the notes into a clear analysis: a summary first, a comparison table, then strengths, weaknesses and openings.
Cite the sources.

## Approve
Who: you

Read the analysis and move it on when it is ready, or send a message with what to change.
`,
  },
  {
    id: 'market-brief',
    text: `---
name: market-brief
title: Market brief
description: Gathers the facts about a market and writes a short brief with its size, trends and players.
floors: folder
send-back: 1
---

## Gather
Who: business-analyst

Collect the market's size, growth, main players, customers and trends from sources you can link. Note where the numbers
disagree.

## Write
Who: product-owner

Write a brief of one or two pages: the market in three sentences, then the facts with their sources, then what they mean.
`,
  },
  {
    id: 'write-a-document',
    text: `---
name: write-a-document
title: Write a document
description: Drafts the document, has it reviewed for clarity and accuracy, and leaves it for you to approve.
floors: folder
send-back: 1
---

## Draft
Who: customer-success

Write the document the task asks for, in plain words, for the reader it names. Put it in the folder.

## Review
Who: product-owner

Read it as its reader would: is it clear, correct and complete? Fix what you can and list what needs the author.

## Approve
Who: you

Read the document and move it on when it is ready, or send a message with what to change.
`,
  },
];
