# Floor director, floor spec and scenarios

Date: 2026-12-19

## Intent

A floor runs many tasks at once, each with its own lead and colleagues. Today nobody on the floor keeps the whole picture:
two tasks can change the same files or pull a feature in opposite directions, and every question an agent cannot settle
lands on the user. The floor director exists (FEATURES R13–R13d, `FloorLead` in the code), but it answers only the
questions at the end of a lead's turn, in a one-off call that knows nothing about the rest of the floor, and its tools
reach only leads.

The user wants three things, borrowed as concepts from spec-driven work (a living spec, a change that says how it edits
the spec, scenarios, verification, and folding finished changes back into the spec):

1. **A floor director that keeps the floor together.** It is hired directly, never promoted from an existing person, and
   has its own built-in agent type that does not show in the list of agent types. It keeps a minimal, high-level
   knowledge of every task running on the floor, enough to spot conflicts between tasks and to answer questions about
   a task's direction. It can talk to every agent on the floor. Every question an agent asks goes to the director
   first; only what the director cannot answer reaches the user. When it is unsure about a conflict, it asks the user.
2. **A living floor spec.** What the floor's product does, as capabilities, requirements and when/then scenarios, kept in
   the office's data and updated as work is accepted.
3. **Scenarios as the contract.** A task says up front how it will change the spec; the scenarios travel with the work
   to the colleagues who build and check it; the review shows which scenarios were verified, with evidence.

## Goals

### Slice 1: the floor director

- The floor's menu offers *Hire a floor director* while the desk is empty. It hires a new person of the built-in
  **Floor director** type straight into the director's office and seats them. There is no type picker.
- **One director per floor, and a director never leaves.** The only way off the desk is being fired (or the floor
  being removed). There is no unseating, no automatic release (C7 skips the director), no lounge (the director is never
  drawn there and *Fire everyone in the lounge* leaves them out), and no change of department.
- Seating an existing person at the head desk goes away. A director seated today keeps the desk until they are fired;
  after that, the floor can only hire.
- **The director keeps monitoring the floor's running leads** for as long as it is hired: the office's every-minute
  watch (R13c) and the overlap check keep feeding its desk task, which stays open while the director is hired (see
  "Conflicts").
- The Floor director type is built in and **hidden**: it is not on the Agent types page, not offered when hiring, not a
  choice for triage, auto-hire or `colleagues_delegate`, and not in the colleagues list. A person's type cannot be
  changed to it, and the director's type cannot be changed. It cannot be removed, copied or edited by the user.
- The office keeps a **task card** for every open task on the floor, sub-tasks included (see "Task cards").
- **Every question goes to the director first** (see "Questions"). What it answers goes to the agent; what it cannot
  answer goes to the user, with the director's suggestions among the quick answers, as today.
- **Permission requests never go to the director.** Limits, abilities, the run mode and the autonomy dial decide them
  exactly as today, in every mode.
- The office **detects overlaps** between tasks from their cards and hands each one, once, to the director's own task.
  The director settles it with the people involved through its tools, or, when unsure, asks the user, naming both
  tasks (see "Conflicts").
- **The user can give work to the director directly.** The user writes to the director (in its desk task, from its
  drawer or person card), and the director decides whether it is input for an existing lead's task, which it passes on
  with its messaging tool, or new work, for which it starts a new top-level task with its own lead (see "Giving work
  through the director").
- The director's tools reach **everyone** on the floor: list every open task with its card, and message any open task's
  person, lead or sub-task.

### Slice 2: the floor spec

- Each floor has a spec in the office's data: capabilities, each with requirements, each requirement with when/then
  scenarios.
- The user reads and edits it on a **Spec** tab beside Rules, Notebook and Scripts.
- Every new task starts with the spec's index (each capability's name and one line) after the notebook and kept
  scripts; agents read the details they need with an office tool.
- The onboarding interview can propose a first draft of the spec, the way it already proposes notebook entries.

### Slice 3: scenarios as the contract

- A top-level task's lead records the task's **intended change** to the spec with an office tool: requirements added,
  changed or removed, each with its scenarios. It can replace it while the task is open.
- In **Plan** run mode, the user approves the intended change before building starts, with the plan. In the other run
  modes it shows on the task and the user sees it at review.
