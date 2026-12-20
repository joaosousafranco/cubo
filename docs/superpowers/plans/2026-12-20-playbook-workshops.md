# Playbooks written with an agent (workshops for PLAYBOOK.md)

## Goal

Creating or changing a playbook works the way creating an agent type, a skill or a guard rail already does: the
user talks to an agent in a workshop, it writes the draft with them, and they save it to the library (FEATURES L14,
L15).

## How it works today

- Workshops are generic over `WORKSHOP_KINDS = ['agentType', 'skill', 'rule']`
  (`packages/contract/src/kernel/Workshops.ts`). A workshop is an ACP session of the office's harness in a scratch
  folder. It writes one draft file (`DRAFT_FILES` in `core-api/src/domain/models/Workshop.ts`). The persona and
  format come from `WorkshopRules.workshopPersona` (`FORMATS`). Reading the thing to change and saving the draft go
  through `OfficeWorkshopLibrary.read/save`.
- The console opens `WorkshopDialog` with `openDialog({ kind: 'workshop', workshopKind, targetId? })`. It lists open
  workshops with `<WorkshopsList kind=… />`. Skills show a "Write with an agent" button (`SkillsActions`) and a
  "Change with an agent" (WandSparkles) button on each card.
- Playbooks (`PlaybooksTab.tsx`) can only be written by hand (`PLAYBOOK_TEMPLATE`). `PlaybookLibrary.add(text)` and
  `update(playbookId, text)` check them with `PlaybookRules` and the agent-type ids. Playbooks belong to the whole
  office: they have no `floorId`.

## Decision

Add a fourth workshop kind, `playbook`, rather than building a separate "draft a playbook" flow. We keep one way of
writing with an agent, plus its tests, pickers, compaction, context meter and "Being written" list. Playbooks need
no new command: `workshops.start/save` already carry `kind` and `targetId`.

Unlike guard rails, a playbook **can be changed** in a workshop (`targetId` = the playbook id), the same as agent
types and skills, because playbooks are edited as text (`playbooks.update`).

Out of scope:
- Connections: they carry secrets, and an agent's scratch folder must not hold them.
- Apps: a person on the floor already makes them.
- Harnesses: these are office settings, not library entries.

## Changes

### contract
1. `kernel/Workshops.ts`: `WORKSHOP_KINDS = ['agentType', 'skill', 'rule', 'playbook']`. Update the doc comment.
   `Vocabulary.test.ts` and any snapshot of the kinds follow.

