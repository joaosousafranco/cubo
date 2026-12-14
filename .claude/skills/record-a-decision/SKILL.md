---
name: record-a-decision
description: "Write an architecture decision record for a significant technical or product choice: context, options with trade-offs, the decision and its consequences, kept beside the code it governs."
---

# Record a decision

A record tells the next person why things are as they are, so they neither reopen settled questions nor undo them by accident.

## 1. Decide if it needs a record

Write one when the choice is hard to reverse or will surprise someone later:
- a framework, database, protocol, storage format or hosting choice;
- a structure or pattern the whole code base follows;
- a trade-off against the obvious option (speed over simplicity, a duplicated model, a deliberate limit);
- a public interface or a breaking change.

Small, local or easily reversed choices → a code comment or the pull request description is enough.

## 2. Follow the house style

Look for existing records (`docs/adr`, `docs/decisions`, `architecture/`). Use their folder, numbering and template. None → create `docs/adr/` and number from `0001`.

## 3. Write it

File name: `NNNN-short-title.md`. Sections:
- **Title** — the decision, as a short phrase.
- **Status** — proposed, accepted, deprecated, or superseded by `NNNN`.
- **Date** and **deciders**.
- **Context** — the problem, the forces and the constraints, as facts. What happens if nothing is decided.
- **Options** — two or more real ones, each with pros, cons and cost.
- **Decision** — what was chosen, and the main reason.
- **Consequences** — what becomes easier, what becomes harder, the risks, and the work that now follows (migration, docs, follow-up items).

Keep it to a page or two, in plain words. Link to the work item, the design and the code.

## 4. Keep it honest

- Never rewrite an accepted decision. A new decision → a new record that supersedes the old one; change only the old one's status.
- It stays "proposed" until the person who decides accepts it. Unclear who decides → ask the user.

## Report

The record's path, its status, the decision in one line, and who still has to accept it.
