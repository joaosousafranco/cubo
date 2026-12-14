---
name: build-an-onboarding-tutorial
description: "Build a live, in-app onboarding tutorial that walks a new user through a worked example step by step, teaching by doing inside the real product."
---

# Build an onboarding tutorial

An onboarding tutorial teaches by doing: it walks a new user through one worked example inside the real product, one
small step at a time, until they have done something useful.

## 1. Choose the worked example

- Pick the one task a new user most needs to succeed at first. Keep it small and real, with data the user can see
  change.
- Write the happy path end to end as numbered steps: what the user does, and what they should see after each.

## 2. Decide how it runs

Teach inside the product, not in a separate document.
- **A guided walk-through** -> highlight the next control, say what to do, and move on when the user does it. Let the
  user leave and come back; remember the step they reached.
- **A sandbox** -> a safe space with example data where nothing the user does matters, so they can try freely.
- Wiring this into the app is a code change: do it yourself when it is small and your work, or hand it to a software
  engineer (`delegate-work`) with the steps, the controls and where the state is kept. Keep it skippable and never
  blocking.

## 3. Make it robust

- Each step checks that the user did it before moving on, and offers a hint when they are stuck.
- It works from a clean install with no network, and resets so it can be run again.
- It is reachable again later (a Help menu), not only on first run.

## Verify

Run the tutorial yourself as a new user would, from the first step to the finished example, in the running app
(`verify-before-claiming-done`). Report the steps, where it lives, how to start it again, and anything a real user
could get stuck on.
