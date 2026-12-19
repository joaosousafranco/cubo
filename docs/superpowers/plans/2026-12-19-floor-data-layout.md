# Floor Data Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep everything the office stores about a floor under `floors/<floorId>/` and everything office-wide under
`global/`, so closing a floor deletes one folder and copying that folder back restores the floor.

**Architecture:** A new repository base, `FloorSplitRepository<T>`, implements the existing `Repository<T>` port over
one file per floor (plus an optional global file), so the domain services keep their shape. Task- and chat-keyed
stores take the floor with the id. A `FloorDataFolders` port, implemented by `FloorDataFiles` in the repositories
layer, deletes a floor's folder last in `FloorsService.close`, after waiting for pending writes and telling every
floor-split store to forget the floor.

**Tech Stack:** TypeScript, NestJS 12, Vitest, `node:fs/promises`, `@jsfsi-core/ts-crossplatform` `Result`.

**Spec:** `docs/superpowers/specs/2026-12-19-floor-data-layout-design.md`

## Global Constraints

- No migration: old top-level files are neither read nor moved.
- Paths only through `OfficeDataFolder.floorPath(floorId, ...)` and `globalPath(...)`; no store keeps a file at the
  data folder root afterwards (`path(...)` stays for `floorPath`/`globalPath` themselves and `root`-relative checks).
- Folder name is the floor id; a `floor.json` whose `id` differs from its folder name is skipped.
- Windows, macOS and Linux: `node:path` `join`, never string concatenation with `/`.
- `Result`/`Fail`, no casts, no `any`, no throwing; AAA comments; `describe('happy path' | 'error handling')`.
- `// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference` on injected runtime imports.
- 100% coverage on every metric in every package; provider-count tests updated when providers change.
- Domain sees only `domain/` and repository tokens; adapters never import repositories.
- Run core-api tests with `env -u AI_AGENT -u CLAUDECODE`. Gate from the root after `source ~/.nvm/nvm.sh && nvm use`:
  `npm run lint`, `npm run typecheck`, `env -u AI_AGENT -u CLAUDECODE npm run test:coverage`, `npm run build`.
- Tests and local checks use the fake ACP agent only.

## Rulings against the spec

- **No logging of damaged floor files.** The spec says a damaged file is skipped "and logged"; core-api logs only in
  adapters and repositories have no logger. Instead a damaged file contributes no records and every write to it fails
  with a `StorageFailure` naming its path, so it is never overwritten and the failure reaches the user. Cost if wrong:
  a damaged floor is noticed only when something writes to it.
- **A failed folder delete is not retried at start.** The floor is already gone from the office; the user can delete
  the folder by hand. It cannot come back as a floor, since its `floor.json` was removed first. Cost if wrong: a leftover folder takes disk space.

## Review Focus

1. **A write landing after the folder delete recreates the folder.** `JsonFile` coalesces writes and `mkdir`s on
   write; a save in flight when close deletes the folder would bring back `floors/<id>/`. Expected: after close, no
   path under `floors/<id>` exists, even with a save started just before. Pinned in Task 8.
2. **Whole-list stores rewriting a closed floor.** `UsageLedger` saves every entry each time; after close it must not
   write the closed floor's `usage.json`. Expected: the folder stays gone after another floor's usage is saved.
   Pinned in Task 4 and Task 8.
3. **A record moving place.** An app made global, a kept script changing scope: it must leave the old file and appear
   only in the new one; a restart lists it once. Pinned in Task 1 and Task 2.
4. **A damaged file overwritten.** A `tasks.json` that does not parse must never be replaced by a write of the
   records that did load. Expected: the floor's other files load, writes to the damaged file fail with a
   `StorageFailure` naming its path, the file is unchanged. Pinned in Task 1.
5. **Attachments kept before the task exists.** `TasksService` keeps attachments before `journal.save`; they must land
   under the task's floor and be taken on the first turn. Pinned in Task 6.

---

### Task 1: `FloorSplitRepository` and `FloorDataFiles`

