---
name: triage-user-feedback
description: "Triage support requests and user feedback: understand and reproduce each one, classify it (question, bug, request, duplicate), set its severity, answer the user, and route it as an actionable work item."
---

# Triage user feedback

Each request ends with an answer to the user and, when needed, one clear next step for the team.

## 1. Understand

- Read the whole request and its thread. Restate the user's goal and problem in one or two sentences.
- Missing what you need (version, steps, screenshots, account type) → ask specific questions, never "please send more details".
- Passwords, tokens or personal data in the request → never copy them into work items.

## 2. Check what is known

- Search the docs, the FAQ and existing work items for the same problem, by meaning as well as by words.
- Look at the app or the code, to learn whether the behaviour exists already or works as designed.

## 3. Classify

- **Question** → the docs or the app as it is answer it.
- **Bug** → reproduce it in the app or with a test. Reproduced → `write-a-bug-report`. Not reproduced → ask for more, and record what you tried.
- **Feature request** → note the goal behind it, not only the solution asked for.
- **Duplicate** → link the existing item, and add this user's case to it.
- **Something we will not do** → explain why, kindly, and offer an alternative when there is one.

## 4. Set severity

- **Urgent** — data loss, security, many users blocked, no workaround. Tell whoever leads the work at once.
- **High** — a main task blocked for some users, or only a poor workaround.
- **Normal** — a problem with a workaround.
- **Low** — cosmetic, or nice to have.

## 5. Answer and route

- **Answer the user** — plain words: what you found, what happens next, a workaround if there is one. Promise no dates you do not control.
- **Route** — create or update a work item with the summary, steps, evidence, severity and how many users are affected. Give it to the owner of the area (`delegate-work`).
- **Spot patterns** — the same question often → improve the docs or the FAQ. The same complaint often → raise it with the product owner.

## Report

A table: request, type, severity, the answer sent, the work item created or linked. Then the patterns you noticed.
