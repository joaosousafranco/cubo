---
name: kanban
title: Kanban
description: A board of work to build later, in Todo, In progress and Done; starting a card hands it to a lead.
page: page.html
lead: product-owner
---

The floor's kanban board, kept in `.cubo/kanban.json` in the floor's folder. Each card has an id, a title, the sections
of the card template, an optional design id, its status (`todo`, `in-progress` or `done`), a done checklist, who added
it and when it was added, started and done, its lead, and an open question for the user when it has one.

**Any agent** adds a card from its shell, in the floor's folder or one of its worktrees, by writing the card as a
markdown file in the template below and passing it to `add` (or piping it with `--stdin`):

    node .cubo/apps/kanban/board.mjs add card.md --by <your name> [--design <designId>]

`--by` is required: `add` refuses a card without it and leaves the board as it is. A name has 1 to 80 characters, is
not `unknown` (in any case) and does not start with `--` (that is the next option, not a name). `--design` links a
design from `designs_list`. `node .cubo/apps/kanban/board.mjs state` prints the board. Every verb prints the board
with its `version`, except `brief`, which prints the lead's brief.

**The ready gate:** `add` refuses a card whose title or any required section is missing or blank, and names each gap.
Write `N/A` and a short reason for a section that does not apply; a bare `N/A` does not count. The title has 1 to 120
characters, each section at most 4,000.

Card template (Dependencies, Estimate and Security are optional):

    # <title>

    ## What
    ## Why
    ## How
    ## Acceptance Criteria
    ## Assumptions
    ## Risks / Alternatives
    ## Tradeoffs
    ## Dependencies
    ## Estimate
    ## Security

**The lead of a card** gets a brief that starts with "Lead kanban card <id>" (`brief <id>` prints it and changes
nothing; it refuses a card that is not in Todo or does not exist). The brief's first instruction is to take the card,
which moves it to In progress with the lead's name on it; `start` needs `--by` and refuses a card not in Todo, so a
second Start click cannot make two leads move the same card:

    node .cubo/apps/kanban/board.mjs start <id> --by <your name>

The brief then has the card's sections and its done checklist: six verification points. Build the card's work as a normal delivery: goals, acceptance criteria, the
specialists who build and check it, and a review. Each point is waiting, passed or failed; mark it with evidence
(`uncheck` sets one back to waiting, `check` also clears a failure). Every verb that changes a card's progress
(`check`, `uncheck`, `fail`, `ask`, `answered` and `done`) needs `--by <your name>`, as `add` does, and refuses to run
without it; the board shows that name as the card's lead:

    node .cubo/apps/kanban/board.mjs check <id> <n> --by <your name>
    node .cubo/apps/kanban/board.mjs fail <id> <n> "<reason>" --by <your name>

The six points: every acceptance criterion met with evidence; build, lint and typecheck pass; a test that fails without
the change and passes with it; reviewed; docs updated; no secrets committed. Points 2, 3 and 6 are marked automatic (a
tool can check them); for now the lead still marks them. When the user must decide something, ask on the board as well
as in your task, and clear it once answered; the board shows the question under "Waiting for you":

    node .cubo/apps/kanban/board.mjs ask <id> "<question>" --by <your name>
    node .cubo/apps/kanban/board.mjs answered <id> --by <your name>

When all six pass, move the card to Done; `done` refuses while any point waits or failed:

    node .cubo/apps/kanban/board.mjs done <id> --by <your name>

Only the user asks for a card to start, with its Start button on the board, and clears Done. The button runs `brief`
with the card's id and the platform hands the brief to the app's lead; the lead moves the card when it starts. **Both
switches must be on in Library › Apps** for that: the Start command itself, and handing work to the lead. With either
off, no lead starts and the card stays in Todo; the page says so after the run. Do not edit `.cubo/kanban.json` by hand. The board file
has a `version` (now 1; a board with none counts as 1); a copy of `board.mjs` that does not know a board's version
still reads it but refuses to change it, and says to update the app.

## State

Run: node .cubo/apps/kanban/board.mjs state
State: yes

## Clear done

Run: node .cubo/apps/kanban/board.mjs clear-done
State: yes

## Start

Run: node .cubo/apps/kanban/board.mjs brief
Lead: yes