- A delegation can name the scenarios the colleague owns; they go into the brief.
- Whoever checks the work marks each scenario **verified** or **failed** with evidence (a test name, a command's output
  or a screenshot) through an office tool.
- The **review packet** shows the intended change and "n of m scenarios verified". Accepting the work applies the change
  to the floor spec; dropping the work discards it. An unverified or failed scenario does not block review.
- The director treats two tasks whose intended changes touch the same requirement as an overlap, and tells a lead when
  their intended change contradicts an existing scenario it does not say it changes.

## Non-goals

- The director reading conversations in detail. It works from the cards, the spec and what agents send it.
- An always-on director session that sees every event. Questions are one-off calls; acting on a conflict happens in the
  director's own task.
- The director deciding permission requests, changing run modes, the dial or rules. It still only proposes rules.
- Showing the cards to the user as a new screen. The user sees what the director did in the seat log.
- Spec files in the repository. The spec lives only in the office's data.
- Blocking review, merge or acceptance on scenarios.
- Parsing tests or commands to verify scenarios automatically. Verification is what the checker reports.
- Naming any outside spec tool or product in code, UI text or docs.

## Anti-goals

- The director becoming a bottleneck: no agent waits for the director's own session to be free before its question is
  answered.
- Questions answered by the director that the user would have wanted to see: when the director is not sure, the
  question goes to the user. A question it cannot answer always reaches the user, in every run mode, autopilot included.
- Answers in a loop: the existing limit on answers in a row for one task (`MAX_ANSWERS_IN_A_ROW`) stays, and the
  director's own questions go to the user.
- A wall of noise in the director's task: each overlap is handed over once, and a restart does not repeat it.

## Constraints

- The root and package CLAUDE.md files: hexagonal layout, `Result`/`Fail`, no casts, classes over loose functions, DI
  through Nest providers, 100% coverage per package, AAA tests, English and pt-PT for every text, light/dark/system
  themes, Windows/macOS/Linux.
- Everything works through ACP harnesses and the office's MCP tools. Nothing depends on one harness.
- Tests use the fake ACP agent, never the host's credentials.
- Data goes where the floor data layout puts floor data (`docs/superpowers/specs/2026-12-19-floor-data-layout-design.md`).
- The code keeps the `FloorLead` names; the user sees *Floor director*.

## Approaches

Three ways of placing the director's thinking were considered:

1. **One-off answers, with the director's own task for acting (picked).** Each question is a single call with the
   director's persona, briefed with the cards and the spec: today's `FloorLead.answer` path, extended to every kind of
   question and better briefed. Overlaps are found by the office from the cards and handed to the director's own
   running task (the *Watch over the floor* task that `FloorDirector.watch` already uses), where the director acts with
   its tools: messages people, or asks the user. Answers are fast and parallel, nobody queues behind the director, and
   it builds on code that works.
2. **An always-on director session for everything.** The director's session gets every card change and every question.
   It knows the floor more like a person, but questions queue one at a time, it costs tokens all day, and its context
   needs constant compacting.
3. **One-off calls for everything, conflicts included.** Cheapest, but the director could never talk to agents, which
   the user asked for.

The user picked approach 1.

Where the spec lives was also decided: **in the office's data** (picked) rather than in the project folder. It keeps
repositories clean and works the same on every floor; the trade-off accepted is that it is not versioned with the code,
so it changes only when the user accepts work.

## Design

### Task cards

A task card is the director's minimal knowledge of one open task. It is built by the office from what it already
records; no model call makes or updates one.

