---
name: kanban
title: Kanban
description: A board of work to build later, in Todo, In progress and Done; starting a card hands it to a lead.
page: page.html
lead: product-owner
---

The floor's kanban board, kept in `.cubo/kanban.json` in the floor's folder. Each card has an id, a title, a detail, its
status (`todo`, `in-progress` or `done`), who added it and when it was added, started and done.

**Any agent** adds a card from its shell, in the floor's folder or one of its worktrees:

    node .cubo/apps/kanban/board.mjs add "<title>" ["<detail>"] --by <your name>

The title has 1 to 120 characters, the detail at most 2,000. `node .cubo/apps/kanban/board.mjs state` prints the board.

**The lead of a card** gets a brief that starts with "Lead kanban card <id>". Build the card's work as a normal delivery:
goals, acceptance criteria, the specialists who build and check it, and a review. When the work is done, move the card
to Done:

    node .cubo/apps/kanban/board.mjs done <id>

Only the user starts a card, from the board, and clears Done. Do not edit `.cubo/kanban.json` by hand.

## State

Run: node .cubo/apps/kanban/board.mjs state
State: yes

## Clear done

Run: node .cubo/apps/kanban/board.mjs clear-done
State: yes
