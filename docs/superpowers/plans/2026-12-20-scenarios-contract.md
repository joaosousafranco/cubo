# Scenarios as the Contract Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Slice 3 of the design: a top-level task's lead records the task's intended change to the floor spec, the user
approves it with the plan in Plan mode, scenarios travel in delegation briefs, checkers mark them verified or failed with
evidence, the review packet shows the change with "n of m verified" and every way work leaves the review desk applies
or discards it, and the director counts shared requirements as overlaps and flags contradictions.

**Architecture:** A per-floor `spec-changes.json` (`FloorSplitRepository`) of one `SpecChange` record per top-level
task, held in memory by a `SpecChangeService` beside `SpecService`, with pure rules in an `IntendedChanges` model and
prompt text in `SpecChangeText`. `spec_intend` and `spec_verify` join the `SpecTools` family. `ReviewDesk`,
`TasksService.close` and `PermissionDesk.settle` call the service at their existing seams; `SpecService.applyChange`
writes the change into the spec inside its `serial()` queue. A `specChanges` snapshot part feeds the console's task
page, plan approval card and review packet.

**Tech Stack:** TypeScript, NestJS 12 (core-api), React + Tailwind 4 (console), zod (contract), Vitest, Biome.

**Spec:** `docs/superpowers/specs/2026-12-19-floor-director-and-floor-spec-design.md` (slice 3: "Scenarios as the
contract", "Intended changes and verification", and the slice 3 parts of "Task cards", "Questions" and "Conflicts").

## Global Constraints

- Hexagonal layout; `Result`/`Fail` from `@jsfsi-core/ts-crossplatform`; no casts, no `any`; classes over loose
  functions; `@Injectable()` everywhere in core-api, new classes added to their area's `src/app/providers/*.providers.ts`
  (and the providers unit tests' counts/token lists): `IntendedChanges`, `SpecChangeText` → `models.providers.ts`;
  `SpecChangeService` → `people.providers.ts` (beside `SpecService`); `SpecChangeRepository` →
  `adapters.providers.ts`.
- Files PascalCase named after their class; folders kebab-case; no barrel files.
- AAA tests (`// Arrange`, `// Act`, `// Assert`), new tests grouped `describe('happy path' | 'error handling')`.
- 100% coverage on every metric, per package. Gate from the root: `npm run lint`, `npm run typecheck`,
  `npm run test:coverage`, `npm run build`. Run tests with `env -u AI_AGENT -u CLAUDECODE`.
- Every UI text in English (`console/src/ui/i18n/en.ts`) and pt-PT (`pt.ts`); light, dark and system themes.
- No other product or spec tool named anywhere (code, UI text, tool descriptions, docs).
- **Limits** (contract `kernel/Spec.ts`): `MAX_DELTAS = 20` per intended change; `EVIDENCE_MAX = 2000` characters
  (a test name, the end of a command's output, or a screenshot's path); `DELTA_WHY_MAX = 300` for a removal's reason;
  a notice names at most `NOTICE_REQUIREMENTS_MAX = 10` requirements (then a count).
- **Storage:** intended changes and their marks live per floor in the office's data, `floors/<floorId>/spec-changes.json`
  (`JsonSpecChangeRepository`, `placeOf = floorId`, no global file), one record per top-level task keyed by the task's
  id; never in the repository, never on the `Task` record (stale task saves must not drop marks). A record is removed
  once applied or discarded; closing the floor drops it from memory and the folder goes with the floor.
- **Replacing the change** (`spec_intend` again): the new deltas replace the old; marks are kept for scenario ids that
  still exist in the new change and dropped for the rest; recorded picks are cleared; a change replaced after a plan
  approval is marked `changedAfterApproval` and not asked again.
- **Marks:** only the latest mark per scenario is kept (`spec_verify` on a marked scenario replaces it).
- **Nothing blocks review on scenarios.** Only an out-of-date delta needs a pick (*apply anyway* / *skip*) before
  merge, accept or pull request, like a copy's conflicts.
- Never stage `packages/core-api/{CLAUDE.md,tsconfig.json,vitest.config.mts}`,
  `packages/console/{vite.config.ts,vitest.config.mts}` or `packages/desktop/*` (unrelated local changes).
- Branch `feat/floor-spec`; commit after each task.

## Review Focus

- A task closed by hand while its packet waits, or an attempt dropped when another attempt of its race is kept: its
  change is discarded and never applied later. → Task 4.
- A pull request settled twice (the lead's `delivery_report` and the five-minute `follow()` both see it merged): the
  change is applied once; one reported closed is discarded, never applied. → Task 4.
- The user edits or removes a requirement between `spec_intend` and shipping: the delta shows out of date, shipping
  without a pick is refused, and *finish on its own* leaves it a packet for the user. → Tasks 4 and 7.
- The lead replaces the change after checkers marked it: marks of surviving scenario ids stay, the others go, and a
  plan already approved shows *changed after approval*. → Task 1.
- A contradiction answer that arrives after the lead replaced the change is dropped; a change that only adds to new
  capabilities makes no director call. → Task 5.

---

### Task 1: The intended change: model, storage, service and snapshot

**Files:**
- Modify: `packages/contract/src/kernel/Spec.ts` (limits, `SCENARIO_OUTCOMES`, `DELTA_PICKS`, types below), `packages/contract/src/contract/OfficeSnapshot.ts` (`specChanges`)
- Create: `packages/core-api/src/domain/models/SpecChange.ts` (types), `IntendedChanges.ts` (`@Injectable() class IntendedChanges`, pure rules) (+ test), `InvalidSpecChangeFailure.ts` (`message`)
- Create: `packages/core-api/src/repositories/spec-change-repository/SpecChangeRepository.ts`, `JsonSpecChangeRepository.ts` (`'spec-changes.json'`, `withGlobal = false`)
- Create: `packages/core-api/src/domain/services/spec-change-service/SpecChangeService.ts` (+ test)
- Modify: providers (adapters, models, people), `OfficeLoading.ts` (load after `spec`), `OfficeQueries.ts`, `FloorsService.closeRest`, `test/TestOffice.ts`, `packages/console/test/fixtures.ts` (`specChanges: []`)

**Interfaces:**
- Produces (contract `kernel/Spec.ts`):
  ```ts
  MAX_DELTAS = 20; EVIDENCE_MAX = 2000; DELTA_WHY_MAX = 300; NOTICE_REQUIREMENTS_MAX = 10;
  SCENARIO_OUTCOMES = ['verified', 'failed'] as const; DELTA_PICKS = ['apply', 'skip'] as const;
  type SpecDelta =
    | { id; kind: 'add'; capability: string; capabilityId?: string; description?: string; title; statement; scenarios: SpecScenario[] }
    | { id; kind: 'change'; capabilityId; requirementId; title; statement; scenarios: SpecScenario[]; base: SpecRequirement }
    | { id; kind: 'remove'; capabilityId; requirementId; why: string; base: SpecRequirement };
  type ScenarioMark = { scenarioId; outcome: ScenarioOutcome; evidence: string; by: string; taskId: string; at: string };
  type SpecChangeView = { taskId; floorId; deltas: SpecDelta[]; marks: ScenarioMark[]; approvedAt?: string;
    changedAfterApproval?: true; picks?: Record<string, DeltaPick>; outdated: string[] /* delta ids */; updatedAt };
  ```
  Snapshot: `specChanges: readonly SpecChangeView[]`.
- Produces (core-api `SpecChange.ts`): `SpecChange` = the view without `taskId`/`outdated`, with `id` (the task's id)
  and `createdAt`; `DeltaInput = { kind: 'add' | 'change' | 'remove'; capability?; description?; requirement?; title?;
  statement?; scenarios?: ScenarioInput[]; why? }` (flat, so every harness reads the tool schema; validated per kind).
- `IntendedChanges`:
  - `read(inputs, kept: readonly SpecCapability[], known: readonly SpecScenario[], ids: { delta(): string; scenario(): string }): Result<readonly SpecDelta[], InvalidSpecChangeFailure | InvalidSpecFailure>`
    — `add`: capability by id or case-insensitive name among `kept` (sets `capabilityId`), else a new name checked by
    `FloorSpec.readCapability(…, [])`; `change`: requirement in a kept capability, missing title/statement/scenarios
    taken from it, `base` = the requirement as it is now; `remove`: `why` required, ≤ `DELTA_WHY_MAX`. Scenarios read
    with `FloorSpec.readRequirement`, `known` = the base's scenarios plus the previous change's, so given ids survive.
  - `outdated(deltas, kept): readonly string[]` — change/remove deltas whose requirement is gone or whose title,
    statement or scenarios (id, when, then) differ from `base`.
  - `scenarios(deltas): readonly SpecScenario[]` (add and change), `touched(deltas): readonly string[]` (change/remove
    requirement ids), `keptMarks(marks, deltas)`, `withMark(marks, mark)` (replaces that scenario's mark).
- `SpecChangeService`: `load()`, `views(): SpecChangeView[]` (outdated computed against `SpecService.kept`),
  `of(taskId): SpecChange | undefined`, `intend(task: Task, inputs): Promise<Result<SpecChange, InvalidSpecChangeFailure | InvalidSpecFailure | StorageFailure>>`,
  `verify(rootTaskId, mark: Omit<ScenarioMark, 'at'>): Promise<Result<SpecChange, InvalidSpecChangeFailure | StorageFailure>>`,
  `approved(task: Task): Promise<void>` (top-level, non-desk only; creates an empty record when none, sets
  `approvedAt`, clears `changedAfterApproval`), `discard(taskId): Promise<void>`, `removeFloor(floorId)`. Mutations run
  through a `serial()` queue like `SpecService`'s; every change publishes `office.changed`. Delta ids `dlt`, scenario ids `scn`.

- [ ] **Step 1: Failing tests** — `IntendedChanges.read`: add to a kept capability by name in another case; add to a
  new capability name; change keeps given scenario ids and mints new ones, fills omitted fields from the requirement;
  remove without why → failure; more than 20 → failure; an unknown requirement, a proposal's requirement, the same
  requirement twice, a change that gives nothing new → each `InvalidSpecChangeFailure` naming the id. `outdated`:
  unchanged → `[]`, edited statement, edited scenario, removed requirement → the delta id. `SpecChangeService`:
  intend round-trips through the repository; replacing keeps marks of surviving scenario ids, drops the rest, clears
  picks (Review Focus); intend after `approved` sets `changedAfterApproval`, `approved` again clears it (Review Focus);
  `verify` keeps the latest mark per scenario; `discard` removes the record; `removeFloor` empties memory and `views`;
  storage failures propagate. `OfficeQueries`: snapshot has `specChanges` with `outdated`. `FloorsService`: closing a
  floor calls `removeFloor`.
- [ ] **Step 2: Run them, see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them, see them pass; contract and core-api coverage 100%, console typecheck green.**
- [ ] **Step 5: Commit** — `feat(core-api): a task's intended change to the floor spec, kept per floor`

### Task 2: `spec_intend` and `spec_verify`

**Files:**
- Create: `packages/core-api/src/domain/models/SpecChangeText.ts` (`@Injectable() class SpecChangeText`) (+ test)
- Modify: `packages/core-api/src/communication/tools/spec-tools/SpecTools.ts` (+ test), `SpecService.open` (+ test)

**Interfaces:**
- Consumes: `SpecChangeService.intend`, `verify`, `of`; `IntendedChanges.scenarios` (Task 1).
- Produces:
  - `SpecChangeText.describe(change: Pick<SpecChange, 'deltas' | 'marks'>): string` — one line per delta
    (`+ <capability>: <title>` / `~ <requirementId> <title>` / `- <requirementId> <title> (<why>)`), each scenario
    under it as `  <id> When <when>, then <then> [verified|failed|unmarked]`.
  - `SpecChangeText.tally(change): { verified: number; total: number }`.
  - Tool `spec_intend({ deltas: DeltaInput[] ≤ MAX_DELTAS })`: refused on a sub-task (`Only your task's lead records
    its intended change. Say in your reply what the spec should gain or lose: it goes back to them.`), on the
    director's desk and on a closed task; else answers `Recorded the intended change: <n> changes, <m> scenarios.`, the
    `describe` text, `It replaces the one before.` when it did, and `The user approved the plan before this change: it
    shows as changed after approval.` when so. An empty list records "no spec change".
  - Tool `spec_verify({ scenario, outcome: 'verified' | 'failed', evidence ≤ EVIDENCE_MAX })`: any person of the tree
    (root = `parentTaskId ?? id`); `by` = the caller's person name. Refusals: the tree has no intended change; an
    unknown scenario (lists the change's scenario ids, at most 20); empty evidence. Answers
    `Marked <id> <outcome>. <v> of <m> scenarios verified.`
  - `SpecService.open(task)`: for a top-level, non-desk task with a non-empty index, the block gains the line
    `Before you build, record how your task changes this spec with spec_intend.` before its blank line; sub-tasks and an
    empty spec unchanged (slice 2's no-block rule holds).

- [ ] **Step 1: Failing tests** — describe and tally exact text; `spec_intend` records, replaces, refuses a sub-task,
  the desk and a closed task, maps an `InvalidSpecChangeFailure` to its message; `spec_verify` from the lead and from a
  sub-task marks the root's change, replaces an earlier mark, refuses no change, an unknown id (lists ids) and empty
  evidence; `open` adds the line for a lead and not for a sub-task or an empty spec.
- [ ] **Step 2: Fail. Step 3: Implement. Step 4: Pass, coverage 100%.**
- [ ] **Step 5: Commit** — `feat(core-api): leads record the intended change and checkers mark its scenarios`

### Task 3: Plan-mode approval and scenarios in delegation briefs

**Files:**
- Modify: `packages/core-api/src/domain/models/Task.ts` (`PermissionRequest.planApproval?: true`), contract `PermissionRequestView.planApproval?: true`
- Modify: `packages/core-api/src/domain/services/permission-desk/PermissionDesk.ts` (+ test)
- Modify: `packages/core-api/src/domain/models/Teamwork.ts` (+ test), `SpecChangeText` (`briefBlock`), `TeamworkService.delegate` (+ test), `communication/tools/colleague-tools/ColleagueTools.ts` (+ test)

**Interfaces:**
- Consumes: `SpecChangeService.approved`, `of`; `IntendedChanges.scenarios` (Task 1).
- Produces:
  - `PermissionDesk.wait` sets `planApproval: true` on the request when the dial's kind is `'plan'`. `settle` with an
    allowing option on a `'plan'` request, and an auto-allowed `'plan'` request (a standing rule), call
    `specChanges.approved(task)`. Approval is never held back for a missing change.
  - `DelegateInput.scenarios?: readonly string[]` (zod `.max(MAX_SCENARIOS * 2)`, described as "Scenario ids of your
    task's intended change this colleague owns; their text goes into the brief."). Ids must be in the delegating task's
    intended change, else refused naming the unknown ids and listing the known ones.
  - `SpecChangeText.briefBlock(scenarios): string` — `''` for none; else
    `\n\nScenarios you own: check each and mark it with spec_verify (verified or failed, with evidence).\n- <id> When <when>, then <then>`.
  - `Teamwork.subTaskPrompt(brief, by, parentTitle, scenarios = '')` puts the block after the brief and before
    `BRIEF_FROM`, so `originOf` still finds the author.

- [ ] **Step 1: Failing tests** — a plan request waits with `planApproval`; other requests do not; allowing it calls
  `approved`, refusing does not; a standing-rule plan approval calls `approved`; delegate with two ids puts both
  scenarios in the sub-task's prompt; unknown id → refusal and no sub-task; no ids → prompt unchanged; `originOf` reads
  the author of a brief with scenarios.
- [ ] **Step 2: Fail. Step 3: Implement. Step 4: Pass, coverage 100%.**
- [ ] **Step 5: Commit** — `feat(core-api): plan approval approves the intended change, and briefs carry scenarios`

### Task 4: Applying and discarding on every way out of the review desk

**Files:**
- Modify: `SpecService` (`applyChange`) (+ test), `SpecChangeService` (`pick`, `apply`) (+ test)
- Create: `packages/core-api/src/domain/models/SpecPicksNeededFailure.ts` (`taskId`, `count`)
- Modify: `ReviewDesk.ts` (+ test), `TasksService.close` (+ test), `tasks.controller.ts` (`tasks.ship`) (+ test)
- Modify: contract `Commands.ts` (`tasks.ship.specPicks: z.record(id, z.enum(DELTA_PICKS)).optional()`), `Notices.ts` (`specApplied`)
- Modify: console `ui/components/notices/noticeView.ts` (`NoticeView.link?: string`, case `specApplied`) (+ test), `ui/components/attention/NoticeList.tsx` (a router link when `link`), i18n `toast.specApplied`, `toast.specSkipped`, `toast.openSpec`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces:
  - `SpecService.applyChange(floorId, change: Pick<SpecChange, 'deltas' | 'picks'>, source: SpecSource): Promise<Result<SpecApplied, StorageFailure>>`
    with `SpecApplied = { applied: readonly string[]; skipped: readonly string[] }` (requirement titles). Runs in the
    `serial()` queue; computes `outdated` there. Per delta, in order: skipped when picked `skip`, or out of date with no
    `apply` pick; `add` → the kept capability (by `capabilityId`, else name), or a new kept capability with
    `source = { kind: 'task', taskId, title }` and the delta's description, keeping the delta's scenario ids; `change`
    → the requirement rewritten, known ids = current ∪ delta scenarios; `remove` → gone (already gone counts as
    applied). A delta that cannot be kept (a full capability, a name a proposal holds) is skipped, never fails the ship.
  - `SpecChangeService.pick(taskId, picks): Result<void, SpecPicksNeededFailure>` — stores the picks; fails when an
    out-of-date delta has none. `apply(task: Task, notify: boolean): Promise<SpecApplied | undefined>` — applies once
    (removes the record first in its queue; a second call finds none), publishes notice
    `{ kind: 'specApplied', taskId, title, floorId, staffId?, applied: string[], skipped: string[], more: number }`
    (titles capped at `NOTICE_REQUIREMENTS_MAX`) when `notify` and something was applied or skipped.
  - `ReviewDesk.ship(taskId, way, picks?, specPicks?)`: `pick` first (any way); `end(task, outcome)` applies
    (`delivered`) or discards (`kept`, `dropped`) **before** `tasks.close`; `settle` applies with `notify: true` on
    `delivered` and discards on `dropped`, before closing; `keepAttempt` discards each other attempt's change;
    `finishOnItsOwn` ships with `notify: true` (a refused pick leaves the packet, as a copy conflict does).
  - `TasksService.close(taskId)`: after the runner closes, `specChanges.discard(taskId)` unless the task is followed
    (`task.following`): a pull request's change waits for `settle`.
  - Console: `specApplied` → title `toast.specApplied` (`{{count}}` requirements of “{{task}}” changed in the floor's
    spec), detail the titles (and `toast.specSkipped` with the skipped ones), tone `info`, `link =
    /floors/<floorId>/rules?rules=spec`; `NoticeList` shows *Open the spec* (`toast.openSpec`) for a notice with a link.

- [ ] **Step 1: Failing tests** — `applyChange`: add to an existing capability keeps scenario ids; add to a new name
  creates a kept capability with a task source; change rewrites; remove removes; picked skip and unpicked out-of-date
  skipped; a full capability skipped. `ReviewDesk`: merge and accept apply; keep and drop discard; pull request applies
  on `follow()` delivery and on `report` merged, once only when both happen (Review Focus); closed pull request
  discards (Review Focus); `keepAttempt` discards the others; ship with an out-of-date delta and no pick →
  `SpecPicksNeededFailure`, with picks → applied as picked; finish on its own applies and publishes `specApplied`, and
  with an unpicked out-of-date delta stays a packet (Review Focus). `TasksService.close`: closing a packet's task
  discards (Review Focus); closing a followed task does not. Controller passes `specPicks`. Console: `noticeView` for
  `specApplied` in en and pt-PT, with its link; `NoticeList` renders the link.
- [ ] **Step 2: Fail. Step 3: Implement. Step 4: Pass, coverage 100% in contract, core-api and console.**
- [ ] **Step 5: Commit** — `feat: accepted work writes its intended change into the floor spec`

### Task 5: The director: shared requirements, the briefing and the contradiction check

**Files:**
- Modify: `domain/models/TaskCard.ts` (+ test), `TaskOverlaps.ts` (+ test), `services/task-card-board/TaskCardBoard.ts` (+ test)
- Modify: `services/floor-director/FloorDirector.ts` (`overlapMessage`, `checkChange`) (+ test), `services/floor-lead/FloorLead.ts` (`briefing`, `contradiction`) (+ test)
- Modify: `domain/models/LeadAnswerText.ts` (`LeadQuestion.intended`) (+ test), `SpecChangeText` (`contradictionInstruction`, `parseContradiction`, `contradictionMessage`)
- Modify: contract `kernel/Lead.ts` (`LeadEntryKind` adds `'contradiction'`); console i18n `lead.entry.contradiction`
- Modify: `SpecTools` (`spec_intend` starts the check without waiting)

**Interfaces:**
- Consumes: `SpecChangeService.of`, `IntendedChanges.touched` (Task 1); `spec_intend` (Task 2).
- Produces:
  - `TaskCard.requirements: readonly string[]` (the root's `touched`, on the root's card; `[]` on sub-tasks),
    `TaskCardExtras.requirements`; `describe` adds `Requirements: <ids>` when any.
  - `Overlap.requirements: readonly string[]`; `between` finds a pair sharing files **or** requirements; the key stays
    the pair of roots, so a pair told about files is not told again for requirements.
  - `overlapMessage`: opening `[Office] These tasks work on the same files or requirements:`; `Shared files:` and
    `Shared requirements: <id> <title>` lines only when non-empty.
  - `LeadQuestion.intended: string` — `SpecChangeText.describe` of the asking task's root change, `''` without one;
    the instruction adds it under "What this task intends to change in the spec" when non-empty.
  - `FloorLead.contradiction(task, change): Promise<readonly string[]>` — `oracle.askInFloorLine({ kind: 'spec-check', … })`
    with the director's persona, the change, and `SpecText.capabilityText` of every kept capability holding a touched
    requirement or named by an `add`; no call when that context is empty or the floor has no director. The answer is
    `NONE` or up to 3 lines `CONTRADICTS <scenarioId>: <why>`; `parseContradiction` keeps lines whose scenario is in the
    context and not in a requirement the change changes or removes.
  - `FloorDirector.checkChange(taskId, updatedAt): Promise<void>` — drops the result when the change's `updatedAt`
    moved on (Review Focus); otherwise sends the lead
    `[<name>, the floor director] Your intended change may contradict the floor's spec:\n- <scenarioId> When <when>, then <then>: <why>\nIf the change should alter those scenarios, add them to it with spec_intend; otherwise keep to them.`
    and notes `{ kind: 'contradiction', taskId, taskTitle, text: <scenario ids> }`.
  - Console: `lead.entry.contradiction` — en `{{lead}} told “{{task}}” its change contradicts {{text}}`, and pt-PT.

- [ ] **Step 1: Failing tests** — card carries the root's requirements and describes them; two trees sharing a
  requirement and no file overlap, with the requirements listed; a tree and its own sub-task never; overlap message
  exact for files only, requirements only, both; briefing carries the intended change; contradiction: one call with
  the touched capabilities, none for adds to new capabilities (Review Focus) or without a director; a line about a
  scenario the change itself changes is dropped; a stale answer is dropped (Review Focus); a contradiction is sent and
  logged; `spec_intend` answers before the check ends.
- [ ] **Step 2: Fail. Step 3: Implement. Step 4: Pass, coverage 100% in core-api, contract and console.**
- [ ] **Step 5: Commit** — `feat(core-api): the director sees shared requirements and flags contradictions`

### Task 6: The intended change on the task page and the plan approval card

**Files:**
- Create: `packages/console/src/ui/components/spec/IntendedChange.tsx` (+ test)
- Modify: `ui/components/drawer/TaskPanel.tsx` (after `PlanList`) (+ test), `ui/components/drawer/PermissionCard.tsx` (`RequestCard` gains `aside?: ReactNode`) (+ test)
- Modify: `domain/models/OfficeSelectors.ts` (`specChangeOf(snapshot, taskId)`) (+ test), `domain/models/Review.ts` (`scenarioTally(change)`) (+ test), i18n (`spec.change.*`)

**Interfaces:**
- Consumes: snapshot `specChanges`, `PermissionRequestView.planApproval` (Tasks 1, 3).
- Produces:
  - `IntendedChange({ change, marks?: boolean })` — each delta with an added / changed / removed badge, its capability
    and title, the statement (old → new for a change), a removal's reason, its scenarios (with mark and evidence when
    `marks`), *changed after approval* when set, and `n of m scenarios verified`.
  - Task page: a top-level task with a change shows it collapsed under the plan, with the tally in its summary.
  - `PermissionCard`: a `planApproval` request shows `IntendedChange` as its aside, or `spec.change.none` ("No spec
    change recorded") when the task has no change or an empty one.

- [ ] **Step 1: Failing tests** — the task page shows the change and tally; nothing for a sub-task or without one; a
  plan approval card shows the change, and "No spec change recorded" without one; a non-plan permission shows neither;
  *changed after approval* badge; pt-PT labels.
- [ ] **Step 2: Fail. Step 3: Implement (follow `PlanList` and the Spec tab's cards). Step 4: Pass, console coverage 100%.**
- [ ] **Step 5: Commit** — `feat(console): the intended change on the task page and with the plan`

### Task 7: The review packet's spec part

**Files:**
- Create: `packages/console/src/ui/pages/review/PacketSpec.tsx`
- Modify: `ui/pages/review/ReviewPacket.tsx` (section after the checks; `specPicks` state passed to `tasks.ship`), `ReviewPage.test.tsx`, i18n (`review.spec.*`, `failures.SpecPicksNeededFailure_one/_other`)

**Interfaces:**
- Consumes: `IntendedChange` (Task 6), `tasks.ship.specPicks`, `SpecPicksNeededFailure` (Task 4).
- Produces: `PacketSpec({ change, picks, onPick })` — `IntendedChange` with marks, the tally in the heading,
  *changed after approval*, and for each `outdated` delta an *Out of date* note with an *Apply anyway* / *Skip* toggle.
  Merge, pull request and accept stay disabled until every outdated delta has a pick (`allSpecPicked(change, picks)`);
  keep and drop never wait. No section when the task has no change.

- [ ] **Step 1: Failing tests** — packet shows the change with marks, evidence and "2 of 3 scenarios verified";
  unverified and failed scenarios leave every button enabled; an outdated delta disables merge until picked and the
  pick is sent as `specPicks`; keep and drop stay enabled; no section without a change; the failure's pt-PT text.
- [ ] **Step 2: Fail. Step 3: Implement. Step 4: Pass, console coverage 100%.**
- [ ] **Step 5: Commit** — `feat(console): the review packet shows the intended change and its scenarios`

### Task 8: Docs and the gate

**Files:** `docs/FEATURES.md` — R13e (cards carry the requirements), R13g (overlaps by requirement), R25 (the lead
line), and new rows: intended changes (`spec_intend`, Plan-mode approval, *changed after approval*, the task page),
scenarios in briefs, verification (`spec_verify`), the review packet's spec part (tally, out of date, apply/discard on
merge, accept, pull request, keep, drop, finish on its own with its notice), and the contradiction check;
`docs/ARCHITECTURE.md` if it lists per-floor records or tool families.

- [ ] **Step 1: Update the docs** in their existing style.
- [ ] **Step 2: Gate** from the root: `npm run lint && npm run typecheck && env -u AI_AGENT -u CLAUDECODE npm run test:coverage && npm run build` → all pass.
- [ ] **Step 3: Commit** — `docs: scenarios as the contract in FEATURES`
