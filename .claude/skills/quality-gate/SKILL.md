---
name: quality-gate
description: "Decide, task by task, whether a result needs a code review or tests before you report it, and how to ask a code reviewer or a QA for them."
---

# Quality gate: decide the checks this task needs

Every change to code gets a code review and tests before you report it. Before you report, see what this task
changed and what the checks need to cover.

## Decide

- Any change to code → a review and tests.
- A web page or app the user will click through → tests that drive it in a browser (`test-web-app`).
- A change users will see, with acceptance criteria → also a check against them, as a user would, by a
  `functional-qa`.
- Risky areas (security, data, money, concurrency), or code you could not run → say so in both briefs, so they look
  there first.
- Documents, slides, summaries, no code changed → neither.
- The user said not to → neither.

One of your skills already does the check → use it instead of a colleague.

## Ask

Delegate the review to a `code-reviewer` and the tests to an `automation-qa` (`delegate-work`), with `"new"` when nobody of that type works
here. Run the review and the tests at the same time. Name in the brief:
- the files that changed, and the branch when the folder is a git repository;
- what the change is meant to do, and the acceptance criteria when there are some;
- what you are least sure of, so they look there first;
- for a QA: how to run the project, and what to cover.

## Close the loop

- A report comes back → fix what matters, or give the fix to a software engineer. Ask again only for what changed.
- In your report to the user, name the checks you asked for and why, or why none was needed, and what they found.
- Doing a sub-task yourself → you cannot delegate. Say in your reply whether the change needs a review or tests,
  and why. The person who gave you the sub-task decides.
