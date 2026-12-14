---
name: report-status-and-risks
description: "Write a short status report for the user or stakeholders: progress against the goal with evidence, what is next, blockers, risks with likelihood, impact and owner, and the decisions needed."
---

# Report status and risks

A status report helps the reader decide. Lead with what they must know or do.

## 1. Gather facts, not impressions

- The goal, the plan and the dates agreed.
- Each piece of work: done, in progress, blocked or not started. Check the work items, commits, merged pull requests, test and build results, and colleagues' reports (`colleagues_list`).
- Done means checked: tests run, criteria met, reviewed (`verify-before-claiming-done`). Not checked → "in review", not "done".

## 2. Overall state

One word, with a one-line reason:
- **On track** — the goal and the date hold.
- **At risk** — they hold only if a named risk does not happen or a decision comes soon.
- **Off track** — they will not hold without changing scope, date or people.

Never make it look better than it is. Bad news early gives the reader a choice; bad news late is only a surprise.

## 3. Risks

Keep one list and update it in every report. For each risk:
- what might happen, and its effect on the goal;
- likelihood and impact: high, medium or low;
- the response — avoid, reduce, accept or pass on — and the next action;
- an owner, and a date to look at it again.

A risk that happened is now a blocker. Close risks that can no longer happen.

## 4. Write it

```markdown
**Status:** At risk — export waits on a decision about the file format.

**Done since the last report**
- Project rename shipped; 214 tests pass; reviewed.

**Next**
- Export to a file (software engineer, by Thursday).

**Blockers and decisions needed**
- Choose the export format by Wednesday. Options, trade-offs and my recommendation below.

**Risks**
| Risk | Likelihood | Impact | Response | Owner | Review on |
```

Report what changed since last time, not everything that exists. Numbers and links beat adjectives. For each decision needed: the options, your recommendation, and the date it is needed by.

## Report

The status text, and the one thing you need from the reader first.
