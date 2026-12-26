# Architecture

Cubo is a single Node process: a local NestJS server and the React app it serves, in npm workspaces under `packages/`. The code follows the [jsfsi-core-typescript](https://github.com/jsfsi/jsfsi-core-typescript) guidelines:

- hexagonal architecture (domain, ports, adapters);
- domain-driven names;
- `Result`/`Fail` from `@jsfsi-core/ts-crossplatform` instead of thrown errors;
- typed `Failure` classes;
- no `any`, no casts;
- tests written first, with a 100% coverage gate.

```
packages/
  contract/     @cubo/contract: what both sides agree on
    src/kernel/     value types and vocabulary: run modes, looks, transcript entries, agent activity, limits
    src/contract/   the HTTP/WebSocket contract: commands (zod schemas), snapshot views, server events, folders
  core-api/     @cubo/core-api: the office itself (NestJS on Express, @jsfsi-core/ts-nestjs)
    src/main.ts         entry: parse options, write the environment, AppFactory starts the office
    src/app/            AppModule, AppFactory, OfficeLifecycle (load, routines, stop), configuration, provider lists
    src/domain/         models (Floor, StaffMember, AgentType, Harness, Task…) and their failures, ports, services
    src/adapters/       ACP agents, Chrome, git, the file system, terminals, speech…, each in its own folder
    src/repositories/   abstract repository tokens and their JSON-file implementations
    src/communication/  controllers (commands and reads), the events gateway, the request guard, the MCP tools
  console/      @cubo/console: the React app (@jsfsi-core/ts-react)
    src/domain/         OfficeState and the model classes, ports, OfficeStore and the other services
    src/adapters/       HttpOfficeClient (jsfsi HttpSafeClient + zod), ServerEventStream (WebSocket with backoff)…
    src/ui/             AppBindings (composition root), pages, shell, drawer, dialogs, components, i18n, theme
  desktop/      @cubo/desktop: the Electron tray app
```

Each package has its own CLAUDE.md with how it is written; [decision 0003](decisions/0003-workspaces-and-nestjs.md)
records why the server moved to NestJS and the code into packages.

## Server

**Composition.** `AppModule` builds the office from the provider lists in `src/app/providers/` (adapters, tasks,
people, workplace, tools, communication, models): every class is `@Injectable()`, ports and repositories are abstract
classes bound to their adapter (`{ provide: Worktrees, useClass: GitWorktrees }`), and cycles between services go
through `forwardRef`. `OfficeLifecycle` loads the data in order (`OfficeLoading`), starts the routines
(`OfficeRoutines`: repeats, followed pull requests, idle people, blocked leads, slot samples) and, on the way out,
closes agents, terminals and browsers and flushes every write.

**Domain.** Each aggregate is plain data whose behaviour lives in model classes that return `Result`. For example, adding a department returns `Result<Floor, InvalidDepartmentNameFailure | DepartmentNameTakenFailure>`. Services (`FloorsService`, `StaffService`, `TasksService`, `HarnessesService`…) load data through repository ports, apply that behaviour, save the result and publish `OfficeEvents`.

**Workshops.** Every library entry a person writes — an agent type, a skill, a guard rail, a playbook, a connection or
a harness — can be written with an agent. `Workshops` opens a session of the office's harness in a scratch folder
(`global/workshops/<id>`); its agent writes one draft file (`AGENT.md`, `SKILL.md`, `RULE.md`, `PLAYBOOK.md`,
`CONNECTION.md` or `HARNESS.md`), and `OfficeWorkshopLibrary` saves that draft through the library service of its kind.
`WorkshopRules` tells the agent the format. For a playbook and a connection, `OfficeWorkshopLibrary.context` also gives
the agent the agent types a step or a connection may name.

A connection's and a harness's secrets never reach a workshop
([decision 0004](decisions/0004-secrets-never-reach-workshops.md)). The draft names them (a connection's `sign-in`, a
harness's `## Environment` names); `OfficeWorkshopLibrary.secretFields` turns those into the fields the dialog asks for,
and the user types the values at save (`workshops.save` with `secrets`), which go straight to the secret store. The
parsers refuse a draft that carries a secret in an address or command line (`SecretSigns`), a key the draft did not ask
for is refused, and a connection or harness whose address or command moves keeps no old secret.

Apps are not a workshop kind. An app is a folder with an `APP.md` and a page whose commands must be tried against the
project, so "Write with an agent" starts a task on the floor (`apps.create`) and "Change with an agent" starts one on
the app's floor (`apps.change`, `AppRules.buildChangeBrief`). The task edits the app's folder and installs it again with
`apps_install`, which updates the app of the same name and switches a changed command off until the user switches it
on.

**Where the office keeps its data.** Everything of a floor lives in one folder, `floors/<floorId>/`; what belongs to no floor lives in `global/`. Nothing else sits at the top of the data folder.

```
<data folder>/
  global/       settings.json, token, harnesses.json, connectors, skill-sources, agent-types, skills, playbooks,
                their seeds, hire-names, guard-rails, office-wide rules, apps and scripts, notices,
                models/, deck-export/, scratch/, workshops/
  floors/
    <floorId>/
      floor.json                  the floor record itself
      tasks.json  staff.json  chats.json  chat-transcripts/
      notebook.json  rules.json  acting.json  lead.json  designs.json  apps.json
      scripts.json  scripts/  tools.json  spec.json  spec-changes.json  usage.json  materialized.json
      browser/                    the floor's browser profile
      tasks/<taskId>/
        transcript.json  attachments.json
        checkpoints/  snapshots/  copy/  test-browser/
```

The office finds its floors by listing the folders of `floors/` that hold a `floor.json`. Any record that carries a floor id goes in that floor's folder; any that does not goes in `global/`. Closing a floor stops its work, removes its records, the notices of its tasks, its usage and the agent types, skills and skill sources only it had, then deletes its folder. To back a floor up, copy its folder while the office is stopped; copied back into `floors/`, the floor, its tasks and their transcripts return at the next start.

**Task lifecycle.** The task lifecycle lives in `TaskRunner`:

- **Statuses:** `queued → starting → working ⇄ waiting → idle/stopped/failed → closed`.
- **Limit:** `maxWorking` caps how many tasks run at once.
- **Assignment:** a task can go to a specific person, or to an agent type (with auto-hire).
- **Durability:** the `TaskJournal` writes transcripts in batches. On restart, `recover()` turns tasks that were mid-turn into `stopped` with an "interrupted" notice.

**Workspaces behind ports.** `TaskRunner.workspaceFor` gives a task its folder the first time it connects:

- **Git floor:** a worktree from `GitWorktrees` (the `Worktrees` port).
- **Any other floor:** an own copy from `NodeTaskCopies` (the `TaskCopies` port), made with Node's own file APIs and no `git` program. The copy lives in `<data>/floors/<floor>/tasks/<task>/copy/files` (copy-on-write through `COPYFILE_FICLONE` where the disk offers it), with tool folders such as `node_modules` and `.venv` linked (a junction on Windows) and `.git` left out. Beside it, `base.json` records a manifest of content hashes (`FolderSnapshot`), and `base/`, a `ContentStore`, keeps the base text of each file up to 512 KB.
- **Changes:** `FilesService` reads them for the Files tab and Review by hashing the copy against that manifest; a file whose size and time are unchanged is not hashed again.
- **Accept:** `ReviewDesk.ship` calls `TaskCopies.accept`. The pure `planAccept` and `mergeFile` (`domain/models/workspace/TaskCopy.ts`, with the diff3 line merge in `LineMerge.ts`) decide each file: take the task's, keep the floor's, write a merge, or report a conflict. Nothing is written while a conflict is left or a file is locked (one that cannot be opened for writing, as a Windows lock does); the packet keeps them for Review, where the user's picks come back with `tasks.ship`.
- **Too large:** a folder over `MAX_COPY_FILES` or `MAX_COPY_BYTES` fails with `CopyTooLargeFailure`. The task then works in place (`Task.inPlace`) with a notice, and a race on it is refused.
- **Release:** closing a task removes the copy.
- **Sub-tasks** work in their lead's worktree or copy (`ownFolder`).

**Checkpoints.** `FolderCheckpoints` chooses per folder: `GitCheckpoints` (a hidden git store) where the folder holds `.git`, else `ContentCheckpoints`, a content-addressed store in `<data>/floors/<floor>/tasks/<task>/snapshots` that keeps each turn's manifest and file objects. The content store leaves out and links the same folders as copies do.

**Agents behind a port.** The domain only knows the `AgentRuntime` / `AgentSession` ports: open a session, prompt, cancel, set mode or model, and receive activities and permission requests. `ACPAgentRuntime` implements them with the official `@agentclientprotocol/sdk`:

- one agent process per harness and launch command, shared by that harness's sessions (pooled);
- `session/new`, or `session/resume` / `session/load` when the agent supports them;
- run modes mapped to agent modes through each harness's mode map;
- translation of ACP session updates into the office's transcript entries, plans, usage and tool calls with diffs;
- terminal-based sign-in methods and an `auth_required` failure that surfaces as "needs sign-in".

**Automatic compaction.** `CompactingRuntime` decorates the `AgentRuntime` port: it injects `ACPAgentRuntime` and is bound as `AgentRuntime`, so every session (a task's, a floor chat's, a workshop's) goes through it. Its `CompactingSession` watches the session's `usage` and `commands` activities and reads the limits from the settings on every check. Before a prompt over the between-turns limit it sends the harness's compact command as a turn of its own. When a turn passes the mid-turn limit it cancels the turn at the first safe point, compacts and sends a continue message, and `prompt()` resolves only when the agent's work is done. What the agent says during the compact turn, and the echo of the continue message, stay inside the decorator. It tells the office through three activities: `commands`, `compacting` and `compaction`. The task journal, the chats and the workshops keep these like any other activity.

`PermissionPolicy` decides which permission requests a run mode allows automatically. Everything else becomes a question for you.

A real ACP agent fixture (`packages/core-api/test/fixtures/fake-acp-agent.mts`) drives the end-to-end tests, so they never touch real credentials.

**Communication.**

- `POST /api/commands/:name` is served by one controller per command group (`communication/controllers/<group>/`). `@CommandInput(name)` validates the body against the shared zod schema, and every answer is `{ ok, value } | { ok: false, failure }` with status 200 (`InvalidCommandFailure` from `CommandExceptionFilter`, `UnknownCommandFailure` from a fallback controller). Failures are serialised with their name and fields so the browser can translate them.
- `OfficeQueries` builds the snapshot.
- Agent types and skills an agent writes (`LibraryProposalsService`) are stored beside kept ones with a `proposal` mark naming the task; they are visible only to that task and its sub-tasks (`LibraryProposals.visibleTo`), capped to the author's permissions, and listed in the snapshot as `agentTypeProposals` / `skillProposals` until the user keeps or drops them. Skill folders are staged in `.cubo/proposals/skills/`.
- `OfficeEventHub` batches domain events every 50 ms into WebSocket messages. A structural change sends a full snapshot; task changes send only the changed tasks; new transcript entries go only to the tasks being watched.

**Office tools, browsers and chats.**

- Guard rails (`GuardRails`) are kept per floor; `TaskRunner` puts the task's rails ahead of each prompt.
- Repeats (`TaskRepeats`) live on the task (`Task.repeat`). A 2 s timer in `OfficeRoutines` sends each due run through `TasksService.send`; a check runs first through `ShellCheckCommands`.
- The office's MCP endpoint serves `colleagues_*`, `leads_*` (the floor director's: `floor_tasks`, `floor_message`, `floor_task_start`, `leads_restart`; refused to anyone else), `guardrails_add`, `schedule_*`, `skills_*`, `terminal_*` and `web_*` tools. `TaskToolbox` gives each task only the tools its agent type uses (`officeToolsOf`). `SkillLibrary` keeps the office's skills (each a `SKILL.md`), seeds the built-ins once, and gives each person a "Your skills" section listing the skills of their type; `skills_read` returns one.
- `FloorBrowsers` runs a headless Chrome per floor over CDP (`ChromeBrowserEngines`). Tabs are screencast, about ten frames a second, to the dock. The `web_*` tools act on the same tabs through page scripts (`PageScripts`), which mark each element the agent may act on with a ref.
- `ChromeTestBrowsers` gives a task of a type with the `browser` tool a Chrome of its own. The task's session gets `@playwright/mcp` on it as the stdio MCP server `browser`. `PageScreen` follows its newest page, so the drawer can watch it.
- `FloorChats` holds read-only conversations about a floor. Each runs a session on the office harness in plan mode, with `readOnlyDecision` for permissions and a persona describing the floor. At most three idle agents stay open per floor. Their transcripts use the same `TranscriptBook` as tasks.

**HTTP.** Nest controllers on Express provide:

- `GET /api/snapshot`
- `POST /api/commands/:name`
- `GET /api/tasks/:id/transcript` (a task's or a floor chat's, through `Conversations`)
- `POST /api/pair` (no token: the console swaps the one-time code of its link for the token and a console key) and `GET /api/pair/status`
- `GET /api/folders?path=`, for the folder picker
- `GET /api/raw-token?floorId=&workspaceId=`, the token the raw files of one workspace carry in their address (`/api/raw/<token>/<floor>/<workspace>/…`, `GET` and `HEAD` only; the office token is refused there)
- `WS /api/events`
- the files, usage and terminal-history reads, and `/mcp` for the agents' office tools
- the built console (`packages/console/dist`), with an `index.html` fallback for client-side routes

`RequestGuardMiddleware` enforces the bearer token and the loopback `Host` check on every route (see the README's security model); the events gateway runs the same check on each WebSocket connection. `ConsoleKeyGuard` (an `APP_GUARD`) then asks the commands that `COMMAND_APPROVAL` in the contract does not call plain for the paired console's key (the `Cubo-Console-Key` header, from a console origin) as well as the token, and refuses them with 403 `ConsoleKeyRequiredFailure` otherwise. A message to an agent without the key is let through and marked in the conversation. [Decision 0008](decisions/0008-console-pairing-for-approvals.md) has the reasons.

## Console

The browser side has the same hexagonal shape:

- **`OfficeStore`** applies server events to `OfficeState` with pure functions (`applyServerEvent`, `followTranscript`, …). React reads it through `useSyncExternalStore`, so there is no state library. Command refusals reach the person as toasts through `CommandRefusals`. When the connection comes back, the store reloads the transcripts you were watching.
- **`HttpOfficeClient`** extends jsfsi's `HttpSafeClient` and validates every response with zod. Network errors and refusals become `OfficeFailure`s carrying the server's failure view.
- **IoC.** `@jsfsi-core/ts-react`'s `IoCContextProvider` and `useInjection`: `ui/app/AppBindings.ts` binds every adapter, service and model class once, and tests replace bindings with `createBindingsOverrides`.
- **Routing and dialogs.** react-router holds the page (`/floors/:id`, `/floors/:id/tasks`, `/inbox`, `/agent-types`, `/harnesses`). The URL search holds the open drawer (`?person=&task=`), so links and the back button work. Dialogs are a typed union in `DialogsContext`.
- **Design system.** shadcn-style components on Radix + Tailwind 4, lucide icons and sonner toasts. The palette is teal/cyan, with Space Grotesk and Inter fonts. Avatars and the isometric office are hand-made SVG.
- **Languages.** English and Portuguese (Portugal) through i18next. Resources are typed, so a missing key in either language fails the typecheck. Numbers and dates follow the chosen language.
- **Theme.** `ui/theme/Theme.ts` paints light or dark before React mounts (no flash). "System" keeps following the OS setting live, and `color-scheme` makes native controls match.

## Desktop shell

`packages/desktop/` is the desktop app ([decision 0001](decisions/0001-desktop-distribution.md)): an Electron main process
that only owns a tray icon and the server's lifecycle, and never opens a window.

- `domain/services/desktop-shell/DesktopShell` starts the server, opens the URL from its `Cubo is running at …` line once, and runs the
  tray menu (**Open Cubo**, **Quit**; pt-PT through `TrayLanguage`). *Open Cubo* and a second launch ask the server, over
  the IPC channel below, for a fresh link and open the one it answers with (only a web address). If the server ends by
  itself, the app shows its last error lines and quits.
- `adapters/child-server-process/ChildServerProcess` runs core-api's built `dist/src/main.js --no-open` with the app's own executable and
  `ELECTRON_RUN_AS_NODE=1`, over an IPC channel (`open-console` goes in, `console-link` comes back;
  `ProcessConsoleLinkChannel` in core-api is the other end, and in a terminal Enter asks instead). Quit closes the
  channel and the server stops cleanly on every OS
  (`AppFactory` stops the office on `disconnect`); after 5 s it is killed. `LoginShellPath` gives the server the
  user's terminal `PATH`, because apps started from the Finder or a launcher get a bare one.
- `adapters/electron-adapters/` and `main.ts` only call Electron and are left out of coverage; everything else is tested.
- Inside the server, `adapters/node-runtime/NodeRuntime` says how to run a Node script: `process.execPath`, plus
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
