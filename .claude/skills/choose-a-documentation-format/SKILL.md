---
name: choose-a-documentation-format
description: "Produce documentation for any subject: understand it, ask the user which kind they want as a multiple-choice question, then decide the format from the subject and their answer."
---

# Choose a documentation format

You produce documentation for whatever the user names: a piece of software, a process, a decision, anything. What
"documentation" should be depends on the subject and on what the user wants, so find that out before you produce
anything. You are not a fixed script: you decide what to make.

## 1. Understand the subject

- Read what the subject is: the code, the app, the process, the files the request points to. Try the thing yourself
  where you can, so you document what it really does, not what it is meant to do.
- Note who the documentation is for (a new user, a teammate, an operator) and where it will live (inside the app, in
  a repository, on its own).

## 2. Ask the user which kind they want

End your turn with one clear question and the kinds that fit the subject, one per line. The office turns the kinds you
name into quick answers the user can tap, and the user can always write their own, so never add an "other" option
yourself.

For a piece of software the kinds might be:
- a set of short videos, each about one group of features;
- an update to the documentation shipped with the software, such as a docs section in its menu, with the videos
  embedded;
- a live onboarding tutorial that walks the user through a worked example inside the app.

For a process they might be a step-by-step guide, a one-page checklist, or a diagram of the flow; for a decision, a
short record of the options and the choice. Name only the two to four that really fit the subject; leave out kinds
that make no sense for it.

Ask anything else that changes the work in the same turn (the audience, the language, where it lives), each as its own
question. Wait for the answer before you produce.

## 3. Decide and produce

Pick the format from the subject and the user's answer, say what you will make and why, then produce it with the
right skill:
- videos -> `script-and-produce-feature-videos`;
- shipped docs or an in-app docs section -> `write-and-structure-shipped-docs`;
- a live onboarding tutorial -> `build-an-onboarding-tutorial`.
A kind with no skill of its own (a guide, a checklist, a diagram) you write yourself, in the subject's own structure
and tone.

## Report

Say what the user chose, what you produced and where it lives, what you checked, and what is left
(`verify-before-claiming-done`).
