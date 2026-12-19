# Floor data layout: one folder per floor in the data folder

## Intent

Everything the office keeps about a floor should sit in one folder, `floors/<floorId>/`, inside the data folder
(`~/.cubo` by default, or `CUBO_HOME`). What every floor shares sits in `global/`.

The user wants two things from this:

- **Delete:** closing a floor deletes its folder, and with it everything the office kept about that floor. Today
  closing removes the floor's tasks and staff, but its notebook, rules, chats, transcripts, checkpoints, copies and
  browser profile stay behind in shared files and folders.
- **Copy:** the user can copy a floor's folder somewhere else as a backup of that floor *for this office*. Putting the
  folder back brings the floor back.

The copy is a backup, not an export. The floor folder holds only the floor's own data. The global items it points to
(agent types, skills, playbooks, harnesses, connectors) stay in `global/`, and a floor folder is not meant to work in
another Cubo.

## Goals

- Every record and file that belongs to one floor lives under `floors/<floorId>/`.
- Every record and file that belongs to the whole office lives under `global/`. Nothing else stays at the top of the
  data folder.
- The office finds its floors by listing `floors/` when it starts. There is no global list of floors.
- Closing a floor ends by deleting `floors/<floorId>/`.
- A floor folder copied out while the office was stopped, and copied back, brings the floor back on the next start:
  its tasks, people, chats, notebook, rules, apps, kept scripts, transcripts and checkpoints.
- The domain services keep their current shape. They still ask a repository for every task or every rule and filter
  by floor. The change is in how repositories and stores pick their files.

## Non-goals

- **No migration.** The user is the only user. They will empty their data folders and start fresh. Old top-level
  files (`tasks.json`, `transcripts/`, …) are ignored, not read and not moved.
- No "Export floor", "Import floor" or "Back up floor" command or screen. Copying is done by hand in the file manager.
- No moving a floor to another Cubo, and no carrying global items along with a floor.
- No change to the project folder a floor works in. Closing with "delete the folder" still also deletes the project
  folder, as today. This design is only about the data folder.

## Anti-goals

- A floor's own records or files left behind outside `floors/<floorId>/` after the floor is closed, and library
  items in `global/` that only the closed floor used.
- One floor's records written into another floor's folder.
- A copied-back floor that loads half: its tasks show but their transcripts are gone, or the reverse.
- An office that refuses to start because one floor's folder is damaged.

## Constraints

- Runs on Windows, macOS and Linux. Paths are built with `node:path` `join`. Folder names are floor and task ids,
  which are already safe file names (ids are generated, `id` in the contract).
- Hexagonal edges stay as they are: the domain sees ports and repository tokens; adapters do not import repositories.
- `Result`/`Fail`, no casts, no `any`, 100% coverage, AAA tests; the provider-count tests change when providers change.
- The paths come from `OfficeDataFolder`, which already has `floorPath(floorId, ...)` and `globalPath(...)` (added for
  kept scripts). `path(...)` stays only for code that joins under the data folder root on purpose; no store keeps a
  file at the root any more.

## The layout

```
<data folder>/
  global/
    settings.json  token  harnesses.json
    connectors.json  connector-secrets.json  skill-sources.json
    agent-types.json  skills.json  playbooks.json
    agent-type-seeds.json  skill-seeds.json  playbook-seeds.json
    hire-names.json  guard-rails.json
    rules.json            office-wide rules (no floorId)
    apps.json  apps/      office-wide apps and their homes
    scripts.json  scripts/   office-wide kept scripts (scripts/ already lives here)
    notices.json
    models/  deck-export/  scratch/  workshops/
  floors/
    <floorId>/
      floor.json          the floor record itself
      tasks.json  staff.json  chats.json  chat-transcripts/
      notebook.json  rules.json  acting.json  lead.json
      designs.json  apps.json
      scripts.json  scripts/    (scripts/ already lives here)
      usage.json  materialized.json
      browser/            the floor's browser profile (today browsers/<floorId>)
      tasks/
        <taskId>/
          transcript.json
          attachments.json
          checkpoints/    (today checkpoints/<taskId>)
          snapshots/      (today snapshots/<taskId>)
          copy/           (today copies/<taskId>)
          test-browser/   (today test-browsers/<taskId>)
```

`chats.json` is today's `floor-chats.json`, renamed now that it sits in a floor folder. Floor apps keep their files in
the project folder, as today; only global apps have a home under the data folder (`global/apps/`).

