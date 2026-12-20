# Floor Spec Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Slice 2 of the design: each floor keeps a living spec (capabilities → requirements → when/then scenarios)
in the office's data, which the user reads and edits on a Spec tab, every new task starts with its index, agents and
the director read it with an office tool, and the onboarding interview can propose a first draft.

**Architecture:** A per-floor `FloorSplitRepository` of capability records (each embedding its requirements and
scenarios), a `SpecService` in core-api holding them in memory like `NotebookService`, `spec.*` commands and a
`spec` snapshot part, a `spec_read` tool family, an index block in `TaskRunner.takeTurn`, and a Spec tab on the
console's Rules page.

**Tech Stack:** TypeScript, NestJS 12 (core-api), React + Tailwind 4 (console), zod (contract), Vitest, Biome.

**Spec:** `docs/superpowers/specs/2026-12-19-floor-director-and-floor-spec-design.md` (slice 2: "The floor spec").

## Global Constraints

- Hexagonal layout; `Result`/`Fail` from `@jsfsi-core/ts-crossplatform`; no casts, no `any`; classes over loose
  functions; `@Injectable()` everywhere in core-api, new classes added to their area's `src/app/providers/*.providers.ts`
  (and the providers unit tests' counts/token lists).
- Files PascalCase named after their class; folders kebab-case; no barrel files.
- AAA tests (`// Arrange`, `// Act`, `// Assert`), new tests grouped `describe('happy path' | 'error handling')`.
- 100% coverage on every metric, per package. Gate from the root: `npm run lint`, `npm run typecheck`,
  `npm run test:coverage`, `npm run build`. Run tests with `env -u AI_AGENT -u CLAUDECODE`.
- Every UI text in English (`console/src/ui/i18n/en.ts`) and pt-PT (`pt.ts`); light, dark and system themes.
- The spec lives only in the office's data (never in the repository). No other product or spec tool named anywhere.
- Never stage `packages/core-api/CLAUDE.md`, `tsconfig.json` or `vitest.config.mts` (unrelated local formatting).
- Branch `feat/floor-spec`; commit after each task.

## Review Focus

- A floor that is closed: its spec disappears from the snapshot at once and from disk (no reload at start). → Task 1.
- Very long or many entries: the index block and `spec_read` stay bounded (limits below, index capped). → Tasks 1–2.
- Proposed (interview) capabilities never reach prompts, `spec_read` or the director until the user keeps them. → Task 2.
- Removing a requirement or scenario keeps the other ids stable (later slices reference ids). → Task 1.
- An empty spec: no index block at all in prompts (not an empty heading). → Task 2.

---

### Task 1: The spec model, storage, service, commands and snapshot

**Files:**
- Create: `packages/contract/src/kernel/Spec.ts` (limits, view types)
- Modify: `packages/contract/src/contract/Commands.ts`, `OfficeSnapshot.ts`
- Create: `packages/core-api/src/domain/models/SpecCapability.ts` (types), `FloorSpec.ts` (`@Injectable() class FloorSpec`, pure validation and edits), `InvalidSpecFailure.ts`, `SpecNotFoundFailure.ts`
- Create: `packages/core-api/src/repositories/spec-repository/SpecRepository.ts`, `JsonSpecRepository.ts` (`'spec.json'`, `placeOf = floorId`)
- Create: `packages/core-api/src/domain/services/spec-service/SpecService.ts` (+ tests)
- Create: `packages/core-api/src/communication/controllers/spec/spec.controller.ts` (+ test)
- Modify: providers (adapters, models, the service's area, communication), `OfficeLoading.ts`, `OfficeQueries.ts`, `FloorsService.closeRest`, `test/TestOffice.ts`

**Interfaces:**
- Produces (contract `kernel/Spec.ts`):
  ```ts
  CAPABILITY_NAME_MAX = 80; CAPABILITY_DESCRIPTION_MAX = 200; REQUIREMENT_TITLE_MAX = 120;
  REQUIREMENT_STATEMENT_MAX = 600; SCENARIO_PART_MAX = 300; MAX_SCENARIOS = 10;
  MAX_REQUIREMENTS = 50; MAX_CAPABILITIES = 100;
  type SpecScenario = { id: string; when: string; then: string };
  type SpecRequirement = { id: string; title: string; statement: string; scenarios: SpecScenario[] };
  type SpecSource = { kind: 'you' } | { kind: 'interview' } | { kind: 'task'; taskId: string; title: string };
  type SpecCapabilityView = { id; floorId; name; description; requirements: SpecRequirement[]; kept: boolean; source: SpecSource; createdAt; updatedAt };
  ```
  Snapshot: `spec: readonly SpecCapabilityView[]`.
- Commands: `spec.addCapability {floorId, name, description}`, `spec.updateCapability {capabilityId, name?, description?}`,
  `spec.removeCapability {capabilityId}`, `spec.keep {capabilityId}`, `spec.addRequirement {capabilityId, title, statement, scenarios: {when, then}[]}`,
  `spec.updateRequirement {capabilityId, requirementId, title?, statement?, scenarios?: {id?, when, then}[]}` (a scenario
  with an `id` keeps it; without one gets a new id), `spec.removeRequirement {capabilityId, requirementId}`.
- `SpecService`: `load()`, `list(floorId?)`, `kept(floorId)`, the methods behind each command (returning
  `Result<SpecCapability, InvalidSpecFailure | SpecNotFoundFailure | StorageFailure>`), `propose(floorId, draft, source)`
  (saves `kept: false`), `removeFloor(floorId)` (drops the floor from memory). Every change publishes `office.changed`.
- Ids come from `IdGenerator` (`cap`, `req`, `scn` prefixes); names are unique per floor (case-insensitive).

- [ ] **Step 1: Failing tests** — `FloorSpec`: trims and validates every limit (one test per limit, each returning
  `InvalidSpecFailure` with the field), unique capability names per floor, a requirement needs at least one scenario,
  updating scenarios keeps given ids and mints new ones, removing a requirement leaves the others' ids unchanged.
  `SpecService`: add/update/remove/keep round-trip through the repository; `list` newest first by `createdAt`;
  `removeFloor` empties the floor; unknown ids → `SpecNotFoundFailure`; storage failures propagate. Controller: each
  command maps to its service call and failures by name. `OfficeQueries`: snapshot includes `spec`. `FloorsService`:
  closing a floor calls `removeFloor` and `floorData.remove` drops `spec.json` (Review Focus).
- [ ] **Step 2: Run them, see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them, see them pass; core-api and contract coverage 100%.**
- [ ] **Step 5: Commit** — `feat(core-api): a living spec per floor, in the office's data`

### Task 2: The spec in prompts, the `spec_read` tool and the director's briefing

**Files:**
- Create: `packages/core-api/src/domain/models/SpecText.ts` (`@Injectable() class SpecText`) (+ test)
- Create: `packages/core-api/src/communication/tools/spec-tools/SpecTools.ts` (+ test)
- Modify: `SpecService` (`open(task)`, `read(floorId, capability?)`), `TaskRunner.takeTurn` (~L913-920), `TaskToolbox`,
  `tools.providers.ts`, `LeadAnswerText` (`LeadQuestion.spec`), `FloorLead.briefing`

**Interfaces:**
- Consumes: `SpecService.kept(floorId)` (Task 1).
- Produces:
  - `SpecText.indexBlock(capabilities): string` — `''` when empty; else
    `[Floor spec: what this floor's product does — read a capability with spec_read]\n- <name>: <description> (<n> requirements)\n\n`,
    at most `INDEX_MAX = 40` capabilities (then `- … and <k> more`).
  - `SpecText.capabilityText(capability): string` — name, description, then each requirement as
    `<id> <title>: <statement>` with its scenarios as `  <id> When <when>, then <then>`.
  - `SpecService.open(task): string` → `indexBlock(kept(task.floorId))`; inserted after the kept scripts block in
    `takeTurn` (`${notebook}${scripts}${spec}${rules}${prompt}`).
  - Tool `spec_read({ capability?: string })`: no input → the index (or "The floor has no spec yet."); a capability
    name (case-insensitive) or id → `capabilityText`; unknown → refusal listing the names. Kept capabilities only.
  - `LeadQuestion.spec: string` = the index block; `leadAnswerInstruction` adds it under "What the floor's product does".

- [ ] **Step 1: Failing tests** — index block exact text, empty → `''` (Review Focus), cap at 40 with the "more"
  line; capability text exact; proposed capabilities never in `open`, `spec_read` or the briefing (Review Focus);
  `takeTurn` opening prompt contains the block after the scripts block and none on later turns; `spec_read` by name,
  by id, unknown; the director's instruction contains the index.
- [ ] **Step 2: Fail. Step 3: Implement. Step 4: Pass, coverage 100%.**
- [ ] **Step 5: Commit** — `feat(core-api): every task starts with the floor spec's index and reads it with spec_read`

### Task 3: The Spec tab

**Files:**
- Modify: `packages/console/src/ui/pages/rules/RulesSection.tsx` (`TABS` adds `'spec'`, segmented item, panel, proposal badge)
- Create: `packages/console/src/ui/pages/rules/SpecTab.tsx` (+ test), `SpecCapabilityCard.tsx` (+ test) if the tab grows past one responsibility
- Modify: `console/src/ui/i18n/en.ts`, `pt.ts` (`rules.tabSpec`, a `spec:` block), `console/test/fixtures.ts`

**Interfaces:**
- Consumes: snapshot `spec` and the `spec.*` commands (Task 1).
- Produces: a Spec tab listing the floor's capabilities — proposals first (with *Keep* and *Drop*, Drop =
  `spec.removeCapability`), then kept ones by name — each with its requirements and scenarios; add/edit/remove a
  capability; add/edit/remove a requirement with its scenarios (when/then rows, add and remove rows); limits enforced
  in the inputs (`maxLength`) and server failures shown inline. An empty state explains what the spec is and that
  tasks keep it up to date once scenarios land, with *Add a capability*.

- [ ] **Step 1: Failing tests** — tab appears and is selectable by `?rules=spec`; proposal badge count; empty state;
  add capability runs `spec.addCapability`; add requirement with two scenarios; edit keeps scenario ids; remove; keep
  and drop a proposal; a failure shows inline; pt-PT title.
- [ ] **Step 2: Fail. Step 3: Implement (follow `NotebookTab` patterns and components). Step 4: Pass, console coverage 100%.**
- [ ] **Step 5: Commit** — `feat(console): the floor spec on a Spec tab`

### Task 4: The onboarding interview proposes a draft spec

**Files:**
- Modify: `packages/contract/src/kernel/Interview.ts` (`MAX_STARTER_REQUIREMENTS = 8`, `StarterRequirement`, `StarterTeam.spec?`), `Commands.ts` (`STARTER_TEAM.spec`)
- Modify: `packages/core-api/src/domain/models/Interview.ts` (`proposalInstruction`, `parseProposal`) (+ test)
- Modify: `packages/core-api/src/domain/services/floor-interview/FloorInterview.ts` (`setUp`) (+ test)
- Modify: `packages/console/src/ui/pages/floor/OnboardingInterview.tsx` (+ test), i18n

**Interfaces:**
- Produces: `StarterRequirement = { capability: string; title: string; statement: string; when: string; then: string; on?: boolean }`.
  The instruction asks for up to 8 lines `spec: <capability> | <requirement title> | <statement> | <when> | <then>`;
  `parseProposal` reads them (malformed lines skipped, limits applied). `setUp` groups the kept (`on !== false`) lines
  by capability name and saves each capability with `SpecService.propose(floorId, …, { kind: 'interview' })` — so they
  wait on the Spec tab for *Keep*. The interview page shows them in a fieldset with an on/off toggle each, like notes.

- [ ] **Step 1: Failing tests** — parse valid, malformed and over-limit `spec:` lines; cap at 8; `setUp` groups two
  requirements of one capability into one proposed capability and skips `on: false`; the page shows and toggles them.
- [ ] **Step 2: Fail. Step 3: Implement. Step 4: Pass, coverage 100% in contract, core-api and console.**
- [ ] **Step 5: Commit** — `feat: the onboarding interview proposes a first floor spec`

### Task 5: Docs and the gate

**Files:** `docs/FEATURES.md` (new rows for the floor spec, the Spec tab, the spec in prompts and `spec_read`, the
interview's draft), `docs/ARCHITECTURE.md` if it lists per-floor records or tool families.

- [ ] **Step 1: Update the docs** in their existing style.
- [ ] **Step 2: Gate** from the root: `npm run lint && npm run typecheck && env -u AI_AGENT -u CLAUDECODE npm run test:coverage && npm run build` → all pass.
- [ ] **Step 3: Commit** — `docs: the floor spec in FEATURES`
