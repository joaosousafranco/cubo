---
name: write-an-implementation-plan
description: "Turn agreed requirements into a step-by-step implementation plan: files, interfaces, small testable tasks in order, checks and risks, so an engineer can build it without guessing."
---

# Write an implementation plan

Write for an engineer who knows the language but not this code or these requirements. The plan holds the decisions they cannot make alone. Use it once the goal and acceptance criteria are agreed (`clarify-and-break-down`).

## 1. Read first

- The requirements, the acceptance criteria and any design or decision records.
- The code the change touches, its tests, and how the project builds and tests (README, build files).
- The requirements cover several independent parts → one plan per part, each giving working software on its own.

## 2. Map the files

List each file to create or change and what it is responsible for. One responsibility per file. Follow the patterns the project already uses; do not restructure what the change does not need.

## 3. Write the tasks

Each task is the smallest piece with its own test and a result a reviewer could accept or reject alone. Order them so each builds on finished ones. For each task:

- **Files** — to create, change and test, with exact paths.
- **Interfaces** — names, parameters and return types it uses from earlier tasks and gives to later ones.
- **Steps** — write the failing test (its name and what it asserts, with the exact values from the requirements); run it and see it fail; write the code; run it and see it pass; commit.
- **Check** — the command to run and the output that means it passed.
- **Size** — small, medium or large, with a short reason. Large → split it.

A step that decides nothing ("handle edge cases", "add validation", "TBD") is a gap. A step that writes out the whole body is code, not a plan.

## 4. Review the plan

- Every requirement and acceptance criterion maps to a task. List the gaps.
- Names and types match across tasks.
- The risky inputs the requirements imply (empty, very large, wrong input, no network, two users at once) each have a test in some task.
- Tasks that can run in parallel are marked, so the work can be given out (`delegate-work`).

## Report

Save the plan where the project keeps plans, or where the user says; no such place → `docs/plans/<date>-<name>.md`. Report its path, the number of tasks and their order, the risks, and the open questions that block a task.
