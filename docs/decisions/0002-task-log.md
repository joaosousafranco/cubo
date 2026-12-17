# 0002 — A task's log, built from its transcripts

Status: proposed · 2026-12-17

## Context

The roadmap's task room (1.3) promises "conversation, changes, flow, browser and log". The room has Flow, Conversation,
Turns, Changes and Test browser (`src/web/ui/drawer/TaskPanel.tsx`), but no log. The user wants one log with a line for
each thing that happened on the task and its sub-tasks, newest first: the person, the time, what was done. It covers tool
calls, failures, permissions ("Told you · Install packages, use the network: …"), the turn ending, the tokens it spent
and the questions put to the user. Above it sits what was done as the user on this task.

What the code already keeps:

- **One transcript per task**, saved on this computer (`JsonTranscriptStore`), served at `GET /api/tasks/:id/transcript`
  and streamed live as `transcript` events once the web follows it (`OfficeStore.openTranscript`). Its entries are user
  messages (with `from`: a brief, a report, the office), agent messages, thoughts, tool calls (title, status, output up to
  20 000 characters), notices, compactions and permissions (`src/shared/kernel/Transcript.ts`).
- **What was done as the user** (`ActingLog`, `snapshot.acting`), with the `taskId` on each act.
- **Sub-tasks** link to their task through `parentTaskId` (`src/web/domain/models/TaskTree.ts`).

What the code does not keep, and the log needs:

- **When a turn ended, and how**: `TaskRunner.runTurn` changes the task's status, but writes nothing to the transcript
  (only the interrupted case writes a notice). A failure (`TaskRunner.fail`) lives only in `task.failure`.
- **The tokens each turn spent**: `TaskRunner.counted` adds them to `task.tokens` and to the day's ledger, but keeps
  nothing per turn.
- **The questions put to the user**: `TurnReader` sets `task.needsReply`, which the next turn clears.
- **The level a permission went ahead at** (ask, tell, go) and its action kind: `PermissionDesk` knows both
  (`dial.level`, `dial.kind`). It hands them to `ActingLog` and the `told` notice, but writes only `outcome` to the
  transcript entry.

Notices can't fill these gaps: the office keeps 200 of them for the whole office (`MAX_NOTICES`), and they are not kept
per task.

## Options

| | A. Web only | B. Web log + office facts in the transcript | C. A log store of its own on the server |
|---|---|---|---|
| What it is | The Log tab merges the transcripts of the task tree and the acts | A, plus the office writes a `turnEnd` and an `asked` entry into the transcript (as it writes `compaction` today), and puts `level` and `actionKind` on permission entries | A new store with an entry per event for each task, a `tasks.log` query, and a live event of its own |
| Turn ended, tokens, asked, failed | Missing | Kept | Kept |
| "Told you" lines | Can't tell told from went ahead | Kept | Kept |
| Server change | None | Additive: two entry kinds, two optional fields, written in 3 places | New port, adapter, store, query, event, retention |
| Live updates | Transcript events, free | Transcript events, free | New event plumbing |
| Duplication | None | None | Tool calls, messages and permissions held twice |
| Old tasks | Lines from what they have | The same; the new lines start from now on | The same |
| Risk | Low, but falls short of the request | Every `switch` on `TranscriptEntry` must handle two new kinds; TypeScript lists them | Most code, the most to keep in step |

A leaves out the lines the user asked for first. C keeps a second copy of what the transcript already keeps, and needs a
new store, query and event to keep it live.

## Decision

**B.** The transcript stays the single record of a task. The office adds the few facts only it knows, as entries that
only it writes, just as `compaction` entries are today:

```ts
| { readonly kind: 'turnEnd'; readonly id: string; readonly at: string;
    readonly how: 'done' | 'interrupted' | 'stopped' | 'failed';
    readonly tokens?: number;     // the turn's total, when the harness reported it
    readonly failure?: string }   // the message, when how is 'failed'
| { readonly kind: 'asked'; readonly id: string; readonly at: string; readonly questions: readonly string[] }
```

and on `permission` entries `level?: AutonomyLevel` and `actionKind?: ActionKind`. They are left out for a question,
because no dial applies to one.

The log is a pure model in the web (`src/web/domain/models/TaskLog.ts`): it reads the transcripts of the task and its
sub-tasks and the acts, and draws them in a new **Log** tab. The Conversation draws neither new kind.

## Consequences

- Transcripts saved from now on carry the new entries. The change only adds: older transcripts still load, and the
  readers that pick entries by kind (`Turns`, `Rewind`, `TurnReading`, `PersonCard`) skip the new ones. A rewind cuts
  them with the rest of the turn.
- Opening the Log follows the transcript of every task in the tree, so they all stream live while the room is open.
  Trees are small (a lead and a few colleagues), and following a transcript twice does nothing.
- Lines for turn ends, tokens, questions and told/went-ahead appear only for turns run after this change.
- A log store of its own (C) can still come later, if logs must outlive deleted tasks or cover workshops and chats.