The rule for any record not listed: if it carries a floor id (directly, or inside its id, as `materialized.json`'s
`<floorId>:<home>` does), it goes in that floor's folder; if not, it goes in `global/`. `acting.json` (`ActingRecord`)
and `lead.json` (`LeadEntry`) both carry a required floor id.

Some kinds have both floor and office-wide records, and split between the floor's file and the global file:

- **Rules:** a rule with a `floorId` goes to its floor; one without goes to `global/rules.json`.
- **Apps:** keyed on the app's `global` flag, not its `floorId` (every app has one). A global app is in
  `global/apps.json` and keeps its home `floorId` as today.
- **Kept scripts:** keyed on scope, as the scripts folder already is. A global script is in `global/` with its home
  floor.

Global apps and global kept scripts stay when their home floor closes, exactly as today (`removeFloor` already keeps
kept global scripts). They belong to the office.

**Notices** have no floor id (some carry a task id) and stay in `global/notices.json`. My call: closing a floor drops
the notices of its tasks, so nothing of a closed floor shows up afterwards.

## Approaches considered

1. **The folder is the floor (picked).** As above. Deleting and copying are both just the folder, and there is no
   list that can drift from the folders. It costs the most rework: every task-keyed store has to find the task's
   floor.
2. **A global `floors.json` plus floor folders.** Same folders, but the global list stays. A folder put back is
   invisible until a "restore a floor" action re-adds it, and the list and the folders can disagree. Rejected for the
   drift and the extra action.
3. **Move only the bulky task folders.** Transcripts, checkpoints and copies go under the floor; the JSON files stay
   shared. Cheapest, but a copied folder misses the floor's tasks, people and chats, so it is not a backup. Rejected:
   it goes against why the user wants this.

The user picked 1.

## How it works

### Floor-split repositories

`JsonFileRepository` keeps one array in one file. A new repository base (working name `FloorSplitRepository<T>`)
implements the same `Repository<T>` port over many files:

- It is built with the file name (`tasks.json`) and a way to place a record: `placeOf(record): floorId | undefined`.
  `undefined` means the global file, for the kinds that have one.
- On first use it lists `floors/*/` and reads that file in each floor folder (plus the global file where there is
  one), and keeps an in-memory index of which file each id came from.
- `save(record)` writes only the file of the record's place. If a saved record's place changed (an app moved from a
  floor to global, a kept script changed scope), it is removed from the old file and written to the new one.
- `remove(id)` rewrites only the file the record was in.
- `list()` and `get(id)` answer from the index, as today.

Each `Json<X>Repository` whose records belong to floors extends this base instead of `JsonFileRepository`. The
abstract repository tokens and every domain service that uses them stay as they are.

Stores that are not repositories (`JsonUsageStore` with `load()`/`save(entries)`, the chat and task transcript
stores) get the same treatment behind their existing ports: usage entries are written to their floor's `usage.json`
and read back from all of them.

### The floors repository

`JsonFloorsRepository` lists `floors/*/floor.json`. `save(floor)` writes `floors/<id>/floor.json`, creating the folder.
The folder name is the floor's id: a `floor.json` whose `id` does not match its folder's name is skipped and logged,
so a folder copied in under another name cannot collide with a live floor.

`remove(floorId)` does not delete the folder by itself. Deleting is the last step of closing (below), so nothing is
lost if an earlier step fails.

### Task-keyed stores

Transcripts, attachments, checkpoints, snapshots, task copies and test browsers are keyed by task id today
(`load(taskId)`, `take(taskId)`, `drop(taskId)`, `open(taskId)`…). Under this layout each needs the task's floor to
build `floors/<floorId>/tasks/<taskId>/…`.

Decided (my call, after the builder check): each store method gains the floor, as a place
`{ floorId, taskId }` (working name `TaskPlace`) in place of the bare `taskId`. The caller always has the task, and so
its floor, at hand. A lookup from task id to floor does not work here:

- Attachments are kept before the task enters the journal (`TasksService` calls `attachments.keep` before
  `journal.save`), so a lookup would find no floor and the attachments would be lost.
- A lookup backed by `TaskJournal` would loop, because `TaskJournal` itself takes `TaskTranscriptStore`.

Chat transcripts are keyed by chat id today and get the same change: `{ floorId, chatId }`.

