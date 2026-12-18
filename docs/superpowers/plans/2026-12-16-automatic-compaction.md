# Automatic Compaction Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cubo compacts every multi-turn agent session (tasks, floor chats, workshops) on its own, between turns and
mid-turn, using the harness's own compact command, and shows each session's context fill on the floor, in the hover
card and in the task, chat and workshop panels.

**Architecture:** A domain decorator, `CompactingRuntime`, wraps the `AgentRuntime` port in the composition root. It
wraps each session and its listener: it watches `usage`, `tool` and `commands` activities, compacts before a prompt
when over the between-turns limit, and mid-turn cancels at a safe point, compacts and sends a continue message, all
inside one `prompt()` call. It reports what it does as new activities (`compacting`, `compaction`), which
`TaskJournal`, `FloorChats` and `Workshops` store and the snapshot carries to the web. The limits are office settings;
the command is detected from what the harness advertises over ACP, with a per-harness override.

**Tech Stack:** TypeScript, Fastify, React, Tailwind 4, Radix/shadcn, Vitest, `@agentclientprotocol/sdk` 2.14.0,
`@jsfsi-core/ts-crossplatform` (`Result`/`Fail`/`Ok`), zod.

**Spec:** `docs/superpowers/specs/2026-12-16-automatic-compaction-design.md`

## Global Constraints

- Hexagonal architecture, DDD; TDD with AAA tests (`// Arrange`, `// Act`, `// Assert`); tests sit beside the code as
  `*.test.ts(x)`.
- `Result`/`Fail` instead of throwing; no casts, no `any`.
- 100% coverage on every metric. Gate: `npx biome check src`, `npm run typecheck`, `npx vitest run --coverage`,
  `npm run build`.
