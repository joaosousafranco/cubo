# Roadmap: from a lively office to a team that delivers

The plan in three parts: **See** (see it delivered, calm the noise), **Repeat** (make good work repeatable) and
**Learn** (an office that learns and grows). Twenty features, built in dependency order. Each section says what the
user sees, what a folder floor gets, and what the feature replaces.

**North star:** delivered work per hour of your attention. Every feature either increases what gets delivered, code or
business, or reduces how often the office needs you.

## Principles every feature follows

1. **Attention is the scarce resource.** Every screen answers "what needs me?" first. Questions go to the floor lead,
   then a reviewer, and reach you last.
2. **Every task shows where it stands.** A one-off task ends delivered, kept or dropped. A task on a loop shows each
   round and the next.
3. **Shown on screen, changed by talking.** One place per thing: a task has one room, a rule one page.
4. **Charm carries information.** Every pose, line and light on the floor tells you something. Decoration stays
   optional.
5. **The office learns, people come and go.** Knowledge lives in the floor and the agent types, so releasing people
   loses nothing.
6. **Watch tokens, limit only slots.** Every task, person and floor shows its tokens. The one limit is slots: when all
   are busy, the next task waits its turn.

## Two kinds of floor

A floor is a folder of documents, spreadsheets and research, or a git repository. Branches, diffs, pull requests and
commit rows show only on git floors and are hidden elsewhere, never greyed out. A folder that becomes a repository gains
the git features the next time the floor opens.

| | Git floor | Folder floor |
|---|---|---|
| Where people work | each task in its own worktree and branch | in the folder itself; New task warns when another task works there |
| Review desk | a packet with the diff to comment on; ship merges the branch, or the lead opens a pull request and reports where it stands | the deliverable with the files that changed; accept, request changes or drop |
| Task room | branch in the header; Changes is a diff | no branch; Changes lists the files touched |
| Onboarding | reads the code, stack and tests first | reads every document first; the most out-of-date one becomes the first task |
| Autonomy dial | rows for commit and push, and for pull requests | those rows don't exist |
| Playbooks | Bug fix, Feature, Fix a broken pipeline, Dependency bump | Competitor analysis, Market brief, Write a document |
| App bar floor chip | `orders-api · main` | `finance-reports · folder` |

## How this product differs from the deck

The deck was written for another office. These are the decisions taken for this one:

- **No vendor or company services.** The office talks to agents over ACP only. It never calls a git host, a chat
  service or a work-item tracker itself. Agents reach those with their own tools (their harness's tools, MCP servers,
  connectors). Where the deck says "Azure DevOps", "Teams" or "content hub", this office uses its own facts or what
  agents report through office tools.
- **Pull requests are reported, not polled.** On a git floor the lead opens a pull request with its own tools, then
  reports it with the office tool `delivery_report` (link, state, checks, next run). The review desk follows what is
  reported.
- **"Tell the office"**: a playbook, rule or automation is a readable file, and a change by
  talking is a short task for the floor lead. The office shows the edit and applies it on yes.
- **Visitors** are ACP sessions of the floor's harnesses that were started outside the office in the floor's folder
  (listed with `session/list` where the agent supports it). "Move in" resumes one as an office task.
- **Apps** use the office's own folder format (`APP.md` with a page, commands and state). Commands are the project's own
  shell commands or a prompt for the app's lead; there is no office scripting language.
- **Connectors** sign in with an API key, a bearer token or OAuth (client credentials, or authorization code with PKCE
  in your browser). Secrets are kept in owner-only files, never shown to agents.

## Part 1 · See

### 1.1 Review desk (new)

A finished task becomes a review packet you can comment on, send back or ship, without leaving the office.

- **Review** in the top bar, with a count. Two queues: **Waiting** (packets for you) and **Following** (pull requests the
  office follows until they merge, also those agents open on their own), and a "This week" line (delivered, kept,
  dropped).
- A packet: the lead's summary first, the checks the office ran (build, tests, reviewer verdict), and the changes with
  comments on any line. Comments go back to the lead as one message: "Send 3 comments to João".
- **Outcomes:** ship (git: merge the branch into its base, or ask the lead to open a pull request; folder: accept),
  request changes, keep (as a branch), drop.
