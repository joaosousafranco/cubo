# Floor Director Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Slice 1 of the design: a hire-only, permanent floor director of a hidden built-in type that keeps a card per
open task, answers every agent question before the user, hands overlaps to its own desk task, routes the user's work,
and reaches everyone on the floor.

**Architecture:** Extends the existing `FloorLead` (seat, answers, log) and `FloorDirector` (watch, tools) services in
core-api. Cards are computed on demand from the journal and `FilesService` (no model call). Questions keep the one-off
`OfficeOracle` path, in a line per floor. The console loses the seat controls and the director type picker.

**Tech Stack:** TypeScript, NestJS 12 (core-api), React + Tailwind 4 (console), zod (contract), Vitest, Biome.

**Spec:** `docs/superpowers/specs/2026-12-19-floor-director-and-floor-spec-design.md` (slice 1 only; slices 2 and 3 get
their own plans).

## Global Constraints

- Hexagonal layout; `Result`/`Fail` from `@jsfsi-core/ts-crossplatform`; no casts, no `any`; classes over loose
  functions; `@Injectable()` everywhere in core-api, new classes added to their area's `src/app/providers/*.providers.ts`.
- Files PascalCase named after their class; folders kebab-case; no barrel files.
- AAA tests (`// Arrange`, `// Act`, `// Assert`), new tests grouped `describe('happy path' | 'error handling')`.
- 100% coverage on every metric, per package. Gate from the root: `npm run lint`, `npm run typecheck`,
  `npm run test:coverage`, `npm run build`. Run tests with `env -u AI_AGENT -u CLAUDECODE`.
- Every UI text in English (`console/src/ui/i18n/en.ts`) and pt-PT (`pt.ts`).
- Tests use the fake ACP agent; never the host's credentials.
- The user sees *Floor director*; the code keeps `FloorLead` names. No other product named anywhere.
- Work on a branch `feat/floor-director` (never on `main`); commit after each task.

## Review Focus

- A folder-access or before-session question (`question: true` with `access`, or raised before a session) must never be
  sent to the director: the user answers it, as today. → test in Task 7.
- The user answering a mid-turn question while the director is still thinking: the director's late answer is dropped
  silently, no failure, no second answer. → test in Task 7.
- Firing the director while its desk task is working: the desk task closes even though close/stop are refused by hand.
  → test in Task 3.
- A floor whose director was seated before this change (any type): it gets a desk task at start, keeps the desk, and is
  never unseated by the upgrade. → test in Task 3.
- An office with many open tasks: briefing and `floor_tasks` stay bounded (cards capped, files capped per card).
  → test in Task 4.

---

### Task 1: The hidden built-in Floor director type

**Files:**
- Modify: `packages/core-api/src/domain/models/AgentType.ts` (add `hidden?: boolean`)
- Modify: `packages/contract/src/contract/OfficeSnapshot.ts` (`AgentTypeView.hidden?: boolean`)
- Modify: `packages/core-api/src/domain/models/BuiltInAgentTypes.ts` (new entry, export id constant)
- Modify: `packages/core-api/src/domain/models/LeadAnswer.ts` (`DIRECTOR_SECTION` rewritten, see Task 5)
- Modify: `packages/core-api/src/domain/services/office-bootstrap/OfficeBootstrap.ts`
- Modify: `packages/core-api/src/domain/services/agent-types-service/AgentTypesService.ts` (`changeable`)
- Test: the `*.unit.test.ts` beside each

**Interfaces:**
- Produces: `FLOOR_DIRECTOR_TYPE_ID = 'floor-director'` exported from `BuiltInAgentTypes.ts`; `AgentType.hidden`.
- Produces: `HiddenAgentTypeFailure` (`domain/models/HiddenAgentTypeFailure.ts`, extends `Failure`, carries `agentTypeId`).

