# Kept scripts

Date: 2026-12-19

## Intent

Agents now write a short script for deterministic work (reading, filtering, counting, converting or checking many rows,
files or records) and read only its result, instead of pulling raw data through the model (`SCRIPTS_SECTION` in
`Instructions.ts`). Running a script is much faster and cheaper than the model doing the work. Many of these scripts
answer questions that come back: the same database report, the same log check, the same conversion. Today the script
is thrown away at the end of the task, and the next task writes it again.

The user wants agents to **suggest keeping** a script that is worth running again. With the user's agreement it is
kept **in Cubo's own folder** (`~/.cubo`, the office data folder), not in the repository, and later tasks know it exists
and run it instead of redoing the work. A script that belongs to the project itself can still go in the repository, as
a normal change.

## Goals

- An agent proposes keeping a script it wrote, with the office tool `scripts_propose`: the file, a name, what it does,
  and how to run it.
- The proposal waits for the user, like a notebook proposal: they see the code and keep it, edit its details, or drop
  it. Nothing is kept without their yes.
- A kept script lives as a file in the office data folder, outside every repository.
- Every new task on the floor starts with a short list of the kept scripts (name, one line, how to run it with its full
  path), so its agent runs one instead of writing it again.
- The user sees a floor's kept scripts in one place, reads their code, edits their details, puts one on every floor or
  back on its own, and deletes them. Deleting a script removes its file.
- Agents still choose where a script belongs: the repository when it is part of the project (its own tooling, which the
  team would use), a kept script when it is the floor's own helper for questions that come back.

## Non-goals

- The office running scripts. Agents run kept scripts with their own tools, in their own permission flow, exactly like
  any other command (see the root CLAUDE.md: no office scripting language or script runner).
- Editing a script's code in the console. A changed version comes from an agent, as a new proposal with the same name
  (see "A new version").
- Scripts of several files, or with their own dependencies installed by the office. A kept script is one text file; it
  may use what the machine or the project already has.
- Counting how often a script is run, or flagging unused ones. Agents' commands are not parsed to find script runs.
- Sharing scripts between offices or machines, or syncing them into a repository.

## Anti-goals

- A script kept without the user's yes, or one that changes after they saw it: what is kept is exactly the text they
  saw in the proposal.
- Scripts landing in the repository behind the user's back (for example through the harness folder sync).
- Naming any vendor or product in code, UI text or docs; depending on one harness's features.
- A script whose name or path escapes its folder.
- The first prompt of every task growing without bound: the list stays short (see "The list in the first prompt").

## Constraints

- Hexagonal layout, `Result`/`Fail`, 100% coverage, English and Portuguese, light/dark/system themes, Windows, macOS and
  Linux, as the root and package CLAUDE.md files say.
- File access goes through ports and adapters (the domain never touches `fs`).
- Tests use the fake ACP agent only.

## Approaches

Three ways were considered:

- **A. Kept scripts, a small feature of their own (chosen).** A propose tool, office storage in the data folder, a list
  in the first prompt, a place in the console. The most work, but the only one that keeps scripts out of the
  repository, waits for the user's yes before anything is kept, and is easy to see and clean up.
- **B. Kept scripts as skills.** Reuses the library and its UI, but the library is synced into the harness folder inside
  the project (`.claude`, `.agents`), so scripts end up in the repository, and skills are size-limited how-tos that
  agents cannot propose today.
- **C. A notebook entry pointing at a script the agent wrote into `~/.cubo` itself.** Almost no code, but the file is
  written before the user agrees, dropping the entry leaves the file behind, and nothing lists the scripts.

The user picked **A**.

## Design

### What a kept script is

A record per script, in a new repository (`scripts.json` in the data folder), and the script's text as a file:

- `id`, `floorId` (the floor it came from), `scope`: `floor` (only that floor, the default) or `global` (every floor,
  like a global app)
- `name`: kebab-case, at most 64 characters, unique among the scripts a task on the floor sees: the floor's own and the
  global ones (see "Names")
- `file`: the file name, `<name>.<extension>`; the extension is the one the agent's file had (`.mjs`, `.py`, `.sh`,
  `.ps1`…), letters and digits only