**Files:**
- Create: `packages/core-api/src/repositories/floor-split-repository/FloorSplitRepository.ts`
- Create: `packages/core-api/src/repositories/floor-split-repository/FloorDataFiles.ts`
- Create: `packages/core-api/src/domain/ports/FloorDataFolders.ts`
- Test: `packages/core-api/src/repositories/floor-split-repository/FloorSplitRepository.unit.test.ts`
- Test: `packages/core-api/src/repositories/floor-split-repository/FloorDataFiles.unit.test.ts`
- Modify: `packages/core-api/src/app/providers/models.providers.ts` (or whichever list holds repositories) and its test

**Interfaces:**
- Produces:
  - `abstract class FloorDataFolders { abstract remove(floorId: string): Promise<Result<void, StorageFailure>> }`
  - `interface FloorRecords { forgetFloor(floorId: string): Promise<void> }` (exported from `FloorDataFiles.ts`)
  - `@Injectable() class FloorDataFiles extends FloorDataFolders` with
    `constructor(folder: OfficeDataFolder)`, `register(records: FloorRecords): void`,
    `floorIds(): Promise<readonly string[]>` (the names of the folders under `floors/`; `[]` when `floors/` is missing),
    `remove(floorId)` (calls every registered `forgetFloor`, then `rm(floorPath(floorId), { recursive: true, force: true })`)
  - `abstract class FloorSplitRepository<T extends Identified> implements Repository<T>, FloorRecords` with
    `constructor(folder: OfficeDataFolder, files: FloorDataFiles, fileName: string, withGlobal: boolean)` and
    `protected abstract placeOf(item: T): string | undefined` (a floor id, or `undefined` for `global/<fileName>`)

