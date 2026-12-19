# Kept Scripts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agents propose keeping a script they wrote; with the user's yes it is kept in `~/.cubo/floors/<floorId>/scripts/` (or `~/.cubo/global/scripts/`), and every new task on the floor starts with a list of the kept scripts to run.

**Architecture:** A `KeptScriptsService` in core-api owns proposals and kept scripts, mirroring `NotebookService` (propose → keep / edit / drop). Records live in a JSON repository; script text lives in a file per kept script behind a new `KeptScriptFiles` port. An MCP tool `scripts_propose` reads the script from the task folder's git-ignored `.cubo/scripts/` staging folder; `TaskRunner` adds a kept-scripts block after the notebook block of a task's first prompt; the console shows proposals in the review packet and kept scripts in a Scripts tab on the Rules page, loading code on demand through one HTTP read.

**Tech Stack:** TypeScript, NestJS 12 (`@jsfsi-core/ts-nestjs`), zod, Vitest, React 19, Tailwind 4, Radix, react-i18next.

**Spec:** `docs/superpowers/specs/2026-12-19-kept-scripts-design.md`

## Global Constraints

- Hexagonal layout and DDD as in the root and package CLAUDE.md files; the domain never touches `fs`; folders kebab-case, files PascalCase named after their class; no barrels.
- `Result`/`Fail`, no throwing, no casts, no `any`; logic in class methods; `@Injectable()` everywhere in core-api with the DI biome-ignore comment.
- 100% coverage on every metric per package; AAA comments; `describe('happy path' | 'error handling')` in core-api, `Render | Behavior | Error handling` in the console.
- Every UI text in English and Portuguese (pt-PT, formal); light, dark and system themes; Windows, macOS and Linux paths.
- No vendor or product names in code, UI text or docs. The office never runs a script.
- Tests use the fake ACP agent only. Run core-api tests with `env -u AI_AGENT -u CLAUDECODE`.
- Limits (verbatim from the spec): name kebab-case, at most 64 characters; description at most 300 characters; usage at most 300 characters; text at most 100 KB, no NUL, valid UTF-8; at most 3 proposals per task; at most 30 scripts listed in a first prompt.
- Layout: `~/.cubo/floors/<floorId>/scripts/<file>` and `~/.cubo/global/scripts/<file>`; folders named by floor id.
- Gate, from the root: `npm run lint`, `npm run typecheck`, `npm run test:coverage`, `npm run build`.

## Review Focus

1. **A staged path that escapes** (`.cubo/scripts/../../.env`, an absolute path, a symlink out of the folder) → refused, nothing read. Test in Task 3 (model) and Task 5 (tool, through `WorkspaceFiles`, which already refuses paths out of the workspace).
2. **A binary, huge or non-UTF-8 file** proposed → refused with the limit named, no proposal saved. Test in Task 4.
3. **Paths with spaces** (Windows `C:\Users\Ana Lima\.cubo\…`, macOS home with a space) in `usage` → `{path}` is replaced by a double-quoted path. Test in Task 3.
4. **Setting a script global while another floor has a script of that name**, and moving it back to its floor while that floor has one → refused, naming the floor. Test in Task 4.
5. **A kept script's file deleted by hand** → shown as missing, left out of the first-prompt list, its text read answers not found; removing it still succeeds. Test in Task 4.

---

### Task 0: Land the session's earlier changes

The working tree holds the uncommitted teamwork sizing, turn watch and `SCRIPTS_SECTION` changes this plan builds on.

- [ ] **Step 1:** Ask the user to commit those changes (one commit) before starting. Do not commit without their yes.
- [ ] **Step 2:** Create a branch for this work from that commit, e.g. `feature/kept-scripts`.

---

### Task 1: The contract

