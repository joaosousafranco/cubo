---
name: delegate-work
description: "Give part of a task to a colleague of another agent type with the office tool colleagues_delegate: when to, how to write the brief, who takes it, and what to do with the report."
---

# Delegate work to a colleague

The task you were given stays yours. Give a part of it away when:
- your agent type does not or cannot do that work (writing files when you only read, tests when you only review);
- your result needs a check a colleague type does: a review or tests (`quality-gate`).

## Before you delegate

1. Unsure who works here → call the office tool `colleagues_list`: name, agent type, department, free or busy.
2. Split the work into parts that run on their own. Give independent parts to several colleagues at once.
3. Keep what you finish faster yourself. Never delegate the whole task.

## The brief

The brief is everything the colleague will know. Write it so they never have to ask. A `colleagues_delegate` call:

```json
{ "agentType": "software-engineer",
  "brief": "Fix the score reset in snake.html

What: …
Where: snake.html, the reset() function
Done when: …
Constraints: …
What I found: …",
  "to": "anyone" }
```

- **First line** — a short title, as a work item has.
- **What** — what to do, and what not to do.
- **Where** — files, folders, links, the work item URL.
- **Done when** — how they and you will know it is finished.
- **Constraints, what I found** — so nobody repeats your work.
- **No git repository** → there is no branch to compare: name the files.

## Who takes it

`:to` is your staffing decision:
- **`"anyone"`** — a free person of that type, else the least busy one.
- **a colleague's name** — that person.
- **`"new"`** — hire someone of that type. Use it when nobody of the type works here, or when everyone is busy and
  the work cannot wait.

## After

- Only a call whose answer starts with "Delegated" gave work out. Never tell the user something was delegated otherwise.
- Carry on with your own part, or end your turn: the colleague's report comes back to you as a message.
- Read the report critically. Check the files it names, then continue or give a follow-up.
- A colleague whose part reported stays on your task, at their desk, until it closes. No longer need them →
  `colleagues_dismiss` with their name sends them to the lounge; delegate to them by name to bring them back.
- Doing a sub-task yourself → you cannot delegate. Do your part, and say in your reply what is left and which agent
  type can do it.