`TaskCopies` already takes a `TaskCopy`; the builder adds the floor to it or to `create`, whichever fits.

`FloorBrowsers` moves from `path('browsers', floorId)` to `floorPath(floorId, 'browser')`.

### Closing a floor

`FloorsService.close` today dismisses the floor's tasks, removes its staff, removes the floor, removes its kept
scripts, tidies worktrees, publishes `office.changed`, and only then calls `release()`, which stops the floor's
shells, browsers and chats. Two things must change:

- **Order.** Everything running on the floor (tasks, `release()`'s shells, browsers and chats, test browsers) stops
  first. Records are removed after that, and the folder is deleted last.
- **Who deletes the folder.** `KeptScriptFiles.removeFloor` already runs `rm -r` on `floors/<floorId>/`, early in
  close. Under this layout that would wipe the whole floor mid-close. The delete moves to one port that runs last
  (working name `FloorDataFolders.remove(floorId)`), and kept scripts stop deleting the folder.

Because floor-split repositories cache what they read, deleting the folder must also drop that floor's records from
every one of them; otherwise `list()` would keep showing the closed floor's notebook entries or rules. Each
floor-split repository and store registers with the folder remover (or exposes `forgetFloor(floorId)`), and the
remover calls them after the delete. Some of today's close steps (removing staff one by one) become redundant once
the folder goes, and the builder may simplify them. Nothing may hold a file in the folder when it is deleted. On
Windows a held file makes the delete fail: close then answers with the existing storage failure and the floor
is already gone from the office, so the user can retry the delete or remove the folder by hand. The builder decides
whether a failed delete is retried on the next start.

**Agent types, skills and skill sources it used (the user's decision: remove the floor-only ones).** Today closing
does not touch them (`FloorsService.close` never calls `FloorLibraryService`). From now on, closing a floor also tidies
the library in `global/`:

- An agent type that belongs to the floor (`floorId` is the closed floor) is removed.
- An item whose `floors` list holds the closed floor (agent types, skills, skill sources) has the floor taken out of
  the list. If no floor is left, the item is removed, as `removeSkill` already does when the last floor removes a
  skill. A skill source removed this way takes its synced entries with it, as removing a source does today.
- An item with no `floors` list (on every floor: the built-ins, older skills) is left alone.

Playbooks keep no list of floors (their `floors` is a kind filter) and are not touched.

This tidy runs with the other record removals, before the folder is deleted.

### Putting a folder back

The user stops the office, copies a floor folder into `floors/`, and starts it. The floor shows up with everything in
its folder. Nothing else is needed.

- **Global items it points to that no longer exist** (an agent type, skill, harness or connector removed while the
  floor was away): the floor still loads. Each reference behaves as it does today when that global item is removed
  while the floor is open. No new handling.
- **Agent types and skills only it used:** they were removed when the floor closed, so a restored floor no longer
  has them. Its staff of a removed type behave as staff do today when their type is gone. The user accepted this
  in exchange for a clean close.
- **Its project folder is gone or moved:** the floor loads and behaves as an open floor does today when its folder
  disappears.

### A damaged floor folder

If one floor's `floor.json` or one of its record files cannot be read, today's behaviour (a `StorageFailure` from the
whole repository) would stop the office because of one floor. Instead, the floor-split repositories skip a floor
folder whose file is unreadable and log which file failed; the other floors load. A missing file is not damage: it
reads as an empty list, as today.

## What is left to the builder

- The names: `FloorSplitRepository`, `TaskPlace`, `FloorDataFolders` are working names.
- `FloorBrowsers` and `AppsService` sit in the domain but import `OfficeDataFolder` directly today. The builder may
  leave that as it is or move the paths behind a port. This design does not require either.
- Whether to simplify close steps that the folder delete makes redundant.
- Whether a failed folder delete is retried on the next start.
- The order of the work. One way: the floor-split repository and the floors repository first, then each record kind,
  then the task-keyed stores, then close, then the global moves. Each step should leave the office working.
- Tests: an e2e test that opens a floor, runs a task with the fake ACP agent, stops the office, copies the floor
  folder out, closes the floor (folder gone, nothing of the floor left anywhere in the data folder), copies the
  folder back, starts the office, and finds the floor, its task and its transcript again.
- Docs: `docs/ARCHITECTURE.md` (where data lives), the README if it names data files, and `FEATURES.md` if a feature
  line covers closing a floor.

## Open questions

None left.
