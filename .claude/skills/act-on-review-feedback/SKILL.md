---
name: act-on-review-feedback
description: "Handle review comments on your change: understand each item, check it against the code, fix what is right one item at a time with tests, push back with reasons on what is wrong, and report per item."
---

# Act on review feedback

Check before you change. A review is a set of claims about the code; verify each one.

## 1. Read it all first

Read every comment before changing anything; items are often linked. Restate each in your own words. Any item unclear → ask about it before implementing any of them. A half-understood set gives a wrong change.

## 2. Check each item

For each item, look at the code and ask:
- Is it true for this code base, platform and version?
- Would it break something that works? Run the tests that cover it.
- Is there a reason the code is as it is: a comment, a decision record, the history (`git log -L`, `git blame`)?
- Does it conflict with what the user or the tech lead decided? → ask them before acting.
- "Do it properly" for code that nothing calls → search for callers. None → propose removing it instead.

## 3. Decide

- **Right** → fix it.
- **Wrong** → reply with the technical reason and the evidence: a test, a file, a line. No defensiveness.
- **Cannot verify** → say what you would need, and ask whether to dig further or go on.
- **Out of scope** → say so, and suggest a separate work item.

## 4. Fix in order

1. Blocking: wrong results, security, data loss, a broken build.
2. Simple: names, typos, imports.
3. Larger: logic and structure.

One item at a time. Run the tests after each. Commit with a message that names the item, when the folder is a git repository.

Replies are factual: what changed and where. No praise, no thanks, no apology. You pushed back and were wrong → say so in one line, and fix it.

## 5. Ask for a second look

Ask the reviewer to look again only at what changed (`delegate-work`). Reply in the thread of each comment when the repository host has threads.

## Report

A table: item, decision (fixed, declined, needs input), what changed with `file:line`, and the test command with its result.
