---
name: hunt-flaky-tests
description: "Find and fix tests that pass and fail without code changes: confirm the flake with repeated runs, classify the cause (timing, shared state, order, environment, a real bug), fix it at the root, and prove it with many runs."
---

# Hunt flaky tests

A flaky test teaches everyone to ignore red. Fix the cause; do not add retries or longer sleeps.

## 1. Confirm it

- Find the failure: the test name, its error, and the logs of several failing and passing runs in CI.
- Run the test alone many times (the runner's repeat option, or a loop in the shell). Then with the whole suite, then in another order, then in parallel. Note the failure rate for each.
- It fails every time → it is not flaky but broken (`find-the-root-cause`).

## 2. Classify the cause

- **Timing** — fixed sleeps, waiting for a time instead of a condition, animations, debounces, a race between the test and the app.
- **Shared state** — data, files, globals, caches or database rows left by another test; it fails only in some orders.
- **Parallel runs** — two tests use the same port, file, account or record.
- **Environment** — time zone, locale, the clock, a slower machine, the network, screen size, missing fonts.
- **Randomness** — random data with no fixed seed; unordered results compared as ordered.
- **External services** — real network calls to services the test does not control.
- **A real bug** — the product itself has a race. Report it; do not hide it in the test.

## 3. Fix the cause

- Wait for a condition (an element visible, a request finished, a value present), never for a fixed time.
- Give each test its own data and clean up after it; reset shared state before each test.
- Fix the time, time zone, locale and random seeds inside the test.
- Replace external calls with fakes at the boundary.
- Use unique ports, files and names per test worker.
- In the browser, find elements by role, label or test ID, not by layout or position.

## 4. Prove it

Run the fixed test many times, alone and in the full suite, in parallel, under the conditions that made it fail. Report runs and failures — "200 runs, 0 failures", not "seems stable". Cannot fix it now → quarantine it with a reason and a work item; never delete it silently.

## Report

The test, the failure rate before and after with the command, the cause and its evidence, the fix, and any product bug found (`write-a-bug-report`).
