# 0006 — Plan: agents write skills and agent types

Implements [decision 0006](0006-agents-write-skills-and-types.md). Each step is TDD (AAA), keeps 100% coverage and
passes the package gate before the next. Unless a step says otherwise, paths are under `packages/core-api/src/`.

## What stays

- The user's own ways to create types and skills (console, workshops, registries) are unchanged.
- `rules_propose`, `scripts_propose`, `notebook_propose` and the temporary skills-only types are unchanged.
- Kept types and skills behave exactly as user-made ones (floor library, hire lists, sync to the floor's folder).

## 1. Contract — `packages/contract`

- `src/kernel/LibraryProposals.ts` (new): `SKILL_STAGING = '.cubo/skills'`, `MAX_TYPE_PROPOSALS = 5`,
  `MAX_SKILL_PROPOSALS = 10`, and the type `LibraryProposal = { taskId, taskTitle, name? }`.
- The agent type and skill views in the snapshot gain an optional `proposal: LibraryProposal`.
- Test: the constants and the view schemas parse with and without `proposal`.

## 2. Domain models

- `domain/models/AgentType.ts`, `domain/models/Skill.ts`: optional `readonly proposal?: LibraryProposal`.
- `domain/models/LibraryProposals.ts` (new, `@Injectable` class):
  - `visibleTo(proposal, task, tasks)`: true when the proposal has none, or its `taskId` is the task or one of the
    task's ancestors (`parentTaskId` chain).
  - `cappedType(input, author: AgentType)`: the proposed type's `mayRun`, `mayWrite` and `tools` can't go beyond
    its author's (`OfficeTools.officeToolsOf(author)`); `harnessId` is the author's; `model` / `effort` are the
    author's unless the text names something else.
  - `checkSkills(names, library, taskId)`: every skill a proposed type names exists and is either kept or proposed by
    the same task tree; otherwise an `InvalidAgentTypeFailure` that lists the skills it may use.
- Tests: `LibraryProposals.unit.test.ts`: visible to the author, to a sub-task and to a sub-sub-task, not to a
  sibling or to another task; every cap (permissions above the author's are lowered, below are kept); unknown skill;
  skill proposed by another task.

## 3. Domain services

- `domain/services/library-proposals-service/LibraryProposalsService.ts` (new):
  - `proposeSkill(taskId, stagedFolder, personName?)`: read `<SKILL_STAGING>/<id>/SKILL.md` and its other files
    through `WorkspaceFiles`, from the task's seat (`TaskTerminalAccess`), with the same resolve / link refusal as
    `KeptScriptsService.proposeNow`. Then `SkillLibrary.add(text, floorId, files)` with `proposal` set. Refuse at
    `MAX_SKILL_PROPOSALS` per task, and when the id is taken.
  - `proposeType(taskId, agentMd, personName?)`: `AgentManifest.parseAgentManifest`, then
    `LibraryProposals.checkSkills` and `cappedType`, then `AgentTypesService.create(input, floorId)` with `proposal`.
    Refuse at `MAX_TYPE_PROPOSALS`.
  - `keep(kind, id)`: clear `proposal`. A type keeps the proposed skills it names with it. Publishes `office.changed`.
  - `drop(kind, id)`: remove it. A type: idle people of it leave (`PeopleLeaving`); refused with a message while one
    of them is working. A skill: refused while a proposed type that names it remains (drop the type first).
  - Tidy the staged folder after keep or drop, as scripts do.
- `SkillLibrary.add` / `AgentTypesService.create` take an optional `proposal`; `AgentTypeRules` keeps it.
- Filter proposals out of: `AgentTypesService.list` callers that build the library and hire lists,
  `SkillLibrary.list` for the library, `SkillAdvisor`, `HarnessFolderSync` / floor-folder writes, `FloorLibraryService`.
  Pass the visibility in where the task is known: `TeamworkService.findType` (use `visibleTo` with the delegating
  task) and `TaskSkills.of`.
- Tests: `LibraryProposalsService.unit.test.ts`: propose skill (with a file), link outside the staging folder refused,
  unreadable refused, taken id refused, limit refused; propose type capped and with its skills; keep a type keeps its
  skills; drop with an idle person, refused with a busy one; drop skill refused while a type names it. In the existing
  tests of each filtered list: a proposal is left out; in `TeamworkService.unit.test.ts`: the author's task and its
  sub-task can delegate to a proposed type, another task gets "no agent type called".

## 4. Office tools

- `communication/tools/library-tools/LibraryTools.ts` (new `ToolFamily`), registered in `TaskToolbox`:
  - `skills_propose { id }`: "Write it first in `.cubo/skills/<id>/SKILL.md` in your folder, with any scripts,
    references or templates beside it. Usable at once by you and your sub-tasks; the user keeps it for the floor or
    drops it with your work."
  - `agent_types_propose { agentMd }`: an AGENT.md (frontmatter title, description, skills, permissions; then its
    instructions). Says what was capped in the reply, and how to delegate to it.
  - Refusals come back as `ToolRefusal` with the failure's message, as `ScriptTools` does. Hidden from a type with
    `mayWrite === false` (it can't write the staging folder).
- `ColleagueTools`: `colleagues_delegate`'s description says it may name a type proposed in this task.
- Tests: `LibraryTools.unit.test.ts` (each tool, task gone, each refusal, the cap note); `TaskToolbox.unit.test.ts`
  (the tools are hidden from a type that may not write).

## 5. Controllers

- `communication/controllers/agent-types/agent-types.controller.ts`: `POST /api/agent-types/:id/keep`; drop uses the
  existing `DELETE`, routed to `LibraryProposalsService.drop` for a proposal.
- `communication/controllers/skills/skills.controller.ts`: `POST /api/skills/:id/keep`, `DELETE` likewise.
- Snapshot mappers carry `proposal`.
- Tests: each endpoint in the controllers' unit tests (keep, drop, not a proposal, not found).

## 6. Built-in skill

- `domain/models/WorkSkills.ts` (or `BuiltInSkills.ts`): a new skill `build-your-team`: when work fits nobody on the
  floor (check `colleagues_list` and `skills_list` first), write one agent type per job and a skill per repeatable
  piece of work; move deterministic steps (recording a video, formatting a post, publishing) into a script inside the
  skill's folder that the skill tells the agent to run; give a type only the permissions its job needs; never put
  secrets in the text; then delegate to it and say in the report what you proposed. Worked examples: a content writer
  type with a *LinkedIn post* skill; a *record a feature video* skill with its recording script.
- Add it to `unit-director`, `product-owner` and `tech-lead` in `BuiltInAgentTypes.ts`; mention it in
  `delegate-work`. Nothing in it depends on one harness.
- Tests: `BuiltInSkills.unit.test.ts` / `BuiltInAgentTypes.unit.test.ts` expectations updated.

## 7. Console — `packages/console`

- `ui/pages/review/ReviewPacket.tsx`: two sections, "Agent types {name} wrote" and "Skills {name} wrote", like the
  scripts section, each with a card (new `ProposedAgentTypeCard.tsx`, `ProposedSkillCard.tsx`) that shows the text
  (and a skill's files), the capped permissions, and Keep / Drop.
- The library pages and hire dialogs leave proposals out (filter on `proposal`).
- Bindings for the two new endpoints; texts in English and pt-PT.
- Tests: each card (shows the text, keep, drop, drop refused message); the packet shows both sections only when there
  are proposals; library and hire lists leave proposals out.

## 8. Docs

- `docs/ARCHITECTURE.md`: a line on library proposals beside rules and scripts. README feature list, one line.

## Checks

From the root: `npm run lint`, `npm run typecheck`, `npm run test:coverage` (100%, clean output with
`env -u AI_AGENT -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT`), `npm run build`. Smoke: the office with `CUBO_HOME` in a
temp folder loads and floors show.

## Risks

- A list that forgets the proposal filter leaks a proposal to other tasks: each filtered list has its own test.
- Dropping a type whose person is mid-task: refused, with a message, never forced.
