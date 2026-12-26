<p align="center"><img src="docs/brand/cubo-icon.svg" alt="" width="80" height="80"></p>

<h1 align="center">Cubo</h1>

<p align="center"><strong>An office for your AI agents: a team from any agent harness, working on any kind of work in your folders, on your own machine, where you see everything they do.</strong></p>

<p align="center">
  <a href="#download">Download</a> · <a href="docs/ONBOARDING.md">Onboarding</a> · <a href="docs/FEATURES.md">Features</a>
</p>

<p align="center">
  <img src="docs/screenshots/demo.gif" alt="A 36-second tour: giving a team a task, the product owner handing work to an engineer and a reviewer, an approval in the attention center, and the finished work arriving at the review desk" width="900">
</p>

Cubo is a local office where AI agents work as a team. A floor is any folder, so the work can be code, but it can as well be a growth and marketing strategy, customer support, documentation, or research and planning.

## What you can use it for

- **Building and fixing software.** A software engineer, a code reviewer and QA share a feature or a bug fix, each task on its own git branch.
- **Growth and marketing.** A product marketer researches customers and competitors, drafts the positioning, copy and plan for your approval, and an app on the floor's wall can be a live dashboard of the numbers.
- **Customer success and support.** Triage feedback, answer users from the product itself, write release notes.
- **Documentation and videos.** A documentation producer writes guides, the docs shipped with a product, or feature videos.
- **Research and planning.** A business analyst gathers the facts with their sources; decks and mock-ups show the result.
- **Your own roles.** Write an agent type for work nobody on the floor fits.

The in-app **Docs** page has a question and steps for each.

## What makes it different

