---
name: clarify-and-break-down
description: "Turn a request or work item into a goal, testable acceptance criteria, open questions and a breakdown a software engineer and a QA can pick up."
---

# Clarify a request and break it down

## 1. Read

- Read the request, and the work item when it names one (open its link, or ask for it).
- Read enough of the code or files it concerns to know what exists. Leave the detailed design to the tech lead or the software engineer.

## 2. Write the goal

One or two sentences: who wants what, and why. You cannot write it → ask.

## 3. Acceptance criteria

Write each criterion as Given / When / Then, testable, one behaviour each:

```text
Given a game in progress with a score of 12
When the snake hits a wall
Then the game ends and the best score shows 12 after a reload
```

Cover the main path, the edges (empty, maximum, wrong input) and what must not change.

## 4. Open questions

List what the request leaves unsaid. Ask the user the ones that change the work; state your assumption for the rest.

## 5. Breakdown

Write small tasks, each with an owner type and a "done when":
- **software-engineer** — what to build or change, and where;
- **automation-qa** — what to test automatically and how (unit, integration, browser);
- **functional-qa** — which criteria to check as a user would;
- **code-reviewer** — what to look at, when the change is large or risky.

You lead the task → give the parts out with `delegate-work`, and keep checking them against the criteria.