- [ ] **Step 1: Write the failing tests**
  - `BuiltInAgentTypes`: `it('ships a hidden floor director type')` → the entry with id `floor-director` has
    `hidden: true`, `builtIn: true`, `defaultRunMode: 'manual'`, a title `'Floor director'`, and instructions that say
    to route work and never build it.
  - `OfficeBootstrap.seed`: `it('re-creates the floor director type when it was removed')` and
    `it('always overwrites the floor director type with the shipped one')` (a stored copy with other instructions is
    replaced even though its fingerprint is not in `EARLIER_BUILT_IN_TYPES`).
  - `AgentTypesService`: `it('refuses to update, remove, set the model of or save a manifest over a hidden type')` →
    each returns `HiddenAgentTypeFailure`.
- [ ] **Step 2: Run them to see them fail** — `cd packages/core-api && env -u AI_AGENT -u CLAUDECODE npx vitest run src/domain/models/BuiltInAgentTypes.unit.test.ts src/domain/services/office-bootstrap src/domain/services/agent-types-service` → FAIL.
- [ ] **Step 3: Implement**
  - The shipped entry: `{ id: FLOOR_DIRECTOR_TYPE_ID, title: 'Floor director', hidden: true, defaultRunMode: 'manual',
    description: …, instructions: … }`. No entry in `BUILT_IN_DEPARTMENTS` (the director sits in the director's office).
  - `OfficeBootstrap.seed`: hidden built-ins skip the `done`/removed/replaced checks and are saved as shipped on every
    start.
  - `AgentTypesService.changeable(id)`: hidden → `Fail(new HiddenAgentTypeFailure(id))`, before the registry check.
- [ ] **Step 4: Run them to see them pass.**
- [ ] **Step 5: Commit** — `feat(core-api): a hidden built-in floor director type`

### Task 2: Hidden types are left out of every choice

**Files (core-api, each with its test):**
- `domain/services/tasks-service/TasksService.ts` (`triage`, L378-388)
- `domain/services/task-staffing/TaskStaffing.ts` (`departmentThatFits`, and `request` L225: refuse a hidden id)
- `domain/models/Teamwork.ts` (`colleaguesSection` L148-155, `requirementsType` L212)
- `domain/services/teamwork-service/TeamworkService.ts` (`findType` L462-476 and its refusal text)
- `domain/services/floor-library-service/FloorLibraryService.ts` (`copyType`), `office-workshop-library/OfficeWorkshopLibrary.ts` (L47)
- `domain/services/harness-folder-sync/HarnessFolderSync.ts` (L79), `playbook-library/PlaybookLibrary.ts` (L125),
  `apps-service/AppsService.ts` (L109), `floor-interview/FloorInterview.ts` (L140)
- `domain/services/staff-service/StaffService.ts` (`hire`, `update`)
- Console: `packages/console/src/domain/models/OfficeSelectors.ts` (`listedTypes` L83-89)

**Interfaces:**
- Consumes: `AgentType.hidden`, `HiddenAgentTypeFailure` (Task 1).
- Produces: `StaffService.hireDirector(input: Omit<HireInput, 'agentTypeId'>): Promise<Result<StaffMember, HireFailure>>`
  — the only way to hire a person of a hidden type; `hire` refuses hidden ids with `HiddenAgentTypeFailure` (added to
  `HireFailure`). Both share one private body.

- [ ] **Step 1: Write the failing tests**, one per site, each with a hidden type next to a normal one:
  triage never offers it; `departmentThatFits` and `colleaguesSection` skip it; `colleagues_delegate` to
  `floor-director` is refused as an unknown type and the refusal's type list leaves it out; `copyType`, the workshop,
  the harness folder sync, playbooks, apps and the interview treat it as not found; `StaffService.hire` with it returns
  `HiddenAgentTypeFailure`; `StaffService.update` with `agentTypeId: 'floor-director'` returns
  `HiddenAgentTypeFailure`; `hireDirector` hires a person of `floor-director`; console `listedTypes` leaves it out.
- [ ] **Step 2: Run them to see them fail** (core-api and `cd packages/console && npx vitest run src/domain/models/OfficeSelectors.unit.test.ts`).
- [ ] **Step 3: Implement** — reuse the existing `temporary` filters with `|| type.hidden`; where a type is looked up
  by id for hiring or assigning, refuse hidden.
- [ ] **Step 4: Run them to see them pass.**
- [ ] **Step 5: Commit** — `feat: hidden agent types stay out of every list and choice`

### Task 3: Hire-only, permanent director with a desk task

**Files:**
- Modify: `packages/contract/src/contract/Commands.ts` (remove `floors.setLead`; `floors.hireLead` becomes `{ floorId }`)
- Modify: `packages/contract/src/kernel/Lead.ts` (`LeadEntryKind` adds `'started' | 'conflict' | 'routed'`)
- Modify: `packages/core-api/src/communication/controllers/floors/floors.controller.ts` (+ test)
- Modify: `packages/core-api/src/domain/services/floor-lead/FloorLead.ts` (+ test)
- Modify: `packages/core-api/src/domain/models/Task.ts` (`desk?: true`), `TaskLifecycle.ts` if creation copies fields
- Modify: `packages/core-api/src/domain/services/tasks-service/TasksService.ts` (`NewTaskInput.desk`, guards on
  `stop`/`close`, `create` redirect)
- Modify: `packages/core-api/src/communication/controllers/tasks/*` (drop: `review.drop` guard)
- Modify: `packages/core-api/src/domain/services/staff-service/StaffService.ts` (`update`, `fireLounge`)
- Modify: `packages/core-api/src/domain/services/floor-director/FloorDirector.ts` (+ test)
- Modify: `packages/core-api/src/app/office-loading/OfficeLoading.ts` (+ test)
- Create: `packages/core-api/src/domain/models/DeskTaskFailure.ts`, `DirectorStaysFailure.ts`

**Interfaces:**
- Consumes: `StaffService.hireDirector` (Task 2).
- Produces:
  - `FloorLead.hire(floorId: string): Promise<Result<StaffMember, HireLeadFailure>>` (no agent type). `seat` becomes
    private (`seatHired`), used only by `hire`. `FloorLead.leave(member)` is what `StaffService.remove`'s `leaveSeat` calls.
  - `FloorDirector.desk(floorId: string): Promise<Result<Task | undefined, StorageFailure>>` — the open desk task, opened
    if the floor has a director and none is open (prompt `DESK_TITLE`, `desk: true`, target the director).
  - `FloorDirector.openDesks(): Promise<void>` — `desk()` for every floor with a director; called by `OfficeLoading`
    after the lead loads, and at the start of each `watch()` tick.
  - `FloorDirector.tell` sends to `desk()`'s task.
  - `TasksService.stop/close` and the drop command refuse a `desk` task with `DeskTaskFailure` while its person is the
    seated director; `restart` is allowed. `StaffService.remove` closes it through the internal path (no guard).
  - `TasksService.create` with `target: { kind: 'person', staffId: <seated director> }` and no `desk` sends the prompt
    to the desk task instead and returns the desk task.
  - `StaffService.update` refuses `departmentId` or `agentTypeId` changes for the seated director with
    `DirectorStaysFailure`; `fireLounge` never fires the seated director.

- [ ] **Step 1: Write the failing tests**
  - `FloorLead`: `hire` hires a `floor-director` into the director's office and seats them; a second `hire` returns
    `FloorHasLeadFailure`; `hire` records `seated`; firing the director records `left` and empties the desk.
  - `floors.controller`: `floors.setLead` answers unknown command; `floors.hireLead` with `{ floorId }` calls
    `lead.hire(floorId)`.
  - `FloorDirector`: `hire` opens a desk task with `desk: true`; `openDesks` opens one for a director seated before
    this change (a `unit-director`) and never changes their seat; `tell` sends to the desk task even when the director
    has other open tasks; a second `openDesks` does not open a second desk.
  - `TasksService`: `stop`, `close` and drop refuse the desk with `DeskTaskFailure`; `restart` works; creating a task
    for the director sends the prompt to the desk; **firing the director while the desk works closes the desk** (Review
    Focus).
  - `StaffService`: `update` of the director's department or type → `DirectorStaysFailure`; `fireLounge` with the
    director's id leaves them hired.
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement** as in Interfaces. `FloorDirector.watchFloor` keeps its `helped` entries; nothing else in
  `watch` changes.
- [ ] **Step 4: Run them to see them pass.**
- [ ] **Step 5: Console** (each with its test):
  - `PeopleDialogs.tsx` `HireDirectorDialog`: drop the type picker and `TypeSummary`; one sentence on what the director
    does; runs `floors.hireLead` with `{ floorId }`.
  - `LeadSeat.tsx`: remove *Make floor director* and *Step down*; keep the badge, *since* and the seat history.
  - `useCloseTask.ts`, `PersonDrawer.tsx`, `TaskPanel.tsx`, `PersonCard.tsx`, `PeopleDialogs.tsx`, `usePaletteItems.tsx`,
    `ReviewPacket.tsx`: no close, stop or drop for a desk task (`task.desk`; add `desk?: true` to the contract's task
    view).
  - The person's "give a task" box (`PersonCard`, `PersonDrawer`, People pane) for the director sends to the desk task
    (the server redirect does this; the box's label says *Message the floor director*).
  - i18n en/pt: remove `lead.make`, `lead.stepDown`; add the hire dialog's sentence, *Message the floor director*, and
    `lead.entry.started`, `lead.entry.conflict`, `lead.entry.routed`.
- [ ] **Step 6: Run the console tests to see them pass.**
- [ ] **Step 7: Commit** — `feat: hire-only floor director that stays, with a desk task that never closes`

### Task 4: Task cards

**Files:**
- Create: `packages/core-api/src/domain/models/TaskCard.ts` (type `TaskCard` and `@Injectable() class TaskCards` with
  the pure parts) + test
- Create: `packages/core-api/src/domain/services/task-card-board/TaskCardBoard.ts` + test
- Modify: `packages/core-api/src/app/providers/*.providers.ts`, `test/TestOffice.ts`

**Interfaces:**
- Produces:
  ```ts
  type TaskCard = {
    readonly taskId: string; readonly title: string; readonly status: TaskStatus;
    readonly parentTaskId?: string; readonly rootTaskId: string; readonly runMode: RunMode;
    readonly person?: string; readonly type: string;
    readonly goal: string;        // first line of the prompt, at most GOAL_MAX = 160 characters
    readonly direction: readonly string[]; // the in_progress plan item, then the next pending one, each at most 80
    readonly files: readonly string[];     // touched paths, at most CARD_FILES_MAX = 20
  };
  TaskCards.describe(card: TaskCard): string   // a few lines for prompts and tools
  TaskCardBoard.cardsOf(floorId: string): Promise<readonly TaskCard[]> // every open task, the desk excluded, at most CARDS_MAX = 40, newest first
  TaskCardBoard.cardOf(taskId: string): Promise<TaskCard | undefined>
  ```
- Files come from `FilesService.taskFiles(taskId)`, cached per task while `task.updatedAt` is unchanged; a failure
  gives an empty list. A sub-task's files are its parent's, so `rootTaskId` is what overlaps compare across.

- [ ] **Step 1: Write the failing tests** — goal truncation at 160; direction picks `in_progress` then next `pending`;
  files capped at 20; desk and closed tasks left out; 60 open tasks give 40 cards (Review Focus); the cache calls
  `taskFiles` once for two reads with the same `updatedAt` and again after it changes; `describe` output for one card
  (exact string fixed in the test).
- [ ] **Step 2: Fail. Step 3: Implement. Step 4: Pass.**
- [ ] **Step 5: Commit** — `feat(core-api): task cards for the floor director`

### Task 5: The director's tools and routing the user's work

**Files:**
- Modify: `packages/core-api/src/communication/tools/lead-tools/LeadTools.ts` (+ test)
- Modify: `packages/core-api/src/domain/services/floor-director/FloorDirector.ts` (+ test)
- Modify: `packages/core-api/src/domain/models/LeadAnswer.ts` (`DIRECTOR_SECTION`)
- Modify: `packages/core-api/src/domain/models/Task.ts` (`givenByDirector?: { staffId: string; name: string }`) and the
  contract task view; console task origin line (+ i18n)

**Interfaces:**
- Consumes: `TaskCardBoard.cardsOf`, `TaskCards.describe` (Task 4); `FloorDirector.desk` (Task 3).
- Produces:
  - `FloorDirector.tasks(callerTaskId): Promise<Result<FloorTasksView, NotFloorDirectorFailure>>` — cards plus, per
    card, `blocked?: BlockedReason` and the count of questions waiting on the user. Replaces `leads()`.
  - `FloorDirector.message(callerTaskId, taskId, text)` now reaches any open task on the floor except the desk (sub-tasks
    included). Records `messaged`.
  - `FloorDirector.startTask(callerTaskId, prompt): Promise<Result<Task, NotFloorDirectorFailure | CreateFailure>>` —
    `TasksService.create` with the target *New task* uses for *Let the office decide* (see `NewTaskInput.target`), the
    floor's default run mode, `givenByDirector`. Records `started`.
  - Tools: `floor_tasks` (no input), `floor_message({ taskId, message })`, `floor_task_start({ prompt })`,
    `leads_restart` unchanged. `leads_list` and `leads_message` are removed.
  - `DIRECTOR_SECTION`: keep the floor's tasks built properly and out of each other's way; the desk task is where the
    user and the office talk to you; route the user's work — input for an existing task with `floor_message` (say it
    comes from the user), new work with `floor_task_start`, ask the user when unsure; settle overlaps with the people
    involved, ask the user naming both tasks when unsure; never build the work yourself; propose rules as before.

- [ ] **Step 1: Write the failing tests** — `floor_tasks` lists cards with blocked reasons; `floor_message` reaches a
  sub-task and refuses the desk; `floor_task_start` creates a top-level task through triage with `givenByDirector` and
  answers its id and title; every tool refuses a caller that is not the director; `DIRECTOR_SECTION` names the three
  new tools and not the removed ones; the console shows "Given by Marta, the floor director, for you" on such a task.
- [ ] **Step 2: Fail. Step 3: Implement. Step 4: Pass.**
- [ ] **Step 5: Commit** — `feat: the floor director lists every task, messages anyone and starts work for the user`

### Task 6: Director answers in a line per floor, briefed with the cards

**Files:**
- Modify: `packages/core-api/src/domain/services/office-oracle/OfficeOracle.ts` (+ test)
- Modify: `packages/core-api/src/domain/services/floor-lead/FloorLead.ts` (`answer`) (+ test)
- Modify: `packages/core-api/src/domain/models/LeadAnswerText.ts` (`LeadQuestion`, `leadAnswerInstruction`) (+ test)

**Interfaces:**
- Consumes: `TaskCardBoard` (Task 4).
- Produces:
  - `OfficeOracle.askInFloorLine(question: OracleQuestion & { floorId: string }): Promise<Result<string, OracleFailure>>`
    — chained on a `Map<floorId, Promise>`, independent of the office line, with
    `signal: AbortSignal.timeout(DIRECTOR_ANSWER_MS)`, `DIRECTOR_ANSWER_MS = 120_000` (a `protected` member tests
    override). `shutdown()` awaits these lines too.
  - `LeadQuestion` gains `asking: string` (the asking task's card, and its parent's, described) and `floor: string`
    (the other cards, described). `leadAnswerInstruction` adds them under "What the floor is doing" and tells the
    director to pass anything about the user's own preferences or facts it does not know.
  - `FloorLead.answer` uses `askInFloorLine`.

- [ ] **Step 1: Write the failing tests** — two director questions on floor A run one after the other while a question
  on floor B and an `askInLine` question run at the same time (fake runtime with controllable answers); a director
  answer slower than the limit gives up and the decision is `user`; the instruction contains the asking card and the
  other cards.
- [ ] **Step 2: Fail. Step 3: Implement. Step 4: Pass.**
- [ ] **Step 5: Commit** — `feat(core-api): director answers in a line per floor, knowing what the floor does`

### Task 7: Mid-turn questions go to the director first

**Files:**
- Modify: `packages/core-api/src/domain/services/permission-desk/PermissionDesk.ts` (+ test)
- Modify: `packages/core-api/src/domain/services/floor-lead/FloorLead.ts` (`answerMidTurn`) (+ test)
- Modify: `packages/core-api/src/domain/models/TaskLifecycle.ts` if the waiting request's options are re-saved

**Interfaces:**
- Consumes: `FloorLead.answer`'s decision shape, `askInFloorLine` (Task 6).
- Produces:
  - `FloorLead.answerMidTurn(task: Task, request: PermissionRequest): Promise<{ kind: 'answered'; optionId: string } | { kind: 'user'; recommendedOptionId?: string }>`
    — the question is the request's title and detail; its options are the request's options without the reject ones;
    the director's answer must name one of them (matched by name, case-insensitive) to count as answered. Shares the
    answers-in-a-row count with `answer`; records `answered`/`passed` the same way.
  - `PermissionDesk.ask`: a `question` request without `access` and raised inside a session, on a floor with a director,
    waits as today **and** asks `answerMidTurn` in the background. `answered` → `this.answer(taskId, optionId)` only if
    the same request (same `requestedAt`) still waits; a `NoPendingPermissionFailure` is ignored. `user` with a
    `recommendedOptionId` → the waiting request is re-saved with that option `recommended: true`.

- [ ] **Step 1: Write the failing tests** — the director answers an option question and the agent gets that option;
  the director passes and the option it suggested is marked recommended; a folder-access question and a
  before-session question never reach the director (Review Focus); the user answers first and the director's late
  answer changes nothing (Review Focus); a sub-task's mid-turn question goes to the director; the fourth answer in a
  row (turn-end and mid-turn mixed) goes to the user; no director → unchanged.
- [ ] **Step 2: Fail. Step 3: Implement. Step 4: Pass.**
- [ ] **Step 5: Commit** — `feat(core-api): questions asked mid-turn go to the floor director first`

### Task 8: Overlaps handed to the desk task

**Files:**
- Create: `packages/core-api/src/domain/models/TaskOverlaps.ts` (+ test)
- Modify: `packages/core-api/src/domain/services/floor-director/FloorDirector.ts` (`watchFloor`) (+ test)
- Modify: `packages/core-api/src/domain/services/floor-lead/FloorLead.ts` (`record` eviction, `forget(entryId)`) (+ test)

**Interfaces:**
- Consumes: `TaskCardBoard.cardsOf` (Task 4), `FloorDirector.tell` / `desk` (Task 3).
- Produces:
  - `type Overlap = { readonly key: string; readonly a: TaskCard; readonly b: TaskCard; readonly files: readonly string[] }`;
    `TaskOverlaps.between(cards: readonly TaskCard[]): readonly Overlap[]` — pairs from different `rootTaskId`s that
    share files; the pair is reported once per pair of roots (the lowest task ids), `key = rootA|rootB` sorted.
  - `watchFloor` (every `WATCH_TICK_MS`): each overlap with no `conflict` entry of its key → `tell` the desk a message
    naming both tasks, their people, goals, directions and shared files, and record `conflict` with `text: key`. A
    `conflict` entry whose key no longer overlaps is forgotten, so a later overlap is told again.
  - `FloorLead.record` never evicts `conflict` entries past `MAX_LEAD_ENTRIES`; `forget(entryId)` removes one.

- [ ] **Step 1: Write the failing tests** — a task and its own sub-task never overlap; two trees sharing `src/a.ts` give
  one overlap; the desk is told once across two ticks and across a restart (reloaded entries); the overlap ends, the
  entry is forgotten, and a new overlap of the same pair is told again; 300 later entries do not evict a `conflict`.
- [ ] **Step 2: Fail. Step 3: Implement. Step 4: Pass.**
- [ ] **Step 5: Commit** — `feat(core-api): the floor director hears about tasks that overlap`

### Task 9: Docs and the gate

**Files:**
- Modify: `docs/FEATURES.md` (R13, R13a, R13b, R13c, R13d updated; new rows R13e task cards, R13f every question
  through the director, R13g overlaps, R13h giving work through the director)

- [ ] **Step 1: Update the rows** in the file's style (what the user sees | status | ACP mapping and code names).
- [ ] **Step 2: Run the gate** from the root: `npm run lint && npm run typecheck && env -u AI_AGENT -u CLAUDECODE npm run test:coverage && npm run build` → all pass, 100% coverage per package.
- [ ] **Step 3: Commit** — `docs: the floor director in FEATURES`
