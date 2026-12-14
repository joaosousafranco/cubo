---
name: investigate-performance
description: "Investigate slowness or high resource use: measure a baseline, find the real bottleneck with a profiler or timings, change one thing, measure again, keep or revert, and guard the gain with a check."
---

# Investigate performance

Measure first. A speed-up without a measurement is a guess, and guesses often make code slower and harder to read.

## 1. Define slow

- What is slow, for whom, and how slow: a page load, an endpoint, a query, a build, a test run, memory that keeps growing.
- The target: a number from the requirements, or one the user agrees ("search under 300 ms on 10 000 records").
- No target and no complaint → ask before optimising.

## 2. Build a repeatable measurement

- A benchmark, a timing script, a load test, the browser's performance tools, or the database's query plan.
- Use realistic data sizes. Warm up, run several times, and keep the median and the slowest runs.
- Write down the baseline: the command, the environment and the numbers.

## 3. Find the bottleneck

Profile; do not guess. Common causes:
- **Data** — a query per item in a loop, missing indexes, loading whole tables, no pagination.
- **Work** — repeated computation, nested loops over large lists, work that could be cached or skipped.
- **Waiting** — calls made one after another that could run together, chatty network calls, blocking I/O.
- **Front end** — large bundles, heavy images, re-rendering too much, layout shifts, long tasks on the main thread.
- **Memory** — caches, timers and listeners that are never released.

## 4. Change one thing

Fix the biggest cost first. Measure again with the same command.
- **Faster, and the tests pass** → keep it.
- **No real gain** → revert it, even if the new code looks better.

Log every attempt, kept or reverted, with its numbers.

## 5. Guard it

Add a check that catches the problem coming back, when the project can run one: a benchmark with a threshold, a bundle-size limit, a test that counts queries.

## Report

The target, the baseline and final numbers with the command, the bottleneck and its evidence, what you changed, what you tried and reverted, and the check that guards it.