- Never name a vendor or product in code, UI text or docs. The compact command is whatever the harness advertises.
- Every UI text in English (`src/web/ui/i18n/en.ts`) and Portuguese pt-PT (`src/web/ui/i18n/pt.ts`); light, dark and
  system themes (use the theme's CSS variables: `--warning`, `--destructive`, `--primary`, `--muted-foreground`).
- Tests use the fake ACP agent (`src/server/test/fixtures/fake-acp-agent.mts`) or `FakeAgentRuntime`; never the host's
  own agent credentials.
- Defaults: between turns **150,000** tokens, mid-turn **200,000** tokens, both on. Effective limit = the smaller of
  the setting and 80% of the window `size`. Command aliases: `compact`, `compress`. Backoff: no retry for a reason until
  `used` grows by 20% of that limit. Continue message, exactly:
  `Your context was compacted to save space. Continue the task where you left off.`

## Review Focus

1. **The user stops or interrupts during a compaction** → the turn ends `cancelled`, no continue message is sent, and
   `compacting` goes back to off. Test in Task 5.
2. **A harness that never reports usage, or reports `size: 0`** → one that never reports usage never compacts; one that
   reports `size: 0` compacts at the user's limit alone (no 80% cap); neither shows a percentage, and there are no errors.
   Tests in Tasks 1 and 4.
3. **Cubo's own cancel races with the turn ending naturally (`end_turn`)** → no compaction and no continue message.
   The next prompt's between-turns check takes over. Test in Task 5.
4. **Invalid limits** (mid-turn below between-turns while both are on, a non-integer, below 10,000) → refused with a
  message. Turning one limit off leaves the other working. Tests in Task 2.
5. **The session closes during a compaction** (recycle, chat released, workshop closed) → no write to a closed
   task/chat, and `compacting` is not left on. Tests in Tasks 6 and 7.

---

### Task 1: Shared compaction kernel, activities and transcript entry

**Files:**
- Create: `src/shared/kernel/Compaction.ts`, `src/shared/kernel/Compaction.test.ts`
- Modify: `src/shared/kernel/AgentActivity.ts` (add three activity variants)
- Modify: `src/shared/kernel/Transcript.ts` (add `compaction` entry kind), `src/shared/kernel/Transcript.test.ts`
- Modify: `src/server/domain/services/transcripts/TranscriptBook.ts` (+ test): `record` handles `compaction`

**Interfaces:**
- Produces (all exported from `#shared/kernel/Compaction`):
  ```ts
  export type SessionCommand = { readonly name: string; readonly description?: string };
  export type HarnessCompaction =
    | { readonly mode: 'auto' } | { readonly mode: 'command'; readonly command: string } | { readonly mode: 'off' };
  export type CompactionLimit = { readonly enabled: boolean; readonly tokens: number };
  export type CompactionSettings = { readonly betweenTurns: CompactionLimit; readonly midTurn: CompactionLimit };
  export const DEFAULT_COMPACTION: CompactionSettings; // 150_000 / 200_000, both enabled
  export const MIN_COMPACTION_TOKENS = 10_000;
  export const MAX_COMPACTIONS_KEPT = 20;
  export type CompactionReason = 'between-turns' | 'mid-turn';
  export type CompactionRecord = {
    readonly at: string; readonly reason: CompactionReason; readonly before: number;
    readonly after?: number; readonly failed?: true;
  };
  export function effectiveLimit(limit: CompactionLimit, size: number): number | undefined; // undefined when disabled
  export function detectCompactCommand(advertised: readonly SessionCommand[]): string | undefined;
  export function compactCommandFor(setting: HarnessCompaction | undefined, advertised: readonly SessionCommand[]): string | undefined;
  export function contextFill(usage: Usage | undefined): number | undefined; // 0–100, rounded; undefined when no usage or size <= 0
  export type FillTone = 'normal' | 'warning' | 'danger';
  export function fillTone(usage: Usage, settings: CompactionSettings): FillTone;
  export function keepCompaction(history: readonly CompactionRecord[] | undefined, record: CompactionRecord): readonly CompactionRecord[]; // newest last, at most MAX_COMPACTIONS_KEPT
  ```
- Produces in `AgentActivity` union:
  `{ type: 'commands'; commands: readonly SessionCommand[] }`, `{ type: 'compacting'; active: boolean }`,
  `{ type: 'compaction'; record: CompactionRecord }`.
- Produces in `TranscriptEntry` union:
  `{ kind: 'compaction'; id: string; at: string; reason: CompactionReason; before: number; after?: number; failed?: true }`.

- [ ] **Step 1: Write failing tests in `Compaction.test.ts`**

```ts
it('caps a limit at 80% of the window', () => expect(effectiveLimit({ enabled: true, tokens: 200_000 }, 200_000)).toBe(160_000));
it('keeps the setting when the window is larger', () => expect(effectiveLimit({ enabled: true, tokens: 200_000 }, 1_000_000)).toBe(200_000));
it('keeps the setting when the window is unknown', () => expect(effectiveLimit({ enabled: true, tokens: 150_000 }, 0)).toBe(150_000));
it('has no limit when it is off', () => expect(effectiveLimit({ enabled: false, tokens: 150_000 }, 1_000_000)).toBeUndefined());
it('detects compact or compress, case and slash ignored', () => {
  expect(detectCompactCommand([{ name: 'review' }, { name: '/Compact' }])).toBe('Compact');
  expect(detectCompactCommand([{ name: 'compress' }])).toBe('compress');
  expect(detectCompactCommand([{ name: 'review' }])).toBeUndefined();
});
it('uses the named command, none when off, the detected one in auto or unset', () => {
  const advertised = [{ name: 'compact' }];
  expect(compactCommandFor({ mode: 'command', command: '/squash' }, [])).toBe('squash');
  expect(compactCommandFor({ mode: 'off' }, advertised)).toBeUndefined();
  expect(compactCommandFor({ mode: 'auto' }, advertised)).toBe('compact');
  expect(compactCommandFor(undefined, advertised)).toBe('compact');
});
it('rounds the fill and has none without a window', () => {
  expect(contextFill({ used: 352_000, size: 1_000_000 })).toBe(35);
  expect(contextFill({ used: 10, size: 0 })).toBeUndefined();
  expect(contextFill(undefined)).toBeUndefined();
});
it('tones the fill by the limits', () => {
  expect(fillTone({ used: 100_000, size: 1_000_000 }, DEFAULT_COMPACTION)).toBe('normal');
  expect(fillTone({ used: 150_000, size: 1_000_000 }, DEFAULT_COMPACTION)).toBe('warning');
  expect(fillTone({ used: 200_000, size: 1_000_000 }, DEFAULT_COMPACTION)).toBe('danger');
});
it('keeps the newest 20 compactions', () => { /* 21 records in → length 20, first dropped */ });
```

Plus in `Transcript.test.ts`/`TranscriptBook.test.ts`: `record(id, { type: 'compaction', record })` appends
`{ kind: 'compaction', reason, before, after }` with a new id and `at` = clock now.

- [ ] **Step 2: Run them to see them fail.** `npx vitest run src/shared/kernel src/server/domain/services/transcripts`.
  Expected: FAIL, the module and exports are missing.
- [ ] **Step 3: Implement the kernel, the activity variants, the entry kind, and `TranscriptBook.record` for
  `compaction`.** Widen `SpokenActivity` in `TranscriptBook` to include the compaction activity. `fillTone` uses
  `effectiveLimit` for each limit with `usage.size`; `danger` wins over `warning`.
- [ ] **Step 4: Run the tests and see them pass.** Run `npm run typecheck` too, and fix the exhaustive switches the new
  variants break. `activitiesFromUpdate` has a default, `TaskJournal.record` too.
- [ ] **Step 5: Commit.** `git commit -m "Add the shared compaction kernel, activities and transcript entry"`

### Task 2: Compaction limits in the office settings

**Files:**
- Modify: `src/server/domain/models/office/OfficeSettings.ts` (+ test), `src/server/adapters/persistence/JsonSettingsStore.ts` (+ test)
- Modify: `src/shared/contract/Commands.ts` (`settings.update`), `src/shared/contract/OfficeSnapshot.ts` (`SettingsView`)
- Modify: `src/web/ui/dialogs/TaskDialogs.tsx` (`SettingsDialog`) (+ test), `src/web/ui/i18n/en.ts`, `pt.ts`

**Interfaces:**
- Consumes: `CompactionSettings`, `DEFAULT_COMPACTION`, `MIN_COMPACTION_TOKENS` (Task 1).
- Produces: `OfficeSettings.compaction: CompactionSettings` (in `DEFAULT_SETTINGS`), `SettingsView.compaction`,
  `settings.update` accepts `compaction?: CompactionSettings`.

- [ ] **Step 1: Write failing tests**
  - `updateSettings` refuses `midTurn.tokens < betweenTurns.tokens` when both are enabled, with the message
    `The mid-turn limit is at least the between-turns limit.`
  - Refuses a non-integer or a value below `MIN_COMPACTION_TOKENS`, with
    `A compaction limit is a whole number of at least 10,000 tokens.`
  - Accepts a mid-turn limit below the between-turns one when either limit is off.
  - The settings store loads a file without `compaction` as the defaults, and round-trips a saved `compaction`.
  - `SettingsDialog`: shows both limits, in thousands (`150` / `200`), each with an on/off switch, and saving sends
    `{ compaction: { betweenTurns: { enabled: true, tokens: 120_000 }, midTurn: { … } } }` after the user types `120`.
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement.** The settings store's zod schema gets
  `compaction: z.object({ betweenTurns: limit, midTurn: limit })` where
  `limit = z.object({ enabled: z.boolean(), tokens: z.number().int() })`. In the dialog, the field takes thousands of
  tokens (`Field` + number `Input`, with a `Switch` beside it). The i18n keys go under `settings.compaction.*`. English
  copy: title "Automatic compaction"; "Between turns, at (thousand tokens)"; "Mid-turn, at (thousand tokens)"; hint
  "Cubo asks the agent to compact its context when it reaches this size. Mid-turn, it waits until no tool is running."
  Write the pt-PT equivalents.
- [ ] **Step 4: Run the tests and see them pass.**
- [ ] **Step 5: Commit.** `git commit -m "Let the user choose at what context size Cubo compacts"`

### Task 3: Commands from the harness, and the harness's compaction setting

**Files:**
- Modify: `src/server/adapters/acp/ACPTranslation.ts` (+ test): `available_commands_update` → `commands` activity; `probeFrom` takes commands
- Modify: `src/server/adapters/acp/ACPConnection.ts`: buffer updates for sessions not attached yet
- Modify: `src/server/adapters/acp/ACPAgentRuntime.ts` (+ test): `probe` collects commands
- Modify: `src/server/domain/models/harness/Harness.ts` (+ test), `src/server/domain/services/harnesses/HarnessesService.ts` (+ test), the harness store's schema
- Modify: `src/shared/contract/Commands.ts`, `src/shared/contract/OfficeSnapshot.ts`, `src/server/application/commands/CommandRouter.ts` (+ test)
- Modify: `src/web/ui/dialogs/CatalogDialogs.tsx` (both harness dialogs) (+ test), i18n
- Modify: `src/server/test/fixtures/fake-acp-agent.mts`

**Interfaces:**
- Consumes: `SessionCommand`, `HarnessCompaction`, `detectCompactCommand` (Task 1).
- Produces: `HarnessProbe.commands?: readonly SessionCommand[]` and `HarnessProbeView.commands?`;
  `Harness.compaction?: HarnessCompaction` and `HarnessView.compaction?`; the command
  `'harnesses.setCompaction': z.object({ harnessId: id, compaction: <HarnessCompaction schema> })`, routed to
  `HarnessesService.setCompaction(harnessId: string, compaction: HarnessCompaction): Promise<Result<void, HarnessNotFoundFailure | StorageFailure>>`.
  For `command` mode, the name is trimmed, has its leading `/` removed, and must be non-empty and at most 100
  characters.
- Fake agent: with `FAKE_ACP_COMMANDS=1` it sends `available_commands_update` with
  `[{ name: 'compact', description: 'Compact the conversation' }, { name: 'review', description: 'Review' }]` in a
  `setTimeout(…, 0)` after answering `session/new` (as real agents do). It answers a prompt that is exactly
  `/compact` with `usage_update { used: 50, size: 1000 }` and `end_turn`, and sends no message.

- [ ] **Step 1: Write failing tests**
  - `activitiesFromUpdate({ sessionUpdate: 'available_commands_update', availableCommands: [{ name: 'compact', description: 'C' }] })`
    → `[{ type: 'commands', commands: [{ name: 'compact', description: 'C' }] }]`.
  - Runtime, with the fake agent and `FAKE_ACP_COMMANDS=1`: a session's listener receives the `commands` activity even
    though the update was sent before `attach`. This proves the buffer.
  - Runtime `probe` with `FAKE_ACP_COMMANDS=1` → `commands` contains `compact`. Without it, `commands` is empty or
    left out, and the probe takes no longer than 500 ms extra.
  - `HarnessesService.setCompaction` stores `{ mode: 'command', command: 'squash' }` from the input `' /squash '`, and
    refuses an empty name.
  - Harness dialog: shows "Detected: /compact" from `probe.commands`, or "No compact command advertised". A select
    offers Automatic / This command / Off, and saving sends `harnesses.setCompaction` only when it changed.
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement.**
  - `ACPConnection`: the `session.update` handler keeps updates for a session id with no handler. Keep at most 50
    per id, and drop them after 5 s. `attach` replays them in order, then routes live. Closing a session drops its
    buffer.
  - `probe`: after `newSession`, wait for the first `commands` activity, or 500 ms, before closing the session.
  - `HarnessDialog`: one `HarnessCompactionField` component shared by the built-in and custom dialogs.
- [ ] **Step 4: Run the tests and see them pass.**
- [ ] **Step 5: Commit.** `git commit -m "Learn each harness's compact command and let the user override it"`

### Task 4: `CompactingRuntime`, between turns

**Files:**
- Create: `src/server/domain/services/compaction/CompactingRuntime.ts`, `CompactingSession.ts`, and their tests
- Modify: `src/server/test/FakeAgentRuntime.ts`, if a test needs a helper (for example `lastSession`)

**Interfaces:**
- Consumes: `AgentRuntime`, `AgentSession`, `AgentSessionListener`, `SessionRequest`, `TurnEnd`, `PromptContent`
  (`src/server/domain/ports/AgentRuntime.ts`); `SettingsProvider` (`src/server/domain/services/tasks/TaskRunner.ts:74`; move it to `src/server/domain/ports/` if the import from a service reads wrong); `Clock` (`src/server/domain/ports/System.ts`); the kernel from Task 1;
  `Harness.compaction` and `HarnessProbe.commands` (Task 3).
- Produces:
  ```ts
  export class CompactingRuntime implements AgentRuntime {
    constructor(inner: AgentRuntime, settings: SettingsProvider, clock: Clock);
    // openSession wraps the listener and the session; every other method passes through
  }
  export const CONTINUE_MESSAGE = 'Your context was compacted to save space. Continue the task where you left off.';
  export function addTokens(a: TurnTokens | undefined, b: TurnTokens | undefined): TurnTokens | undefined;
  ```
  `CompactingSession implements AgentSession`, and delegates `id`, `controls`, `resumed`, `acceptsImages`, `setMode`,
  `setModel`, `setEffort` and `close`.

- [ ] **Step 1: Write failing tests** (with `FakeAgentRuntime`, settings at `{ betweenTurns: { enabled: true, tokens: 150_000 }, midTurn: { enabled: false, tokens: 200_000 } }`, harness probe commands `[{ name: 'compact' }]`)
  - `compacts before the prompt when over the limit`: emit `usage { used: 150_000, size: 1_000_000 }`, then
    `prompt([text 'next'])` sends `/compact` first, and `'next'` only after that turn ends. The listener receives, in
    order, `compacting { active: true }`, `compaction { record: { reason: 'between-turns', before: 150_000, after: 40_000 } }`
    (the fake emits `usage 40_000` during the compact turn), and `compacting { active: false }`.
  - `does not compact under the limit, with no usage, or with size 0 and used under the setting`.
  - `does not compact when the harness has no command, or its setting is off`.
  - `drops message activities while it compacts`: an agent message emitted during the `/compact` turn does not reach
    the outer listener; the `usage` activity does.
  - `sends the compact command alone`: `contents` for the compact turn is exactly `[{ type: 'text', text: '/compact' }]`.
  - `records an unknown after when no usage arrives during the compact turn`: the record has no `after` and no `failed`.
  - `marks a compaction failed and backs off`: the compact turn fails (`failTurn`), so the record has `failed: true`.
    The next prompt at the same `used` does not compact. Once `used` grows by 30,000 (20% of 150,000), it compacts
    again.
  - `marks failed when after stays at or over the limit`.
  - `sums the tokens of the compact turn and the prompt in the TurnEnd`.
  - `passes probe, authenticate, signInStatus, signOut, listSessions and shutdown through`.
- [ ] **Step 2: Run them to see them fail.** `npx vitest run src/server/domain/services/compaction`.
- [ ] **Step 3: Implement.** The session's state: last `usage`; `advertised` commands (starting from
  `request.harness.probe?.commands ?? []`, replaced by each `commands` activity); `ownPrompt` (true during a compact
  or continue prompt); `seenDuringCompaction: Usage | undefined`; `backoff: Partial<Record<CompactionReason, number>>`
  (the `used` at failure). The command is read when it is needed, `compactCommandFor(request.harness.compaction, advertised)`,
  and the limits too, `settings.current().compaction`, so settings changes apply without a restart.