- [ ] **Step 1: Write the failing tests** for `FloorSplitRepository` through a test subclass over
  `{ id: string; floorId?: string }` with `placeOf = (r) => r.floorId`, `withGlobal: true`, on a `mkdtemp` data folder:
  - `lists the records of every floor folder and the global file` — files written by hand at
    `floors/a/things.json`, `floors/b/things.json`, `global/things.json`; `list()` returns all three records.
  - `saves a record only to its floor's file` — after `save({ id: '1', floorId: 'a' })`, `floors/a/things.json` holds
    it and no `floors/b` or `global/things.json` exists.
  - `moves a record whose place changed` — save with `floorId: 'a'`, then with no floor; `floors/a/things.json` is `[]`,
    `global/things.json` holds it, and a fresh repository over the same folder lists it once.
  - `removes a record from the file it was in`.
  - `forgets a floor` — after `forgetFloor('a')`, `list()` has no record of floor `a` and `get` of its id is
    `undefined`.
  - `waits for a pending write before forgetting` — `save` not awaited, then `await forgetFloor('a')`; the save's file
    write has finished when `forgetFloor` resolves.
  - error handling: `skips a damaged floor file and keeps loading the others` (`floors/a/things.json` holds `{oops`;
    `list()` returns floor `b`'s records); `refuses to write a damaged file` (`save` of a floor-`a` record returns a
    `StorageFailure` whose message contains the file's path, and the file still holds `{oops`); `refuses a global
    record when there is no global file` (`withGlobal: false`, `placeOf` → `undefined` → `StorageFailure`).
  - For `FloorDataFiles`: `lists the floor folders`, `lists none when there is no floors folder`,
    `removes the folder after every registered store forgot the floor` (order recorded by a fake `FloorRecords`),
    `removing a missing folder succeeds`, error handling: `answers a StorageFailure when the folder cannot be removed`
    (a file in place of `floors/`).

- [ ] **Step 2: Run them to see them fail**
  Run: `cd packages/core-api && env -u AI_AGENT -u CLAUDECODE npx vitest run src/repositories/floor-split-repository`
  Expected: FAIL, modules not found.

- [ ] **Step 3: Implement** the three files. `FloorSplitRepository` loads once (same memoised `loading` pattern as
  `JsonFileRepository`): `files.floorIds()`, then one `JsonFile` per floor (`floorPath(id, fileName)`) plus the global
  one (`globalPath(fileName)`), keyed by path; an index `id → path`; a set of damaged paths. A file that does not parse
  or is not an array goes in the damaged set and contributes no records. `save` computes the path from `placeOf`,
  refuses a damaged path, writes the new file and, if the index had another path, rewrites the old file without it.
  `forgetFloor` awaits the floor file's pending write (await `file.write` of its current list is not acceptable — add
  `settled(): Promise<void>` to `JsonFile` that resolves when `writing` is done), then drops the floor's records and
  `JsonFile`. Each instance calls `files.register(this)` in its constructor. Bind `FloorDataFiles` and
  `{ provide: FloorDataFolders, useExisting: FloorDataFiles }`.

- [ ] **Step 4: Run the tests to see them pass** (same command). Expected: PASS. Then
  `npx vitest run src/repositories/json-file` passes with the new `settled()` covered by a test
  `settled resolves after the pending write` in `JsonFile`'s test file.

- [ ] **Step 5: Commit** — `feat(core-api): floor-split repository and floor data files`

### Task 2: Floors and floor records in floor folders

**Files:**
- Modify: `repositories/floors-repository/JsonFloorsRepository.ts`
- Modify: `repositories/{tasks,staff,floor-chats,notebook,acting-records,lead-entries,designs,materialized-sets}-repository/Json*.ts`
- Modify: `repositories/{rules,apps,kept-scripts}-repository/Json*.ts`
- Modify: `repositories/json-file-repository/JsonRepositories.unit.test.ts`
- Test: `repositories/floors-repository/JsonFloorsRepository.unit.test.ts` (create)

**Interfaces:**
- Consumes: `FloorSplitRepository`, `FloorDataFiles` (Task 1).
- Produces: every listed repository takes `(folder: OfficeDataFolder, files: FloorDataFiles)`.

`placeOf` per repository (file name in brackets; `withGlobal` false unless said):
tasks (`tasks.json`), staff (`staff.json`), floor chats (`chats.json`), notebook (`notebook.json`), acting
(`acting.json`), lead (`lead.json`), designs (`designs.json`): `r.floorId`. Materialized sets (`materialized.json`):
the part of `r.id` before the first `:`. Rules (`rules.json`, global): `r.floorId`. Apps (`apps.json`, global):
`r.global ? undefined : r.floorId`. Kept scripts (`scripts.json`, global): `r.scope === 'global' ? undefined : r.floorId`.

`JsonFloorsRepository` is its own class (not a split repository): `list()` reads `floors/<id>/floor.json` for each of
`files.floorIds()`, skipping a missing, unreadable, or mismatched-id file; `save(floor)` writes
`floors/<floor.id>/floor.json`; `remove(id)` drops it from memory and removes only `floor.json` (the folder is deleted by
`FloorDataFolders`). It registers as `FloorRecords` too.

- [ ] **Step 1: Write the failing tests.** In `JsonRepositories.unit.test.ts`, split the `it.each` table: the floor
  repositories get a case `saves a record under its floor` asserting the file at `floors/floor-1/<file>`; the split ones
  also `saves an office-wide record under global` (a rule with no `floorId`, an app with `global: true`, a kept script
  with `scope: 'global'`); materialized: id `floor-1:.claude` lands in `floors/floor-1/materialized.json`. New
  `JsonFloorsRepository.unit.test.ts`: `lists the floors of the floor folders`, `saves a floor to its floor.json`,
  `skips a floor.json whose id is not its folder's name`, `skips a floor.json it cannot read`, `remove leaves the
  folder for the data folders to delete`.
- [ ] **Step 2: Run to see them fail** — `npx vitest run src/repositories`. Expected: FAIL on paths.
- [ ] **Step 3: Implement** the repositories as above; update each provider list and the `RepositoryTokens` test if
  constructor arity is checked there.
- [ ] **Step 4: Run** `npx vitest run src/repositories` then the full core-api suite
  `env -u AI_AGENT -u CLAUDECODE npx vitest run`. Expected: PASS (e2e tests boot `AppModule` on a temp folder and now
  write into `floors/` and `global/`).
- [ ] **Step 5: Commit** — `feat(core-api): floor records in floor folders`

### Task 3: Office-wide data under `global/`

**Files:**
- Modify (`folder.path(x)` → `folder.globalPath(x)`): the `Json*Repository` of materialized-free global kinds —
  connectors, connector secrets, skills, playbook seeds, guard rails, skill seeds, harnesses, skill sources, playbooks,
  agent types, agent type seeds — and `JsonNoticeStore`, `JsonNameTurnStore`, `JsonSettingsStore`,
  `adapters/access-token-file/AccessTokenFile.ts`, `adapters/chrome-deck-renderer/ChromeDeckRenderer.ts`,
  `adapters/disk-workshop-folders/DiskWorkshopFolders.ts`, `adapters/node-scratch-space/NodeScratchSpace.ts`,
  `adapters/whisper-speech-model/WhisperSpeechModel.ts`, `domain/services/apps-service/AppsService.ts` (`appsHome`)
- Modify: their unit tests' expected paths; `JsonRepositories.unit.test.ts`

- [ ] **Step 1: Update the tests first** so each expects `global/<name>`; add one guard test in
  `app/office-lifecycle/Office.e2e.unit.test.ts`: `keeps no data file at the top of the data folder` — after boot and
  opening a floor, the `*.json` files directly in the data folder are none. (Task 7 tightens it to "only `floors`
  and `global`" once the browser profiles move.)
- [ ] **Step 2: Run to see them fail** — the touched test files. Expected: FAIL on paths.
- [ ] **Step 3: Change each constructor to `globalPath`.**
- [ ] **Step 4: Run the full core-api suite.** Expected: PASS.
- [ ] **Step 5: Commit** — `feat(core-api): office-wide data under global`

### Task 4: Usage by floor

**Files:**
- Modify: `repositories/json-usage-store/JsonUsageStore.ts` and its test
- Modify: `domain/services/usage-ledger/UsageLedger.ts` and its test (add `dropFloor`)

**Interfaces:**
- Consumes: `FloorDataFiles.floorIds()`, `register` (Task 1).
- Produces: `UsageLedger.dropFloor(floorId: string): void` — removes the floor's entries from memory (used by Task 8).

`JsonUsageStore(folder, files)`: `load()` reads `floors/<id>/usage.json` for each floor id, skipping a file that does not
parse (same per-entry `entrySchema` filtering as today). `save(entries)` groups by `floorId` and writes one file per
floor that is in `files.floorIds()`; entries of any other floor are not written. It registers as `FloorRecords`
(`forgetFloor` awaits that floor's pending write).

- [ ] **Step 1: Failing tests:** `saves each floor's entries to its own usage file`, `loads the entries of every
  floor`, `does not write a floor that has no folder` (Review Focus 2), `UsageLedger forgets a dropped floor's
  entries`.
- [ ] **Step 2: Run, see FAIL.** `npx vitest run src/repositories/json-usage-store src/domain/services/usage-ledger`
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, see PASS.**
- [ ] **Step 5: Commit** — `feat(core-api): usage by floor`

### Task 5: Transcripts by floor

**Files:**
- Modify: `domain/ports/TranscriptStore.ts`, `repositories/json-transcript-store/JsonTranscriptStore.ts`,
  `repositories/json-task-transcript-store/JsonTaskTranscriptStore.ts`,
  `repositories/json-chat-transcript-store/JsonChatTranscriptStore.ts`
- Modify: `domain/services/task-journal/TaskJournal.ts`, `domain/services/chat-transcript-book/ChatTranscriptBook.ts`
  and every caller the typechecker lists; `test/InMemoryTranscriptStore.ts`

**Interfaces:**
- Produces: `TranscriptStore.load(floorId: string, id: string)`, `save(floorId: string, id: string, entries)`,
  `remove(floorId: string, id: string)`. `JsonTranscriptStore` gets `protected abstract pathOf(floorId: string,
  id: string): string`; task: `floorPath(floorId, 'tasks', id, 'transcript.json')`; chat:
  `floorPath(floorId, 'chat-transcripts', `${id}.json`)`. Both check `floorId` and `id` against `SAFE_ID`. Both register
  as `FloorRecords` (forget awaits and drops that floor's cached `JsonFile`s).

- [ ] **Step 1: Failing tests** in the two store test files: `keeps a task's transcript in its task folder`,
  `keeps a chat's transcript in its floor folder`, `refuses an unsafe floor id`, `forgets a floor after its writes`.
- [ ] **Step 2: Run, see FAIL.**
- [ ] **Step 3: Implement**, then fix callers: `TaskJournal` passes `task.floorId`; `ChatTranscriptBook` passes the
  chat's `floorId`. Run `npx tsc -p tsconfig.json --noEmit` until clean.
- [ ] **Step 4: Run the full core-api suite, see PASS.**
- [ ] **Step 5: Commit** — `feat(core-api): transcripts by floor`

### Task 6: Attachments, checkpoints and task copies by floor

**Files:**
- Create: `domain/models/TaskPlace.ts` — `export type TaskPlace = { readonly floorId: string; readonly taskId: string }`
- Modify: `domain/ports/AttachmentStore.ts` (`keep(place, attachments)`, `take(place)`, `discard(place)`),
  `domain/ports/Checkpoints.ts` (`take/changed/restore(place, folder, label)`, `drop(place)`),
  `domain/ports/TaskCopies.ts` (`create(place, source, options?)`)
- Modify: `adapters/file-attachment-store/FileAttachmentStore.ts`
  (`floorPath(floorId, 'tasks', taskId, 'attachments.json')`), `adapters/git-checkpoints/GitCheckpoints.ts`
  (`… 'checkpoints'`), `adapters/content-checkpoints/ContentCheckpoints.ts` (`… 'snapshots'`),
  `adapters/folder-checkpoints/FolderCheckpoints.ts`, `adapters/node-task-copies/NodeTaskCopies.ts` (`… 'copy'`)
- Modify callers: `TasksService`, `TaskRunner`, `TaskRewind`, `FilesService`, `ReviewDesk`; fakes
  `test/InMemoryAttachmentStore.ts`, `test/FakeCheckpoints.ts`, `test/FakeTaskCopies.ts`

**Interfaces:**
- Produces: `TaskPlace`; the port signatures above. Callers build `{ floorId: task.floorId, taskId: task.id }`.

- [ ] **Step 1: Failing tests** in each adapter's test: the file or folder lands at the path above. In
  `TasksService`'s tests: `keeps a new task's attachments under its floor before the task is saved` and the first turn
  takes them (Review Focus 5).
- [ ] **Step 2: Run, see FAIL.**
- [ ] **Step 3: Implement; typecheck until clean.** Adapters validate both ids with the same `SAFE_ID` rule they use
  for task ids today.
- [ ] **Step 4: Full core-api suite, PASS.**
- [ ] **Step 5: Commit** — `feat(core-api): task files by floor`

### Task 7: Browsers by floor

**Files:**
- Modify: `domain/ports/TestBrowsers.ts` (`open(place: TaskPlace)`; the rest stay by task id),
  `adapters/chrome-test-browsers/ChromeTestBrowsers.ts` (profile at `floorPath(floorId, 'tasks', taskId,
  'test-browser')`, remembered per task id for `close`; `closeAll` clears every `floors/*/tasks/*/test-browser`),
  `domain/services/floor-browsers/FloorBrowsers.ts` (`floorPath(floorId, 'browser')`)
- Modify callers: `TaskRunner`, `SidePaneTestBrowsers`, `TaskBrowserWatches`, `TestRunTools` as the typechecker lists;
  `test/FakeTestBrowsers.ts`

- [ ] **Step 1: Failing tests:** `opens a task's test browser in its task folder`, `closeAll clears the test browsers
  of every floor`, `keeps a floor's browser profile in its floor folder`; and the guard test from Task 3 extended:
  `keeps nothing at the top of the data folder but floors and global` (no exceptions).
- [ ] **Step 2: Run, see FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Full core-api suite, PASS.**
- [ ] **Step 5: Commit** — `feat(core-api): browsers by floor`

### Task 8: Closing deletes the floor folder

**Files:**
- Modify: `domain/services/floors-service/FloorsService.ts` and its tests
- Modify: `domain/ports/KeptScriptFiles.ts`, `adapters/node-kept-script-files/NodeKeptScriptFiles.ts`,
  `domain/services/kept-scripts-service/KeptScriptsService.ts`, `test/FakeKeptScriptFiles.ts` (drop `removeFloor`
  from the port and adapter; `KeptScriptsService.removeFloor` keeps forgetting the floor's records)
- Modify: `domain/services/notice-board/NoticeBoard.ts` (add `dropTasks(taskIds: readonly string[]): Promise<void>`)
- Modify: `domain/services/floor-library-service/FloorLibraryService.ts` (add
  `leaveFloor(floorId: string): Promise<Result<void, StorageFailure>>`)

**Interfaces:**
- Consumes: `FloorDataFolders.remove` (Task 1), `UsageLedger.dropFloor` (Task 4).
- Produces: the new close order.

`close` order: check deletion (as today) → dismiss each of the floor's tasks and remove them from the journal →
`release()` (shells, browsers, chats) → `notices.dropTasks(floor's task ids)` → `library.leaveFloor(floorId)` → remove
staff → `floors.remove` → `scripts.removeFloor` → `usage.dropFloor` → `worktrees.tidy` when git →
`floorData.remove(floorId)` → publish `office.changed` → the project-folder deletion when asked (as today). A failed
`floorData.remove` returns its `StorageFailure` after `office.changed` is published (the floor is already gone).

`leaveFloor`: remove agent types with `floorId === floorId`; for agent types, skills and skill sources whose `floors`
includes it, take it out, and remove the item when none is left (a skill source removed this way removes its synced
entries, as removing a source does today); items without `floors` are untouched; playbooks untouched.

- [ ] **Step 1: Failing tests** in `FloorsService` tests: `closing deletes the floor's data folder last` (a recording
  `FloorDataFolders` sees `remove` after every other step), `closing stops the floor's work before removing its
  records` (`release` before `staff.remove`), `closing drops the notices of the floor's tasks`, `closing answers the
  folder failure after the floor is gone`. In `FloorLibraryService` tests: `leaving a floor removes its own agent
  types`, `takes the floor out of shared skills`, `removes a skill only that floor had`, `removes a skill source only
  that floor had with its skills`, `leaves every-floor items alone`. In the e2e suite (Review Focus 1):
  `closing leaves no path of the floor in the data folder even with a save in flight`.
- [ ] **Step 2: Run, see FAIL.**
- [ ] **Step 3: Implement.** Inject `FloorDataFolders`, `NoticeBoard`, `FloorLibraryService` (forwardRef if a cycle
  appears) and `UsageLedger` into `FloorsService`; update its provider wiring and `TestOffice`.
- [ ] **Step 4: Full core-api suite, PASS.**
- [ ] **Step 5: Commit** — `feat(core-api): closing a floor deletes its data folder`

### Task 9: Restore end to end, and docs

**Files:**
- Test: `app/office-lifecycle/Office.e2e.unit.test.ts`
- Modify: `docs/ARCHITECTURE.md` (where the office keeps its data), `README.md` and `FEATURES.md` where they name
  data files or describe closing a floor

- [ ] **Step 1: Write the e2e test** `a floor folder copied out and back brings the floor back`: boot on a temp data
  folder with the fake ACP agent, open a floor, run a task to its first answer, stop the office, `cp -r` the floor
  folder to a temp backup, boot, close the floor (assert no path containing the floor id under the data folder), stop,
  copy the backup into `floors/`, boot, and assert the floor, its task and the task's transcript are listed again.
- [ ] **Step 2: Run it.** Expected: PASS (Tasks 1–8 built it). If it fails, debug the cause before changing the test.
- [ ] **Step 3: Update the docs** with the layout from the spec and "closing a floor deletes its data folder; copy
  the folder while the office is stopped to back it up".
- [ ] **Step 4: Run the root gate** (Global Constraints). Expected: all four commands exit 0, 100% coverage.
- [ ] **Step 5: Commit** — `docs: floor data layout`