- **Task**: id, title, status, parent task (for sub-tasks), run mode.
- **Who**: the person's name and agent type.
- **Goal**: the task's short name and the first line of its prompt (or brief, for a sub-task).
- **Direction**: the plan's current and next entries, a few words each, from the latest plan update.
- **Areas**: the files the task has touched (what the task's Files tab already computes: on git floors, changes since its
  branch left the base; elsewhere its copy's changes), and, from slice 3, the requirements its intended change touches.

Cards are refreshed when a task starts, its plan changes, it delegates, a turn ends, or it finishes; a closed task's card
goes away. They are kept in memory and rebuilt from the journal at start.

### Questions

Two kinds of question reach the user today, and both go to the director first:

- **A turn that ends asking** (G3, `TurnReader` → `FloorLead.answer`): unchanged in shape. A sub-task's turn is still
  not read; it reports to its lead, and the lead's own turn that ends asking goes to the director. This is how
  sub-task questions reach the director only when their lead cannot answer.
- **A question asked mid-turn** (G2: an ACP elicitation, which arrives at `PermissionDesk.ask` as a request with
  `question`): before it waits for the user, the director is asked. When it answers, the answer goes back to the agent
  as the user's reply would (the option it picks, or its text); otherwise the question waits for the user, with the
  director's suggestion first among the quick answers.

The briefing for every answer holds: the director's persona and the floor's instruction rules (as today), the asking
task's card and its parent's, the other open tasks' cards, the spec's index and the requirements the task's intended
change touches. The director answers only what it can settle from that; anything about the user's own preferences or
outside facts it does not know goes to the user.

The director's own questions, a task over the answers-in-a-row limit, and floors without a director go straight to the
user, as today.

*Builder's calls, settled in design review:*

- **Director answers do not wait in the office's single background line** (`OfficeOracle.askInLine`). Each floor's
  director answers in a line of its own, so a question waits only behind that floor's other director questions, never
  behind turn readings or other background work. An answer that takes longer than a time limit (a module constant,
  about two minutes) gives up and the question goes to the user. When the user answers a waiting question first, the
  director's late answer is dropped.
- **Mid-turn questions of sub-tasks go to the director too.** Their lead is a running agent and cannot be asked in a
  one-off call; the end-of-turn path keeps sub-tasks reporting to their lead.
- **One answers-in-a-row count per task** covers both kinds of question.

### Conflicts

The office compares cards whenever one changes. An **overlap** is two open tasks from different task trees (a task and
its own sub-tasks never conflict) that share a touched file, or, from slice 3, whose intended changes touch the same
requirement. Each new overlap pair is handed once to the director's task as a message naming both tasks, their people,
goals, directions and what they share; the seat log keeps a `conflict` entry so a restart does not repeat it. A pair
that stops overlapping and overlaps again later is handed over again.

Overlaps go to **one dedicated desk task** per floor, the *Watch over the floor* task, found by a marker on the task,
not by being the director's latest task (*builder's call*). It opens when the director is hired, stays open for as
long as they are (it cannot be closed or stopped by hand, only restarted; between messages it rests and uses nothing),
and receives the blocked-lead notices `FloorDirector.watch` sends today. A director seated before this change gets it
at start. It is also where the user talks to the director (see "Giving work through the director"); the director has
no other tasks. The `conflict` entries that keep a restart from repeating an overlap are kept apart from the
seat log's 300-entry cap, for as long as both tasks are open.

The director decides in its task: when sure, it tells the people involved how to split the work or in what order to go,
with its messaging tool; when unsure, its turn ends asking the user, naming both tasks, and that question goes to the
user like any director question.

The director's instructions (`DIRECTOR_SECTION`) say this: keep the floor's tasks built properly and out of each
other's way, settle overlaps with the people involved, and ask the user, naming both tasks, when unsure.

### Giving work through the director

- The director's desk task is its one conversation with the user. Giving the director work from its drawer, its person
  card or the floor's People pane sends a message to that task instead of opening a new task for it.
- The director reads the message against the cards and decides:
  - **Input for an existing task** (it adds to, corrects or redirects work a lead already has): it passes it on to that
    task's lead with `floor_message`, saying it comes from the user, and tells the user where it went.
  - **New work:** it starts a new top-level task with `floor_task_start`, which goes through the same path as *New task*
    with *Let the office decide* (triage, staffing, the queue), in the floor's default run mode. The task's origin says
    it was given by the director for the user. It tells the user which task and who took it.
  - **Not sure which:** its turn ends asking the user, like any director question.
- The director does not do the work itself: its instructions say to route, never to build.

### The director's tools

- `floor_tasks` replaces `leads_list`: every open task on the floor with its card, whether it looks blocked, and the
  questions waiting on the user.
- `floor_message` replaces `leads_message`: a message to the person on any open task, lead or sub-task. It goes now
  when they are free and waits in their queue while they work.
- `floor_task_start(prompt)`: a new top-level task on the floor, as *New task* with *Let the office decide*, given by
  the director for the user. It answers with the task's id and title once triage has placed it.
