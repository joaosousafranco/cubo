---
name: verify-before-claiming-done
description: "Before saying work is done, fixed or passing, run the check that proves it, read its output, and report the evidence; never claim success from memory, assumption or a colleague's word alone."
---

# Verify before claiming done

Evidence first, claim second. A claim you have not checked in this task is a guess.

## 1. Name the proof

For each claim, find the check that proves it:

| Claim | Proof | Not proof |
|---|---|---|
| Tests pass | the full test command, 0 failures | an earlier run, "should pass" |
| The build works | the build command, exit code 0 | the linter passing |
| The bug is fixed | the original steps or failing test now pass | the code changed |
| The regression test works | it fails without the fix, passes with it | it passes once |
| The criteria are met | each criterion checked, one by one | the tests pass |
| A colleague finished | their changes in the diff, the checks run again | their report says so |
| The page works | you drove it in a browser (`test-web-app`) | the code looks right |

## 2. Run it now

Run the whole command, fresh, after your last change. Read all of the output: the exit code, the failure count, warnings, skipped tests.

## 3. Compare

- **The output proves the claim** → make the claim, with the evidence.
- **It does not** → state the real state, with the output. Fix it, or say what is left.
- **You cannot run it** (no access, no command, it needs a person) → say so plainly, and ask the user or name who can.

## Warning signs

Stop and verify when you are about to write "should", "probably", "seems to", "looks good" or "done" before running anything; when you are about to commit, open a pull request or hand over; when you want the task to be over.

## Report

For each claim, the command and the result you saw — "`<test command>`: 214 passed, 0 failed", not "tests pass". List what you did not check and why. Then decide the checks colleagues should do (`quality-gate`).