- **Done means delivered, kept or dropped**: a pull request followed until merged and the next run is green, or a
  deliverable you accepted.
- Folder floors: the packet is the deliverable (report, analysis, spreadsheet) with what changed; accept, request
  changes or drop.

### 1.2 Attention center (change)

One bell and one queue, over whatever you are doing, with three tabs:

- **Decide:** only what blocks someone. Identical requests are one row ("Run `npm test` · 4 people on 3 tasks · waiting
  6 min") with **Allow all**, **Always on this floor**, **Deny all** and **One by one**. A note with any answer reaches
  the person. Questions arrive as small forms answered in one click.
- **Updates:** read later; never look like decisions. "Tell me" actions of the autonomy dial land here.
- **Health:** the office looking after itself: cache warnings, crashes recovered, engines restarted. Replaces the
  Warnings button.
- A reply that sounds like a standing instruction is offered as a rule, a notebook entry or a change to the agent type.
- The bell counts decisions only. The light over the desk stays and opens the same row. The toast appears only for a new
  decision. Keyboard first: A allow, D deny, R reply, J/K move, Esc close.
- **Removes:** the Inbox page, the Warnings button.

### 1.3 Task room (change)

One place for a task: conversation, changes, flow, browser and log, with the plan pinned and the tokens in view. It
opens as a page (from Tasks or Review) or as a peek over the floor (from a desk, 60% wide).

- Header: title, people, branch (git), playbook, autonomy, tokens against the usual, Stop and Finish.
- "On it now": who does what, live, sub-tasks included.
- The plan pinned at the top; steps tick as they finish.
- Context meter and cache hit rate next to the conversation; tool work folds into lines you can open.
- "How it ends": the review packet, then whatever its playbook sets.
- **Removes:** the task's second conversation in the drawer.

### 1.4 Person card (change)

Click a person and a card opens beside them, over the floor. The floor keeps its size.

- The card: role, model, current task and step, time on it, tokens today, recent tasks and how they ended, and Open task,
  Steer, Pause, Edit.
- **Ask:** questions start no task and change nothing. "Make it a task" carries the conversation over.
- Hovering a person shows a mini card. Edit opens a sheet for profile and look.
- **Slots** are one popover from the "4 / 6" count in the app bar: people working at once, a suggested size, auto-hire,
  and how long to keep people after their last task (never less than 2 h). People are released when no queued work fits
  what they know.
- **Removes:** capacity set in three places; the drawer as the person's workspace.

### 1.5 Usage and slots (change)

- A **Usage** page: tokens for any period (week, month, quarter, year), one floor or all; tokens per delivered task;
  tokens re-sent by cache misses; history by day, week or month against your own average; everything that used tokens
  (tasks, people, automations, apps). Far more than usual is pointed out, never stopped.
- **Slots:** busy and waiting, and a suggested count learned from how many usually work at once, how long tasks wait
  and what this computer carries (cores, memory, load). You accept it; nothing changes on its own.
- When every slot is busy, new tasks wait in a priority queue that shows who is next and why.
- Tokens show in New task ("usually 300–700k"), the task room, the person card, the review packet, automations and
  apps.

### 1.6 Command palette and search (new)

Ctrl K finds anything and does most things: tasks, people, files, floors, rules, playbooks, automations and commands.
Typing a sentence offers "New task: …". Enter goes, Tab shows actions on the result. Recent and pinned results first.
Actions follow the autonomy dial. The palette also answers "what happened since…" (2.5).

### 1.7 Onboarding interview (change)

A new floor starts by reading. The office reads everything it can in the folder (documents or code), says what it found,
asks two or three questions, and proposes a starter team with reasons, its autonomy, playbooks, any loop it should run
and a first task. Accept, edit or skip; skipping leaves the floor empty, as today. What it read becomes the floor's first
notebook entries (3.1).

- **Removes:** "Skills only" as a first choice in New task (moves under More options).

## Part 2 · Repeat

### 2.1 Rules (change)

One page for how work must be done, in the top bar. Three kinds, each with its scope (office, floor, agent type) and who
proposed it:

- **Limits, enforced:** the office denies the command or the edit before anyone sees it (path patterns that may not be
  edited, command patterns that may not run).
- **Checks, gate a step:** a shell command that must pass before a review packet, or a reviewer's sign-off before a pull
  request.
- **Instructions, guide the work:** text every matching task starts with.
- Rules apply by scope with nothing to tick. Repeated review findings come back as suggested rules.
- **Removes:** the Guard rails page and ticking rails per task.

### 2.2 Autonomy dial (change)

Decide, per kind of action, whether people **ask**, **tell** you afterwards, or **go ahead**. Three presets over ten
kinds of action, set per floor and overridable per playbook. "Plan first" becomes its own switch.

| Kind of action | Careful (was Manual) | Balanced (was Streamlined) | Autopilot (was YOLO) |
|---|---|---|---|
| Read and search | Go | Go | Go |
| Edit files | Ask | Go | Go |
| Run tests and builds | Ask | Go | Go |
| Install packages, use the network | Ask | Ask | Tell |
| Commit and push its branch (git) | Ask | Tell | Go |
| Open a pull request (git) | Ask | Ask | Tell |
| Write outside the office as you (connectors, messages) | Ask | Tell | Tell |
| Delete or move files | Ask | Ask | Tell |
| Schedule itself (new loops) | Ask | Ask | Tell |
| Update a type, skill, rule or playbook | Ask | Ask | Ask |

Ask waits for you; Tell goes ahead and lists it in Updates; Go just does it. Everything done as you is logged on its task
("Acting as you" tab of Rules). Run modes stay as names for the presets.

### 2.3 Playbooks (new)

A way of working you name once: the steps, who does each (an agent type, or a seat for you), what must be true to move
on (a gate: a check from Rules), and how many times a failing gate sends work back before it comes to you. Playbooks are
files in the Library (`playbooks/<id>/PLAYBOOK.md`), like agent types. New task picks one, or the office does. The task
room shows its steps. Each shows its record: runs, delivered with zero touches, median tokens. Built in: Bug fix, Feature,
Fix a broken pipeline, Dependency bump (git); Competitor analysis, Market brief, Write a document (folder).

### 2.4 Automations and office hours (change)

Every loop and trigger in one place (Tasks › Automations): trigger (schedule, file changed, and on git floors a failing
check), what it starts (a playbook or an agent type), office hours, its rounds as dots (grey quiet, filled did work,
hollow missed), tokens per round, run now and pause. A quiet round runs only a shell check and uses no tokens. Rounds
missed while the computer slept catch up once. A schedule an agent proposes waits for your OK unless the dial says go
ahead. Grows from today's repeating tasks.

### 2.5 Catch-up on demand (new)

Ask "what happened since I left?" (or the last 4 hours, a day) in Ctrl K and get one summary: waiting for you, delivered,
loops, problems, tokens against your usual day. Every line opens its task room, packet or automation. Narrow it by floor.
Written from facts the office keeps. Replaces the planned night-shift view.

### 2.6 Floor lead (change)

One manager per floor, at the head desk: distributes the work, answers its people's questions before they reach you, and
proposes rules for your OK. It cannot change rules or autonomy. Swap the lead's agent type at any time; the seat keeps its
history. Replaces the planned units and directors.

### 2.7 Living floor (change)

Poses per activity (typing, reading, testing in a browser, waiting), a light over a desk when someone needs you, a line
between two people while work is handed over, a wall clock counting down to the next automation round, a whiteboard with
each running playbook and its step, huddles at the table when people work together. Every cue has a text equivalent and a
legend. Reduced motion turns animation into static badges. Replaces the planned meeting room and Kanban board.

## Part 3 · Learn

### 3.1 Floor notebook (new)

What the floor has learned: conventions, gotchas, decisions and links. People propose at most three entries when a task
ends (they ride in the review packet); you keep, edit or drop them. Every new task starts with the entries that apply,
loaded as a stable block so the prompt cache stays warm. Each entry shows where it came from and how often it was used;
unused (60 days) or broken (a file that's gone) ones are flagged. Export to the floor's agent instructions file through
the review desk. Works the same on folder floors.

### 3.2 Replay, rewind and race (new)

A turn timeline in the task room: replay steps through each operation; "Rewind to here" restores the files (git
checkpoint per turn) and the conversation. "Race" starts two or three attempts at once (git floors only, each in its own
worktree) and the review desk shows them side by side; the attempt you don't keep is dropped. Usage shows the estimate
before a race starts. On a folder floor, rewind is offered only while no other task has touched the same files.

### 3.3 Apps (new)

Install an app from a folder: a page with live state (sandboxed, no network), commands that run the project's own shell
commands with no model, and its own lead for what needs judgment. An app is listed on the floor's wall panel (and, when
pinned, up to three per floor, hangs as a screen on the floor's wall), commands in Ctrl K, a tool people can ask
(`apps_*`), and a step automations can run. The install screen shows every grant in plain
words, each with a switch.

### 3.4 Connectors (change)

One Connections list: MCP servers (stdio or HTTP), REST APIs from their OpenAPI description and GraphQL APIs, each with
its kind, its sign-in, what it may do (operations, read-only first; writes off or ask), who may use it (per agent type)
and when it was last used. Agents never hold a token: each call asks the sign-in for one.

### 3.5 Track record (new)

Each agent type earns a record from its outcomes, per floor and office-wide: delivered the first time, review rounds,
tokens per delivered task, work done with no touch from you, with its trend. When the record says so, the office suggests
a change to the dial or a lighter model tier for every agent of the type; you decide. Facts, not points. Kept when people
are released.

### 3.6 Visitors (new)

Sessions run outside the office in the floor's folder show up as visitors by the entrance, read only, with what they're
doing and their tokens. Visitors don't use slots; their tokens count in Usage. "Move in" turns a session into an office
task.

## Removals

| Goes | Why | Replaced by |
|---|---|---|
| Export the flow to PDF | a troubleshooting aid | nothing; the flow stays on screen |
| Inbox as a page | the same request reached you in four places | Attention center (1.2) |
| Warnings button | a second place for problems | Health tab (1.2) |
| A task's second conversation | the same task in two places | Task room (1.3); questions in the person card (1.4) |
| Capacity set in three places | the same limit changed in three places | one slots popover (1.4) |
| "Skills only" as a first choice | few people need it | under More options (1.7) |
| Guard rails page | text ticked per task enforced nothing | Rules (2.1) |
| Planned units and directors | hard to explain and to trust | Floor lead (2.6) |
| Planned night-shift view | one more page | Catch-up (2.5) |
| Planned Kanban board | a second list of the same tasks | Tasks list and the whiteboard (2.7) |
| Planned meeting room | the table on the floor does it | huddles (2.7) |

**Top bar after the roadmap:** Floor · Tasks · Review · Files · Library · Skills, and on the right search (Ctrl K),
people working, one bell, New task. The Library gathers the Playbooks, Connections and Apps sections with Agent types
and the floor's Rules; Harnesses and Usage stay under *More*.

## Desktop distribution: next steps

The desktop app ships on GitHub Releases ([decision 0001](decisions/0001-desktop-distribution.md)). Next, each a task
of its own:

- a winget manifest and a Scoop bucket;
- free Windows signing via SignPath Foundation, if accepted (distribution stays free: no paid signing);
- auto-update, and starting at login;
- Windows and Linux on arm64;
- cleaning up old releases, keeping the last 20.

## Status

Built in this order; each row passes the gate before the next starts.

| # | Feature | Status |
|---|---|---|
| 2.2 | Autonomy dial | done |
| 2.1 | Rules | done (checks run with the review desk, 1.1) |
| 1.2 | Attention center | done (bell, Decide / Updates / Health; the Inbox page and the old notifications list are gone) |
| 1.1 | Review desk | done (packets with summary, checks and line comments; merge, pull request, keep, accept, drop; pull requests followed until merged and the next run is green, from the agent’s `delivery_report` office tool, where a reported closed pull request drops the work; squash and rebase merges detected; cache hit rate per task in the task room and the packet; week line) |
| 1.3 | Task room | done (room page, Finish, context meter against the usual, on it now, how it ends; wider drawer peek) |
| 1.4 | Person card | done (card beside the person on the floor, hover mini card, steer and pause, recent tasks, tokens today, Ask with “Make it a task”) |
| 1.5 | Usage and slots | done (Usage page with week to year, history, tasks, people, types and sources — tasks, automations, apps and chats each a source of their own, a sub-task counting with the work it is part of; slots popover with the suggestion, queue and floor staffing; tokens on task rooms, review packets and new tasks) |
| 1.6 | Command palette and search | done (Ctrl K or ⌘K and a search button; tasks, people, floors, rules, playbooks, automations, files on the floor and the office’s commands; a sentence offers “New task: …” on the floor open with its autonomy preset; Tab for actions — an automation opens, runs now and pauses from there; pinned and recent first; stopping a task asks twice). “What happened since I left?” is in the palette (2.5) |
| 2.6 | Floor lead | done (any person of the floor takes the head desk, crowned and first in their department, never sent to the lounge or let go; the lead hands out “let the office decide” tasks, answers its people’s questions on its own type’s harness when it can settle them all, otherwise its suggestions become the first quick answers; after three answers in a row the questions go to you; it proposes rules for your OK and has no way to change rules or autonomy; the seat’s history survives a new lead or a new agent type; answers reach the bell’s Updates) |
| 2.7 | Living floor | done (each person at a desk wears a pose for what they do now, read from their harness's tool calls: typing, reading, running a command, in a browser, thinking, or waiting; a lamp and glow over the desk of anyone who needs you; a moving line between two desks while work is handed over; a ring at the table round people working on the same piece of work; the wall in the corner of the floor has the clock counting down to the next round, the whiteboard with the work going on and its step, the hand-overs and huddles in words, and a legend; still under reduced motion; the wall folds away and remembers it) |
| 1.7 | Onboarding interview | done (a new floor opens on its interview: the office looks through the folder and reads what the project says about itself, how it is built and its documents, says what it found and asks two or three questions; from the answers it proposes a starter team, each hire with a reason and a department, the autonomy preset, a loop when work comes back and a first task; every part can be edited or switched off before “Set up the floor”, and skipping leaves the floor empty; what it found stays with the floor. “Skills only” moved under More options in New task. The first task can follow a playbook that fits the floor, which the office proposes and you can change or drop; the interview also proposes the notebook’s first entries) |
| 3.4 | Connectors | done (Library › Connections: an MCP server the office starts or calls over HTTP, a REST API from its OpenAPI description, or a GraphQL API; the office looks up what each can do, reading operations first, keeps the sign-in (a bearer token, a header or a variable the server reads) in an owner-only file, never shows it and never hands it to an agent: it makes every call itself through the connections_list and connection_call tools; writes are off until set to ask, which waits for your OK as the floor’s dial says for the network; who may use each is picked per agent type; last used, refresh, sign out and remove on each; answers are cut at 20,000 characters) |
| 2.3 | Playbooks | done (Library › Playbooks: each is a PLAYBOOK.md with steps for an agent type or for you and gates that name the floor’s check rules; seven come built in (bug fix, feature, fix a broken pipeline, dependency bump, competitor analysis, market brief, write a document) and can be changed or removed. New task picks one, or lets the office choose one that fits the floor. A task that follows one stays one task in one folder: at the end of each turn the office runs the step’s gate and moves on, sends the work back to the same person (up to the playbook’s send-back count), or brings it to you; a step for another type hands the task to a person of that type with the step’s brief and the previous person’s last reply. The task room shows the steps with Move on and Send back; the whiteboard shows the step; each playbook keeps its record: runs, how many got to the end, how many without needing you, and the median tokens) |
| 2.4 | Automations and office hours | done (Tasks › Automations: each is a task that runs once when created, then on its schedule, when files under some paths change, or when one of the floor’s checks fails; an optional command before each scheduled round skips it while what it prints stays the same; office hours keep rounds to some days and times, and rounds missed while the office was closed are noted and caught up in one round; each automation shows what starts it, its hours, its last 30 rounds as dots (grey quiet, filled with work, hollow missed), the usual tokens of a round with work and the next round, with Run now, Pause, Edit and Stop. A person can still decide to repeat their own task with the schedule tool, and it shows there too. An automation starts from an agent type or the office’s choice, not from a playbook) |
| 2.5 | Catch-up on demand | done (Ctrl K: “What happened since I left?”, the last 4 hours or the last day; one summary of what waits for you now (requests, questions, proposed rules, packets, playbook steps), what ended (delivered, kept, dropped), each automation’s rounds and their tokens, what failed and the office’s restarts, and the tokens of those days against a usual day; every line opens its task room, packet, rules or automations; narrow it to a floor. The browser notes when you leave the office’s tab; without that it looks back a day. Written from what the office keeps, on screen only) |
| 3.1 | Floor notebook | done (a Notebook tab on each floor’s Rules page: kept entries by kind (conventions, gotchas, decisions, links), each with where it came from, how many tasks started with it and when, and flags for unused (60 days) or broken (a named file is gone); proposals to keep, edit or drop; add, edit and drop (asking first). People propose up to three entries through an office tool when their work ends, and the proposals ride in the review packet. Every new task’s first prompt starts with the floor’s kept entries as one stable block. Export writes them into the project’s agent instructions file through a task whose work goes to review. The interview proposes the first entries, each one can be switched off) |
| 3.2 | Replay, rewind and race | done (a Turns tab in the task room: each turn's message, its operations and the files it changed; Replay steps through the operations by hand or on its own. After every turn of a top-level task the office keeps the files as they are in a hidden git store of its own, so it works on folder floors too; “Rewind to here” shows the files it puts back, restores them and the conversation, and the next session starts from a recap of the conversation up to there. On a folder floor a rewind is refused while another task has changed one of the same files since that turn; a task in its own worktree is never held back. New task on a git floor offers One, Race 2 or Race 3 with what a race usually takes in tokens; each attempt works in its own worktree, the review packet sets them side by side (who, where it stands, checks, tokens, summary) and “Keep this one” drops the others and removes their branches) |
| 3.3 | Apps | done (Library › Apps: install an app from a folder with an APP.md, onto a floor: frontmatter with its name, title, description, its page and its lead (an agent type), what the lead should know, then a section per command with its shell command and whether what it prints is the app's state. The install screen shows every grant in plain words, each with a switch: each command, the page, the lead, people's tools, automations; the switches can be changed later and an app installed again from its folder keeps them, with a command that changed starting off. Commands run the project's own shell commands in the floor's folder with no model and keep their last runs; the page runs sandboxed with no network, gets the state by message and asks for a command by message. Each app is listed on the floor's wall panel, and up to three, pinned per floor, hang on the floor's wall in the drawing as screens beside the clock; its screen shows the page or the state, the commands and “Ask its lead”, which becomes a task for a person of that type who reads the app first. Ctrl K opens apps and runs their commands; people use them through the apps_list and apps_run tools; an automation can be started by an app command that prints something new. An example lives in examples/apps/project-pulse) |
| 3.5 | Track record | done (each agent type's card on the Agent types page shows its record for the whole office or a floor you pick: of the work that ended in the last 30 days (delivered, kept or dropped), how much was delivered the first time, review rounds a task, the tokens of all of it per delivery and how much you never stepped into, each marked better, worse or about the same against the 30 days before. A task counts your messages, steers, answers, interrupts, rewinds and playbook gates, and each time you sent its work back from review. After five pieces of work have ended, a strong record suggests a step up the dial for every agent of the type on that floor (kept on the floor ahead of its dial, with a way back) and a lighter model tier for the type and its people who run the type's model; a weak one suggests a step down; each with Make the change and Not now. Read from the tasks, so a record stays when people leave) |
| 3.6 | Visitors | done (opening a floor looks at its door, at most once a minute unless you ask again: the office asks each harness its people work on for the sessions it keeps for the floor's folder (ACP `session/list`, where the harness offers it) and leaves those it started itself, its tasks' and its chats'. Visitors wait by the floor's entrance, read only and taking no slot: what each is doing (its title), its harness and when it was last active. “Move in” picks an agent type of the same harness and starts a task for a person of that type that picks the session up again in the floor's folder, never a worktree, and opens its room; a harness that cannot resume or load sessions shows the visitor without it. ACP lists no tokens for a session, so a visitor's tokens are not known until it moves in, from when they count in Usage like any task's) |
