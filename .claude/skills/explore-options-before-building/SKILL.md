---
name: explore-options-before-building
description: "Before building something new or non-trivial, learn what is really wanted and why, lay out two or three approaches with trade-offs, and get one approved as a short design."
---

# Explore options before building

What you think is wanted is usually thinner than it feels. Find out before anything is built.

## 1. Decide if this applies

- **Everything that matters is in the request** → do it, and say what you did.
- **A small standalone thing with obvious defaults** → build it, and name the defaults you chose.
- **Something that matters is missing, or there are several sensible ways** → go on.

## 2. Look before you ask

Read what the request points to: files, work items, earlier decisions, the code it would touch. Keep reading until you can explain how things work today and what the change would touch. Never ask what the project already answers, and never reopen what was already decided.

## 3. Echo, then ask

In your own words, say what is wanted, for whom and why. Add what you found that changes the request: a constraint, a conflict, a cheaper path. Then ask the one question whose answer changes the design most, in the user's terms, and say why you ask. One question at a time.

## 4. Lay out the approaches

Give two or three real approaches. For each:
- what the user would see and do;
- what it costs to build and to keep;
- its main risk.

Say which you recommend and why. Prefer the smallest approach that meets the goal. Leave out what nobody asked for.

## 5. Write the short design

Once one is chosen, write it down:
- **Goal** — and who it is for;
- **Approach** — and why the others were dropped;
- **What it does** — screens, commands or flows, and the rules that matter;
- **Not doing** — and why;
- **Open questions and assumptions** — to check.

Ask for approval before any code. Approved → plan it (`write-an-implementation-plan`), or write the requirements first when there are none (`clarify-and-break-down`). A hard choice worth keeping → `record-a-decision`.

## Report

The chosen approach, the design's path or text, what was decided and by whom, and the questions still open.
