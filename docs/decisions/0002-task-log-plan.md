# Plan — a Log tab in the task room

Implements [0002](0002-task-log.md). Gate for every step: `npx biome check src`, `npm run typecheck`,
`npx vitest run --coverage` (100% on every metric), `npm run build`. TDD with AAA tests. `Result`/`Fail`, no casts, no
`any`. Every text in English and Portuguese (pt-PT). Light and dark themes. Use the fake ACP agent only.

## Acceptance criteria

1. The task room (drawer and page) has a **Log** tab (pt: **Registo**), after Test browser, with a `ScrollText` icon.
   The tab the room opens on (`startingView`) stays as it is.
2. Under the tab, a hint: "What happened on the task and its sub-tasks, kept on this computer." (pt: "O que aconteceu
   na tarefa e nas suas subtarefas, guardado neste computador.").
3. **Done as you on this task**: when any act in `snapshot.acting` belongs to the task or one of its sub-tasks (at any
   depth), a panel above the lines lists them newest first: the act's title, the person's name, how long ago, and the
   level ("you allowed it" / "told you" / "went ahead", the `acting.*` texts already there). With no such act, the
   panel is not shown.
4. The lines merge the task and every sub-task below it, **newest first**, one per event. Each line shows the time
   (`HH:mm:ss` today, date and time before today), the name of the person on that task (the agent type's title when no
   one is), and the text:
   | Transcript entry | Line |
   |---|---|
   | `tool` | its title, in mono. A `failed` tool reads "Failed: {{title}}" in the destructive colour |
   | `permission` with `level` | `tell` → "Told you · {{kind}}: {{title}}"; `go` → "Went ahead · {{kind}}: {{title}}"; `ask` + allowed → "You allowed · {{kind}}: {{title}}" (`{{kind}}` is the `autonomy.kinds.*` label) |
   | `permission` without a level | as today: the title and `drawer.permissionOutcome.*` (refused by a limit names the rule) |
   | `user` | from the user: "You: {{text}}"; a brief: "Brief from {{name}}: {{text}}"; a report: "Report from {{name}}: {{text}}"; the office: "The office: {{text}}" |
   | `turnEnd` | `done` → "Ended the turn: {{reply}}" (the turn's last agent message, on one line); `interrupted` / `stopped` / `failed` → "Was interrupted" / "Was stopped" / "Failed: {{failure}}" |
   | `turnEnd.tokens` | a second line, "Spent {{tokens}} tokens" (`formatTokens`) |
   | `asked` | "Asked you: {{question}}" (the questions joined with " · ") |
   | `notice` | `noticeText(entry.text)` |
   | `compaction` | the wording the conversation uses for it |
   | `agent`, `thought` | no line of their own (they stay in the Conversation) |
5. A line is one line, truncated. Clicking it opens its full text and, for a tool, its output (mono, wrapped). Clicking
   again closes it.
6. The log is live: new entries, and new sub-tasks, show up without reopening the tab.
7. It shows the newest 500 lines. "Show older" (pt: "Mostrar mais antigas") adds 500 more.
8. With nothing yet, it reads "Nothing has happened on this task yet." (pt: "Ainda não aconteceu nada nesta tarefa.").
9. From now on, the server writes into the transcript:
   - a `turnEnd` entry each time a turn ends: `done`, `interrupted`, `stopped` (stopped by the user, or cancelled), or
     `failed` with the failure's message, carrying `tokens` (the turn's `total`) when the harness reported them;
   - an `asked` entry when `TurnReader` puts questions to the user (none when the lead answers them);
   - `level` and `actionKind` on each `permission` entry the dial decided (`auto-allowed`) or the user answered
     (`allowed`/`denied`, level `ask`). A question, an ability refusal or a limit refusal carries neither.
10. The Conversation, Turns, Rewind and the person card look and behave exactly as before. The Conversation draws no
    `turnEnd` and no `asked` entry.

Out of scope: filters (by person, by kind), search, export, a log for workshops and floor chats, a log that outlives a
deleted task, and turn-end or token lines for turns run before this change.

## Steps

### 1. Shared contract — `src/shared/kernel/Transcript.ts`

- Add the two entry kinds from the decision record to `TranscriptEntry`, and the optional `level?: AutonomyLevel` and
  `actionKind?: ActionKind` on the `permission` kind (import the types from `./Autonomy`).
- `npm run typecheck` then lists every `switch` that must handle them. Expect `TranscriptEntryView.tsx`. Readers that
  pick entries by kind need no change.
- Test: `Transcript.test.ts`. `upsertEntries`/`appendEntry` carry a `turnEnd` entry unchanged.

### 2. Server — what the office writes

- `src/server/domain/services/tasks/TaskJournal.ts` / `TranscriptBook.ts`: make sure `NewEntry` accepts the new kinds
  (`addEntry` gives the id and the time).
- `src/server/domain/services/tasks/TaskRunner.ts`, `runTurn`: write `turnEnd` on each branch.
  - `failure` → `how: 'failed'` with `failure: failure.message`. Do this inside `fail()`, so a failed session start
    (line ~451) writes one too.
  - interrupted → `'interrupted'`.
  - cancelled or stop requested → `'stopped'`.
  - otherwise → `'done'`.
  - Put `tokens: end.tokens.total` on it when `end.tokens` is there. Write it **before** `checkpoint` and the queued
    messages, so it sits with its own turn.
- `src/server/domain/services/tasks/TurnReader.ts`: when `askForReply` changes the task, add
  `{ kind: 'asked', questions: decision.questions.map((q) => q.text) }`.
- `src/server/domain/services/tasks/PermissionDesk.ts`: put `level: dial.level, actionKind: dial.kind` on the
  `auto-allowed` entry, and `level: 'ask', actionKind: pending.kind` on an answered one, unless it is a question or the
  kind is `'plan'`.
- Tests (AAA, fake agent through `TestOffice`):
  - `TaskRunner.test.ts`: a turn that ends writes `turnEnd` `done` with the reported tokens. Without tokens it has no
    `tokens`. Interrupting, stopping, a failing turn (with its message) and a failing start each write theirs.
  - `TurnReader.test.ts`: questions for the user add an `asked` entry. Questions the lead answers add none.
  - `PermissionDesk.test.ts`: a tell-level auto-allow carries `level: 'tell'` and its kind. A user-allowed one carries
    `level: 'ask'`. Questions, ability refusals and limit refusals carry neither.

### 3. Web model — `src/web/domain/models/TaskLog.ts` (new, pure)

```ts
export function taskTreeOf(snapshot: OfficeSnapshot, task: TaskView): TaskView[]   // the task and every sub-task below, cycle-safe (subTasksOf)
export function actsOnTree(snapshot: OfficeSnapshot, tree: readonly TaskView[]): ActingView[]  // newest first
export type LogSource = { readonly task: TaskView; readonly who: string; readonly entries: readonly TranscriptEntry[] };
export type LogLine =
  | { kind: 'tool'; failed: boolean; title: string; output?: string }
  | { kind: 'permission'; level?: AutonomyLevel; actionKind?: ActionKind; outcome: PermissionOutcome; title: string; optionName?: string; rule?: string }
  | { kind: 'message'; from: 'you' | 'brief' | 'report' | 'office'; name?: string; text: string }
  | { kind: 'turnEnd'; how: …; reply?: string; failure?: string }
  | { kind: 'tokens'; tokens: number }
  | { kind: 'asked'; questions: readonly string[] }
  | { kind: 'notice'; severity: NoticeSeverity; text: string }
  | { kind: 'compaction'; entry: … };
// each line also carries { id, at, taskId, who }
export function taskLog(sources: readonly LogSource[]): LogLine[]   // newest first; ties keep transcript order reversed
```

The model gives facts, and the UI words them. `reply` is the last `agent` entry since the turn's `user` entry.
- Test: `TaskLog.test.ts`. It covers every row of the table in criterion 4. Sub-task lines are interleaved by time and
  named after their own person. `agent` and `thought` give no line. A transcript without `turnEnd` still gives its
  tool, permission and message lines. `taskTreeOf` takes sub-tasks of sub-tasks and survives a cycle. `actsOnTree`
  keeps only the tree's acts.

### 4. Web UI

- `src/web/ui/drawer/TaskLog.tsx` (new):
  - On mount, and whenever the tree's task ids change, call `store.openTranscript(id)` for each.
  - Read `useOfficeState().transcripts`, build the `LogSource`s (`who` = `personById(task.staffId)?.name` ?? the agent
    type's title), and render the hint, the **Done as you** panel and the lines.
  - Lines go in an `<ol aria-label={t('taskLog.lines')}>`. Each line is a `<button aria-expanded>` with `<time>`,
    name and text.
  - Reuse `noticeText` and the compaction wording from `TranscriptEntryView.tsx`; export them if they are private.
- `src/web/ui/drawer/TaskPanel.tsx`: add `'log'` to `PANEL_VIEWS`, a `SegmentedItem` after the browser, and
  `view === 'log' ? <TaskLog task={task} />`.
- `src/web/ui/drawer/TranscriptEntryView.tsx`: `case 'turnEnd': case 'asked': return null;`. Check that the
  conversation's list draws no empty row for them (filter them out where the list is built, if it wraps each entry).
- `src/web/ui/i18n/en.ts` and `pt.ts`: a `taskLog` block with `tab`, `hint`, `lines`, `none`, `older`, `actingTitle`
  ("Done as you on this task" / "Feito em teu nome nesta tarefa"), and `told`, `wentAhead`, `allowed`, `you`, `brief`,
  `report`, `office`, `ended`, `interrupted`, `stopped`, `failed`, `spent`, `asked`.
- Tests:
  - `TaskLog.test.tsx`: shows lines newest first, with names and times. Shows the acting panel only when the tree has
    acts. Clicking a failed tool shows its output, and clicking again hides it. "Show older" shows more. Shows the
    empty text. A sub-task created while the tab is open gets its transcript followed. Reads right in Portuguese.
  - `TaskPanel.test.tsx`: the Log tab is there and opens the log. The starting tab is unchanged.
  - `TranscriptEntryView.test.tsx`: `turnEnd` and `asked` draw nothing.

### 5. Docs

- `docs/FEATURES.md`: the task room's row gets the Log tab.
- `docs/ROADMAP.md` 1.3: the log is in.
- Set [0002](0002-task-log.md) to `accepted`.

## Risks

- **A large tree's transcripts** (tool output up to 20 000 characters each) load at once when the Log opens. Keep it
  bounded by rendering only 500 lines. Measure on a task with ~10 sub-tasks before merging.
- **The turn-end entry's order**: if it is written after the queued messages are sent, it lands in the next turn. Step 2
  writes it first, and a test pins this.
- **Conversation regressions** from the new kinds: criterion 10, with the existing Conversation and Turns tests running
  unchanged.