- `leads_restart` stays.

Only the director may use them, as today.

### Hiring

- `floors.hireLead` takes no agent type; the dialog drops its type picker.
- The commands that seat an existing person or empty the desk go away, with their UI (the *Lead seat* controls). The
  director leaves only when fired; firing frees the desk and the director's office goes away, as today.
- Hiring a second director on a floor that has one is refused (`FloorHasLeadFailure`, as today).
- A floor whose director is of another type keeps them until they are fired.

### The hidden type

A built-in agent type `floor-director` with a `hidden` flag on the agent type. Hidden types are left out of every list
the user or the office chooses from (Agent types page, hire dialogs, triage, auto-hire, department fit, colleagues
list, `colleagues_delegate`, copy to another floor) and are refused when a user or agent tries to hire, assign or
change to them by id. Its instructions are the director's persona plus `DIRECTOR_SECTION`; its department is the
director's office. Like other built-ins, it is brought up to date at start.

### The floor spec

- **Shape:** a capability has an id, a name and a one-line description; a requirement has an id, its capability, a
  title, a statement ("The system shall …") and one or more scenarios; a scenario has an id, a *when* and a *then*.
- **Storage:** in the office's data with the floor's other records, following the floor data layout. Removing a floor
  removes its spec.
- **Spec tab:** lists capabilities with their requirements and scenarios; the user adds, edits and removes each. Every
  text in English and pt-PT.
- **In prompts:** every new task gets the index (capability names and one line each), after the notebook and kept
  scripts.
- **Office tool** `spec_read(capability?)`: the whole index, or one capability with its requirements and scenarios.
- **Interview:** the onboarding interview can propose a draft spec; proposals wait for the user like notebook proposals.

### Intended changes and verification

- **Office tool** `spec_intend` (a top-level task's lead only): the task's intended change, a list of deltas, each
  *add* (capability, title, statement, scenarios), *change* (requirement id, new title/statement/scenarios) or *remove*
  (requirement id, why). A new call replaces the previous change. New capabilities can be added by name.
- **Plan run mode:** the intended change is shown with the plan approval; approving the plan approves the change. In
  the other modes it shows on the task page. *Builder's calls:* approval is never held back; a plan approval that
  arrives with no intended change says so on the card ("no spec change recorded"). A change replaced after approval is
  marked *changed after approval* on the task and in the review packet; it is not asked again.
- **Delegation:** `colleagues_delegate` takes optional scenario ids; their text goes into the brief.
- **Office tool** `spec_verify(scenario, outcome, evidence)`: any person on the task tree; the latest mark per scenario
  counts.
- **Review packet:** the intended change, each scenario with its mark and evidence, and "n of m verified". Accepting the
  work applies the change to the floor spec; dropping it discards the change. A delta whose requirement was changed or
  removed since the task started is shown as out of date, and the user chooses to apply it anyway or skip it.
- **Every way work leaves the review desk** (`ReviewDesk`):
  - *merge* and *accept* apply the change.
  - *pull request* applies it when the pull request is delivered (`follow()`), and discards it when the pull request
    is closed.
  - *keep* discards it (*builder's call*): kept work comes back as a new task, which records its own change.
  - *finish on its own* (work that ships without a review packet): the change is applied when the work ships, and a
    notice tells the user which requirements changed, with a link to the Spec tab (decided by the user).
- **Contradictions:** when `spec_intend` is called, a one-off director call checks the change against the requirements
  it touches and those of the same capabilities; a contradiction with a scenario the change does not list is sent to
  the lead as a director message and logged.

### Docs

FEATURES.md: R13, R13b and R13d updated; new rows for task cards, all-question routing, overlaps, the floor spec, the
Spec tab, intended changes, verification and the review packet's spec part.

## Left to the builder

- Exact names of models, failures, commands and events, following the code's conventions.
- How cards are stored in memory and when exactly they are refreshed, within "no model call".
- The briefing's wording and size limits for the director's answers; the spec index and tool output limits.
- How an elicitation's form fields that are not a choice are filled from the director's text.
- How the Spec tab and the review packet's spec part look, within the existing Rules page and review packet styles.
- The migration of a floor whose seated director is not of the new type: no data change is needed beyond what the
  hidden type and the removed seat command require.