- [ ] **Step 4: Run the tests and see them pass.**
- [ ] **Step 5: Commit.** `git commit -m "Compact a session before a prompt when its context is over the limit"`

### Task 5: `CompactingRuntime`, mid-turn

**Files:**
- Modify: `src/server/domain/services/compaction/CompactingSession.ts` (+ test)

**Interfaces:**
- Consumes: everything from Task 4.
- Produces: no new names. `prompt()` may now run `inner.prompt` several times and returns the last `TurnEnd`, with
  the tokens summed.

- [ ] **Step 1: Write failing tests** (mid-turn on at 200,000, between turns off)
  - `cancels at the first safe point after the limit, compacts and continues`. During a turn: `tool { toolCallId: 't1', status: 'in_progress' }`,
    then `usage 210_000`. No cancel yet. Then `tool { t1, completed }`, then one inner `cancel()`. The fake finishes
    `cancelled`, then `/compact` is prompted, then `CONTINUE_MESSAGE`. The outer `prompt()` resolves only when the
    continue turn ends, with that turn's `stopReason`. The record has `reason: 'mid-turn'`.
  - `waits while a permission question is open`: `requestPermission` is pending, so there is no cancel. Once it is
    answered, it cancels.
  - `drops the continue turn's user and agent echo of the continue message`: role `user` messages during an own prompt
    do not reach the outer listener. Agent messages of the continue turn **do** reach it, because that turn is the
    agent's real work.
  - Review Focus 1, `user cancel during the compaction ends the prompt cancelled`. The outer `cancel()` is called while
    `/compact` runs, so the inner is cancelled, `prompt()` resolves `cancelled`, `CONTINUE_MESSAGE` is never sent, and
    the last activity is `compacting { active: false }`.
  - Review Focus 1b, `user cancel during the turn is not taken for its own`. The outer `cancel()` comes before any
    limit is reached, so it resolves `cancelled` with no compaction.
  - Review Focus 3, `own cancel racing a natural end`. The limit is reached at a safe point, but the fake finishes
    `end_turn` instead of `cancelled`, so `prompt()` resolves `end_turn`, sends no `/compact` and no continue message.
  - `continues even when the mid-turn compaction failed` (the agent was stopped, so it must resume), and backs off.
  - `compacts mid-turn once per crossing`: after a successful compaction, it fires again only when `used` passes the
    limit again.
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement.** Add state: `turnRunning`, `openTools: Set<string>` (add on `pending`/`in_progress`,
  remove on `completed`/`failed`), `openQuestions: number` (around the wrapped `onPermission`), `due`, `ownCancel`,
  `userCancel` (reset at the start of each outer `prompt()`). `trySafePoint()` runs after every `usage`, `tool` and
  permission answer: if `due && turnRunning && !ownPrompt && openTools.size === 0 && openQuestions === 0 && !ownCancel`,
  it sets `ownCancel` and calls `inner.cancel()`.