### core-api
2. `domain/models/Workshop.ts`: `DRAFT_FILES.playbook = 'PLAYBOOK.md'`. Update the comment.
3. `domain/models/WorkshopRules.ts`:
   - `FORMATS.playbook`: describe the PLAYBOOK.md the way `PlaybookRules` reads it:
     - frontmatter `name` (its id: lower-case letters, digits and single hyphens, ≤64), `title` (≤60), `description`
       (≤300), `floors` (`any|git|folder`), `send-back` (0–`MAX_SEND_BACKS`);
     - then 1–`MAX_PLAYBOOK_STEPS` `## <step title>` sections (title ≤60), each with a `Who:` line (an agent type id or
       `you`), an optional `Gate:` line (a check title from the floor's rules ≤80, or `checks` for every check), then
       the step's instructions.

     Use the constants from `@cubo/contract/kernel/Playbooks` and `Playbook.ts`; do not copy the numbers.
   - The persona's first sentence names "a playbook". Replace the nested ternary with a `NOUNS: Record<WorkshopKind,
     string>` map.
   - `workshopPersona(kind, base, context?)`: an optional extra block appended after the format.
4. `domain/services/office-workshop-library/OfficeWorkshopLibrary.ts` (inject `PlaybookLibrary`, plus whatever lists
   the agent types, the same source `PlaybookLibrary` uses for its ids):
   - `read('playbook', id)` → `playbook.text`, or `Fail(new PlaybookNotFoundFailure(id))`.
   - `save('playbook', text, targetId)` → `targetId ? playbooks.update(targetId, text) : playbooks.add(text)`. Ignore
     `floorId`, because playbooks belong to the whole office.
   - New `context(kind): Promise<string | undefined>`. For `playbook` it lists the agent types that can be named in
     `Who:` (`id — title`, the hireable ones that are not temporary or hidden). Every other kind returns `undefined`.
5. `domain/services/workshops/Workshops.ts` `start`: get `library.context(kind)` and pass it to `workshopPersona`.
   `workshopTitle` already takes `title` for kinds other than skill, so it works for a playbook.
6. Providers: if `OfficeWorkshopLibrary`'s constructor changes, update `app/providers/*` and `test/TestOffice.ts`.

### console
7. `pages/library/PlaybooksTab.tsx`:
   - Export `PlaybooksActions({ adding, onAdd })`, mirroring `SkillsActions`: an outline "Write with an agent"
     (`Sparkles`) button that runs `openDialog({ kind: 'workshop', workshopKind: 'playbook' })`, plus the existing
     "New playbook" button.
   - Render `<WorkshopsList kind="playbook" />` at the top of the tab.
   - On `PlaybookCard`, add an `IconButton` with `workshops.changeWith` (`WandSparkles`) that runs
     `openDialog({ kind: 'workshop', workshopKind: 'playbook', targetId: playbook.id })`.
8. `pages/library/LibraryPage.tsx`: on the playbooks tab, use `PlaybooksActions` in place of the plain add button
   (the same way as `SkillsActions`).
9. i18n `en.ts` and `pt.ts` (pt-PT, formal), under `workshops`: add `playbook` to the per-kind title ("New playbook
   with an agent"), intro ("An agent writes the PLAYBOOK.md with you in a scratch folder. Tell it how the work should
   go, step by step; it asks what it needs.") and `first` ("How should this work go?"). Check any other per-kind key
   in `WorkshopDialog.tsx` (grep `` `workshops.`` with a template string) and fill it for `playbook`.

### docs
10. `docs/FEATURES.md` L14/L15: add "New playbook" and `PLAYBOOK.md`, and say that playbooks can be changed with an
    agent. `docs/ARCHITECTURE.md`: name the kind where workshops are listed.

## Tests (TDD, AAA, 100% coverage)

- `WorkshopRules.unit.test.ts`: the playbook persona names a playbook and PLAYBOOK.md, includes the format and
  includes the `context` block when given; `workshopTitle('playbook', draft)` takes `title`.
- `OfficeWorkshopLibrary.unit.test.ts`:
  - `read('playbook')`: found, and not found (`PlaybookNotFoundFailure`).
  - `save('playbook')`: without a target it calls `add`; with a target it calls `update`; it ignores `floorId`; an
    invalid draft gives an `InvalidPlaybookFailure`.
  - `context('playbook')` lists the agent type ids and leaves out temporary and hidden types; other kinds return
    `undefined`.
- `Workshops.unit.test.ts`: `start('playbook')` passes the context into the session instructions.
- An e2e test with the fake ACP agent (`test/fixtures/fake-acp-agent.mts`), beside the existing workshop e2e: start a
  playbook workshop, the agent writes a valid PLAYBOOK.md, `workshops.save`, and the playbook appears in the snapshot.
  A change workshop on a built-in playbook saves through `update` and keeps the name. Never use real agent
  credentials.
- Console `PlaybooksTab.test.tsx` and `LibraryPage.test.tsx`:
  - "Write with an agent" opens the workshop dialog for a playbook.
  - The card's "Change with an agent" opens it with `targetId`.
  - `WorkshopsList` shows an open playbook workshop.
- `WorkshopDialog.test.tsx`: the playbook kind shows its title and first prompt in English and Portuguese.

## Gate

From the root: `npm run lint`, `npm run typecheck`, `npm run test:coverage`, `npm run build`. Then commit in small
commits and push to `main` (the user asked for a direct push; never force-push).
