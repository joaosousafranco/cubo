---
name: find-the-root-cause
description: "Debug a bug, failing test or broken build by finding its root cause first: a repeatable signal, ranked hypotheses tested one at a time, then one fix with a regression test."
---

# Find the root cause

No fix before you know the cause. A fix for a symptom is a guess that hides the bug.

## 1. Get a signal that goes red

Build one command that shows the bug, and run it:
- a failing test at the level that reaches the bug (`reproduce-and-test`);
- a request to the running app, or the program run with a fixed input, compared with the expected output;
- a browser run that drives the page and checks what the user saw (`test-web-app`).

Make it fast and the same on every run. It fails only sometimes → run it many times and raise the failure rate (more runs, more load, fixed seeds and clocks) until it fails often enough to study. You cannot build one → stop, say what you tried, and ask the user for access, logs or exact steps.

## 2. Read and narrow

- Read the whole error and stack trace: file, line, code.
- Check what changed: `git log`, `git diff` against the last good state, new dependencies, config, environment. It worked at a known commit → `git bisect` with your command.
- Find similar code that works, and list every difference, however small.
- Shrink the case: remove inputs, steps and config one at a time while it still fails.

## 3. Hypothesise, then test one at a time

Write 3 to 5 possible causes, most likely first, each with a prediction: "If X is the cause, changing Y makes it pass." Test one per run, with the smallest change or one targeted log. Mark each debug log with a unique tag, so you can find and remove them all later.

- **Confirmed** → step 4.
- **Refuted** → the next hypothesis. Never stack fixes on top of each other.
- **Three fixes failed** → stop. The design may be wrong; tell the person who gave you the task before you try a fourth.

## 4. Fix at the source

- Trace the bad value back to where it starts, and fix it there, not where it shows.
- Keep the failing command as a regression test. See it fail without the fix and pass with it.
- One change, no extras. Remove the tagged logs. Run the full test suite.

## Report

The symptom, the root cause with its evidence (`file:line`, the command and its output), the fix, the regression test, and the causes you ruled out.