- [ ] **Step 4: Run the tests and see them pass.**
- [ ] **Step 5: Commit.** `git commit -m "Compact a session mid-turn at a safe point and let it continue"`

### Task 6: Wire it in, and keep it on tasks

**Files:**
- Modify: `src/server/application/composition/Office.ts` (wrap the runtime before every consumer)
- Modify: `src/server/domain/models/task/Task.ts` (+ test), `src/server/domain/services/tasks/TaskJournal.ts` (+ test), `src/server/domain/services/tasks/TaskRunner.ts` (+ test)
- Modify: `src/shared/contract/OfficeSnapshot.ts` (`TaskView`)

**Interfaces:**
- Consumes: `CompactingRuntime` (Task 4), the activities and `keepCompaction` (Task 1).
- Produces: `Task.compacting?: true`, `Task.compactions?: readonly CompactionRecord[]` (also on `TaskView`), and
  `applyTaskActivity` handling `compacting` (sets it, or drops the field) and `compaction` (`keepCompaction`).

- [ ] **Step 1: Write failing tests**
  - `TaskJournal.record` with `compaction` writes a transcript entry and appends to `task.compactions`. With
    `compacting { active: true }` it sets `task.compacting`. With `active: false`, the field is removed.
  - `TaskRunner`: a session that opens without resuming, on a task with `usage`, clears `task.usage`. The
    `compactions` stay.
  - Review Focus 5: a task closed or recycled while `compacting` is on → `close`/`dismiss` drops `compacting`, and a
    late `compaction` activity for a closed task writes nothing (`TaskJournal.record` ignores a task whose status is
    `closed`).
  - Composition: `createOffice` builds the services on a `CompactingRuntime` (assert through the existing composition
    test seam). Shutdown still reaches the inner runtime.
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement.** In `Office.ts`, `runtime = new CompactingRuntime(rawRuntime, settings, clock)` right
  after the line that builds the ACP runtime (line ~160), so `OfficeOracle`, `TaskRunner`, `FloorChats`, `Workshops`
  and `HarnessesService` all get the wrapped runtime.
