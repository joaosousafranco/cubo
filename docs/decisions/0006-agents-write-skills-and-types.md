# 0006 — Agents write skills and agent types

Status: proposed (option B assumed; the user had not chosen when this was written) · 2026-12-24

## Context

Only the user adds to a floor's library today: agent types (`AgentTypesService.create` / `saveManifest`, AGENT.md),
skills (`SkillLibrary.add`, SKILL.md plus the files in its folder), from the console or from a workshop. An agent that
sees work its colleagues aren't specialised for can only do it itself or hand it to the nearest built-in type. A
marketing director, for example, should be able to write a *content writer* type and the skills *write a LinkedIn
post* and *record a feature video* (with the recording steps as a script inside the skill's folder), then hand work to
that type in parallel.

The office already lets agents propose things that wait for the user: `rules_propose` (attention center),
`scripts_propose` and `notebook_propose` (the task's review packet). What an agent writes into a skill or a type turns
into instructions that other agents follow, so this crosses a trust boundary: agent output becomes standing prompt
input.

## Threats (STRIDE, short)

| Threat | Path | Mitigation |
| --- | --- | --- |
| Tampering / persistent injection | A prompt-injected agent writes a skill or type that steers every later task | Nothing reaches the floor's library without the user keeping it; until then it is seen only by the task that wrote it and that task's sub-tasks |
| Elevation of privilege | A written type asks for more than its author has (`mayRun`, `mayWrite`, office tools, another harness) | A proposed type gets at most its author's permissions and tools, and runs on its author's harness; the office enforces this, not the text |
| Spoofing | The text claims to come from someone else | `proposedBy` is set by the office from the task's tool key, never read from the input |
| Information disclosure | A staged skill folder links outside the task's folder | Files are read only from the staging folder, with the same link check as `scripts_propose` |
| Denial of service | Endless proposals or huge files | At most 5 types and 10 skills per task; the existing SKILL.md / AGENT.md / file size limits |

## Options

| | A. Proposal only | B. Use in the task now, keep on approval | C. Straight into the floor's library |
| --- | --- | --- | --- |
| What it is | Waits in the review packet, like scripts | Usable at once by the task that wrote it and its sub-tasks (delegate to the type, read the skill); in the review packet to keep for the floor or drop | Saved to the floor's library at once, marked with its author; the user edits or removes it later |
| Parallel work | Blocked until the user approves | Not blocked | Not blocked |
| Blast radius of a bad one | None | One task tree | Every later task on the floor |
| Cost to build | Lowest | Medium: proposals scoped to one task tree | Low |

## Decision

**B** (recommended, assumed until the user says otherwise). Agents propose with two new office tools, `skills_propose`
and `agent_types_propose`. A proposal lives in the existing stores with a `proposal` field, is visible only within
its task tree, and shows in the task's review packet with Keep and Drop. Keeping it moves it into the floor's library;
dropping it removes it and lets its idle people go. A built-in skill, `build-your-team`, teaches the leads when and how
to do this.

## Consequences

- Leads can grow the team for work nobody on the floor is specialised for, and the user keeps the final say on what the
  floor keeps.
- Agent types and skills carry an optional `proposal`; every list that feeds the library, hire lists, floor-folder sync
  and other tasks must leave proposals out. That filter is the main risk of regressions and is tested at each list.
- Out of scope for now: an agent proposing a new *version* of an existing skill or type (a name already taken is
  refused, with a hint to propose a rule or tell the user), and proposing playbooks.
