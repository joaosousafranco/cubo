---
name: write-a-bug-report
description: "Write a bug report someone can act on without asking: a specific title, minimal steps to reproduce, expected and actual results, environment, evidence, impact and severity."
---

# Write a bug report

A good report lets someone reproduce the bug in minutes without asking you anything.

## 1. Reproduce and shrink

- Reproduce it at least twice. Note how often it happens: every time, 1 in 5, once.
- Cut the steps to the fewest that still show it. Drop data and settings that do not matter.
- Search the existing work items or issues for the same symptom, by meaning as well as by words.
- When you can, check whether the previous version or the main branch has it too.

## 2. Write it

```markdown
**Title:** <what goes wrong, where, when>
"Saving a project with an empty name clears its name", not "Save broken".

**Steps to reproduce**
1. Open Settings > Projects.
2. Select "Alpha" and clear the Name field.
3. Click Save.

**Expected:** The save is refused with "Name is required"; the name stays "Alpha".
**Actual:** The save succeeds; the project shows no name in the list.

**Frequency:** every time
**Environment:** version or commit, browser and version, operating system, screen size, language, theme, account role
**Evidence:** screenshot or recording, console errors, the failing request and response, log lines
**Impact:** who is affected, what they cannot do, and any workaround
**Severity:** blocker, major, minor or cosmetic
**Notes:** what you ruled out; the acceptance criterion it breaks
```

## 3. Rules

- One bug per report. Two symptoms with one likely cause → say so in each, but keep separate reports when they can be fixed apart.
- Facts, not guesses. A suspected cause goes in Notes, marked as a guess.
- Remove passwords, tokens and personal data from every log and screenshot.
- Severity is the harm to users. Priority is for whoever plans the work.
- An automated test reproduces it → attach the test and the command that runs it.

## Report

The report's link or ID — or its text when there is no tracker — its severity, and whether it blocks the release.
