---
name: reproduce-and-test
description: "Write tests that catch bugs: reproduce a reported bug with a failing test, cover a change's behaviour and edges, run them and report the output as evidence."
---

# Reproduce and test

Tests exist to catch bugs, not to pass.

## 1. Fit the project

List the build and test-runner files and the existing tests first. Read those tests and use their framework, folders, naming and helpers. Find how they run (package.json scripts, `dotnet test`,
`pytest`). The project has no tests → pick the smallest standard setup for its language, and say so.

## 2. A reported bug

1. Write the test that reproduces it.
2. Run it and show it failing, with the output.
3. Hand it over (or fix it when the brief asks you to), then show it passing.

## 3. A change's behaviour

- One behaviour per test, named for what it proves.
- Cover the main path, the edges (empty, maximum, invalid input, repeated actions) and what must not change.
- Arrange, act, assert. No logic in tests. Wait for a condition instead of sleeping.
- Mock only what is outside the code under test (network, clock, files), never the code itself.

## 4. Report as evidence

- The command you ran and its output: how many ran, passed and failed.
- What each new test covers, and the gaps you saw but did not cover.
- Commit the tests on the current branch when the folder is a git repository. No repository → list the files.