- [ ] **Step 4: Run the tests and see them pass.**
- [ ] **Step 5: Commit.** `git commit -m "Run every session through automatic compaction and keep its record on tasks"`

### Task 7: Context and compaction on floor chats and workshops

**Files:**
- Modify: `src/server/domain/services/chats/FloorChats.ts` (+ test), `src/server/domain/services/workshops/Workshops.ts` (+ test)
- Modify: `src/shared/contract/OfficeSnapshot.ts` (`FloorChatView`, `WorkshopView`), `src/server/application/OfficeQueries.ts` (+ test)

**Interfaces:**
- Produces: `FloorChatState` / `FloorChatView` and `WorkshopState` / `WorkshopView` gain `usage?: Usage`,
  `compacting?: true` and `compactions?: readonly CompactionRecord[]`. They are kept in memory per chat or workshop,
  like `working`. A chat's `usage` is cleared when its session opens without resuming.

- [ ] **Step 1: Write failing tests**
  - A chat's listener: `usage` → `list()[0].usage`; `compaction` → transcript entry plus `compactions`;
    `compacting` → flag. Each change publishes `office.changed`.
  - The same for a workshop, through `list()`.
  - Review Focus 5: releasing a chat or closing a workshop while `compacting` is on leaves no flag, and a late activity
    for a deleted chat or workshop is ignored.
  - `OfficeQueries` passes `usage`, `compacting` and `compactions` through for chats and workshops.
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement.** In `FloorChats.open` and `Workshops`, extend the listener's activity filter so
  `compaction` goes to the book and `usage`, `compacting` and `compaction` update the state maps.
