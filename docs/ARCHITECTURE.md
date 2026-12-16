# Architecture

Cubo is a single Node process: a local web server and a React app it serves. The code follows the [jsfsi-core-typescript](https://github.com/jsfsi/jsfsi-core-typescript) guidelines:

- hexagonal architecture (domain, ports, adapters);
- domain-driven names;
- `Result`/`Fail` from `@jsfsi-core/ts-crossplatform` instead of thrown errors;
- typed `Failure` classes;
- no `any`, no casts;
- tests written first, with a 100% coverage gate.

```
src/
  shared/      Types both sides agree on
    kernel/      Value types: run modes, looks, transcript entries, agent activity
    contract/    The HTTP/WebSocket contract: commands (zod schemas), snapshot views, server events, folders
  server/      Node: the office itself
    domain/      Models (Floor, StaffMember, AgentType, Harness, Task…), their failures, ports, services
    application/ CommandRouter, OfficeQueries, OfficeEventHub, composition root
    adapters/    acp/ (agents), persistence/ (JSON files), http/ (Fastify), cli/, system/
    main.ts      Entry point: parse options, start the office, listen, open the browser
  web/         Browser: the React app
    domain/      OfficeState (pure reducers + selectors), the OfficeClient port, OfficeStore
    adapters/    HttpOfficeClient (jsfsi HttpSafeClient + zod), ServerEventStream (WebSocket with backoff)
    ui/          Pages, shell, drawer, dialogs, components, i18n, theme
```

## Server

**Domain.** Each aggregate is plain data with pure functions that return `Result`. For example, `addDepartment(floor, input)` returns `Result<Floor, InvalidDepartmentNameFailure | DepartmentNameTakenFailure>`. Services (`FloorsService`, `StaffService`, `TasksService`, `HarnessesService`…) load data through repository ports, apply those functions, save the result and publish `OfficeEvents`.

**Task lifecycle.** The task lifecycle lives in `TaskRunner`:

- **Statuses:** `queued → starting → working ⇄ waiting → idle/stopped/failed → closed`.
- **Limit:** `maxWorking` caps how many tasks run at once.
- **Assignment:** a task can go to a specific person, or to an agent type (with auto-hire).
- **Durability:** the `TaskJournal` writes transcripts in batches. On restart, `recover()` turns tasks that were mid-turn into `stopped` with an "interrupted" notice.

**Workspaces behind ports.** `TaskRunner.workspaceFor` gives a task its folder the first time it connects:

- **Git floor:** a worktree from `GitWorktrees` (the `Worktrees` port).
- **Any other floor:** an own copy from `NodeTaskCopies` (the `TaskCopies` port), made with Node's own file APIs and no `git` program. The copy lives in `<office>/copies/<task>/files` (copy-on-write through `COPYFILE_FICLONE` where the disk offers it), with tool folders such as `node_modules` and `.venv` linked (a junction on Windows) and `.git` left out. Beside it, `base.json` records a manifest of content hashes (`FolderSnapshot`), and `base/`, a `ContentStore`, keeps the base text of each file up to 512 KB.
- **Changes:** `FilesService` reads them for the Files tab and Review by hashing the copy against that manifest; a file whose size and time are unchanged is not hashed again.
- **Accept:** `ReviewDesk.ship` calls `TaskCopies.accept`. The pure `planAccept` and `mergeFile` (`domain/models/workspace/TaskCopy.ts`, with the diff3 line merge in `LineMerge.ts`) decide each file: take the task's, keep the floor's, write a merge, or report a conflict. Nothing is written while a conflict is left or a file is locked (one that cannot be opened for writing, as a Windows lock does); the packet keeps them for Review, where the user's picks come back with `tasks.ship`.
- **Too large:** a folder over `MAX_COPY_FILES` or `MAX_COPY_BYTES` fails with `CopyTooLargeFailure`. The task then works in place (`Task.inPlace`) with a notice, and a race on it is refused.
- **Release:** closing a task removes the copy.
- **Sub-tasks** work in their lead's worktree or copy (`ownFolder`).

**Checkpoints.** `FolderCheckpoints` chooses per folder: `GitCheckpoints` (a hidden git store) where the folder holds `.git`, else `ContentCheckpoints`, a content-addressed store in `<office>/snapshots/<task>` that keeps each turn's manifest and file objects. The content store leaves out and links the same folders as copies do.

**Agents behind a port.** The domain only knows the `AgentRuntime` / `AgentSession` ports: open a session, prompt, cancel, set mode or model, and receive activities and permission requests. `ACPAgentRuntime` implements them with the official `@agentclientprotocol/sdk`:

- one agent process per harness and launch command, shared by that harness's sessions (pooled);
- `session/new`, or `session/resume` / `session/load` when the agent supports them;
- run modes mapped to agent modes through each harness's mode map;
- translation of ACP session updates into the office's transcript entries, plans, usage and tool calls with diffs;
- terminal-based sign-in methods and an `auth_required` failure that surfaces as "needs sign-in".

**Automatic compaction.** `CompactingRuntime` decorates the `AgentRuntime` port: `createOffice` wraps the ACP runtime in it, so every session (a task's, a floor chat's, a workshop's) goes through it. Its `CompactingSession` watches the session's `usage` and `commands` activities and reads the limits from the settings on every check. Before a prompt over the between-turns limit it sends the harness's compact command as a turn of its own. When a turn passes the mid-turn limit it cancels the turn at the first safe point, compacts and sends a continue message, and `prompt()` resolves only when the agent's work is done. What the agent says during the compact turn, and the echo of the continue message, stay inside the decorator. It tells the office through three activities: `commands`, `compacting` and `compaction`. The task journal, the chats and the workshops keep these like any other activity.

`PermissionPolicy` decides which permission requests a run mode allows automatically. Everything else becomes a question for you.

A real ACP agent fixture (`src/server/test/fixtures/fake-acp-agent.ts`) drives the end-to-end tests, so they never touch real credentials.

**Application layer.**

- `CommandRouter` validates `POST /api/commands/:name` bodies against the shared zod schemas and returns `{ ok, value } | { ok: false, failure }`. Failures are serialised with their name and fields so the browser can translate them.
- `OfficeQueries` builds the snapshot.
- `OfficeEventHub` batches domain events every 50 ms into WebSocket messages. A structural change sends a full snapshot; task changes send only the changed tasks; new transcript entries go only to the tasks being watched.

**Office tools, browsers and chats.**

- Guard rails (`GuardRails`) are kept per floor; `TaskRunner` puts the task's rails ahead of each prompt.
- Repeats (`TaskRepeats`) live on the task (`Task.repeat`). A 2 s timer in `Office` sends each due run through `TasksService.send`; a check runs first through `ShellCheckCommands`.
- The office's MCP endpoint serves `colleagues_*`, `leads_*` (the floor director's: `leads_list`, `leads_message`, `leads_restart`; refused to anyone else), `guardrails_add`, `schedule_*`, `skills_*`, `terminal_*` and `web_*` tools. `TaskToolbox` gives each task only the tools its agent type uses (`officeToolsOf`). `SkillLibrary` keeps the office's skills (each a `SKILL.md`), seeds the built-ins once, and gives each person a "Your skills" section listing the skills of their type; `skills_read` returns one.
- `FloorBrowsers` runs a headless Chrome per floor over CDP (`ChromeBrowserEngines`). Tabs are screencast, about ten frames a second, to the dock. The `web_*` tools act on the same tabs through page scripts (`PageScripts`), which mark each element the agent may act on with a ref.
- `ChromeTestBrowsers` gives a task of a type with the `browser` tool a Chrome of its own. The task's session gets `@playwright/mcp` on it as the stdio MCP server `browser`. `PageScreen` follows its newest page, so the drawer can watch it.
- `FloorChats` holds read-only conversations about a floor. Each runs a session on the office harness in plan mode, with `readOnlyDecision` for permissions and a persona describing the floor. At most three idle agents stay open per floor. Their transcripts use the same `TranscriptBook` as tasks.

**HTTP.** The Fastify server provides:

- `GET /api/snapshot`
- `POST /api/commands/:name`
- `GET /api/tasks/:id/transcript` (a task's or a floor chat's, through `Conversations`)
- `GET /api/folders?path=`, for the folder picker
- `WS /api/events`
- the built web app, with an `index.html` fallback for client-side routes

`RequestGuard` enforces the bearer token and the loopback `Host` check (see the README's security model).

## Web

The browser side has the same hexagonal shape:

- **`OfficeStore`** applies server events to `OfficeState` with pure functions (`applyServerEvent`, `followTranscript`, …). React reads it through `useSyncExternalStore`, so there is no state library. When the connection comes back, the store reloads the transcripts you were watching.
- **`HttpOfficeClient`** extends jsfsi's `HttpSafeClient` and validates every response with zod. Network errors and refusals become `OfficeFailure`s carrying the server's failure view. `useCommand()` shows them as toasts in the reader's language.
- **IoC.** A small inversify-based `IoCContextProvider` / `useInjection` provides the store. jsfsi's own `ts-react` package was left out: it requires Firebase as a peer dependency, and its published dependencies point at a local `file:` path.
- **Routing and dialogs.** react-router holds the page (`/floors/:id`, `/floors/:id/tasks`, `/inbox`, `/agent-types`, `/harnesses`). The URL search holds the open drawer (`?person=&task=`), so links and the back button work. Dialogs are a typed union in `DialogsContext`.
- **Design system.** shadcn-style components on Radix + Tailwind 4, lucide icons and sonner toasts. The palette is teal/cyan, with Space Grotesk and Inter fonts. Avatars and the isometric office are hand-made SVG.
- **Languages.** English and Portuguese (Portugal) through i18next. Resources are typed, so a missing key in either language fails the typecheck. Numbers and dates follow the chosen language.
- **Theme.** `ui/theme/Theme.ts` paints light or dark before React mounts (no flash). "System" keeps following the OS setting live, and `color-scheme` makes native controls match.

## Desktop shell

`src/desktop/` is the desktop app ([decision 0001](decisions/0001-desktop-distribution.md)): an Electron main process
that only owns a tray icon and the server's lifecycle, and never opens a window.

- `application/DesktopShell` starts the server, opens the URL from its `Cubo is running at …` line once, and runs the
  tray menu (**Open Cubo**, **Quit**; pt-PT in `TrayLabels`). A second launch opens the browser. If the server ends
  by itself, the app shows its last error lines and quits.
- `adapters/process/ChildServerProcess` runs `dist/server/main.js --no-open` with the app's own executable and
  `ELECTRON_RUN_AS_NODE=1`, over an IPC channel. Quit closes the channel and the server stops cleanly on every OS
  (`process.on('disconnect')` in `src/server/main.ts`); after 5 s it is killed. `LoginShellPath` gives the server the
  user's terminal `PATH`, because apps started from the Finder or a launcher get a bare one.
- `adapters/electron/` and `main.ts` only call Electron and are left out of coverage; everything else is tested.
- Inside the server, `adapters/system/NodeRuntime` says how to run a Node script: `process.execPath`, plus
  `ELECTRON_RUN_AS_NODE=1` under Electron. The bundled Claude adapter, the MCP shim and the Playwright runs use it; the
  server drops the marker from its own environment so terminals and agents do not inherit it.
- `electron-builder.yml` packages it without an asar archive (the office starts programs from its `node_modules`) and
  signs the Mac app ad hoc, and `.github/workflows/release.yml` builds every package on each push to `main`, publishes
  a GitHub Release and updates the Homebrew tap from the cask in `packaging/homebrew/`.

## Agent types and harnesses

An agent type picks a harness only when the user wants it on one. Left out, it runs on **any harness**: its people run
on the office's own (*The office asks through* in Staffing), resolved by `harnessIdOf` each time a task, hand-over or
sub-task starts, so a change of the office's harness moves the type's next tasks with it. Stored data keeps the
`harnessId` it had, so the user's own types need no migration. The built-in types name no harness either:
`OfficeBootstrap` moves a stored built-in still on the harness every built-in once shipped with
(`EARLIER_BUILT_IN_HARNESS_ID`, Claude Code) to any harness, once and idempotently, before it upgrades or succeeds
built-ins; one the user moved to another harness keeps it, and a successor carries that choice over. The built-in
fingerprint covers only the description and instructions, so a built-in moved to any harness is still known as
shipped. The snapshot shows the
harness a type actually runs on and `anyHarness`, so the web reads one harness id either way. A harness counts as in use
by every type that runs on it, including those on any harness while it is the office's.

A type also needs only its instructions: given no title, `AgentTypeNamer` asks the office's model for a title and a
description (one-shot, through `OfficeOracle`), and takes the title from the instructions' first sentence when the
model cannot answer.

## Why a local web app

The first version targeted a desktop shell. After looking at [kandev](https://kandev.ai), which runs several ACP agents behind a web UI, it became a local web server instead:

- **Portability.** Node runs the same on Windows, macOS and Linux, and every OS has a browser. There are no per-OS native builds, signing or webview differences.
- **ACP is a process protocol.** Agents are stdio subprocesses (`npx`, `gemini`, `opencode`…). The server has to own them anyway; the UI only needs a socket to the server.
- **Distribution.** `npx cubo` (once published) is the whole install, and it can later be wrapped in a desktop shell (Tauri/Electron) without touching the core.
- **Remote use.** `--host` lets you run the office on a dev box and use it from a laptop, behind the token.

Windows specifics are handled in the adapters:

- `cross-spawn` launches `.cmd` shims such as `npx` and `gemini`;
- the folder browser lists drive letters as roots;
- the browser is opened with `cmd /c start`;
- floor paths accept `C:\…` and UNC paths.

## Not here yet

[FEATURES.md](FEATURES.md) lists every feature, row by row, as Done, Partial or Missing. Every row is Done.
