<p align="center"><img src="docs/brand/cubo-icon.svg" alt="" width="80" height="80"></p>

<h1 align="center">Cubo</h1>

<p align="center"><strong>An office for your coding agents: a team from any ACP harness, working on your own machine, where you see everything they do.</strong></p>

<p align="center">
  <a href="#download">Download</a> · <a href="docs/ONBOARDING.md">Onboarding</a> · <a href="docs/FEATURES.md">Features</a>
</p>

<p align="center">
  <img src="docs/screenshots/demo.gif" alt="A 36-second tour: giving a team a task, the product owner handing work to an engineer and a reviewer, an approval in the attention center, and the finished work arriving at the review desk" width="900">
</p>

## What makes it different

- **A team, not a row of terminals.** Agents have roles (product owner, tech lead, software engineer, code reviewer, QA) and give parts of a task to each other. Each task works in its own git worktree.
- **Finished work comes to you for review.** It arrives at a review desk as a packet: a summary, the floor's checks and the diff with line comments. On git you merge, open a pull request or keep the branch.
- **Only what needs you reaches you.** One attention center sorts approvals, questions and work to review, across all floors. Run modes decide how much an agent does without asking.
- **Any vendor, on one floor.** Cubo talks the [Agent Client Protocol](https://agentclientprotocol.com) (ACP). **Claude Code** comes bundled; **Gemini CLI**, **Codex**, **OpenCode** and **Goose** are built in, and you can register your own harness command from the UI.
- **On your machine, free.** A desktop app for macOS, Windows and Linux with a server on `127.0.0.1` only. Your code, keys and transcripts stay on your computer. Open source under Apache-2.0.

## Quick start

1. **Install the desktop app** from [Download](#download), or on macOS with Homebrew:

   ```bash
   brew install --cask joaosousafranco/tap/cubo
   ```

   The packages are not signed with a paid certificate, so the first start needs a one-time approval; [Download](#download) shows how on each system.
2. **Open Cubo.** It lives in the tray (the menu bar on macOS) and opens the office in your browser.
3. **Add a project folder as a floor, hire a team and give it a task.** The onboarding interview reads the folder and proposes a starter team. While they work you see their transcripts, plans, tool calls and diffs; when an agent needs your OK, the attention center asks you.

New here? [docs/ONBOARDING.md](docs/ONBOARDING.md) walks you to a first finished task. [docs/FEATURES.md](docs/FEATURES.md) lists every feature.

## Download

Cubo comes as a desktop app for macOS, Windows and Linux. It lives in the tray (the menu bar on macOS): it starts the
office, opens it in your browser, and its menu has **Open Cubo** and **Quit**. Starting it again opens the browser at the
running office.

| System | Package |
| --- | --- |
| macOS, Apple silicon | [Cubo-mac-arm64.dmg](https://github.com/joaosousafranco/cubo/releases/latest/download/Cubo-mac-arm64.dmg) |
| macOS, Intel | [Cubo-mac-x64.dmg](https://github.com/joaosousafranco/cubo/releases/latest/download/Cubo-mac-x64.dmg) |
| Windows, x64 | [Cubo-windows-x64-setup.exe](https://github.com/joaosousafranco/cubo/releases/latest/download/Cubo-windows-x64-setup.exe) |
| Linux, x64 (any distribution) | [Cubo-linux-x86_64.AppImage](https://github.com/joaosousafranco/cubo/releases/latest/download/Cubo-linux-x86_64.AppImage) |
| Debian, Ubuntu | [Cubo-linux-amd64.deb](https://github.com/joaosousafranco/cubo/releases/latest/download/Cubo-linux-amd64.deb) |
| Fedora, RHEL, openSUSE | [Cubo-linux-x86_64.rpm](https://github.com/joaosousafranco/cubo/releases/latest/download/Cubo-linux-x86_64.rpm) |

On macOS you can also install it with Homebrew, which keeps it up to date with `brew upgrade`:

```bash
brew install --cask joaosousafranco/tap/cubo
```

Every change to `main` publishes a new [release](https://github.com/joaosousafranco/cubo/releases); the links above
always point at the latest one.

Cubo is free and its packages are not signed with a paid certificate, so the first start needs one more step:

- **macOS**: the first time you open Cubo, macOS says “Apple could not verify ‘Cubo.app’ is free of malware” and
  offers only **Done** and **Move to Bin**. Since macOS 15 Sequoia, right-click › **Open** no longer lets you through;
  approve it once instead:
  1. Choose **Done** (not **Move to Bin**).
  2. Open **System Settings** › **Privacy & Security** and scroll down to **Security**.
  3. Next to the message that “Cubo.app” was blocked, choose **Open Anyway**.
  4. Confirm with your password or Touch ID, then choose **Open**.

  **Open Anyway** shows for about an hour after the blocked start; if it is missing, open Cubo again first. This is
  needed once, also when you install with Homebrew. Or, in Terminal, run
  `xattr -d com.apple.quarantine /Applications/Cubo.app` once instead.
- **Windows**: SmartScreen says it protected your PC: choose **More info** › **Run anyway**. The installer needs no
  administrator rights.
- **Linux**: make the AppImage executable (`chmod +x Cubo-linux-x86_64.AppImage`) and run it, or install the `.deb`
  (`sudo apt install ./Cubo-linux-amd64.deb`) or the `.rpm` (`sudo dnf install ./Cubo-linux-x86_64.rpm`). GNOME shows
  tray icons only with the AppIndicator extension; without it Cubo still opens in the browser when it starts.

The app and `npm start` share the same office in `~/.cubo`; run one of them at a time, as both listen on port 4517
(set `CUBO_PORT` to change it). Claude Code is bundled. Agents started with `npx` (Codex, Gemini CLI) still need
Node.js on the computer. On Intel Macs, voice input is not available: its speech runtime has no Intel build.

## Running it from source

New here? [docs/ONBOARDING.md](docs/ONBOARDING.md) walks you from a clone to an office where an agent has finished its first task.

You need Node.js 26.15.1 and npm 11.21.3 (see `.nvmrc`; the repo is `engine-strict`). Windows, macOS and Linux are
supported.

```bash
nvm use                 # Node 26.15.1 (with npm 11.21.3)
npm run setup
npm run build
npm start
```

Cubo prints a link like `http://127.0.0.1:4517/?token=…` and opens your browser at it. The link holds the key to your office; the page remembers it, so you only need it once per browser.

Options:

| Flag | Meaning |
| --- | --- |
| `--port <n>` | Port to listen on (default `4517`, or `CUBO_PORT`) |
| `--host <address>` | Address to listen on (default `127.0.0.1`). Anything other than a loopback address allows other machines in, so only use it on a network you trust. |
| `--no-open` | Do not open the browser |
| `--help` | Show the help |

Data (floors, staff, agent types, harnesses, tasks, transcripts and the access token) lives in `~/.cubo`: `global/` holds what belongs to the whole office, and `floors/<floor>/` holds everything of one floor (its record, people, tasks, transcripts, usage and browser profile). Closing a floor deletes its folder; to back a floor up, copy its folder while the office is stopped, and copy it back into `floors/` to restore it. Set `CUBO_HOME` to keep it elsewhere. An office kept under the old `~/.xp-office` is still used when `~/.cubo` is absent.

Cubo is not published on npm: run it from the desktop app or from source as above.

### Development

```bash
npm run dev            # core-api (tsc --watch + node --watch, port 4517) + console's Vite dev server on 4518
npm test               # all tests
npm run test:coverage  # tests with the 100% coverage gate
npm run typecheck
npm run lint           # Biome, writes fixes
npm run desktop        # build everything and start the tray app
```

During development, open the link the server prints, but on port 4518. Vite proxies `/api` (including the WebSocket) to the server.

## Harnesses

A **harness** is the command that starts an ACP agent over stdio. An **agent type** pairs instructions with a default run mode, and a harness when you pick one; without one it works with any harness, the office's own. Given only its instructions, the office infers its title and description. The **Harnesses** page shows each harness. **Probe** starts the agent once and reports its name, version, modes, models, whether it can resume sessions and whether it needs you to sign in. **Sign in** runs the agent's own sign-in methods; terminal-based logins are supported.

| Harness | Starts with | Notes |
| --- | --- | --- |
| Claude Code | bundled `@agentclientprotocol/claude-agent-acp` | Uses your Claude sign-in |
| Gemini CLI | `gemini --acp` | Needs `gemini` on your PATH |
| Codex | `npx -y @agentclientprotocol/codex-acp@2.14.0` | |
| OpenCode | `opencode acp` | Needs `opencode` on your PATH |
| Goose | `goose acp` | Needs `goose` on your PATH |
| Your own | any command + arguments + environment | Map Cubo's run modes to the agent's mode ids |

### Using an LLM gateway

Each harness can start its agent with extra environment variables, on top of the ones Cubo itself runs with. To send Claude Code through a local LLM gateway:

1. Open **Harnesses**.
2. On the **Claude Code** card, choose **Environment**.
3. Add, one per line:

   ```
   ANTHROPIC_BASE_URL=http://localhost:1337
   ANTHROPIC_API_KEY=gateway-key
   ```

4. Save.

The card lists the variable names, never their values. New sessions use the variables; probe the harness again to see what the agent offers through the gateway. Built-in harnesses always start the same way, so the environment is the only thing you can change on them. Custom harnesses take an environment too, in the same dialog as their command.

Instead, you can export the variables before starting Cubo (`ANTHROPIC_BASE_URL=… ANTHROPIC_API_KEY=… npm start`): every agent inherits Cubo's environment.

The values are stored in `~/.cubo/global/harnesses.json`. Like all of Cubo's data files, it is readable by your user only.

**Run modes** say how much an agent may do without asking:

| Run mode | What the agent may do |
| --- | --- |
| Careful | Reads on its own; asks before everything else |
| Plan first | Shows its plan and waits for your OK, then works carefully |
| Balanced | Edits and runs tests on its own; asks before installs, deletes and pull requests |
| Autopilot | Does nearly everything, telling you about the riskier steps |

Each harness maps these run modes to its own agent modes. Permission requests the run mode does not cover reach you as questions.

## Using the office

- **Floors.** The elevator beside the page lists the floors with what each has working, waiting and queued. Drag a floor (or Alt+↑ / Alt+↓) to reorder; folding the elevator and the floor shown last are remembered. Closing a floor ends its tasks and lets its people go; it can also delete the folder from disk (with its worktrees), after checks that refuse a top-level folder, your home, the office's data, another floor's folder or a link.
- **Office / Board.** You can see a floor two ways: as an isometric open-space office (each department is a carpet zone of bench desks, each person a desk, and free desks hire) or as a board of cards. Each person shows a status: needs you, working, queued, failed, done or free. Over each desk a bubble says what the person is doing or needs, and the name card shows their task. When a person's last task closes, and they help on no other open task, they leave the floor at once if the office hired them, with one notice for those who leave together ("3 people left after their tasks"); people you hire by hand stay at their desk until you fire them, whatever their tasks. A repeating task's desk counts down "next round in M:SS". Zoom with the wheel or a pinch, drag to pan.
- **The wall.** Beside the drawing, a panel reads the floor out in words: a wall clock showing the time now with the next round's countdown, a short whiteboard of the work going on, and the floor's apps, each with a pin that hangs it on the floor's wall in the drawing as a screen beside the clock or takes it down (at most three screens; the panel says when the wall is full). The legend shows what a screen on the wall means. Its **Whiteboard** button opens a Kanban board — *The floor's tasks by where they stand* — in five columns (Queued, Working, Waiting for you, Ready for review, Next round), each with a count and a card per piece of work naming its lead; a card opens the person, and a Next round card counts down to its round.
- **Person drawer.** It shows the person's tasks, the live transcript (Markdown, thoughts, tool calls with output and line diffs), the plan and token usage. From it you can switch run mode and model, stop, restart or close the task, and answer questions. You can type follow-up messages; while the agent is busy they are queued.
- **Tasks.** The floor's tasks in groups (Starting, Needs you, Working, Waiting for your reply, In the queue, Stopped, Closed), with All, Open or Closed and a search by task, person or type. Sub-tasks show inside their task. The chosen task opens beside the list with *Who worked on this task*. From the drawer, *Open in Tasks* jumps there.
- **Attention center.** The bell in the top bar counts what waits for you and the notifications you have not read, red when one is an error and amber when one is a warning. It sorts everything into *Decide* (approvals, questions, proposed rules, work to review, playbook steps waiting for you), *Updates* (what happened) and *Health* (what failed), across all floors.
- **Review desk.** Finished work arrives as a packet: a summary, the floor's checks, the diff (or the files that changed on a folder floor) with line comments. On git you merge, open a pull request or keep the branch; elsewhere you accept, request changes or drop. The agent reports its pull request with the `delivery_report` office tool; the work counts as delivered once the pull request is merged and the next run is green, and a closed one drops it. Squash and rebase merges are recognised. The packet and the task room show how much of the task's input came from the prompt cache.
- **Task room.** Each task has a page: the conversation, its changes, its turns, what it is on now, a context meter against the usual and how it ends.
- **New task.** By default the office decides: it reads the task, picks the agent type that fits and names it. While specialists share work out, a task to build, create, change or fix something goes to the product owner (else the business analyst) to lead: they settle its requirements first and give the code, tests and review to the specialists; a request of unrelated pieces of work becomes a task (and a lead) for each. You can also give it to an agent type or a specific person; then the dialog shows, before you start, who takes it: someone free, a new hire (and in which department) or the queue. The dialog closes at once; the task shows under *Starting* until the office has found its person, and you can cancel it there.
- **Interrupt and steer.** While an agent works, *Interrupt* cancels only what it is doing now; the task stays with it, ready for your next message. *Steer* interrupts and sends your message at once, marked as added while it worked.
- **Attachments.** Attach, paste or drop images and files on a new task, a message or a steer (up to 20, 25 MB each, 50 MB together). Labels such as `{image 1}` go in at the cursor so you can refer to them. Images travel with the message when the agent accepts them; other files are put in the task's folder under `.cubo/attachments`, which git ignores.
- **Worktrees.** On a floor that is a git repository, each task works in its own worktree (`<repo>.worktrees/<name>` on a branch `office/<name>`), so agents do not step on each other. Closing the task removes the worktree unless it has uncommitted changes; the branch always stays. Closing a git floor tidies the worktrees folder once nothing is left in it.
- **Task copies.** On a floor that is not a git repository, each task works in its own copy of the folder in the office's data (copy-on-write where the disk offers it; `node_modules`, `.venv`, build output and the like are linked, not copied). The Files tab and Review show what it changed against a manifest of content hashes. Accepting writes its changes back: a file the floor kept as it was takes the task's version, a file both changed is merged line by line, and a real conflict waits in Review for you to pick the floor's or the task's version. Files another program holds are listed there too. Closing the task deletes its copy. A folder too large to copy (over 50,000 files or 2 GB) is worked in directly, with a notice.
- **Files.** Browse the floor's folder or an open task's worktree: a lazy tree, code with line numbers and highlighting, pictures, video, sound, PDFs, PowerPoint slides (drawn in the page, no LibreOffice), and web pages, which run sandboxed with their source a tab away. On git, changed files are marked and open on their diff against the last commit. *Open in its program* opens a file with this computer's program for it. Each task has a *Files* tab with what it made or changed.
- **Notifications.** Hires, departures, who took a task, questions waiting for you and failed tasks show as toasts with *Open*, and land in the attention center.
- **Office tools.** Each agent gets an MCP server from the office, over loopback HTTP with a key for its task, or through a small stdio bridge for harnesses without HTTP MCP. Through it an agent can list its colleagues, give part of its task to a colleague of another type (`colleagues_delegate`), let a colleague go from its task (`colleagues_dismiss`) and, when the office split your request into separate tasks, start each one (`colleagues_start_task`).
- **Dock.** The side pane of a floor (Ctrl+` opens the terminal). *Terminal*: shells in the floor's folder, yours and the agents', each tagged with who opened it. *Browser*: the floor's own headless Chrome, which keeps its sign-ins; you watch and drive its tabs live, and every page an agent opens there, or drives in its test browser, is a tab tagged with the agent's name (an agent can keep several). Each section of the open side pane shows how many tabs it has open. When the side pane is closed, its rail counts the tabs agents opened. A Chrome left running from an earlier run of the office no longer blocks the floor's browser: the office ends it and starts again; and a link in a conversation opens there (Ctrl/Cmd-click opens it in your own browser). *People*: click someone on the floor to follow them here, a tab each with their name: their task, the task it is part of and who leads it (each opens its page), its flow, its latest entries, the permission or reply it waits on, pause or restart, and how their work went. What you write at the foot of the tab goes to their task, so they act on it (or starts a new task for someone free); open the task's page only when you need all of it. Resting the pointer on someone for a second shows a small card with a button to open their tab. *Apps*: the floor's apps, a tab each, global apps included and marked *Global*: the app's page or state, its commands and its lead, on this floor. *Chat*: read-only brainstorming about the floor without a task. A chat starts in its harness's plan mode, knows the floor's people, agent types and latest tasks, and is refused anything that could change something; you can stop it, steer it, keep several, and delete one.
- **Office tools per agent type.** Switches on each agent type: *Floor terminal* (`terminal_*` tools on the floor's shells), *Floor browser* (`web_*` tools: read, snapshot, click, type, wait, screenshot and more on the floor's Chrome) and *Test browser*. By default every type gets the terminal and the floor browser, and the tester also gets a test browser. Actions that change something ask you first, as the task's run mode says.
- **Test browser.** A task whose type uses it gets a headless Chrome of its own (1280×800, its own profile), driven by its agent through Playwright MCP (`@playwright/mcp`). The task's drawer has a *Browser* tab where you watch it live, with its address; it closes when the task is done. With the `browser_run_tests` office tool the agent runs the project's own Playwright tests, after your OK, and the tab shows the test run. Both also show in the side pane as floor browser tabs tagged with the agent's name, so you can watch an end-to-end run where you watch the floor's own pages. Without Chrome the task runs anyway, with a note.
- **Rules.** Rules per floor that agents follow in everything they do, sent ahead of each prompt. Two built-ins (work in parallel with colleagues; use your harness's integrations and MCP tools) and up to 100 of the floor's own, each with an *every new task* switch; edit, remove or copy one to another floor. New task lets you pick which ones apply (sub-tasks follow their parent's), and an agent you correct can save the correction as a rule (`guardrails_add`).
- **Repeating tasks.** An agent can decide its task repeats (`schedule_repeat`): after each turn the office sends the instruction back as "[Scheduled run N] …", every 30 seconds to a day, across restarts. An optional check command runs first, without the model, and skips the run when nothing changed. The task's drawer shows the repeat with a countdown; you can pause it, run a round now or stop repeating. Stopping the task pauses it; closing it ends it.
- **Built-in agent types.** The office comes with ten: Unit Director, Business analyst, Product Owner, Tech lead, Software Engineer, Code Reviewer, Automation QA, Functional QA, Customer Success and Documentation Producer. Each has its instructions, its usual department, when to hire one (which the office reads when it picks a type, proposes a starter team or hires) and its skills; the playbooks, delegation, review and onboarding use them. The Documentation Producer makes documentation for anything you name — software, a process, a decision: it asks you which kind you want (a set of short feature videos, a docs section shipped in the app with the videos embedded, a live onboarding tutorial with a worked example, or something that fits another subject) and decides what to make from your answer, producing it with the tools it already has. An office from an earlier version moves its earlier built-ins at start: Developer becomes Software Engineer, Tester Automation QA, Code reviewer Code Reviewer, Architect Tech lead and Technical writer Customer Success, with their people, departments, tasks, rules, connections and playbooks. A built-in you changed stays yours, as a type of your own.
- **Skills library.** Skills are `SKILL.md` folders with a name, what they are for and any other files they need. Each floor has its own library: the built-ins and the office's skills and types it did not remove, plus its own; a skill or agent type can be copied to another floor. The Library page lists them with a filter, a preview or the source, an editor and "used by". Each agent type picks its skills ("Suggest skills" asks the office's harness which fit); its people see them listed in their instructions and read one with the `skills_read` office tool before the work it covers; a skill you may run by name is also offered to the agent as an MCP prompt (`/id` in harnesses that show prompts). Skill sources (registry sites and git repositories) let you browse skills and install them; a repository's `AGENT.md` files install as agent types. A git repository is also a registry: pin it to a commit, tag or branch, sync it (by hand or each time the office starts) and its skills and agent types come into the library read-only, tagged with its name, on the floors you turn it on for. The office reaches it over https, else over ssh. The office starts with over thirty built-in skills (delegate work, quality gate, find the root cause, write an implementation plan, verify before claiming done, security review, test plan from criteria, write release notes, report status and risks, choose a documentation format, script and produce feature videos, write shipped docs, build an onboarding tutorial and more), each given to the built-in types it fits. Remove a built-in on a floor and that floor's agents stop getting it while other floors keep it; the Skills tab lists it under *Removed from this floor*, where *Add back* returns it. Removed with no floor chosen, it leaves the office and stays removed. An agent type whose work repeats ("Its work repeats") teaches its people to put their task on a schedule. "What its people may do" turns off writing files or running commands for a type: the office refuses those requests (a harness set never to ask is not stopped). The Library and Agent types pages also list, read-only, the skills and agent types the floor's folder keeps for its harnesses. New task can also go to "Skills only": a person hired for that task alone, with the skills you pick, who leaves when it closes.
- **Agent types as manifests.** Each agent type reads and saves as an `AGENT.md` (frontmatter and persona), with a preview, the source and an editor that refuses a manifest that does not read.
- **Workshops.** *New agent type*, *New skill* and *New guard rail* open a conversation with an agent in a scratch folder, which writes the draft with you (its questions with options come as cards); you see it beside the conversation and save it to the library. A change workshop works on a copy of an agent type or skill and shows the change line by line. Closing a workshop deletes what was not saved.
- **Onboarding interview.** A new floor reads its folder, says what it found and asks two or three questions, then proposes a starter team: who to hire and where, how freely they work, a loop when work comes back, a first task (following a playbook when one fits) and the notebook's first entries. Edit any of it, or skip.
- **Autonomy dial.** Per floor: *careful*, *balanced* or *autopilot*, and plan-first. Permission requests are answered as the dial says; the rest reach you.
- **Playbooks.** Library › Playbooks: a `PLAYBOOK.md` with steps for an agent type or for you, and gates that run the floor's checks. Seven come built in. New task lets the office choose by default, or you pick one or none; a failing gate sends the work back.
- **Automations and office hours.** Tasks › Automations: tasks that run on a schedule, when files change or when a check fails, kept inside office hours, each with its last rounds and their tokens.
- **Floor lead.** One person sits at the head desk: hands out the floor's work and answers its people's questions before they reach you.
- **Floor notebook.** What a new person should know (conventions, gotchas, decisions, links), proposed by people when their work ends and by the interview; every new task starts with it.
- **Kept scripts.** People write deterministic work as a script and run it instead of reading the raw data themselves. A script worth running again they propose to keep (it shows in the review packet); kept, it lives in `~/.cubo/floors/<floor>/scripts`, or in `~/.cubo/global/scripts` when you share it with every floor, and every new task on the floor starts with the list of what it may run. The Rules page's *Scripts* tab shows the code and lets you keep, edit, share, or remove each one.
- **Replay, rewind and race.** A task's turns with the files each changed; *Rewind to here* puts the files and the conversation back. New task can race two or three attempts, each in its own worktree or copy, and you keep one. Checkpoints use a hidden git store on git floors and a content-addressed store on any other.
- **Connections.** Library › Connections: MCP servers, REST APIs (from OpenAPI) and GraphQL APIs. The office keeps the sign-in and makes every call itself, so agents never see it.
- **Usage and slots.** The Usage page shows tokens from a week to a year, by task, person, agent type and source, each with the share of its input read from the prompt cache (also on each day of the chart and in its table); the slots popover shows who works, who waits and what to change.
- **Command palette.** Ctrl K or ⌘K: tasks, people, floors, rules, files and commands; type a sentence to start it as a task; *What happened since I left?* gives one catch-up summary.
- **Apps.** Library › Apps › *Create an app*: describe the app you want and pick a floor, and the office starts a task there whose person makes it with the tools they already have, following the built-in *make an app* skill. They write an `APP.md` in `.cubo/apps/<name>/` of their working folder (a name, what it is for, an optional page, an optional lead agent type, and commands, each a `Run:` line the floor runs with no model), try the commands, and put it on the floor with the `apps_install` office tool, which says what is wrong with it, if anything, and updates it when called again. An app an agent made starts with its page, its lead and its commands on, and people's tools and automations off. Switch on *Global app* when you create it and it is written in your Cubo folder (`apps/` in the office's home), not in a project, and put on every floor. You can also install one from a folder with an `APP.md`, after seeing everything it may do, on a floor or on every floor. Each app shows what it may do, each with a switch (show its page, ask its lead, let people use it through their tools, let automations run it, and each command). Make it a *global app* and it is on every floor: it runs in the folder of the floor it is used on and keeps its state per floor. *Copy to floor* puts a copy on another floor with what it may do; *Delete* asks first. The floor's wall panel lists its apps with their state, and its page opens sandboxed, with no network, in the app's screen from there; pin an app there, or switch on *Show on the floor wall* on its screen, and it hangs on the floor's wall in the drawing as a screen with its title, its state and a dot for how it is doing (at most three per floor, set per floor, so a global app can hang on one floor only); the wall's + button (*Add an app to the wall*) adds an app to the floor too, as a copy of one from another floor or a new one you describe; a command marked `State: yes` turns what it prints into the app's state, which the page gets live. Work that needs judgment goes to its lead as a task, and an automation can start a round when an app command prints something new. `examples/apps/project-pulse` is a small one to try.
- **Track record.** Each agent type's card on the Agent types page shows its record, for the whole office or a floor: of the work that ended in the last 30 days, how much was delivered the first time, review rounds a task, tokens per delivery and how much you never stepped into, each against the 30 days before. A strong record suggests a step up the dial for every agent of the type on a floor, or a lighter model tier; a weak one a step down. You decide each one.
- **Visitors.** Sessions started outside the office in a floor's folder, which the floor's harnesses list, wait by the floor's entrance, read only. *Move in* makes one an office task that picks the session up again in the floor's folder.
- **Staffing.** How many agents work at once (the rest queue; the top bar shows how many work out of the limit). Whether a task given to an agent type hires someone new when nobody of that type is free, office-wide or per floor. The default run mode (New task also offers *Make … the default*). You can fire someone even mid-turn (their open tasks close), and move a department's people elsewhere when you remove it. *The office asks through*: the harness the office asks to pick the agent type, name tasks and seat new hires. Those questions run in a scratch folder, and every permission they ask for is refused.
- **Teamwork.** An agent gives part of its task to a colleague of another agent type as a sub-task: anyone of that type (someone free first), a colleague by name, or a new hire. The sub-task works in the task's folder or worktree, in its run mode; when it ends, its last reply goes back to the agent as a report and the sub-task closes. Sub-tasks cannot delegate in turn. A helper whose part reported keeps their desk while the task is open, until the lead dismisses them; then they leave the floor unless other work holds them. With the *share* setting (the default) the lead sizes the task first: a small, clear one (a fix, a small feature, a script, a page, a single-file app) it does alone and checks itself, because every hand-off costs time; a large, unclear or risky one goes to specialists, starting with the requirements from the most specialised type (a business analyst when there is one), with a review and tests for large or risky changes to code. A task waiting for its colleagues shows *With colleagues* and who. Stop, restart and close act on the whole tree. The conversation shows briefs and reports as cards, and the *Flow* tab draws the task as an assembly line, which you can print or save as a PDF.
- **Needs your reply.** After a turn, the office's model reads the end of the reply. When it asks you to decide or answer something, the task shows each question on its own with quick answers (the choices the reply names or proposes, or yes and no) and always *Other*, which opens a box for your own answer; they go back as one message.
- **Finish on its own.** A switch on New task, on by default (Settings changes the default), and in the task room: when the work's checks all pass and nothing waits on you, it ships without asking you to accept it, merged on a git floor.
- **Designs.** Agents draw mock-ups of screens in HTML before they build, often as options A, B, C for you to vote on, and slide decks for plans, analyses and reports. Mock-ups show in the side pane's *Designs* pane and decks in its *Presentations* pane, a tab each with who drew it. Mock-ups are working pages: their scripts and forms run, their buttons open the next screen, and *Try it full size* opens one at its real size. A slide about a screen opens its mock-up. Pick an option, send feedback on an option, screen or slide, present a deck full screen, or export it to slides (.pptx), a PDF or one web page. The PDF and slides need Chrome, Chromium or Edge on this computer.
- **Models.** A person's model is a tier (Pro, Standard, Lite) or a specific model, chosen when hiring or on their profile; an agent type can give new hires a default. ACP has no tiers, so each harness maps the tiers to its own models (suggested from what *Probe* listed). A model the harness no longer offers is flagged, and a task that would start with it fails, listing the models on offer.
- **Speech to text.** A mic button beside the composers records what you say; the office transcribes it on this computer with a local speech model (about 80 MB, fetched the first time); nothing goes to an outside service.
- **Profile menu.** Who each harness is signed in as, how many people work at once, language (English or Portuguese (Portugal)) and theme (light, dark or follow the system). *Sign out* signs one harness, or every harness, out through ACP where the agent supports it; the office keeps running. Preferences (the floor shown last, the elevator folded, theme, language, floor look) are kept by the office too, so a new browser opens the same way.

Tasks survive restarts. If Cubo stops mid-turn, the task says so, and when you next open the office a dialog lists those tasks (who works on each and its short title) to restart them all or one by one. Agents that support it resume their previous ACP session.

## Security model

Cubo runs agents that can read and change files on your computer, so its server is locked down by default:

- It listens on `127.0.0.1` only.
- Every `/api` request and the event WebSocket need the access token. The token is stored in `<data dir>/token` with mode 0600 and is compared in constant time.
- Requests whose `Host` header is not a loopback name are refused unless you chose `--host`. This defends against DNS rebinding.
- The page strips the token from the address bar after reading it, and sends no referrer.
- Raw files (for previews) carry the token in their path. HTML, SVG and XML are sent with a `sandbox` Content-Security-Policy, so a page from a workspace runs in an origin of its own and cannot reach the office; API requests from such a page (`Origin: null`) are refused. Every file path is checked to stay inside its workspace, links included.
- The office's MCP endpoint (`/mcp`) does not take the access token: each task gets its own key when its session starts, and the key stops working when the task closes.

## More

[docs/ONBOARDING.md](docs/ONBOARDING.md) takes a new user from a clone to a first floor, department, person and task. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how the code is organised, why it is a local web app, and what is not here yet. [docs/FEATURES.md](docs/FEATURES.md) lists every feature, row by row, with its state. [docs/brand/GUIDELINES.md](docs/brand/GUIDELINES.md) sets how Cubo looks and reads: the mark, colours, type and writing rules.

## License

Cubo is open source under the [Apache License 2.0](LICENSE).

Made by [Joao Franco](https://www.linkedin.com/in/jsfsi/).