**Files:**
- Create: `packages/contract/src/kernel/KeptScripts.ts`
- Modify: `packages/contract/src/contract/OfficeSnapshot.ts` (add `scripts` to the snapshot, `KeptScriptView` type next to `NotebookEntryView`)
- Modify: `packages/contract/src/contract/Commands.ts` (five commands next to `notebook.*`)
- Test: `packages/contract/src/kernel/KeptScripts.unit.test.ts`

**Interfaces:**
- Produces (kernel): `SCRIPT_SCOPES = ['floor', 'global'] as const`, `type ScriptScope`; `MAX_SCRIPT_NAME = 64`, `MAX_SCRIPT_DESCRIPTION = 300`, `MAX_SCRIPT_USAGE = 300`, `MAX_SCRIPT_BYTES = 100 * 1024`, `MAX_SCRIPT_PROPOSALS = 3`, `MAX_LISTED_SCRIPTS = 30`, `SCRIPT_STAGING = '.cubo/scripts'`, `SCRIPT_PATH_TOKEN = '{path}'`; `type ScriptSource = EntrySource` (reuse from `kernel/Notebook.ts`); a `KeptScriptNames` class with `isName(text: string): boolean` (kebab-case regex `^[a-z0-9]+(?:-[a-z0-9]+)*$`, length ≤ 64).
- Produces (snapshot): `KeptScriptView = { id, floorId, scope: ScriptScope, name, file, description, usage, source: ScriptSource, kept: boolean, replaces?: string, path?: string (kept only: the full path), missing: boolean, createdAt, updatedAt }`; `OfficeSnapshot.scripts: readonly KeptScriptView[]`.
- Produces (commands): `'scripts.keep': { scriptId }`, `'scripts.update': { scriptId, name, description, usage }`, `'scripts.drop': { scriptId }`, `'scripts.remove': { scriptId }`, `'scripts.setScope': { scriptId, scope }` (zod: `name` with `.max(64)`, `description` `.max(300)`, `usage` `.max(300)`, `scope` `z.enum(SCRIPT_SCOPES)`).
- Produces (read): `ScriptText = { readonly text: string }`.

- [ ] **Step 1: Write the failing test** `KeptScriptNames` accepts `db-report`, `a1`, a 64-character name; refuses `Db-Report`, `db_report`, `-db`, `db-`, `db--report`, `''` and a 65-character name.
- [ ] **Step 2: Run** `cd packages/contract && npx vitest run src/kernel/KeptScripts.unit.test.ts` → FAIL (module not found).
- [ ] **Step 3: Implement** `KeptScripts.ts`, the snapshot type and the commands as listed above.
- [ ] **Step 4: Run** the test → PASS; `npx tsc -p tsconfig.json --noEmit` in `packages/contract`, `packages/core-api` and `packages/console` → the two apps fail only where `OfficeSnapshot.scripts` is not built yet (fixed in Tasks 6 and 8).
- [ ] **Step 5: Commit** `feat(contract): kept scripts view, commands and limits`.

---

### Task 2: The data folder by floor, and the script files port

**Files:**
- Modify: `packages/core-api/src/app/office-data-folder/OfficeDataFolder.ts`
- Create: `packages/core-api/src/domain/models/KeptScript.ts` (the record type and `ScriptPlace`)
- Create: `packages/core-api/src/domain/ports/KeptScriptFiles.ts`
- Create: `packages/core-api/src/adapters/node-kept-script-files/NodeKeptScriptFiles.ts`
- Modify: `packages/core-api/src/app/providers/adapters.providers.ts`
- Test: `OfficeDataFolder` unit test (existing file, add cases), `NodeKeptScriptFiles.unit.test.ts` (on a temp folder)

