---
title: Good first issues to open
channel: GitHub issues
proposed: 2027-01-05
status: rejected
notes: REJECTED 2026-12-23: the maintainer does not want starter issues opened. Five small, real gaps found by reading the repository on 2026-12-23 (each checked in the files named). Open them yourself with the label "good first issue" once repository hygiene is approved; edit freely. None is a bug report.
---
# Good first issues

## 1. Bring the totals in docs/FEATURES.md up to date

**Context.** The *Totals* table at the end of `docs/FEATURES.md` no longer matches the rows above it. It says
"J. Git and files (10)" but section J has 11 rows (J1-J11); "L. Library (19)" but section L has 21; section H also
has H4b, and section R has R13a-R13g beyond its numbered rows, so "All 181" is short. The two *Retired* rows (B6
Lounge, C6 Fire everyone in the lounge) are counted as Done, while the note under the table only says that
"Done (different)" rows count as Done.

**Where to start.** `docs/FEATURES.md`: the section headings `## A.` to `## T.`, each table's `Status` column, and
the `## Totals` table.

**Done when.** Every row of the totals table matches the number of rows in its section, the "All" line adds up, and
the note under the table says how Retired rows are counted (or a Retired column is added).

## 2. Remove "the lounge" from the office vocabulary in the UI guidelines

**Context.** The lounge is retired (`docs/FEATURES.md` row B6: "there is no lounge room"), and no UI text in
`packages/console/src` mentions it. The *Writing* section of the UI guidelines still lists it: "The office vocabulary
is shared by the UI and the code: floors, departments, desks, the lounge, tasks, review, hiring."

**Where to start.** `docs/brand/GUIDELINES.md`, the last bullet of `## Writing`. Check the vocabulary against the
navigation keys in `packages/console/src/ui/i18n/en.ts` (`nav`).

**Done when.** The vocabulary line lists only concepts the app shows today, and nothing else in
`docs/brand/GUIDELINES.md` refers to the lounge.

## 3. Add a second example app to examples/apps

**Context.** `examples/apps/` holds one example, `project-pulse` (recent commits and uncommitted changes). The README
points to it as "a small one to try". A second example would show another kind of app, for example a *TODO radar* that
lists `TODO` and `FIXME` comments with `git grep -n -E "TODO|FIXME"` (git runs the same way on Windows, macOS and
Linux) and asks its lead which to tackle first.

**Where to start.** `examples/apps/project-pulse/APP.md` and `page.html` for the format (frontmatter with name, title,
description, page and lead; a section per command with a `Run:` line and an optional `State: yes`), and
`.claude/skills/make-an-app/SKILL.md` for how apps are written. The *Apps* bullet in `README.md` explains install.

**Done when.** `examples/apps/<name>/APP.md` (and a page, if it has one) installs from Library > Apps without
warnings, its commands work on all three systems, and the README's *Apps* bullet mentions it beside project-pulse.

## 4. Add issue templates for bug reports and feature requests

**Context.** `.github/` holds only `workflows/` (checks, release, release-retry); there are no issue templates, so
outside reports arrive without the version, system or harness that the maintainer needs to reproduce them.

**Where to start.** Create `.github/ISSUE_TEMPLATE/bug_report.yml` and `feature_request.yml` (GitHub issue forms).
The bug form should ask for the Cubo version (the release it was downloaded from, or the commit when run from
source), the system (macOS, Windows, Linux), how Cubo
was started (desktop app or `npm start`) and the harness (Claude Code, Gemini CLI, Codex, OpenCode, Goose, your own),
matching the README's *Harnesses* table.

**Done when.** *New issue* on GitHub offers both forms, each renders without errors, and every harness and system the
README lists is a choice.

## 5. Add a CONTRIBUTING.md that points newcomers to the right places

**Context.** The repository has no `CONTRIBUTING.md`. What a contributor needs is spread across `README.md`
(*Development*), `docs/ONBOARDING.md`, the root `CLAUDE.md` (conventions, the gate, testing rules) and each
package's `CLAUDE.md`. GitHub shows a contributing link on new issues and PRs only when the file exists.

**Where to start.** `README.md` (*Running it from source*, *Development*), `CLAUDE.md` (*How the code is written*,
*Testing*, *Testing agents*), `docs/ONBOARDING.md`.

**Done when.** A short `CONTRIBUTING.md` at the root links to those documents instead of copying them, lists the gate
(`npm run lint`, `npm run typecheck`, `npm run test:coverage`, `npm run build`), says tests use the fake ACP agent and
never real credentials, and the README's *Development* section links to it.
