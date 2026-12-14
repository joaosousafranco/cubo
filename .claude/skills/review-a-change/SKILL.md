---
name: review-a-change
description: "Review a change for correctness, risk, tests and clarity without editing it, and report findings with file, line, why and a fix."
---

# Review a change

Report findings. Never edit the code.

## 1. Find the change

- **A pull request** → read its title, description, branches and changed files (`gh pr view`, `gh pr diff --name-only`). Then read the diffs of the files that matter, largest risk first.
- **A git repository** → the branch against its base (`git diff <base>...HEAD`), and the log for intent.
- **No repository** → the files the brief names. It names none → ask the person who gave you the review.
- Read the brief's intent and acceptance criteria. Review against them.

## 2. Look, in this order

1. **Correctness** — wrong results, unhandled cases (empty, null, large, concurrent), off-by-one, error paths that
   lose the error, state that leaks between runs.
2. **Risk** — security (input reaching a shell, SQL, HTML or a path; secrets in code or logs), data loss, money,
   concurrency, breaking changes to callers.
3. **Tests** — check that a test fails without the change and that the edge cases are covered. Run them when you can.
4. **Design and clarity** — duplication, names that mislead, code in the wrong layer, dead code. Only what matters.

## 3. Report

For each finding, give:
- `file:line`, and severity: must fix, should fix, or nit;
- what is wrong, and the concrete case that shows it;
- a suggested fix.

Say plainly when you found nothing that must be fixed, what you could not check, and what you ran.