- [ ] **Step 4: Run the tests and see them pass.**
- [ ] **Step 5: Commit.** `git commit -m "Show context and compactions for floor chats and workshops"`

### Task 8: Floor: percentage on the name card, hover detail, "Compacting…" bubble

**Files:**
- Create: `src/web/domain/models/PersonContext.ts` (+ test)
- Modify: `src/web/domain/models/PersonBubble.ts` (+ test), `src/web/ui/pages/floor/OfficeScene.tsx` (`NameLabel`, `cardContent`, `cardWidth`) (+ test), `src/web/ui/people/PersonHover.tsx` (+ test), the floor bubble's text map, i18n

**Interfaces:**
- Consumes: `contextFill`, `fillTone`, `CompactionRecord` (Task 1); the `TaskView`, `FloorChatView` and `SettingsView`
  fields from Tasks 2, 6 and 7.
- Produces:
  ```ts
  export type PersonContext = {
    readonly usage: Usage; readonly fill: number; readonly tone: FillTone;
    readonly compactions: readonly CompactionRecord[]; readonly cache?: PromptCache; readonly compacting: boolean;
  };
  export function personContext(snapshot: OfficeSnapshot, person: StaffMemberView): PersonContext | undefined;
  ```
  It reads the task `nameCard` follows (`currentTaskOf ?? helpingOn`), or else that person's floor chat with the
  latest `updatedAt`. It returns `undefined` when that session has no `contextFill`.
  `PersonBubble` gains `{ tone: 'work'; says: 'compacting' }`.

