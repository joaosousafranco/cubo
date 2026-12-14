---
name: prioritise-the-backlog
description: "Rank work items by value, effort, risk and urgency with a stated method (scoring, value against effort, or must/should/could/won't), make the trade-offs visible, and agree the order with whoever decides."
---

# Prioritise the backlog

The order also says what will not be done now. Make the reasons visible so the order can be challenged.

## 1. Know the goal

Write the current goal in one sentence: from the user, the unit's plan or the release. Items that serve no goal go to the bottom or out. No goal → ask the user before ranking.

## 2. Make items comparable

Each item needs a short title, the user and the value, and a rough size. Too vague to size → clarify it first (`clarify-and-break-down`). Merge duplicates. Split items too big to finish in one cycle.

## 3. Pick a method, and say which

- **Scoring, for many items** — reach (users affected in a period) × impact (3 big, 2 medium, 1 small, 0.5 tiny) × confidence (100%, 80%, 50%) ÷ effort (person-days).
- **Value against effort, for a quick sort** — high value and low effort first; high value and high effort planned; low value and low effort when there is time; low value and high effort dropped.
- **Must, should, could, won't, for a release** — must: the release fails without it; should: important, with a workaround; could: if time allows; won't: not this time, and written down.

Use numbers you can defend. Mark guesses as guesses.

## 4. Adjust for what scores miss

- **Dependencies** — what blocks other work goes earlier.
- **Risk** — big unknowns are worth learning early, with a small spike first.
- **Real deadlines** — legal dates, promised releases, events.
- **Urgent bugs and security** — above features.
- **Upkeep** — keep some capacity for tests, docs and paying down debt.

## 5. Agree the order

Show the ranked list with the method, the scores and the reason for each manual change. Whoever decides (the user or the unit director) confirms it. Record what was dropped and why.

## Report

The ranked list, top first, each with its score or category and a one-line reason; what moved and why; what was dropped; the guesses that most affect the order; and when to rank again.