**Interfaces:**
- Produces: `OfficeDataFolder.floorPath(floorId: string, ...segments: string[]): string` → `<root>/floors/<floorId>/…`; `OfficeDataFolder.globalPath(...segments: string[]): string` → `<root>/global/…`.
- Produces (model): `type ScriptPlace = { readonly scope: 'floor'; readonly floorId: string } | { readonly scope: 'global' }`; `type KeptScript = { id, floorId, scope, name, file, description, usage, source, kept, replaces?, text?, stagedPath?, taskId?, createdAt, updatedAt }` (`text`, `stagedPath` and `taskId` only while `kept` is false).
- Produces (port, abstract class): `KeptScriptFiles` with
  - `pathOf(place: ScriptPlace, file: string): string`
  - `write(place, file, text): Promise<Result<void, StorageFailure>>` (creates the folder)
  - `read(place, file): Promise<Result<string, StorageFailure | FileNotFoundFailure>>`
  - `move(from: ScriptPlace, fromFile: string, to: ScriptPlace, toFile: string): Promise<Result<void, StorageFailure>>`
  - `remove(place, file): Promise<Result<void, StorageFailure>>` (a file already gone is Ok)
  - `exists(place, file): Promise<boolean>`
  - `removeFloor(floorId: string): Promise<Result<void, StorageFailure>>` (removes `floors/<floorId>` whole)
- Consumes: `FileNotFoundFailure` and `StorageFailure` from `domain/models`.

- [ ] **Step 1: Write the failing tests:** `floorPath('f1', 'scripts')` ends with `floors/f1/scripts` and `globalPath('scripts')` with `global/scripts` (use `path.join` in the expectation so Windows separators pass); the adapter writes then reads back `print('é')`, moves a file from a floor to global, removes it twice without failure, answers `exists` false after removal, and `removeFloor('f1')` leaves `global/scripts` intact.
- [ ] **Step 2: Run** `cd packages/core-api && env -u AI_AGENT -u CLAUDECODE npx vitest run src/adapters/node-kept-script-files src/app/office-data-folder` → FAIL.
- [ ] **Step 3: Implement** the two folder methods, the model types, the port and `NodeKeptScriptFiles` (UTF-8, `mkdir -p` before writes, `rename` for moves); bind `{ provide: KeptScriptFiles, useClass: NodeKeptScriptFiles }` in `adapters.providers.ts`.
- [ ] **Step 4: Run** the tests → PASS.
- [ ] **Step 5: Commit** `feat(core-api): data folder by floor and kept script files`.

---

### Task 3: The kept-scripts rules (domain model)

**Files:**
- Create: `packages/core-api/src/domain/models/KeptScripts.ts`
- Create: `packages/core-api/src/domain/models/InvalidKeptScriptFailure.ts`, `KeptScriptNotFoundFailure.ts`
- Modify: `packages/core-api/test/TestModels.ts` (add `keptScripts`), `packages/core-api/src/app/providers/models.providers.ts`
- Test: `packages/core-api/src/domain/models/KeptScripts.unit.test.ts`

**Interfaces:**
- Produces: `KeptScripts` (`@Injectable`, `constructor(private readonly names: KeptScriptNames)`; bind `KeptScriptNames` in `models.providers.ts` the way the kernel classes `Tokens` and `Attachments` are bound) with
  - `readProposal(input: { path: string; name: string; description: string; usage: string }): Result<{ stagedPath: string; name: string; extension: string; description: string; usage: string }, InvalidKeptScriptFailure>` — `stagedPath` must be relative, under `SCRIPT_STAGING`, with no `.` or `..` segment and no backslash; `extension` is the file's extension, letters and digits only, required; description and usage trimmed, non-empty, within limits; `usage` must contain `{path}`.
  - `readText(bytes: Uint8Array): Result<string, InvalidKeptScriptFailure>` — ≤ `MAX_SCRIPT_BYTES`, no NUL, valid UTF-8 (`new TextDecoder('utf-8', { fatal: true })`).
  - `fileOf(name: string, extension: string): string` → `${name}.${extension}`.
  - `placeOf(script: Pick<KeptScript, 'scope' | 'floorId'>): ScriptPlace`.
  - `visibleOn(scripts: readonly KeptScript[], floorId: string): readonly KeptScript[]` — kept scripts of the floor plus global ones, oldest `createdAt` first.
  - `matching(scripts, floorId, name): KeptScript | undefined` — the kept script with that name visible on the floor.
  - `scopeClash(scripts, script: KeptScript, to: ScriptScope): string | undefined` — the id of the floor whose own script blocks the move (to `global`: any other floor's kept floor-scoped script with the name; to `floor`: that floor's kept script with the name), else undefined.
  - `scriptsBlock(scripts: readonly { name: string; description: string; usage: string; path: string }[]): string` — empty string for none; else the header line `[Kept scripts: run one of these instead of redoing its work]`, one line per script `- <name>: <description> Run: <usage with {path} replaced>`, then a blank line; `{path}` replaced by `"<path>"` when the path has a space, else the bare path; at most `MAX_LISTED_SCRIPTS` (the newest kept win), printed oldest first.

