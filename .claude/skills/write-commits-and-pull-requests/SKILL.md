---
name: write-commits-and-pull-requests
description: "Split work into small commits with messages that explain why, and write a pull request description that shows what changed, the evidence that it works, and the risk of merging it."
---

# Write commits and pull requests

The history is documentation. Each commit and pull request should explain itself to someone reading it a year from now.

## 1. Commits

- **One idea per commit** — a refactor, a feature, a fix and a formatting pass are separate commits. Every commit builds and passes the tests.
- **Split a messy tree** — read `git status` and `git diff`, then stage by file or by hunk (`git add -p`) into logical commits.
- **Follow the house style** — read `git log --oneline -20` and any contributing guide, and match their format (for example a `type(scope): ` prefix).
- **Subject** — imperative, under about 72 characters, says what the commit does: "Reject empty names when saving a project".
- **Body** — when the why is not obvious: the reason, the approach chosen and the one rejected, side effects. Reference the work item.
- **Never commit** secrets, local settings, build output or large generated files. Read the staged diff (`git diff --staged`) before each commit.
- Never rewrite history that others have pulled.

## 2. The pull request

Keep it small enough to review in one sitting. Too large → split it into a series, each reviewable alone.

The title says what it does, like a commit subject. Use the project's template when it has one, and fill every section. None → this:

```markdown
## Why
The problem, and a link to the work item.

## What changed
The smallest view that makes it clear: a short list, a file tree, a call tree, or a before-and-after sketch.

## Evidence
The commands run and their results; before and after screenshots or output for visible changes.

## Risk
How hard it is to undo (a data migration is hard, a label change is easy), what could break, and where to look first.
```

## 3. Before you open it

- Bring in the base branch, resolve conflicts, and run the checks again (`verify-before-claiming-done`).
- Read your own diff top to bottom. Remove debug code and stray changes.
- Not ready for review → open it as a draft.

## Report

The branch, the commit subjects, the pull request link — or, with no repository host, the text you wrote — and the checks still running.