- `description`: what it does and when to use it, one or two sentences (at most 300 characters)
- `usage`: how to run it, as a command line with `{path}` standing for the script's full path and its arguments named,
  for example `node {path} <database file> <table>` (at most 300 characters)
- `text`: the script, kept in the record while it is a proposal (see below)
- `kept: boolean`, `source` (the task and person that proposed it, like a notebook entry's `EntrySource`), `createdAt`,
  `updatedAt`
- `replaces?`: the id of the kept script a proposal is a new version of

Limits: the text is at most 100 KB, contains no NUL character, and is valid UTF-8. A task proposes at most 3 scripts.

Where the files live follows the data folder's layout by floor (see "The data folder by floor"):
`~/.cubo/floors/<floorId>/scripts/<file>` for a floor's scripts and `~/.cubo/global/scripts/<file>` for scripts on every
floor.

### The data folder by floor

The user wants everything Cubo keeps in its data folder segregated by floor:

```
~/.cubo/
  floors/
    <floorId>/
      scripts/
      …            what else belongs to that floor
  global/
    scripts/
    …              what belongs to every floor
  …                office-wide files (settings, harnesses, …)
```

Kept scripts are the first data to use this layout. Two port-level helpers make it the way new data is placed: a floor's
folder (`floors/<floorId>/<area>`) and the global folder (`global/<area>`), on `OfficeDataFolder` or a small model next
to it. Folders are named by floor id, not by floor name: names change and can repeat, ids do not (the builder's call is
not open here). Removing a floor removes its whole `floors/<floorId>` folder.

Moving the data Cubo already keeps (per-floor browsers, copies, checkpoints, the JSON files) into this layout is **its
own project, designed next**. It needs no migration: the only user clears `~/.cubo` and starts fresh.

### Proposing (the agent)

A new MCP tool family `ScriptTools` with `scripts_propose`, available to every agent type whose people may run commands
(`mayRun !== false`, like `SCRIPTS_SECTION`). A sub-task's person may propose too, as with the notebook: they work on the
same floor.

Input: `path` (the script's file), `name`, `description`, `usage`.

Where the agent writes a script it means to keep (builder check, settled as the designer's call): in the staging folder
`.cubo/scripts/` of the task's folder, the same way attachments are staged in `.cubo/attachments`
(`FileAttachmentStore`), a folder that ignores itself in git. So the script never shows in the task's diff, and shipping
the task never commits it. `SCRIPTS_SECTION` tells agents so.

What it does:

1. Resolves `path` against the task's folder (its worktree, copy or the floor folder: the same `seat.cwd` the terminal
   tools use) and refuses any path outside its `.cubo/scripts/` staging folder.
2. Reads the file **now** and stores its text in the proposal. The task's folder may be a worktree or copy that goes
   away, and what the user keeps must be exactly what they saw.
3. Validates name, extension, description, usage, size and the per-task limit; a name already taken by a kept script on
   the floor (or a global one) makes the proposal a **new version** of it (`replaces`), not a refusal.
4. Answers "Proposed. The user keeps, edits or drops it with your work."

### Names

A task on a floor sees the floor's own scripts and the global ones, so a name is unique across those two sets (the
designer's call, settled after the builder check):

- A proposal whose name matches one of them is a **new version** of it (`replaces`), never a refusal and never a second
  script.
- A new version of a **global** script, proposed from any floor, says so plainly in the console ("New version of a
  global script: keeping it changes it on every floor"). The user decides when they keep it.
- `scripts.setScope` to `global` is refused while any floor has its own script of that name: that floor's tasks would
  see two scripts with one name. The console says which floor.
- `scripts.setScope` back to `floor` (the floor it came from) is refused while that floor has a script of that name.

### A new version

A proposal whose name matches a kept script carries `replaces`. Keeping it overwrites the kept script's file and
record (description, usage, text), keeping its id, scope and `createdAt`; the proposal record is removed. The console
shows it as "New version of <name>" with the old and new text side by side, or at least the new text with a note.

### Keeping, editing, dropping (the user)

Commands, like the notebook's: `scripts.keep`, `scripts.update` (name, description, usage only), `scripts.drop` (a
proposal), `scripts.remove` (a kept script: deletes record and file), `scripts.setScope` (`floor` | `global`).

- **Keep** writes the file into the scope's folder, then saves the record with `kept: true` and drops `text` from the
  record (the file is now the one copy). If the file cannot be written, nothing is kept and the failure is shown.
- **Rename** of a kept script renames its file, under the same name rules.
- **Keep** and **drop** delete the staging file in the task's folder when that folder is still there; a folder that is
  gone needs nothing. **Set scope** moves its file between folders; a name taken in the
  target scope refuses the move.
- **Remove** deletes the file, then the record.
- Removing a floor removes its floor-scoped scripts with its `floors/<floorId>` folder; global scripts stay.
- At start the office checks that each kept script's file is still there; one whose file is gone is shown as missing
  (like a broken notebook entry) and left out of the first-prompt list.

### The list in the first prompt

`TaskRunner` already starts a task's first prompt with the floor's notebook block (`NotebookService.open`). The kept
scripts add a second block right after it, built by a domain model method, for the scripts on the task's floor and those
on every floor, oldest first, so it reads the same from task to task and the prompt cache stays warm:

```
[Kept scripts: run one of these instead of redoing its work]
- db-report: Counts orders by status and month from an orders SQLite file. Run: node /Users/…/.cubo/floors/<id>/scripts/db-report.mjs <database file>
- …
```

`{path}` in `usage` is replaced by the script's full path, quoted when it has spaces. At most 30 scripts are listed (the
newest kept win when there are more, still printed oldest first); the console says when some are left out.

### What agents are told

`SCRIPTS_SECTION` changes its last rule: a script worth running again → say so, and either suggest it for the
repository when it is part of the project (a normal change the user reviews), or propose keeping it with
`scripts_propose` when it is the floor's own helper. Kept scripts take their inputs as arguments: no paths of the
task's own worktree or copy, no secrets written in. Before writing a script, look at the kept scripts list; a kept
script that almost fits → run it, or propose a new version under the same name.

### Where the user sees them

- **The review packet** (`ReviewPacket.tsx`) lists a task's script proposals next to its notebook proposals: name,
  description, usage, the code (collapsed, monospace, scrollable), and Keep / Edit / Drop. A new version says so.
- **A Scripts tab** on the floor's Rules page, next to Notebook (`RulesSection.tsx`): proposals waiting, then kept
  scripts with name, description, usage, scope ("This floor" / "Every floor"), who proposed it and when, a missing
  badge when the file is gone, and actions: view code, edit details, set scope, remove (with a confirmation).
- The snapshot carries the scripts' records **without any text**, with each kept script's full path and missing flag,
  so a refresh on every `office.changed` stays small (builder check, settled as the designer's call).
- The code is read on demand: an HTTP read (`GET /api/scripts/:id/text`, validated like the other reads) answers a
  proposal's stored text or a kept script's file. The review packet and the Scripts tab load it when the code is
  opened.

### Contract

`@cubo/contract`: the kept-script view in the snapshot (no text), the five commands and their zod inputs, the text read's
response, the limits as kernel constants. The console and core-api move together.

### Where the work starts

This work builds on the changes made before it in the same session (teamwork sizing, the turn watch and
`SCRIPTS_SECTION`), which land first, as their own commit. Kept scripts follow as their own change on top.

### Docs

`docs/FEATURES.md` gets a row in the Library or "A team that delivers" area; the README's feature list gets a line.

## Calls made after the builder check

- Scripts to keep are written in the task folder's git-ignored `.cubo/scripts/` staging folder, and the tool reads only
  from there.
- Names are unique across a floor's scripts plus the global ones; a matching name makes a new version, and a new version
  of a global script is flagged as changing every floor.
- The snapshot carries no script text; code is read on demand through one HTTP read.
- This work starts once the current session's changes are committed, as a change of its own.

## Left to the builder

- Exact class names and which existing pieces to extend (for example whether the file writes reuse an existing
  file-system adapter or get a new port), following the package CLAUDE.md files.
- The console layout details within the existing Rules page and review packet patterns.
- How the old and new text of a new version are shown, as long as the user sees the new text before keeping it.