- [ ] **Step 1: Write the failing tests** (AAA, `happy path` / `error handling`): a valid proposal reads back trimmed; each refusal (path outside staging, `..` segment, absolute path, backslash, no extension, extension `m js`, bad name, empty or 301-character description, usage without `{path}`); `readText` refuses 102 401 bytes, a NUL, and bytes `0xff 0xfe`; `scriptsBlock` with a path `C:\Users\Ana Lima\.cubo\global\scripts\x.ps1` gives `Run: pwsh "C:\Users\Ana Lima\.cubo\global\scripts\x.ps1"`; 31 scripts list 30 without the oldest; `visibleOn` leaves out another floor's scripts and proposals; `scopeClash` both directions.
- [ ] **Step 2: Run** `env -u AI_AGENT -u CLAUDECODE npx vitest run src/domain/models/KeptScripts.unit.test.ts` → FAIL.
- [ ] **Step 3: Implement** `KeptScripts` and the two failures (`InvalidKeptScriptFailure(message)`, `KeptScriptNotFoundFailure(scriptId)`, extending `Failure` like `InvalidNotebookEntryFailure`).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(core-api): kept script rules`.

---

### Task 4: The repository and `KeptScriptsService`

**Files:**
- Create: `packages/core-api/src/repositories/kept-scripts-repository/KeptScriptsRepository.ts`, `JsonKeptScriptsRepository.ts` (file `scripts.json`, `JsonFileRepository<KeptScript>`, like `JsonNotebookRepository`)
- Create: `packages/core-api/src/domain/services/kept-scripts-service/KeptScriptsService.ts`
- Modify: `packages/core-api/src/app/providers/people.providers.ts` (beside `NotebookService`; the repository pair where `NotebookRepository` is bound), `packages/core-api/src/app/office-loading/OfficeLoading.ts` (call `this.scripts.load()` beside `this.notebook.load()`), `packages/core-api/test/TestOffice.ts`
- Test: `KeptScriptsService.unit.test.ts`, provider list test counts

**Interfaces:**
- Consumes: `KeptScripts` (Task 3), `KeptScriptFiles` (Task 2), `WorkspaceFiles` (existing port: `read(root, path)` and `remove(root, path)`), `TaskTerminalAccess.seat(taskId)` for the task's folder (`seat.cwd`), `TaskJournal`, `KeptScriptsRepository`, `IdGenerator` (new id kind `'script'`; add it to `IdKind` in `domain/models/IdKind.ts`), `OfficeEvents`, `Clock`.
- Produces: `KeptScriptsService` with
  - `load(): Promise<Result<void, StorageFailure>>` (reads records, checks each kept file with `exists`)
  - `list(): readonly KeptScript[]`, `isMissing(scriptId): boolean`, `pathOf(script: KeptScript): string | undefined` (kept only)
  - `propose(taskId: string, input: { path; name; description; usage }, personName?: string): Promise<Result<KeptScript, Failure>>`
  - `keep(scriptId)`, `update(scriptId, { name, description, usage })`, `drop(scriptId)`, `remove(scriptId)`, `setScope(scriptId, scope)`: `Promise<Result<…, InvalidKeptScriptFailure | KeptScriptNotFoundFailure | StorageFailure>>`
  - `text(scriptId): Promise<Result<string, KeptScriptNotFoundFailure | StorageFailure>>` (a proposal's stored text, or the kept file)
  - `open(task: Pick<Task, 'floorId'>): string` (the block, from `visibleOn` minus missing, through `scriptsBlock`)
  - `removeFloor(floorId): Promise<void>` (drops the floor's records and proposals, `files.removeFloor`)
- Behaviour pinned by the spec: `propose` refuses a 4th proposal of a task; reads the staged file now and stores its text; a name matching `matching(...)` sets `replaces`; scope starts `floor`. `keep` of a proposal writes the file then saves `kept: true` without `text`; with `replaces`, overwrites the old file (renaming if the extension changed), updates the old record's description, usage and `updatedAt`, and removes the proposal record. `keep` and `drop` then remove the staged file through `WorkspaceFiles.remove(seat.cwd, stagedPath)` when the task still has a seat, ignoring a failure (keep `stagedPath` on the proposal record for this). `update` of a kept script with a new name moves its file; a name already visible on the floor refuses. `setScope` refuses on `scopeClash`, naming the floor in the message, else moves the file. `remove` deletes the file, then the record. Every change publishes `office.changed`.

- [ ] **Step 1: Write the failing tests** with an in-memory repository, a fake `KeptScriptFiles` (a `Map` keyed by `pathOf`), a mocked `WorkspaceFiles` and seat: propose → keep → `open` lists it; the 4th proposal is refused; a proposal of a too-large or binary file is refused (Review Focus 2); a new version keeps the id and replaces the text; `setScope('global')` refused while floor `f2` has `db-report`, and back to `floor` refused while its floor has one (Review Focus 4); a file deleted from the fake shows `isMissing` after `load`, is left out of `open`, `text` answers not found, `remove` succeeds (Review Focus 5); `removeFloor` drops floor scripts and keeps global ones; a failing file write keeps nothing.
- [ ] **Step 2: Run** `env -u AI_AGENT -u CLAUDECODE npx vitest run src/domain/services/kept-scripts-service` → FAIL.
- [ ] **Step 3: Implement** the repository pair, the service and the provider bindings.
- [ ] **Step 4: Run** → PASS; update provider-count tests (they assert the number of providers per area).
- [ ] **Step 5: Commit** `feat(core-api): kept scripts service`.

---

### Task 5: The `scripts_propose` tool

**Files:**
- Create: `packages/core-api/src/communication/tools/script-tools/ScriptTools.ts`
- Modify: `packages/core-api/src/communication/tools/task-toolbox/TaskToolbox.ts`, `packages/core-api/src/app/providers/tools.providers.ts`
- Test: `ScriptTools.unit.test.ts`, `TaskToolbox.unit.test.ts`

**Interfaces:**
- Consumes: `KeptScriptsService.propose` (Task 4), `TaskJournal`, `StaffRepository` (the person's name, as `NotebookTools` does).
- Produces: tool `scripts_propose`, input `z.object({ path, name, description, usage })` with `.describe` texts; description text: "Proposes keeping a script you wrote, so later tasks on this floor run it instead of redoing its work. Write it first in .cubo/scripts/ in your folder (ignored by git). Use it for a script worth running again; one that belongs to the project goes in the repository instead. It waits for the user; at most 3 per task." Success answer: `Proposed. The user keeps, edits or drops it with your work.` Refusals as `ToolRefusal('Not proposed: <why>')`.
- `TaskToolbox.toolsFor` leaves out `scripts_*` tools when the task's agent type has `mayRun === false`.

- [ ] **Step 1: Write the failing tests:** the tool proposes and answers the success text; a refusal from the service comes back as `Not proposed: …`; `.cubo/scripts/../../.env` is refused (Review Focus 1); the toolbox gives `scripts_propose` to a type that may run commands and not to one with `mayRun: false`.
- [ ] **Step 2: Run** `env -u AI_AGENT -u CLAUDECODE npx vitest run src/communication/tools/script-tools src/communication/tools/task-toolbox` → FAIL.
- [ ] **Step 3: Implement** `ScriptTools extends ToolFamily` and the toolbox wiring.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** `feat(core-api): scripts_propose tool`.

---

### Task 6: Commands, the text read and the snapshot

**Files:**
- Create: `packages/core-api/src/communication/controllers/scripts/scripts.controller.ts` (commands), `script-text.controller.ts` (`@Controller('api/scripts/:scriptId/text')`, `@Get()`, `SafeParams` with a `ScriptParams` zod schema in `id-params.schema.ts`)
- Modify: `packages/core-api/src/domain/services/office-queries/OfficeQueries.ts` (snapshot `scripts`), the communication providers list
- Test: controller unit tests with `createTestingApp` and supertest; `OfficeQueries.unit.test.ts`

**Interfaces:**
- Consumes: `KeptScriptsService` (Task 4).
- Produces: the five commands answering through `commandResult(settled(...))` like `NotebookController`; `GET /api/scripts/:scriptId/text` → `200 { text }`, `404` for `KeptScriptNotFoundFailure`, `500` for `StorageFailure` (`failureView`); snapshot `scripts` = `list()` mapped to `KeptScriptView` with `path` for kept ones and `missing`, never `text`.

- [ ] **Step 1: Write the failing tests:** each command calls the service and maps a failure; the read answers 200 / 404 / 500; the snapshot carries a proposal without `text` and a kept script with `path`.
- [ ] **Step 2: Run** the controller and queries tests → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS; `npx tsc -p tsconfig.json --noEmit` in core-api → clean.
- [ ] **Step 5: Commit** `feat(core-api): kept scripts commands, text read and snapshot`.

---

### Task 7: First prompt, floor removal, and what agents are told

**Files:**
- Modify: `packages/core-api/src/domain/services/task-runner/TaskRunner.ts` (constructor gets `KeptScriptsService`; `takeTurn` builds `${notebook}${scripts}${rules}${prompt}` where `scripts = opening ? this.scripts.open(task) : ''`)
- Modify: `packages/core-api/src/domain/services/floors-service/FloorsService.ts` (`close` calls `await this.scripts.removeFloor(floorId)` right after `this.floors.remove`)
- Modify: `packages/core-api/src/domain/models/Instructions.ts` (`SCRIPTS_SECTION` last rule)
- Modify: both `TestTaskRunner` construction sites (`TaskRunner.unit.test.ts`, `test/TestOffice.ts`) and the `FloorsService` ones
- Test: `TaskRunner.unit.test.ts`, `FloorsService.unit.test.ts`, `Instructions.unit.test.ts`

**Interfaces:**
- Consumes: `KeptScriptsService.open`, `removeFloor` (Task 4).
- Produces: the new `SCRIPTS_SECTION` rule text, replacing its last bullet:
  - `- A script worth running again → say so in your reply. One that belongs to the project (its own tooling, which the team would use) → suggest it for the repository, as a change the user reviews. One that is this floor's own helper → write it in .cubo/scripts/ in your folder and propose keeping it with scripts_propose. A kept script takes its inputs as arguments: no paths of your own folder, no secrets written in.`
  - `- Your task starts with the kept scripts, when the floor has any. One that fits → run it instead of writing it again. One that almost fits → run it, or propose a new version under the same name.`