- [ ] **Step 1: Write failing tests**
  - `personContext`: uses the task's usage; falls back to the person's latest chat; is `undefined` with no usage or
    `size: 0` (Review Focus 2).
  - `personBubble`: a working task with `compacting: true` → `{ tone: 'work', says: 'compacting' }`, ahead of the
    operation or step. A person whose latest chat is compacting, with no open task, gets the same.
  - Scene: Alan's name card reads `Alan Turing · 35%`. The percentage sits in its own `tspan` with
    `data-fill-tone="warning"` at 150k and `"danger"` at 200k. There's no ` · %` without usage.
  - Hover: shows `352k / 1M`, "Compacted 3 times · last 12 min ago · freed 310k" (freed = the sum of
    `before - after` over records with `after`), and the cache share. It shows none of these without context.
  - Bubble text: English "Compacting…", Portuguese "A compactar…".
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement.** `cardWidth` counts the extra ` · 35%`. The tones map to `var(--muted-foreground)`,
  `var(--warning)` and `var(--destructive)`. Format the token counts with the existing `formatTokens`.
- [ ] **Step 4: Run the tests and see them pass.**
- [ ] **Step 5: Commit.** `git commit -m "Show each person's context fill on the floor and a Compacting bubble"`

### Task 9: Panels: context meter with limits and history, transcript entry, chat and workshop meters

**Files:**
- Modify: `src/web/ui/drawer/TaskRoomParts.tsx` (`ContextMeter` → takes `{ usage, compactions, cache, tokens?, agentTypeId? }`) (+ test), `src/web/ui/drawer/TaskPanel.tsx`
- Modify: `src/web/ui/drawer/TranscriptEntryView.tsx` (+ test): render the `compaction` entry
- Modify: `src/web/ui/dock/ChatDock.tsx` (+ test), `src/web/ui/workshops/WorkshopDialog.tsx` (+ test): show the meter, and "Compacting…" while compacting
- Modify: i18n

**Interfaces:**
- Consumes: Tasks 1, 2, 6 and 7.
- Produces: `ContextMeter({ usage, compactions, cache, tokens, agentTypeId }: ContextMeterProps)`. The task room passes
  task fields, and chats and workshops pass theirs (no tokens and no "usually" range).

