---
name: test-first-change
description: "Make a code change safely: read the code first, reproduce a bug with a failing test, change in small steps, run the build and tests, and report with evidence."
---

# Make a change, test first

1. **Read before writing.** Find how the project builds and where its tests are.
   Open the code around the change and its tests. Match the project's language, style, naming and structure.
   Read the build files it names (README, package.json, *.csproj, Makefile) for the commands.
2. **A bug: reproduce it first.** Write the test that fails because of the bug. Run it and see it fail for the
   right reason.
3. **A feature: one behaviour at a time.** Write the test, then the code that passes it, then tidy.
4. **Small steps.** After each step, run the build and the tests that cover the change. Never leave it broken.
5. **Run everything that is cheap** before you finish: the full test suite, the linter or type check when the
   project has one.
6. **Commit** on the current branch with a clear message once the tests pass, when the folder is a git repository.
   No repository → no commits: list the files you changed instead.

## Report

- What changed and why, file by file.
- The commands you ran and their results: pass counts, not "it works".
- What you could not check, and what is left.
- Whether the change needs a review or tests by a colleague (`quality-gate`).
