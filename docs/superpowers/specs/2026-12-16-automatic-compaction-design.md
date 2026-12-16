# Automatic compaction and context display

Date: 2026-12-16

## Intent

Agents in the office spend almost all their tokens re-reading their own context: in three days of use, 98% of 4.4B
tokens were cache reads. A software engineer's single turn makes hundreds of tool calls (one made 890) while its context
climbs to about 350k tokens, so every call re-reads a large context. The user wants Cubo to keep contexts small **on its
own**, by sending the harness's own compact command when needed, and to see how full each agent's context is: a
percentage on the floor, more detail on hover and in the task room, similar to what a coding agent's own context view
shows.

## Goals

- Cubo compacts every multi-turn agent session automatically, with no user action: **task sessions** (including
  automations, which run as tasks), **floor chats with the lead and other chats** (`FloorChats`), and **workshops**
  (`Workshops`). The same rules, limits and display apply to all three:
  - **between turns**: before it sends a prompt, when the context is over the between-turns limit;
  - **mid-turn**: when the context passes the mid-turn limit during a turn, at a safe point.
- Cubo finds each harness's compact command itself, harness-neutrally, and lets the user change it or turn it off.
- The floor shows each person's context fill as a bare percentage next to their name.
- The person hover card and the task room show the detail: used / size, the limits, compactions so far and what they
  freed, the cache share.

## Non-goals

- A per-category breakdown of the context (system prompt, tools, messages). ACP reports only `used`, `size` and an
  optional cost, so Cubo cannot show one without a harness-specific hook.
- One-shot office calls (naming, triage, advice in `OfficeOracle`): their session closes after one answer, so there is
  nothing to compact.
- Changing a harness's own built-in compaction or its environment variables.

## Anti-goals

- Naming any vendor or product in code, UI text or docs. The compact command is whatever the harness advertises.
- A compaction loop: compacting again and again when compaction does not free anything.
- Breaking work in progress: never stop a turn while a tool call is running or a permission question is open.
- A compact command showing up in a transcript as if the user had typed it. It shows as something **Cubo** did.

## Constraints

- Hexagonal architecture, DDD, TDD with AAA tests, `Result`/`Fail`, no casts or `any`, 100% coverage on every metric.
- Every text in English and Portuguese (pt-PT); light, dark and system themes.
- A slash command must be the whole prompt: no preamble, notebook or rules block in front of it.
- ACP lets a client add nothing to a running turn: mid-turn compaction must cancel the turn first.

## Approaches considered

How Cubo learns the compact command:

- **A. Detect it**: read the commands the harness advertises (`available_commands_update`) and use the one named
  `compact`, or an alias such as `compress`. No setup; a harness that advertises none never compacts.
- **B. A harness setting** filled in by hand. Explicit, but one more thing to set up, and it goes stale.
- **C. Detect it, with an override.** Cubo detects it; the harness dialog shows what it found and lets the user change
  it or turn compaction off. **Chosen by the user**: no setup, harness-neutral, and controllable.

## Design (decided)

### Finding the command

- The ACP adapter translates `available_commands_update` into a new activity listing the session's commands (name and
  description). The session keeps the latest list.
- The harness probe also records the commands it was offered (waiting briefly after `session/new` for the update), so the
  harness dialog can show the detected command before any task runs.
- Detection: the first advertised command whose name, case-insensitive and without a leading `/`, is in the alias list
  `compact`, `compress`.
- Harness setting `compaction`: `{ mode: 'auto' }` (default: use the detected command), `{ mode: 'command', command }`
  (use this name), or `{ mode: 'off' }`. The harness dialog shows "Detected: /compact" (or "none advertised") and the
  override. A command the user names is used even when the harness does not advertise it.

### Limits

- The user chooses at what amount of context each compaction applies, on the **Settings page**: two settings, in
  tokens, `compaction.betweenTurns` (default **150,000**) and `compaction.midTurn` (default **200,000**), each with an
  on/off switch. They are stored by the office with its other settings (not as a per-browser preference), because
  compaction runs on the server whether or not a browser is open. A change applies from the next check, without a
  restart.
