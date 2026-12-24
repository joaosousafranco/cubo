# Running agents pick up agent type and skill changes on their next turn

Plan for the request of 2026-12-24. Package: `packages/core-api` (plus one console notice string).

## How it works today (read from the code)

- `TaskRunner.connect` (`src/domain/services/task-runner/TaskRunner.ts` ~l.619) resolves the task's context
  (`TaskContextResolver.resolve`: floor, member, agent type, every agent type, the floor's skills for the type), syncs the
  harness folders, composes the instructions (`Instructions.composeInstructions`) and calls `AgentRuntime.openSession`
  with `resumeSessionId: task.sessionId`.
- `ACPAgentRuntime.openSession` (`src/adapters/acp-agent-runtime/ACPAgentRuntime.ts`) sends them as `systemPrompt`
  when the harness advertises `sessionCapabilities.systemPrompt`; otherwise it gives the session a `preamble`, **only
  when the session is new** (`systemPrompt || opened.resumed ? {} : { preamble }`). So a resumed session on such a
  harness never hears about changed instructions.
- `resumeOrCreate` falls back to `newSession` silently when resume/load fails.
- `TaskRunner.recycle(staffId)` closes an idle/stopped task's session at once, or marks a working one in `recycling`, and
  `recycleIfAsked` closes it when the turn ends. `StaffService.update` calls it when type, model or effort change.
- Agent types change through `AgentTypesService` (`store`, `mirror`, `refloor`, `remove`/`dropped`), skills through
  `SkillLibrary` (`keep` is the single write for add/update/setFloors/sync/refloor; plus `remove`, `giveToTypes`, the
  registry drop at ~l.269).

## Design decision: compare composed instructions, don't enumerate causes

Two options:

1. **Rule per cause**: in each mutation, work out which types/floors are affected (type edit → its staff; skill
   description change → types that list it, on floors that have it; …) and recycle their staff. Many paths
   (`store`, `mirror`, `refloor`, `keep`, `remove`, `giveToTypes`, registry sync), each with its own diff logic, and easy
   to get wrong (e.g. a colleague's description is also part of the composed text).
2. **Compare the result (recommended)**: the runner remembers, per live session, the composed instructions it opened the
   session with. After any agent type or skill change, it recomposes them for each live session and recycles only those
   whose text differs.

Option 2 makes the acceptance criteria hold by construction: a no-op save, a skill body change, or a change on another
floor gives the same text, so nothing is recycled; a type edit changes only that type's people's text. Cost: one
`contexts.resolve` + compose per live session per change, in memory, a handful of sessions — negligible.

Consequence to know: a change to a type's **title or description** also changes the colleagues section of *other* types'
people, so they are recycled too. That is correct (their system prompt did change) and matches "composed instructions
change → recycle".

## Files

| File | Change |
| --- | --- |
| `src/domain/services/task-runner/TaskRunner.ts` | `composeFor(context)` extracted from `connect`; `opened: Map<taskId, string>` of composed text; new `refreshInstructions()`; `recycle(staffId)` delegates to new private `recycleTask(taskId)`; digest + `refreshInstructions` flag passed to `openSession`; "session restarted" notice |
| `src/domain/ports/AgentRuntime.ts` | `SessionRequest.instructionsChanged?: boolean` |
| `src/domain/ports/System.ts` | new port `abstract class TextDigest { abstract digest(text: string): string }` (first check `@jsfsi-core/ts-nodejs` for a hashing helper; use it in the adapter if there is one) |
| `src/adapters/system-adapters/…` (where `Clock`/`IdGenerator` adapters live) | `NodeTextDigest` (sha256 hex via `node:crypto`), bound in `adapters.providers.ts` |
| `src/domain/models/Task.ts` | `instructionsDigest?: string` — the digest of the instructions the task's session last received |
| `src/domain/models/TaskLifecycle.ts` | `sessionOpened(task, sessionId, controls, now, instructionsDigest)` stores it |
| `src/adapters/acp-agent-runtime/ACPAgentRuntime.ts` | preamble rule below; exported constant `REPLACED_INSTRUCTIONS_HEADER` |
| `src/domain/services/agent-types-service/AgentTypesService.ts` | `@Inject(forwardRef(() => TaskRunner))`; call `refreshInstructions()` after every successful save/remove |
| `src/domain/services/skill-library/SkillLibrary.ts` | same, after `keep`, `remove`, `giveToTypes` and the registry drop |
| `packages/console/src/ui/components/drawer/TranscriptEntryView.tsx` + en/pt-PT locale files | map `office:session-restarted` → `drawer.notice.sessionRestarted` |

`StaffService` stays as it is (it keeps calling `recycle(staffId)`). Nothing reads a harness name: every branch is on
`sessionCapabilities.systemPrompt` / `resume` / `loadSession`.

## Behaviour, precisely

**`TaskRunner.refreshInstructions(): Promise<void>`**
- Serialised on a private promise chain (two saves in a row must not close the same session twice); returns the chain.
- For each task with a live session in `this.sessions`: `contexts.resolve(task)`; a resolve failure → skip that task
  (leave it as it is). Compose with `composeFor`. Equal to `opened.get(taskId)` → nothing. Different → `recycleTask`.
- `recycleTask(taskId)`: today's body of the loop in `recycle` (idle/stopped → `closeSession` now; otherwise add to
  `recycling`, closed by `recycleIfAsked` when the turn ends). A running turn is never cancelled.
- `closeSession` also deletes `opened.get(taskId)`. `connect` sets `opened` after a successful open.
- `composeFor` returns the text **without** the test-browser guide (the guide is per task and fixed; comparing without it
  keeps the comparison about the type and skills).

**Instructions on resume without system-prompt support**
- In `connect`: `text` = what is sent (with the browser guide, as today); `digest = textDigest.digest(text)`;
  `instructionsChanged = Boolean(task.sessionId) && task.instructionsDigest !== digest`. Pass it in `SessionRequest`.
  Store `digest` via `sessionOpened`. (Persisted on the task so it survives an office restart. A task from before this
  change has no digest and gets the preamble once on its first resume — acceptable, say so in the PR.)
- In `ACPAgentRuntime.openSession`, the preamble becomes:
  - harness has `systemPrompt` → no preamble (unchanged; resume already sends `systemPrompt` in `base`);
  - new session → `request.instructions` (unchanged);
  - resumed and `instructionsChanged` → `` `${REPLACED_INSTRUCTIONS_HEADER}\n\n${request.instructions}` ``, where the header
    says these instructions replace the ones given earlier in this session;
  - resumed, unchanged → none.
- `ACPAgentSession` already sends the preamble once and clears it: "exactly once" holds without change there.

**Failed resume**
- In `connect`, after a successful open: `task.sessionId && !session.resumed` → `journal.record(task.id, { type: 'notice',
  severity: 'warning', text: 'office:session-restarted' })`. Console text (en): "The agent's session was restarted: its
  earlier context in this conversation isn't available to it." pt-PT: "A sessão do agente foi reiniciada: o contexto
  anterior desta conversa já não está disponível para ele."
- This also fires on a harness that advertises neither `resume` nor `loadSession` (it always starts anew). The context is
  equally lost there, so the notice is true; flag it in review if the user wants it only for rejected resumes.

**Out of scope, unchanged**: in-prompt "what changed" notes on system-prompt harnesses; `AgentTypesService.setModel`
writing members' `modelId` without recycling (separate behaviour, not asked).

## Tasks (in order; 1–2 can run in parallel with 3)

1. **Digest port + adapter** (small). `TextDigest`, `NodeTextDigest`, provider binding, unit test: `digest('a')` equals the
   known sha256 hex of `a`; providers test still compiles.
2. **Runtime preamble rule** (small). `ACPAgentRuntime.unit.test.ts`, `describe('happy path')`:
   - resumed + `instructionsChanged` on a harness without `systemPrompt` → first `prompt` carries
     `REPLACED_INSTRUCTIONS_HEADER` + instructions; the second prompt carries neither;
   - resumed + not changed → no preamble;
   - harness with `systemPrompt`, resumed + changed → `resumeSession` params carry `systemPrompt` with the new text and
     the prompt carries no preamble.
3. **TaskRunner: compare and recycle** (medium). `TaskRunner.unit.test.ts`, mocks/fakes, fake timers where a turn is held:
   - "editing a type's instructions recycles only that type's staff": two idle tasks, types A and B; change A's
     instructions in the fake repository; `await refreshInstructions()`; A's session `close` called once, B's not.
   - "a no-op save recycles nothing": same text → no `close`.
   - "a skill description change recycles the staff of types and floors that have it": type A uses skill S on floor 1;
     type A person on floor 2 whose library lacks S; type C without S; change S's description → only the floor-1 A task
     recycles.
   - "a skill body change recycles nothing".
   - "a running turn is not interrupted": hold the fake turn open, refresh, assert `close`/`cancel` not called; end the
     turn → `close` called once.
   - "the resumed session gets the new systemPrompt": after recycle, next message → `openSession` called with
     `resumeSessionId` = old id and `instructions` containing the new text.
   - "instructionsChanged is set only when the digest differs" (both values), and the digest is stored on the task.
   - "a failed resume records the session-restarted activity": runtime returns `resumed: false` for a task with a
     `sessionId` → journal has the `office:session-restarted` notice; a brand-new task records none.
   - error handling: resolve failure during refresh leaves the session open; two overlapping refreshes close once.
4. **Wire the triggers** (small). `AgentTypesService` and `SkillLibrary` inject `TaskRunner` with `forwardRef`; unit tests
   with `mock<TaskRunner>()` assert `refreshInstructions` is called after `update`, `create`, `remove`, `mirror`,
   `refloor` / `add`, `update`, `setFloors`, `remove`, sync, and **not** called when the operation fails.
5. **Console notice** (small). Map the key, en + pt-PT strings, extend the existing `TranscriptEntryView` notice test.
6. **End to end** (medium). New case in `src/app/office-lifecycle/SystemPrompts.e2e.unit.test.ts` (it already boots
   `OfficeTesting` with the fake agent, which echoes `system <prompt>` and remembers `systemPrompt` on `session/resume`):
   start a task, wait for idle, `agentTypes.update` the person's type with a new marker in its instructions, send a
   message, assert the reply shows the same session id resumed and `system …` containing the new marker.

## Checks

From the root: `npm run lint`, `npm run typecheck`, `npm run test:coverage` (100% every metric, core-api and console),
`npm run build`, and `env -u AI_AGENT -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT npm run test:coverage` with no
`stderr |`/`stdout |` lines.

## Risks

- **DI cycle** `SkillLibrary → TaskRunner → TaskContextResolver → SkillLibrary`: `forwardRef` on the injection, never used
  in a constructor; the providers unit tests and the e2e boot prove it resolves.
- **Boot-time saves** (seed/upgrade of built-ins, registry sync) call refresh before any session exists: refresh is a no-op
  with no live sessions.
- **Prompt cache**: every recycle drops the harness's cache; the text comparison keeps that to real changes only.
