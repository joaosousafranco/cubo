# Using the office

Cubo is a local office where AI agents work as a team on any kind of work in a folder: building software, growth and
marketing, customer support, documentation, research and planning, or roles you write yourself. The in-app **Docs**
page has a use case for each (*What you can do with Cubo*). Below is everything the office does, grouped the way the [README](../README.md#using-the-office) groups it. For the state of
each feature, see [FEATURES.md](FEATURES.md). The same, as questions with steps and short videos, is the console's **Docs** page
(*Docs*, at the foot of the floors sidebar): see [IN-APP-DOCS.md](IN-APP-DOCS.md).

## Your floor

### Floors

The elevator beside the page lists the floors with what each has working, waiting and queued. Drag a floor (or Alt+↑ / Alt+↓) to reorder; folding the elevator and the floor shown last are remembered. Closing a floor ends its tasks and lets its people go; it can also delete the folder from disk (with its worktrees), after checks that refuse a top-level folder, your home, the office's data, another floor's folder or a link.

### Office / Board

You can see a floor two ways: as an isometric open-space office (each department is a carpet zone of bench desks, each person a desk, and free desks hire) or as a board of cards. Each person shows a status: needs you, working, queued, failed, done or free. Over each desk a bubble says what the person is doing or needs, and the name card shows their task. When a person's last task closes, and they help on no other open task, they leave the floor at once if the office hired them, with one notice for those who leave together ("3 people left after their tasks"); people you hire by hand stay at their desk until you fire them, whatever their tasks. A repeating task's desk counts down "next round in M:SS". Zoom with the wheel or a pinch, drag to pan.

### The wall

Beside the drawing, a panel reads the floor out in words: a wall clock showing the time now with the next round's countdown, a short whiteboard of the work going on, and the floor's apps, each with a pin that hangs it on the floor's wall in the drawing as a screen beside the clock or takes it down (at most three screens; the panel says when the wall is full). The legend shows what a screen on the wall means. Its **Whiteboard** button opens a Kanban board — *The floor's tasks by where they stand* — in five columns (Queued, Working, Waiting for you, Ready for review, Next round), each with a count and a card per piece of work naming its lead; a card opens the person, and a Next round card counts down to its round.

### Person drawer

It shows the person's tasks, the live transcript (Markdown, thoughts, tool calls with output and line diffs), the plan and token usage. From it you can switch run mode and model, stop, restart or close the task, and answer questions. You can type follow-up messages; while the agent is busy they are queued.

### Dock

The side pane of a floor (Ctrl+` opens the terminal). *Terminal*: shells in the floor's folder, yours and the agents', each tagged with who opened it. *Browser*: the floor's own headless Chrome, which keeps its sign-ins; you watch and drive its tabs live, and every page an agent opens there, or drives in its test browser, is a tab tagged with the agent's name (an agent can keep several). Each section of the open side pane shows how many tabs it has open. When the side pane is closed, its rail counts the tabs agents opened. A Chrome left running from an earlier run of the office no longer blocks the floor's browser: the office ends it and starts again; and a link in a conversation opens there (Ctrl/Cmd-click opens it in your own browser). *People*: click someone on the floor to follow them here, a tab each with their name: their task, the task it is part of and who leads it (each opens its page), its flow, its latest entries, the permission or reply it waits on, pause or restart, and how their work went. What you write at the foot of the tab goes to their task, so they act on it (or starts a new task for someone free); open the task's page only when you need all of it. Resting the pointer on someone for a second shows a small card with a button to open their tab. *Apps*: the floor's apps, a tab each, global apps included and marked *Global*: the app's page or state, its commands and its lead, on this floor. *Chat*: read-only brainstorming about the floor without a task. A chat starts in its harness's plan mode, knows the floor's people, agent types and latest tasks, and is refused anything that could change something; you can stop it, steer it, keep several, and delete one.

### Visitors

Sessions started outside the office in a floor's folder, which the floor's harnesses list, wait by the floor's entrance, read only. *Move in* makes one an office task that picks the session up again in the floor's folder.

## Giving work

### New task

By default the office decides: it reads the task, picks the agent type that fits and names it. While specialists share work out, a task to build, create, change or fix something goes to the product owner (else the business analyst) to lead: they settle its requirements first and give the code, tests and review to the specialists; a request of unrelated pieces of work becomes a task (and a lead) for each. You can also give it to an agent type or a specific person; then the dialog shows, before you start, who takes it: someone free, a new hire (and in which department) or the queue. The dialog closes at once; the task shows under *Starting* until the office has found its person, and you can cancel it there.

### Attachments

Attach, paste or drop images and files on a new task, a message or a steer (up to 20, 25 MB each, 50 MB together). Labels such as `{image 1}` go in at the cursor so you can refer to them. Images travel with the message when the agent accepts them; other files are put in the task's folder under `.cubo/attachments`, which git ignores.

### Interrupt and steer

While an agent works, *Interrupt* cancels only what it is doing now; the task stays with it, ready for your next message. *Steer* interrupts and sends your message at once, marked as added while it worked.

### Needs your reply

After a turn, the office's model reads the end of the reply. When it asks you to decide or answer something, the task shows each question on its own with quick answers (the choices the reply names or proposes, or yes and no) and always *Other*, which opens a box for your own answer; they go back as one message.

### Command palette

Ctrl K or ⌘K: tasks, people, floors, rules, files and commands; type a sentence to start it as a task; *What happened since I left?* gives one catch-up summary.

### Repeating tasks

An agent can decide its task repeats (`schedule_repeat`): after each turn the office sends the instruction back as "[Scheduled run N] …", every 30 seconds to a day, across restarts. An optional check command runs first, without the model, and skips the run when nothing changed. The task's drawer shows the repeat with a countdown; you can pause it, run a round now or stop repeating. Stopping the task pauses it; closing it ends it.

### Automations and office hours

Tasks › Automations: tasks that run on a schedule, when files change or when a check fails, kept inside office hours, each with its last rounds and their tokens.

### Playbooks

Library › Playbooks: a `PLAYBOOK.md` with steps for an agent type or for you, and gates that run the floor's checks. Seven come built in. New task lets the office choose by default, or you pick one or none; a failing gate sends the work back.

## The team

### Teamwork

An agent gives part of its task to a colleague of another agent type as a sub-task: anyone of that type (someone free first), a colleague by name, or a new hire. The sub-task works in the task's folder or worktree, in its run mode; when it ends, its last reply goes back to the agent as a report and the sub-task closes. Sub-tasks cannot delegate in turn. A helper whose part reported keeps their desk while the task is open, until the lead dismisses them; then they leave the floor unless other work holds them. With the *share* setting (the default) the lead sizes the task first: a small, clear one (a fix, a small feature, a script, a page, a single-file app) it does alone and checks itself, because every hand-off costs time; a large, unclear or risky one goes to specialists, starting with the requirements from the most specialised type (a business analyst when there is one), with a review and tests for large or risky changes to code. A task waiting for its colleagues shows *With colleagues* and who. Stop, restart and close act on the whole tree. The conversation shows briefs and reports as cards, and the *Flow* tab draws the task as an assembly line, which you can print or save as a PDF.

### Built-in agent types

The office comes with fifteen: Unit Director, Business analyst, Product Owner, Tech lead, Software Engineer, Code Reviewer, Automation QA, Functional QA, four security types (Security Architect, Backend & API Security Engineer, Frontend & Client Security Engineer and Supply Chain & Platform Security Engineer), Product Marketer, Customer Success and Documentation Producer. Each has its instructions, its usual department, when to hire one (which the office reads when it picks a type, proposes a starter team or hires) and its skills; the playbooks, delegation, review and onboarding use them. The Documentation Producer makes documentation for anything you name — software, a process, a decision: it asks you which kind you want (a set of short feature videos, a docs section shipped in the app with the videos embedded, a live onboarding tutorial with a worked example, or something that fits another subject) and decides what to make from your answer, producing it with the tools it already has. An office from an earlier version moves its earlier built-ins at start: Developer becomes Software Engineer, Tester Automation QA, Code reviewer Code Reviewer, Architect Tech lead and Technical writer Customer Success, with their people, departments, tasks, rules, connections and playbooks. A built-in you changed stays yours, as a type of your own.

### Agent types as manifests

Each agent type reads and saves as an `AGENT.md` (frontmatter and persona), with a preview, the source and an editor that refuses a manifest that does not read.

### Skills library

Skills are `SKILL.md` folders with a name, what they are for and any other files they need. Each floor has its own library: the built-ins and the office's skills and types it did not remove, plus its own; a skill or agent type can be copied to another floor. The Library page lists them with a filter, a preview or the source, an editor and "used by". Each agent type picks its skills ("Suggest skills" asks the office's harness which fit); its people see them listed in their instructions and read one with the `skills_read` office tool before the work it covers; a skill you may run by name is also offered to the agent as an MCP prompt (`/id` in harnesses that show prompts). Skill sources (registry sites and git repositories) let you browse skills and install them; a repository's `AGENT.md` files install as agent types. A git repository is also a registry: pin it to a commit, tag or branch, sync it (by hand or each time the office starts) and its skills and agent types come into the library read-only, tagged with its name, on the floors you turn it on for. The office reaches it over https, else over ssh. The office starts with over fifty built-in skills (delegate work, quality gate, find the root cause, write an implementation plan, verify before claiming done, security review, test plan from criteria, write release notes, report status and risks, choose a documentation format, script and produce feature videos, write shipped docs, build an onboarding tutorial, position the product, plan a launch and more), each given to the built-in types it fits. Remove a built-in on a floor and that floor's agents stop getting it while other floors keep it; the Skills tab lists it under *Removed from this floor*, where *Add back* returns it. Removed with no floor chosen, it leaves the office and stays removed. An agent type whose work repeats ("Its work repeats") teaches its people to put their task on a schedule. "What its people may do" turns off writing files or running commands for a type: the office refuses those requests (a harness set never to ask is not stopped). The Library and Agent types pages also list, read-only, the skills and agent types the floor's folder keeps for its harnesses. New task can also go to "Skills only": a person hired for that task alone, with the skills you pick, who leaves when it closes.

### Workshops

*New agent type*, *New skill* and *New guard rail* open a conversation with an agent in a scratch folder, which writes the draft with you (its questions with options come as cards); you see it beside the conversation and save it to the library. A change workshop works on a copy of an agent type or skill and shows the change line by line. Closing a workshop deletes what was not saved.

### Onboarding interview

A new floor reads its folder, says what it found and asks two or three questions, then proposes a starter team: who to hire and where, how freely they work, a loop when work comes back, a first task (following a playbook when one fits) and the notebook's first entries. Edit any of it, or skip.

### Floor lead

One person sits at the head desk: hands out the floor's work and answers its people's questions before they reach you.

### Floor notebook

What a new person should know (conventions, gotchas, decisions, links), proposed by people when their work ends and by the interview; every new task starts with it.

### Staffing

How many agents work at once (the rest queue; the top bar shows how many work out of the limit). Whether a task given to an agent type hires someone new when nobody of that type is free, office-wide or per floor. The default run mode (New task also offers *Make … the default*). You can fire someone even mid-turn (their open tasks close), and move a department's people elsewhere when you remove it. *The office asks through*: the harness the office asks to pick the agent type, name tasks and seat new hires. Those questions run in a scratch folder, and every permission they ask for is refused.

### Models

A person's model is a tier (Pro, Standard, Lite) or a specific model, chosen when hiring or on their profile; an agent type can give new hires a default. ACP has no tiers, so each harness maps the tiers to its own models (suggested from what *Probe* listed). A model the harness no longer offers is flagged, and a task that would start with it fails, listing the models on offer.

### Track record

Each agent type's card on the Agent types page shows its record, for the whole office or a floor: of the work that ended in the last 30 days, how much was delivered the first time, review rounds a task, tokens per delivery and how much you never stepped into, each against the 30 days before. A strong record suggests a step up the dial for every agent of the type on a floor, or a lighter model tier; a weak one a step down. You decide each one.

## Reviewing and shipping

### Attention center

The bell in the top bar counts what waits for you and the notifications you have not read, red when one is an error and amber when one is a warning. It sorts everything into *Decide* (approvals, questions, proposed rules, work to review, playbook steps waiting for you), *Updates* (what happened) and *Health* (what failed), across all floors.

### Review desk

Finished work arrives as a packet: a summary, the floor's checks, the diff (or the files that changed on a folder floor) with line comments. On git you merge, open a pull request or keep the branch; elsewhere you accept, request changes or drop. The agent reports its pull request with the `delivery_report` office tool; the work counts as delivered once the pull request is merged and the next run is green, and a closed one drops it. Squash and rebase merges are recognised. The packet and the task room show how much of the task's input came from the prompt cache.

### Task room

Each task has a page: the conversation, its changes, its turns, what it is on now, a context meter against the usual and how it ends.

### Tasks

The floor's tasks in groups (Starting, Needs you, Working, Waiting for your reply, In the queue, Stopped, Closed), with All, Open or Closed and a search by task, person or type. Sub-tasks show inside their task. The chosen task opens beside the list with *Who worked on this task*. From the drawer, *Open in Tasks* jumps there.

### Finish on its own

A switch on New task, on by default (Settings changes the default), and in the task room: when the work's checks all pass and nothing waits on you, it ships without asking you to accept it, merged on a git floor.

### Replay, rewind and race

A task's turns with the files each changed; *Rewind to here* puts the files and the conversation back. New task can race two or three attempts, each in its own worktree or copy, and you keep one. Checkpoints use a hidden git store on git floors and a content-addressed store on any other.

### Worktrees

On a floor that is a git repository, each task works in its own worktree (`<repo>.worktrees/<name>` on a branch `office/<name>`), so agents do not step on each other. Closing the task removes the worktree unless it has uncommitted changes; the branch always stays. Closing a git floor tidies the worktrees folder once nothing is left in it.

### Task copies

On a floor that is not a git repository, each task works in its own copy of the folder in the office's data (copy-on-write where the disk offers it; `node_modules`, `.venv`, build output and the like are linked, not copied). The Files tab and Review show what it changed against a manifest of content hashes. Accepting writes its changes back: a file the floor kept as it was takes the task's version, a file both changed is merged line by line, and a real conflict waits in Review for you to pick the floor's or the task's version. Files another program holds are listed there too. Closing the task deletes its copy. A folder too large to copy (over 50,000 files or 2 GB) is worked in directly, with a notice.

### Files

Browse the floor's folder or an open task's worktree: a lazy tree, code with line numbers and highlighting, pictures, video, sound, PDFs, PowerPoint slides (drawn in the page, no LibreOffice), and web pages, which run sandboxed with their source a tab away. On git, changed files are marked and open on their diff against the last commit. *Open in its program* opens a file with this computer's program for it. Each task has a *Files* tab with what it made or changed.

### Notifications

Hires, departures, who took a task, questions waiting for you and failed tasks show as toasts with *Open*, and land in the attention center.

## Control and safety

### Autonomy dial

Per floor: *careful*, *balanced* or *autopilot*, and plan-first. Permission requests are answered as the dial says; the rest reach you.

### Rules

Rules per floor that agents follow in everything they do, sent ahead of each prompt. Two built-ins (work in parallel with colleagues; use your harness's integrations and MCP tools) and up to 100 of the floor's own, each with an *every new task* switch; edit, remove or copy one to another floor. New task lets you pick which ones apply (sub-tasks follow their parent's), and an agent you correct can save the correction as a rule (`guardrails_add`).

### Kept scripts

People write deterministic work as a script and run it instead of reading the raw data themselves. A script worth running again they propose to keep (it shows as a card in the task's conversation, with *Keep for this floor* and *Keep for every floor*, and in the review packet; a decision in one place shows in all of them); kept, it lives in `~/.cubo/floors/<floor>/scripts`, or in `~/.cubo/global/scripts` when you share it with every floor, and every new task on the floor starts with the list of what it may run. The Rules page's *Scripts & tools* tab has three views: *Proposals* and *Kept* show the code and let you keep, edit, share, or remove each script, and *Tools for scripts* lists the tools this computer has, by name and version, with *Check again* (a paired console only: it runs each tool once to read its version).

### Skills and agent types agents write

When work fits nobody on the floor, a lead (the unit director, product owner or tech lead, with the built-in *build-your-team* skill) can write a new agent type (`agent_types_propose`) and the skills it uses (`skills_propose`, from `.cubo/proposals/skills/<id>/` in its folder, with any scripts beside the `SKILL.md`), then delegate to it at once. What an agent writes is instructions other agents follow, so it works only in the task that wrote it and that task's sub-tasks, never has more permissions or office tools than its author, and stays out of the library, the hire lists and the floor's folder until you decide. The review packet shows what the task wrote, each with *Keep* (a type brings the skills it uses) and *Drop* (a type's idle people leave; refused while one is working).

### Connections

Library › Connections: MCP servers, REST APIs (from OpenAPI) and GraphQL APIs. The office keeps the sign-in and makes every call itself, so agents never see it.

### Office tools

Each agent gets an MCP server from the office, over loopback HTTP with a key for its task, or through a small stdio bridge for harnesses without HTTP MCP. Through it an agent can list its colleagues, give part of its task to a colleague of another type (`colleagues_delegate`), let a colleague go from its task (`colleagues_dismiss`) and, when the office split your request into separate tasks, start each one (`colleagues_start_task`).

### Office tools per agent type

Switches on each agent type: *Floor terminal* (`terminal_*` tools on the floor's shells), *Floor browser* (`web_*` tools: read, snapshot, click, type, wait, screenshot and more on the floor's Chrome) and *Test browser*. By default every type gets the terminal and the floor browser, and the tester also gets a test browser. Actions that change something ask you first, as the task's run mode says.

### Test browser

A task whose type uses it gets a headless Chrome of its own (1280×800, its own profile), driven by its agent through Playwright MCP (`@playwright/mcp`). The task's drawer has a *Browser* tab where you watch it live, with its address; it closes when the task is done. With the `browser_run_tests` office tool the agent runs the project's own Playwright tests, after your OK, and the tab shows the test run. Both also show in the side pane as floor browser tabs tagged with the agent's name, so you can watch an end-to-end run where you watch the floor's own pages. Without Chrome the task runs anyway, with a note.

### Usage and slots

The Usage page shows tokens from a week to a year, by task, person, agent type and source, each with the share of its input read from the prompt cache (also on each day of the chart and in its table); the slots popover shows who works, who waits and what to change.

## And more

### Apps

Library › Apps › *Create an app*: describe the app you want and pick a floor, and the office starts a task there whose person makes it with the tools they already have, following the built-in *make an app* skill. They write an `APP.md` in `.cubo/apps/<name>/` of their working folder (a name, what it is for, an optional page, an optional lead agent type, and commands, each a `Run:` line the floor runs with no model), try the commands, and put it on the floor with the `apps_install` office tool, which says what is wrong with it, if anything, and updates it when called again. An app an agent made starts with its page, its lead and its commands on, and people's tools and automations off. Switch on *Global app* when you create it and it is written in your Cubo folder (`apps/` in the office's home), not in a project, and put on every floor. You can also install one from a folder with an `APP.md`, after seeing everything it may do, on a floor or on every floor. Each app shows what it may do, each with a switch (show its page, ask its lead, let people use it through their tools, let automations run it, and each command). Make it a *global app* and it is on every floor: it runs in the folder of the floor it is used on and keeps its state per floor. *Copy to floor* puts a copy on another floor with what it may do; *Delete* asks first. The floor's wall panel lists its apps with their state, and its page opens sandboxed, with no network, in the app's screen from there; pin an app there, or switch on *Show on the floor wall* on its screen, and it hangs on the floor's wall in the drawing as a screen with its title, its state and a dot for how it is doing (at most three per floor, set per floor, so a global app can hang on one floor only); the wall's + button (*Add an app to the wall*) adds an app to the floor too, as a copy of one from another floor or a new one you describe; a command marked `State: yes` turns what it prints into the app's state, which the page gets live. Work that needs judgment goes to its lead as a task, and an automation can start a round when an app command prints something new. `examples/apps/project-pulse` is a small one to try.

### Designs

Agents draw mock-ups of screens in HTML before they build, often as options A, B, C for you to vote on, and slide decks for plans, analyses and reports. Mock-ups show in the side pane's *Designs* pane and decks in its *Presentations* pane, a tab each with who drew it. Mock-ups are working pages: their scripts and forms run, their buttons open the next screen, and *Try it full size* opens one at its real size. A slide about a screen opens its mock-up. Pick an option, send feedback on an option, screen or slide, present a deck full screen, or export it to slides (.pptx), a PDF or one web page. The PDF and slides need Chrome, Chromium or Edge on this computer.

### Speech to text

A mic button beside the composers records what you say; the office transcribes it on this computer with a local speech model (about 80 MB, fetched the first time); nothing goes to an outside service.

### Profile menu

Who each harness is signed in as, how many people work at once, language (English or Portuguese (Portugal)) and theme (light, dark or follow the system). *Sign out* signs one harness, or every harness, out through ACP where the agent supports it; the office keeps running. Preferences (the floor shown last, the elevator folded, theme, language, floor look) are kept by the office too, so a new browser opens the same way.

## Restarts

Tasks survive restarts. If Cubo stops mid-turn, the task says so, and when you next open the office a dialog lists those tasks (who works on each and its short title) to restart them all or one by one. Agents that support it resume their previous ACP session.