- [ ] **Step 1: Write failing tests**
  - The meter shows ticks at `effectiveLimit` of each enabled limit, as a share of `size`, with
    `data-limit="between-turns"` / `"mid-turn"`. A limit that's off has no tick.
  - Clicking the meter opens a popover that lists each compaction (time, "Between turns" / "Mid-turn",
    `352k → 41k`, or "Failed"), newest first, plus the cache share.
  - Transcript entry: by Cubo, with the office's own mark, never the user's. English
    `Cubo compacted the context: 352k → 41k`. Mid-turn, it adds `, then asked the agent to continue`. With no after:
    `Cubo compacted the context`. Failed: `Cubo tried to compact the context, but it did not get smaller`.
  - The chat dock and workshop dialog show the meter when there's usage, and "Compacting…" when `compacting`.
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Implement.** Use `src/web/ui/components/primitives/popover.tsx` (and `switch.tsx` in Task 2). Write the pt-PT copy for every new string.
- [ ] **Step 4: Run the tests and see them pass.**
- [ ] **Step 5: Commit.** `git commit -m "Show limits, compaction history and Cubo's compactions in every panel"`

### Task 10: End to end through the fake agent, docs and the gate

**Files:**
- Modify: `src/server/test/fixtures/fake-acp-agent.mts`: the prompt `grow` emits a `tool_call` (`in_progress`) and a
  `usage_update`, then a `tool_call_update` (`completed`), raising `used` by 100 per step, up to 10 steps of a 1000
  window. It checks `cancelled` between steps and returns `cancelled` when set.
- Create: `src/server/application/AutomaticCompaction.integration.test.ts` (or extend the existing ACP runtime
  integration test file, if the project keeps one)
- Modify: `docs/FEATURES.md`, `docs/ARCHITECTURE.md`

- [ ] **Step 1: Write the failing integration test**, with the real `ACPAgentRuntime` and the fake agent
  (`FAKE_ACP_COMMANDS=1`), wrapped in `CompactingRuntime` with the limits `{ betweenTurns: 300, midTurn: 500 }`
  (tokens; the fake window is 1000, so 80% caps nothing; `MIN_COMPACTION_TOKENS` is checked only by `updateSettings`, so a test provider may pass smaller limits):
  - The prompt `grow` is cancelled once `used` reaches at least 500 between steps, `/compact` runs (`used` becomes
    50), and the continue message is sent. The transcript shows a `compaction` entry with `before >= 500` and
    `after: 50`, and no user entry for `/compact` or the continue message.
  - The next prompt after a turn that ended at `used >= 300` is preceded by `/compact`.
- [ ] **Step 2: Run it to see it fail, then make it pass.** Fix whatever the real ACP path reveals, for example the
  update buffering order.
- [ ] **Step 3: Docs.** In `FEATURES.md`, a short section "Automatic compaction": what triggers it, the settings, the
  per-harness override, and what the floor and panels show. In `ARCHITECTURE.md`, one paragraph on `CompactingRuntime`
  as a decorator of the `AgentRuntime` port.
- [ ] **Step 4: Run the full gate.** `npx biome check src`, `npm run typecheck`, `npx vitest run --coverage` (100%
  on every metric), `npm run build`. Each must pass with no errors.
- [ ] **Step 5: Commit.** `git commit -m "Prove automatic compaction end to end and document it"`

### Task 11: Compactions on the Usage page (added by the user during execution)

**Files:**
- Modify: `src/server/domain/services/usage/UsageLedger.ts` (+ test), the usage store schema, `src/server/application/` usage report (+ test)
- Modify: `src/web/ui/pages/usage/UsagePage.tsx` (+ test), `src/web/domain/models/Usage.ts`, i18n

**Interfaces:**
- Consumes: the `compaction` activity (Task 1), handled where `TaskRunner`, `FloorChats` and `Workshops` already
  record tokens.
- Produces: usage rows gain `compactions?: number` and `freed?: number` (the sum of `before - after` over compactions
  with a known `after`). `UsageLedger.recordCompaction({ floorId, subject, record })` adds to that day's row for the
  subject. Rows without the fields read as 0.

- [ ] **Step 1: Write failing tests.** The ledger counts two compactions, 310k + 150k freed, on one task's row, and one
  with an unknown after counts but frees nothing. The report sums them per agent type and per person like tokens.
  The Usage page shows "Compactions 3 · 460k context freed" in the totals and per row, in English and pt-PT.
- [ ] **Step 2: Run them to see them fail.** Then implement, and run them to see them pass.
- [ ] **Step 3: Commit.** `git commit -m "Show compactions and freed context on the Usage page"`