- [ ] **Step 1: Write the failing tests:** a first prompt starts with the notebook block then the kept-scripts block (fake service returning a fixed block); a later prompt has neither; closing a floor calls `removeFloor` with its id; `SCRIPTS_SECTION` names `scripts_propose` and `.cubo/scripts/`.
- [ ] **Step 2: Run** the three test files → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** → PASS; run the whole core-api suite with coverage: `env -u AI_AGENT -u CLAUDECODE npx vitest run --coverage` → 100%.
- [ ] **Step 5: Commit** `feat(core-api): kept scripts in first prompts and agent instructions`.

---

### Task 8: The console

**Files:**
- Modify: `packages/console/src/domain/ports/OfficeClient.ts` (`scriptText(scriptId: string): Promise<Result<ScriptText, OfficeFailure>>`), `src/adapters/http-office-client/HttpOfficeClient.ts` (GET `/api/scripts/${encodeURIComponent(id)}/text`, schema in `ResponseSchemas`), `test/FakeOfficeClient.ts`, `test/fixtures.ts` (`scripts: []`)
- Create: `packages/console/src/ui/pages/rules/ScriptsTab.tsx`, `packages/console/src/ui/pages/rules/KeptScriptCard.tsx` (shared with the review packet), their tests
- Modify: `src/ui/pages/rules/RulesSection.tsx` (tab `scripts` after `notebook`), `src/ui/pages/review/ReviewPacket.tsx` (a "Scripts to keep" section after the notebook proposals, for the task's proposals), `src/ui/i18n/en.ts`, `src/ui/i18n/pt.ts`
- Test: `ScriptsTab.test.tsx`, `KeptScriptCard.test.tsx`, `ReviewPacket.test.tsx`, `HttpOfficeClient` test

**Interfaces:**
- Consumes: `OfficeSnapshot.scripts`, the five commands through `OfficeStore.run`, `scriptText`.
- Produces: `KeptScriptCard({ script }: { script: KeptScriptView })`: name, description, usage, source and date, scope badge ("This floor" / "Every floor" — `Este piso` / `Todos os pisos`), a "Missing" badge, a "New version of <name>" note (with "keeping it changes it on every floor" when the replaced script is global), a "Show code" toggle that loads `scriptText` and shows it monospace in a scrollable block, and actions: Keep / Edit / Drop for proposals; Edit / set scope / Remove (with confirmation) for kept ones. Edit opens a dialog with name, description and usage. Refusals show through `CommandRefusals`.

- [ ] **Step 1: Write the failing tests:** the Scripts tab lists proposals first, then kept scripts with their scope; Show code loads and shows the text (FakeOfficeClient); Keep, Drop, Remove and set scope run the right commands; the review packet shows a task's script proposals; both languages render (switch to `pt` in one test).
- [ ] **Step 2: Run** `cd packages/console && npx vitest run src/ui/pages/rules src/ui/pages/review` → FAIL.
- [ ] **Step 3: Implement**, following `NotebookTab.tsx` and `NotebookEntryCard` patterns and the shadcn-style primitives.
- [ ] **Step 4: Run** → PASS; `npx vitest run --coverage` → 100%; check light and dark in the browser preview.
- [ ] **Step 5: Commit** `feat(console): kept scripts in the review packet and the Rules page`.

---

### Task 9: Docs and the gate

**Files:**
- Modify: `docs/FEATURES.md` (a row `R22 Kept scripts` after `R21`, counts in Totals: R 22, All 170), `README.md` (one line in the feature list, after the scripting rule's)

- [ ] **Step 1:** Write the rows: what the user sees (proposals in review, the Scripts tab, the list in first prompts, `~/.cubo/floors/<id>/scripts` and `~/.cubo/global/scripts`) and how (`KeptScriptsService`, `scripts_propose`, `KeptScriptFiles`, `GET /api/scripts/:id/text`).
- [ ] **Step 2: Run the gate** from the root: `npm run lint`, `npm run typecheck`, `env -u AI_AGENT -u CLAUDECODE npm run test:coverage`, `npm run build` → all pass, 100% everywhere.
- [ ] **Step 3: Commit** `docs: kept scripts`.