- Why these defaults (from the office's own tasks, 14–16 Dec): a fresh session starts at about 47k (instructions and
  tools). Final contexts by type, median / 90th percentile: software engineer 208k / 347k, functional QA 282k / 333k,
  automation QA 207k / 276k, code reviewer 149k / 215k, directors, product owners and tech leads 110–130k / 160–175k.
  - 200k mid-turn fires in about half the engineering and QA runs, once or twice each, and turns a context that climbs
    to 350k into a sawtooth between about 60k and 200k: roughly a third fewer tokens re-read per tool call. 300k would
    fire in under a fifth of runs and save little; going much lower than 200k would compact the same run many times and
    lose detail it still needs.
  - 150k between turns lets most leads' and reviewers' conversations keep their full detail, and compacts long chats
    (such as a director's 68-turn chat) before they grow further, at a point where nothing is interrupted.
- The effective limit for a session is the smaller of the setting and 80% of the window `size` the harness reports.
- The mid-turn limit is never below the between-turns limit (the settings form refuses it).

### Between turns

- Before `runTurn` sends a prompt, if the task's last reported `used` is at or over the between-turns limit and the
  harness has a compact command, Cubo first sends the compact command as its own turn, then the prompt.
- Queued messages and steers go through the same check.

### Mid-turn

- On each `usage` activity during a turn, if `used` is at or over the mid-turn limit, Cubo marks the task "compaction
  due".
- At the first safe point after that (no tool call in `pending` or `in_progress`, no open permission question), Cubo
  cancels the turn the way `interrupt` does, sends the compact command, then sends a fixed English continue message:
  "Your context was compacted to save space. Continue the task where you left off." The continue message does not
  appear as a user message; the transcript shows the compaction notice instead.
- A task that the user stopped, interrupted or closed in the meantime is left alone.

### Running a compaction

- The session gets a `compact(command)` call that sends exactly `/<command>` as the prompt, with no preamble or other
  blocks.
- One shared domain service decides when to compact and runs it; `TaskRunner`, `FloorChats` and `Workshops` each call
  it around their prompts and feed it their sessions' activities, so the rules live in one place.
- Cubo records a compaction entry on the task, chat or workshop: when, why (`between-turns` / `mid-turn`), `used` before and after (after
  is the next `usage` report). Every transcript (task, chat, workshop) shows it as an entry by **Cubo**, not by the user or the agent, e.g.
  "Cubo compacted the context: 352k → 41k" (mid-turn: "…, then asked the agent to continue"). Neither the compact
  command nor the continue message appears as a user message.
- While it runs the task stays `working` (no new task status, so slot counting and status maps are untouched); it
  carries a `compacting` flag (translated in the UI as "Compacting…", rather than overwriting the harness's
  operation text). The person's **bubble on the floor shows "Compacting…"** for as long as it
  runs, in a task or a chat, and the task room and chat panel show the same.
- **Usage reports (checked against the bundled adapter, 0.117.1):** it sends `usage_update` on every streamed model
  response during a turn (`message_start` / `message_delta`), and right after a compaction with the post-compaction
  size. A harness that reports only at turn end simply never triggers mid-turn compaction; between-turns compaction
  still works for it.
- If no usage report arrives between the compaction finishing and the next prompt, the entry records the "after" value
  as unknown (shown as "Context compacted"), and the no-loop rule waits for the next report before judging.
- Compacting a task's context does not change its tokens-used totals and usage reports beyond what the harness reports.

### Sessions that start over

- When a task's session opens without resuming its conversation (a recycle or rewind on a harness that cannot resume),
  Cubo clears the task's usage, so it neither compacts a fresh session nor shows a stale percentage. The compaction
  history stays.

### No loops

- If a compaction does not bring `used` below the limit that triggered it, or fails, Cubo does not compact that task
  again for that reason until `used` has grown by at least 20% of the limit since, and records a warning notice once.

### What the user sees

- **Floor name card**: `Alan Turing · 35%`, the context fill (`used / size`, rounded) of the session the person is
  busy in: the task the name card already follows (`nameCard`), otherwise their floor chat that was active most
  recently. Neutral colour below the between-turns limit, warning colour at it, destructive colour
  at the mid-turn limit. No percentage when that task has no usage report.
- **Person hover card**: used / size with a small bar, "compacted 3 times, last 12 min ago, freed 310k", the cache share.
- **Task room** (`ContextMeter`): the existing bar gets ticks at the two limits; clicking it opens a popover with the
  compaction history (time, reason, before → after) and the cache share. Floor chats and workshops show the same meter
  in their panels.

## Calls made after review (not discussed with the user)

- "Compacting" is an operation label over `working`, not a new task status.
- A task's usage is cleared when its session starts over without resuming.
- A compaction with no usage report afterwards is recorded with an unknown "after" value, not as a failure.
- A person with no task shows the context fill of their most recently active floor chat on their name card.

## Left to the builder

- Names of types, files, activities and i18n keys, following the code's existing patterns.
- How the probe waits for the commands update (a short timeout is fine).
- How the Settings page and harness dialog lay out the new fields, using the existing components.
- The exact visual of the limit ticks and the popover.