- **A team, not a row of terminals.** Agents have roles (product owner, software engineer, code reviewer, QA, product marketer, customer success, business analyst and more) and give parts of a task to each other. On a git folder each task works in its own worktree.
- **Finished work comes to you for review.** It arrives at a review desk as a packet: a summary, the floor's checks and the diff with line comments. On git you merge, open a pull request or keep the branch.
- **Only what needs you reaches you.** One attention center sorts approvals, questions and work to review, across all floors. Run modes decide how much an agent does without asking.
- **Any vendor, on one floor.** Cubo talks the [Agent Client Protocol](https://agentclientprotocol.com) (ACP). **Claude Code** comes bundled; **Gemini CLI**, **Codex**, **OpenCode** and **Goose** are built in, and you can register your own harness command from the UI.
- **On your machine, free.** A desktop app for macOS, Windows and Linux with a server on `127.0.0.1` only. Your files, keys and transcripts stay on your computer. Open source under Apache-2.0.

## Quick start

1. **Install the desktop app** from [Download](#download), or on macOS with Homebrew:

   ```bash
   brew install --cask joaosousafranco/tap/cubo
   ```

   The packages are not signed with a paid certificate, so the first start needs a one-time approval; [Download](#download) shows how on each system.
2. **Open Cubo.** It lives in the tray (the menu bar on macOS) and opens the office in your browser.
3. **Add a folder as a floor, hire a team and give it a task.** The onboarding interview reads the folder and proposes a starter team. While they work you see their transcripts, plans, tool calls and diffs; when an agent needs your OK, the attention center asks you.

New here? [docs/ONBOARDING.md](docs/ONBOARDING.md) walks you to a first finished task. [docs/FEATURES.md](docs/FEATURES.md) lists every feature.

## Download

Cubo comes as a desktop app for macOS, Windows and Linux. It lives in the tray (the menu bar on macOS): it starts the
office, opens it in your browser, and its menu has **Open Cubo** and **Quit**. Starting it again, or choosing
**Open Cubo**, opens the browser at a fresh link the running office makes.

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

Cubo prints a link like `http://127.0.0.1:4517/#pair=…` and opens your browser at it. The link holds a one-time code that works for two minutes: the page swaps it for access to your office and keeps that for its tab only. A saved or old link shows *Pair this browser*. Press Enter in the terminal where Cubo runs, or choose *Open Cubo* in the tray app, for a new link. Inside one of the office's own terminal tabs, where agents can read what is printed, Cubo prints no link and Enter does nothing: use the tray app. When the office listens for remote access, the code is the only proof of pairing, and pairing behind an https proxy is not supported yet.

Options:

| Flag | Meaning |
| --- | --- |
| `--port <n>` | Port to listen on (default `4517`, or `CUBO_PORT`) |
| `--host <address>` | Address to listen on (default `127.0.0.1`). Anything other than a loopback address allows other machines in, so only use it on a network you trust. The console is then accepted at that address and port only; set `CUBO_ORIGINS` to a comma-separated list of exact origins (for example `https://office.example`) to serve it from another name, or behind a proxy. |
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

Everything below happens in the browser, on your machine. Each line links to the full description in
[docs/USING-THE-OFFICE.md](docs/USING-THE-OFFICE.md).

### Your floor

Where the team sits and what you see.

| Feature | What it does |
| --- | --- |
| [Floors](docs/USING-THE-OFFICE.md#floors) | The elevator lists your floors, one per project folder, with what each has working, waiting and queued. |
| [Office / Board](docs/USING-THE-OFFICE.md#office--board) | See a floor as an isometric office or as a board of cards, with each person's status. |
| [The wall](docs/USING-THE-OFFICE.md#the-wall) | The floor read out in words: a clock, a whiteboard of the work, the floor's apps and a Kanban board. |
| [Person drawer](docs/USING-THE-OFFICE.md#person-drawer) | Someone's live transcript, plan and token usage; switch their mode or model, stop or answer them. |
| [Dock](docs/USING-THE-OFFICE.md#dock) | The side pane: terminals, the floor's browser, people, apps and a read-only chat. |
| [Visitors](docs/USING-THE-OFFICE.md#visitors) | Sessions started outside the office in the floor's folder; move one in to make it a task. |

### Giving work

How a task starts and how you steer it.

| Feature | What it does |
| --- | --- |
| [New task](docs/USING-THE-OFFICE.md#new-task) | The office picks the right agent type and person, or you choose; it shows who takes it before you start. |
| [Attachments](docs/USING-THE-OFFICE.md#attachments) | Attach, paste or drop images and files on a task or a message. |
| [Interrupt and steer](docs/USING-THE-OFFICE.md#interrupt-and-steer) | Stop what an agent is doing now, or redirect it with a message at once. |
| [Needs your reply](docs/USING-THE-OFFICE.md#needs-your-reply) | Questions at the end of a reply become quick answers you click. |
| [Command palette](docs/USING-THE-OFFICE.md#command-palette) | Ctrl K or ⌘K to find anything, start a task from a sentence, or catch up on what happened. |
| [Repeating tasks](docs/USING-THE-OFFICE.md#repeating-tasks) | An agent can put its task on a schedule, from every 30 seconds to once a day. |
| [Automations and office hours](docs/USING-THE-OFFICE.md#automations-and-office-hours) | Tasks that run on a schedule, when files change or when a check fails. |
| [Playbooks](docs/USING-THE-OFFICE.md#playbooks) | Step-by-step recipes with gates that run the floor's checks; seven come built in. |

### The team

Who works, what they know and how they share work.

| Feature | What it does |
| --- | --- |
| [Teamwork](docs/USING-THE-OFFICE.md#teamwork) | Agents hand parts of a task to colleagues of other types, and get reports back. |
| [Built-in agent types](docs/USING-THE-OFFICE.md#built-in-agent-types) | Ten roles out of the box, from Unit Director to Documentation Producer. |
| [Agent types as manifests](docs/USING-THE-OFFICE.md#agent-types-as-manifests) | Every agent type reads and saves as an `AGENT.md`. |
| [Skills library](docs/USING-THE-OFFICE.md#skills-library) | Reusable `SKILL.md` know-how per floor: over thirty built in, more from registries and git repositories. |
| [Workshops](docs/USING-THE-OFFICE.md#workshops) | Write a new agent type, skill or guard rail together with an agent. |
| [Onboarding interview](docs/USING-THE-OFFICE.md#onboarding-interview) | A new floor reads its folder, asks a few questions and proposes a starter team. |
| [Floor lead](docs/USING-THE-OFFICE.md#floor-lead) | One person hands out the floor's work and answers questions before they reach you. |
| [Floor notebook](docs/USING-THE-OFFICE.md#floor-notebook) | What a newcomer should know about the project; every new task starts with it. |
| [Staffing](docs/USING-THE-OFFICE.md#staffing) | How many agents work at once, when the office hires, and firing or moving people. |
| [Models](docs/USING-THE-OFFICE.md#models) | Pick a tier (Pro, Standard, Lite) or a specific model per person. |
| [Track record](docs/USING-THE-OFFICE.md#track-record) | Each agent type's results over the last 30 days, with suggestions to give it more or less freedom. |

### Reviewing and shipping

How finished work reaches you and lands.

| Feature | What it does |
| --- | --- |
| [Attention center](docs/USING-THE-OFFICE.md#attention-center) | One bell for every approval, question and piece of work to review, across all floors. |
| [Review desk](docs/USING-THE-OFFICE.md#review-desk) | Finished work as a packet: summary, checks and diff with line comments; merge, open a PR or keep the branch. |
| [Task room](docs/USING-THE-OFFICE.md#task-room) | A page per task: the conversation, its changes, its turns and a context meter. |
| [Tasks](docs/USING-THE-OFFICE.md#tasks) | Every task of the floor in groups, with a search. |
| [Finish on its own](docs/USING-THE-OFFICE.md#finish-on-its-own) | When all checks pass and nothing waits on you, the work ships without asking. |
| [Replay, rewind and race](docs/USING-THE-OFFICE.md#replay-rewind-and-race) | Rewind a task to any turn, or race two or three attempts and keep the best. |
| [Worktrees](docs/USING-THE-OFFICE.md#worktrees) | On git, each task works in its own worktree and branch, so agents never collide. |
| [Task copies](docs/USING-THE-OFFICE.md#task-copies) | Outside git, each task works in its own copy of the folder, merged back when you accept. |
| [Files](docs/USING-THE-OFFICE.md#files) | Browse code, pictures, video, PDFs and slides, with changed files marked. |
| [Notifications](docs/USING-THE-OFFICE.md#notifications) | Hires, departures, questions and failures as toasts. |

### Control and safety

How much agents may do, and with what.

| Feature | What it does |
| --- | --- |
| [Autonomy dial](docs/USING-THE-OFFICE.md#autonomy-dial) | Careful, balanced or autopilot per floor, plus plan-first. |
| [Rules](docs/USING-THE-OFFICE.md#rules) | Floor rules every agent follows, sent ahead of each prompt. |
| [Kept scripts](docs/USING-THE-OFFICE.md#kept-scripts) | Deterministic work kept as scripts agents run instead of reading raw data. |
| [Skills and agent types agents write](docs/USING-THE-OFFICE.md#skills-and-agent-types-agents-write) | Leads write new agent types and skills for work nobody does; they work in that task until you keep or drop them. |
| [Connections](docs/USING-THE-OFFICE.md#connections) | MCP servers, REST and GraphQL APIs; the office keeps the sign-in, agents never see it. |
| [Office tools](docs/USING-THE-OFFICE.md#office-tools) | The MCP server each agent gets from the office: colleagues, delegation and more. |
| [Office tools per agent type](docs/USING-THE-OFFICE.md#office-tools-per-agent-type) | Switch the terminal, floor browser and test browser on or off per type. |
| [Test browser](docs/USING-THE-OFFICE.md#test-browser) | A headless Chrome per task for checking work and running Playwright tests, watched live. |
| [Usage and slots](docs/USING-THE-OFFICE.md#usage-and-slots) | Tokens by task, person and type, from a week to a year. |

### And more

| Feature | What it does |
| --- | --- |
| [Apps](docs/USING-THE-OFFICE.md#apps) | Small apps on a floor: a page, live state and commands, made by an agent from your description. |
| [Designs](docs/USING-THE-OFFICE.md#designs) | Agents draw working mock-ups to vote on and slide decks, exportable to .pptx or PDF. |
| [Speech to text](docs/USING-THE-OFFICE.md#speech-to-text) | Talk instead of typing, transcribed on your computer. |
| [Profile menu](docs/USING-THE-OFFICE.md#profile-menu) | Harness sign-ins, language (English or Portuguese), theme and preferences. |

Tasks survive restarts. If Cubo stops mid-turn, the task says so, and when you next open the office a dialog lists those tasks (who works on each and its short title) to restart them all or one by one. Agents that support it resume their previous ACP session.

## Security model

Cubo runs agents that can read and change files on your computer, so its server is locked down by default:

- It listens on `127.0.0.1` only.
- Every `/api` request and the event WebSocket need the access token. The token is stored in `<data dir>/token` with mode 0600 and is compared in constant time.
- Requests whose `Host` header is not a loopback name are refused unless you chose `--host`. This defends against DNS rebinding.
- When it listens for remote access, the console is accepted only at the address you gave it and the origins you list in `CUBO_ORIGINS`, never at whatever `Host` a request carries.
- The link carries no token: only a one-time launch code in its fragment, which the browser never sends to the office. The page hides it at once and swaps it at `POST /api/pair`, the one route that takes no token. The code is the proof: the route also checks that the request names the console's own origin, but any program can write that header, so it is not trusted for anything else. A code used twice revokes the console key it was swapped for.
- Commands that decide for agents, widen what they may do, change what runs or the instructions they follow, or act as you outside the permission desk need the console key as well as the token: the token alone, which agents on your computer can read, is refused with 403. A restart ends every key. Messages sent without the key are marked in the conversation as not from your console. Decision 0008 has the list and the reasons.
- The access token and the console key live in the tab's `sessionStorage`, never in `localStorage`, an address or a log.
- Raw files (for previews) carry a token of their own in their path, random and new at each office start; it is made for one workspace of one floor and opens only that workspace's raw files (`GET`/`HEAD`), and the office's token does not. HTML is sent with a `sandbox` Content-Security-Policy, so a page from a workspace runs in an origin of its own and cannot reach the office, and its preview cannot load anything from other websites (a link in it can still lead to one); SVG and XML are downloads; API requests from such a page (`Origin: null`) are refused. Every file path is checked to stay inside its workspace, links included.
- The console page is sent with a Content-Security-Policy that lets it load pictures, fonts and media only from the office itself (and the Docs' videos from the project's repository), and connect only to the office. Images in agent text that the office does not serve show as links, never fetched. Files an agent writes that you open as a page preview in the file viewer are sandboxed away from the office and load nothing from the web.
- The office's MCP endpoint (`/mcp`) does not take the access token: each task gets its own key when its session starts, and the key stops working when the task closes.

## More

[docs/ONBOARDING.md](docs/ONBOARDING.md) takes a new user from a clone to a first floor, department, person and task. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how the code is organised, why it is a local web app, and what is not here yet. [docs/FEATURES.md](docs/FEATURES.md) lists every feature, row by row, with its state. [docs/brand/GUIDELINES.md](docs/brand/GUIDELINES.md) sets how Cubo looks and reads: the mark, colours, type and writing rules.

## License

Cubo is open source under the [Apache License 2.0](LICENSE).

Made by [Joao Franco](https://www.linkedin.com/in/jsfsi/).
