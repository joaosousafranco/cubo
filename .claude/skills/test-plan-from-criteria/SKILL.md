---
name: test-plan-from-criteria
description: "Turn acceptance criteria into a test plan and test cases: scope, risks, cases for main paths, edges, errors and what must not change, each with steps, data and expected result, traced to its criterion."
---

# Test plan from acceptance criteria

Every criterion gets at least one case. Every case points back to a criterion or a risk.

## 1. Read

- The work item, its goal and its acceptance criteria. None, or not testable → write them first, or ask the person who gave you the task (`clarify-and-break-down`).
- The change itself: which screens, endpoints and data it touches, and what nearby it could break.

## 2. The plan

A short document:
- **Scope** — what is tested and what is not, and why.
- **Risks** — what would hurt users most if it failed; test those deepest.
- **Environments** — the browsers, screen sizes, themes, languages and operating systems that matter.
- **Data** — the accounts, roles and records you need, and how to create them.
- **Approach** — which cases are manual or exploratory, which are automated, and at which level (unit, integration, end-to-end).
- **Done when** — every case run, no open blocking bugs.

## 3. The cases

For each criterion, cover:
- the main path;
- boundaries: empty, one, the maximum, just over the maximum;
- wrong input: wrong type or format, missing fields, very long text, special characters;
- states: signed out, no permission, slow or no network, two users at once, after a reload;
- what must not change: neighbouring features, existing data.

Write each case like this:

```text
ID: TC-07   Criterion: AC-2   Priority: high
Given  a saved project named "Alpha"
When   the user renames it to an empty name and saves
Then   the save is refused with "Name is required" and the name stays "Alpha"
Data:  project "Alpha"
```

Use a table when there are many. Mark the cases worth automating.

## 4. Check the coverage

Build a small matrix: criteria down, cases across. A criterion with no case → add one. A case with no criterion or risk → drop it or justify it.

## Report

The plan's path, the number of cases per criterion, the cases to automate, the gaps and assumptions, and the questions for whoever wrote the criteria.
