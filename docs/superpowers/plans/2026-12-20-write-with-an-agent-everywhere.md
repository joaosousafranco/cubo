# Write with an agent: connections, apps and harnesses, with the agent option first everywhere

## Goal

Connections, apps and harnesses can be written with an agent ("Write with an agent"). Wherever an existing one can be
edited, it can also be changed with an agent ("Change … with an agent"). Writing by hand stays available for every
entity. On every Library and Settings header, the agent option is the highlighted one (primary button, first) and the
manual one is secondary (outline). This also fixes two findings from the playbook review.

Follows [the playbook workshops plan](2026-12-20-playbook-workshops.md); read it first.

## How it works today

- **Workshops** are generic over `WORKSHOP_KINDS = ['agentType', 'skill', 'rule', 'playbook']`
  (`packages/contract/src/kernel/Workshops.ts`). Each kind writes one draft file in a scratch folder (`DRAFT_FILES`,
  `core-api/src/domain/models/Workshop.ts`). Its persona and format come from `WorkshopRules.workshopPersona`. The
  library reads and saves through `OfficeWorkshopLibrary.read/save/context`. `Workshops.ts` re-reads the draft after
  each turn (around line 278) and saves with `library.save(kind, draft, targetId, floorId)` (around line 234).
  `workshops.save` carries only `{ workshopId }`. A workshop's transcript is kept on disk (`workshop-transcript-book`).
- **Connections** (`domain/models/Connector.ts`, `ConnectorsService`): the connection's shape (`ConnectorInput`: name,
  kind, address, `signIn` = `none | bearer | header <name> | env <variable>`, writes, agentTypeIds) is stored **apart**
  from its secret. `ConnectorSecretsRepository` keeps `{ id, value }` and nothing ever shows it; the view only has
  `signedIn: boolean`. `connectors.add` takes an optional `secret`, and `connectors.signIn` sets or forgets it. The
  manual form is `ConnectionForm` in `console/.../library/ConnectionsTab.tsx`, where the secret is optional.
- **Apps** (`domain/models/App.ts`, `AppsService`): an app is a **folder** (APP.md + page + commands that run the
  project's own shell commands). The app keeps pointing at that folder (`App.folder`), and `reinstall` reads it again.
  An app belongs to a floor (`floorId`, optionally `global`). There is already an agent path: `apps.create` starts a
  **task on the floor** whose person follows the make-an-app steps (`APP_HOW_TO`): write in `.cubo/apps/<name>/` (or the
  user's apps folder for a global one), try the commands in the floor's folder, call `apps_install` (`AppsService.put`,
  which updates the app with the same name). The console has `CreateAppForm` (the agent path, with a floor picker and a
  global switch) and `InstallForm` (manual, from a folder) behind one "Create an app" header button.
- **Harnesses** (`domain/models/Harness.ts`, `HarnessesService`): `HarnessInput = { name, description?, command,
  args?, env?, modeMap? }`. Built-in harnesses cannot be updated (`BuiltInHarnessFailure`). `env` values are stored with
  the harness and set by `harnesses.setEnvironment` (`HarnessEnvironment.tsx`). Its page is
  `console/.../catalog/HarnessesPage.tsx`, with a single primary "New harness" button. The manual dialog is in
  `CatalogDialogs.tsx` (~line 508).
- **Button emphasis is backwards today.** `AgentTypesActions` (agent: outline, AGENT.md: outline, by hand: primary),
  `SkillsActions`, `PlaybooksActions` (agent: outline, by hand: primary), and `RulesTab`'s top button (agent: outline;
  each section's own add button is outline too). Connections and apps use the plain `ADD` map in `LibraryPage.tsx`.
- **Review findings:** (a) `pt.ts` `workshops.new.playbook` is "Novo playbook com um agente". (b) `WorkshopDialog`
  titles a change workshop `workshops.new.<kind>` before it has started (line 52), and
  `PlaybooksTab.test.tsx:242` asserts that wrong title ("New playbook with an agent" for a change).

## Decisions

### 1. Secrets never reach a workshop (connections and harnesses)

The agent drafts only the non-secret **shape**. The **values** (a connection's token, key or password, and every value
of a harness's environment) are typed by the user in the workshop dialog when they save. They go straight from that form
to the existing secret store. They are never written to the scratch folder, the draft, the transcript, the workshop view
or the snapshot.

| Option | For | Against |
| --- | --- | --- |
| **A. The draft names the secrets; the user types them at save, in the workshop dialog (chosen)** | One step, so it saves a connection that works and lists its operations at once. The agent can't see a secret. Builds on the split that already exists (`ConnectorSecretsRepository`, `signedIn`). | `workshops.save` takes a `secrets` map, and the workshop view must say which fields to ask for. |
| B. Save without secrets; the user signs in afterwards on the card (`connectors.signIn`, `harnesses.setEnvironment`) | No change to `workshops.save`. | Two steps. The first `describe` fails with no sign-in, so a fresh connection shows a "problem". Easy to forget. |
| C. Placeholders (`${secret:NAME}`) that the office swaps in at call time | Lets the agent "use" a secret. | New machinery in every call path, and secrets would end up in agent-visible text. Out of proportion. |

Defence in depth, because the agent may still be *told* a secret by the user:
- The format says, in both the persona and the format: "Never write a token, key, password or variable value. Name it;
  the user types it when they save."
- `ConnectorRules.carriesSecret(address)` refuses a draft whose address has URL user-info (`user:pass@`), a query
  parameter named like `token|key|secret|password|auth`, or (for `mcpStdio`) an argument like
  `--token=…`/`--api-key …`/`--password …`. The message is "Write the address without the secret; type it when you
  save." The harness draft refuses any `NAME=value` line in its environment section.
- The dialog's hint asks the user never to paste a secret into the chat, because the transcript is kept.
- Unknown keys in `secrets` (not asked for by the draft) are refused, so nothing can be smuggled into `env`.

This is hard to undo once users rely on it, so record it as `docs/decisions/0004-secrets-never-reach-workshops.md`
(Task 12).

### 2. Connections and harnesses are new workshop kinds

`WORKSHOP_KINDS = ['agentType', 'skill', 'rule', 'playbook', 'connection', 'harness']`. Each kind is one text draft
that the library parses and saves, exactly like a playbook, so we keep one mechanism (dialog, "Being written" list,
compaction, context meter). Both belong to the whole office, so `floorId` is ignored, the same as for playbooks.

- `DRAFT_FILES.connection = 'CONNECTION.md'`. Frontmatter only, one value per line:
  `name` (≤60), `kind` (`mcpStdio|mcpHttp|openapi|graphql`), `address` (≤2000), `sign-in`
  (`none` | `bearer` | `header <Header-Name>` | `env <VARIABLE>`), `writes` (`off|ask`), and optionally `agent-types`
  (comma-separated ids; left out means every type). Anything after the frontmatter is notes and is ignored. It is
  validated by `ConnectorRules.parseConnectionDraft` (a new method), then by the existing `createConnector` /
  `changeConnector`.
- `DRAFT_FILES.harness = 'HARNESS.md'`. Frontmatter `name`, `description`, `command`. Then optional sections, one item
  per line: `## Args` (one argument per line; this avoids shell-quoting rules that differ on Windows), `## Environment`
  (variable **names** only, `[A-Za-z_][A-Za-z0-9_]*`), and `## Modes` (`<run mode>: <harness mode id>`, run modes from
  `RunMode`). It is validated by `HarnessRules.parseHarnessDraft` (new), then by `createCustomHarness` /
  `updateHarness`.
- Change workshops: `read('connection', id)` renders the connection as CONNECTION.md with `ConnectorRules.connectionText`.
  It holds no secret, because the model has none. `read('harness', id)` renders HARNESS.md with
  `HarnessRules.harnessText`, which lists env **names only**. A built-in harness gives `BuiltInHarnessFailure`, and its
  card shows no change button. Both renderers must round-trip through their parsers (tested).

### 3. Apps are not a workshop kind; they keep the floor task and gain "change"

| Option | For | Against |
| --- | --- | --- |
| **A. Keep `apps.create` (a task on the chosen floor) as "Write with an agent"; add `apps.change` (chosen)** | Already built and tested. The person works in the floor's folder, so they can **try the commands** there, which a scratch folder cannot. The app's folder lives on (`App.folder` is read by reinstall). `apps_install` / `put` already updates an app with the same name, and a changed command starts switched off again. | It runs as a task on the floor, not in the workshop dialog. That is a different surface from the other entities. |
| B. A workshop kind `app` with a draft folder, installed on save by copying into `.cubo/apps/<name>/` | Same dialog as the rest. | Multi-file drafts (APP.md + page). A copy step. The commands can't be tried against the project. A second "make an app" path to keep in step with the skill. The scratch folder is deleted on close, so the copy must be right first time. |

Floor: a new app goes to the floor picked in `CreateAppForm` (default: the current floor), or to every floor with the
global switch, as today. A change runs on the app's own `floorId`. For a global app it edits the folder in the user's
apps folder, where it already lives.

### 4. Button order and emphasis, everywhere

On every header: **[agent: primary, `Sparkles`, first] [manual: `variant="outline"`, after]**. On every card the agent
change (`WandSparkles` `IconButton`, `workshops.changeWith`) comes **before** the manual edit. Manual paths are never
removed.

| Place | Agent (primary) | Manual (outline) |
| --- | --- | --- |
| Library › Agent types (`AgentTypesActions`) | Write with an agent | Write an AGENT.md · New agent type |
| Library › Skills (`SkillsActions`) | Write with an agent | Add |
| Library › Playbooks (`PlaybooksActions`) | Write with an agent | New playbook |
| Library › Connections (new `ConnectionsActions`) | Write with an agent | Add connection |
| Library › Apps (new `AppsActions`) | Write with an agent (opens `CreateAppForm`) | Install from a folder (opens `InstallForm`; it replaces the link inside `CreateAppForm` on this tab) |
| Rules (`RulesTab` top) | Write with an agent | each section's add button (already outline) |
| Harnesses (`HarnessesPage`) | Write with an agent | New harness |

The `ADD` map and `isAddTab` in `LibraryPage.tsx` go away, because every tab now has an `*Actions` component.

## Changes

### contract
1. `kernel/Workshops.ts`:
   - `WORKSHOP_KINDS` gains `'connection'` and `'harness'`. Update the doc comment.
   - `export type WorkshopSecretField = { readonly name: string; readonly kept: boolean }`. `name` is
     `CONNECTION_SIGN_IN_FIELD` or an env variable name. `kept` is true when a value is already stored (a change), so
     a blank field keeps it.
   - `export const CONNECTION_SIGN_IN_FIELD = 'sign-in'`.
2. `contract/Commands.ts`:
   - `'workshops.save'`: `{ workshopId, secrets: z.record(z.string().max(200), z.string().max(10_000)).optional() }`.
   - `'apps.change'`: `{ appId: id, request: z.string().max(4000).min(1) }`.
3. `contract/OfficeSnapshot.ts` `WorkshopView`: `readonly secretFields?: readonly WorkshopSecretField[]`. Update the
   `targetId` comment ("an agent type's, a skill's, a playbook's, a connection's or a harness's id").

### core-api
4. `domain/models/Workshop.ts`: `DRAFT_FILES.connection = 'CONNECTION.md'` and `DRAFT_FILES.harness = 'HARNESS.md'`.
   Add `secretFields?: readonly WorkshopSecretField[]` to `Workshop`. Update the comments.
5. `domain/models/ConnectorRules.ts`:
   - `parseConnectionDraft(text, agentTypeIds: readonly string[]): Result<ConnectorInput, InvalidConnectorFailure>`. It
     uses the same frontmatter reader the other drafts use (`SkillFiles.frontmatter`, as `WorkshopRules.parseRuleDraft`
     does), and refuses an unknown agent type id.
   - `connectionText(connector: Connector): string`: the inverse.
   - `carriesSecret(kind, address): boolean`: the checks in Decision 1. `parseConnectionDraft` calls it.
6. `domain/models/HarnessRules.ts`:
   - `export type HarnessDraft = { readonly input: Omit<HarnessInput, 'env'>; readonly envNames: readonly string[] }`
     (in `Harness.ts`).
   - `parseHarnessDraft(text): Result<HarnessDraft, InvalidHarnessFailure>`. It refuses a `NAME=value` line with "Write
     only the variable's name; you type its value when you save." It also refuses an unknown run mode, a duplicate
     name, or a missing `command`.
   - `harnessText(harness: Harness): string`: names only, never a value.
7. `domain/models/WorkshopRules.ts`:
   - `FORMATS.connection` and `FORMATS.harness` describe the two files above. Use `CONNECTOR_KINDS`,
     `SIGN_IN_KINDS`, `WRITE_POLICIES`, `RUN_MODES` and the max lengths from their modules; do not copy the values.
     Both end with the secrets rule from Decision 1.
   - `NOUNS.connection = 'a connection'` and `NOUNS.harness = 'a harness'`.
   - `workshopTitle` takes `name` for both kinds (the frontmatter has no `title`). Check how it picks the field per
     kind and add the two.
8. `domain/services/office-workshop-library/OfficeWorkshopLibrary.ts` (inject `ConnectorsService`,
   `HarnessesService`, `ConnectorRules` and `HarnessRules`):
   - Refactor first, with no change in behaviour: `save(kind, text, options: WorkshopSaveOptions)` where
     `WorkshopSaveOptions = { targetId?; floorId?; secrets? }`. Five positional optionals invite mistakes. Update
     `Workshops.ts` and the tests.
   - `read('connection', id)` → `connectionText`, or `ConnectorNotFoundFailure`. `read('harness', id)` →
     `harnessText`, `HarnessNotFoundFailure`, or `BuiltInHarnessFailure` for a built-in.
   - `save('connection', …)`: parse. Refuse any `secrets` key other than `CONNECTION_SIGN_IN_FIELD`, and refuse the
     sign-in field when `sign-in` is `none`. New: `connectors.add(input, secret)`. Change: `connectors.update(id,
     input)`, then `connectors.signIn(id, secret)` only when a secret was typed (blank keeps the current one). Secrets
     are optional, as in the manual form.
   - `save('harness', …)`: parse. Refuse any `secrets` key that is not in `envNames`. Build `env` with each name taking
     the typed value, or else the current value (change only). A name that has neither → `InvalidHarnessFailure("Type
     a value for NAME.")`. A name dropped from the draft is removed. New: `harnesses.create({ ...input, env })`. Change:
     `harnesses.update(id, { ...input, env })`. **Check** that `HarnessRules.updateHarness` replaces `env` from the
     input; if it keeps the old one, follow with `harnesses.setEnvironment`. After saving, probe the harness the same
     way the manual dialog does (`CatalogDialogs.tsx` ~508).
   - New `secretFields(kind, draft, targetId?): Promise<readonly WorkshopSecretField[]>`. A connection gives
     `[{ name: 'sign-in', kept: <signedIn of the target> }]` unless its sign-in is `none`. A harness gives one field per
     env name, with `kept: name in current.env`. Every other kind, and a draft that does not parse, gives `[]`. It never
     returns a value.
   - `context('connection')`: the agent types (reuse the playbook list builder, as a private method). `context('harness')`
     → `undefined`.
9. `domain/services/workshops/Workshops.ts`:
   - After each draft read (~278), set `secretFields` from `library.secretFields(kind, draft, targetId)`, and include
     them in the view mapper (grep `WorkshopView` in core-api).
   - `save(workshopId, secrets?)` passes `secrets` to `library.save` and **nowhere else**: not to the journal, events,
     transcript or logs. A refused save keeps the workshop open (as now). The typed values are not kept, so the user
     types them again.
   - The `workshops.save` command handler (grep `'workshops.save'` under `communication/`) passes `secrets` through.
10. Apps:
    - `domain/models/AppRules.ts`: `buildChangeBrief(app: App, request: string): string`. It names the app, its folder,
      `APP_MANIFEST_STEP`, `APP_PAGE_STEP`, and "keep its `name`; call `apps_install` with the same folder: it updates
      the app, and a changed command starts switched off until the user switches it on".
    - `domain/services/apps-service/AppsService.ts`: `change(appId, request): Promise<Result<{ taskId }, AppNotFoundFailure
      | InvalidAppFailure | Failure>>`. An empty request → `InvalidAppFailure('Say what should change.')`. It runs
      `tasks.create({ floorId: app.floorId, prompt: buildChangeBrief(...), target: { kind: 'auto' }, maySplit: false })`,
      the same as `create`.
    - Command handler for `'apps.change'` beside `'apps.create'`.
11. Providers: update `app/providers/*` and `test/TestOffice.ts` for the new `OfficeWorkshopLibrary` constructor.

### console
12. i18n `en.ts` / `pt.ts` (pt-PT, formal). Use "ligação" for a connection, "procedimento" for a playbook, and keep
    "harness" and "app" as the pt file already does.
    - Fix (a): `workshops.new.playbook` → "Novo procedimento com um agente".
    - `workshops.new.connection` "New connection with an agent" / "Nova ligação com um agente";
      `workshops.new.harness` "New harness with an agent" / "Novo harness com um agente".
    - Fix (b): `workshops.changeTitle.<kind>` for every kind: "Change an agent type / a skill / a playbook / a connection
      / a harness with an agent" / "Alterar um tipo de agente / uma skill / um procedimento / uma ligação / um harness
      com um agente". `rule` is not needed (rules are not changed in workshops); leave it out of the type, the same way
      `read('rule')` fails.
    - `workshops.hint.connection`: "An agent writes the CONNECTION.md with you in a scratch folder. It never sees a token
      or key: you type the sign-in when you save. Do not paste secrets in the chat." Plus pt.
      `workshops.hint.harness`: the same idea for HARNESS.md and its environment values. Plus pt.
    - `workshops.first.connection` "What should this connection reach?" / "O que deve esta ligação alcançar?";
      `workshops.first.harness` "Which agent should this harness start?" / "Que agente deve este harness iniciar?".
    - `workshops.secrets.title` "Typed here, never shown to the agent" / "Escrito aqui, nunca mostrado ao agente";
      `workshops.secrets.signIn` "Token, key or password" / "Token, chave ou palavra-passe";
      `workshops.secrets.keep` "Leave blank to keep the current value" / "Deixe em branco para manter o valor atual".
    - `apps.change.title` "Change {{name}} with an agent" / "Alterar {{name}} com um agente"; `apps.change.request`;
      `apps.change.hint` "A person on {{floor}} changes the app's folder and installs it again; a changed command starts
      switched off." / pt; `apps.change.submit` / `apps.change.started`.
    - `apps.fromFolder` "Install from a folder" / "Instalar a partir de uma pasta" (a header button; reuse
      `apps.create.fromFolder` if it reads the same).
13. `components/workshops/WorkshopDialog.tsx`:
    - Title: `workshop?.title ?? t(targetId ? \`workshops.changeTitle.${kind}\` : \`workshops.new.${kind}\`)`.
    - When `workshop.secretFields?.length`, render a new `WorkshopSecrets` component above Save
      (`components/workshops/WorkshopSecrets.tsx`). It has one `type="password"` input per field (label: the sign-in
      key, or the variable name verbatim), with a "keep" placeholder when `kept`. Its values stay in component state,
      are sent with `run('workshops.save', { workshopId, secrets })` (only the non-blank ones), and are cleared after
      the call, whatever the result.
14. `pages/library/ConnectionsTab.tsx`: export `ConnectionsActions({ adding, onAdd })`. Render `<WorkshopsList
    kind="connection" />` at the top. On `ConnectionCard`, add a change `IconButton` before the edit button →
    `openDialog({ kind: 'workshop', workshopKind: 'connection', targetId: connector.id })`.
15. `pages/library/AppsTab.tsx`: export `AppsActions` (primary → the agent form, outline → the folder form). This
    needs the tab's `adding` state to say which: `adding: false | 'agent' | 'folder'`, or two flags, whichever is
    smaller in `LibraryPage`. On `AppCard`, a change `IconButton` opens a small inline `ChangeAppForm`
    (`components/apps/ChangeAppForm.tsx`: a request textarea → `run('apps.change', …)`, then a notice/link to the task,
    the same way `CreateAppForm` reports `apps.create`).
16. `pages/catalog/HarnessesPage.tsx`: header actions as in the table. Render `<WorkshopsList kind="harness" />` above
    the grid. On `HarnessCard`, a change `IconButton` for custom harnesses only (`!harness.builtIn`), before the edit.
17. Flip the emphasis: `AgentTypesActions`, `SkillsActions`, `PlaybooksActions` and the `RulesTab` top button. The
    agent button loses `variant="outline"`; the manual buttons gain it. `LibraryPage.tsx`: drop `ADD` / `isAddTab` and
    use `ConnectionsActions` / `AppsActions`.

### docs
18. `docs/FEATURES.md`: connections, apps and harnesses can be written and changed with an agent, and say how secrets
    are typed at save. `docs/ARCHITECTURE.md`: the two new kinds, why apps use a task, and the secrets rule.
    `docs/decisions/0004-secrets-never-reach-workshops.md`: Decision 1, in the format of 0001–0003.

## Tasks, in order

Size: S ≈ under 1 hour, M ≈ half a day. **‖** marks a task that can run in parallel with the others in its group.

| # | Task | Files | Size | Depends on |
| --- | --- | --- | --- | --- |
| T1 ‖ | Review findings (a)+(b): pt fix, `changeTitle` keys for the existing kinds, dialog title, fix `PlaybooksTab.test.tsx:242/262/266` | `pt.ts`, `en.ts`, `WorkshopDialog.tsx`, tests | S | — |
| T2 ‖ | Flip the button emphasis on the four existing places (17, without `LibraryPage`'s new actions) | `AgentTypesTab.tsx`, `SkillsTab.tsx`, `PlaybooksTab.tsx`, `RulesTab.tsx`, tests | S | — |
| T3 | Contract (1–3) | `kernel/Workshops.ts`, `Commands.ts`, `OfficeSnapshot.ts`, `Vocabulary.test.ts` | S | — |
| T4 | Refactor `OfficeWorkshopLibrary.save` to an options object; no change in behaviour | library, `Workshops.ts`, tests | S | T3 |
| T5 ‖ | Connection rules: `parseConnectionDraft`, `connectionText`, `carriesSecret` | `ConnectorRules.ts` (+test) | M | T3 |
| T6 ‖ | Harness rules: `HarnessDraft`, `parseHarnessDraft`, `harnessText` | `Harness.ts`, `HarnessRules.ts` (+test) | M | T3 |
| T7 | Workshop formats, nouns and titles (7); `DRAFT_FILES` (4) | `WorkshopRules.ts`, `Workshop.ts` (+tests) | S | T5, T6 |
| T8 | Library read/save/secretFields/context for both kinds (8, 11) | `OfficeWorkshopLibrary.ts`, providers, `TestOffice.ts` (+test) | M | T4, T7 |
| T9 | `Workshops.ts` secretFields + secrets on save + command handler (9) | `Workshops.ts`, view mapper, handler (+tests, e2e) | M | T8 |
| T10 ‖ | `apps.change` (10) | `AppRules.ts`, `AppsService.ts`, handler (+tests, e2e) | S | T3 |
| T11 | Console: i18n (12), `WorkshopSecrets`, connections/apps/harnesses actions and cards (13–16), `LibraryPage` | console files (+tests) | M | T9, T10, T1, T2 |
| T12 ‖ | Docs and ADR (18) | docs | S | T9, T10 |

Commit each task on its own (`feat(core-api): …`, `feat(console): …`, `fix(console): …`).

## Tests (TDD, AAA, 100% coverage on every metric, per package)

- **`ConnectorRules.unit.test.ts`**: a full CONNECTION.md parses to the exact `ConnectorInput`. Each `sign-in` form
  parses (`header X-Api-Key`, `env GITHUB_TOKEN`). Refused: a missing name, an unknown kind/writes/sign-in, an unknown
  agent type. `carriesSecret` is true for `https://u:p@h`, `https://h/x?api_key=1`, and `npx srv --token=abc` on
  `mcpStdio`; false for `https://h/openapi.json` and `npx srv --port 3000`. `connectionText` → `parseConnectionDraft`
  round-trips for every kind.
- **`HarnessRules.unit.test.ts`**: args one per line, including one with spaces. Env names are kept. A `KEY=value` line
  is refused with the exact message. Refused: a duplicate name, an unknown run mode, no command. `harnessText` of a
  harness whose env is `{ API_KEY: 's3cret' }` does **not** contain `s3cret`, and it round-trips.
- **`WorkshopRules.unit.test.ts`**: the connection and harness personas name the noun, the file and the secrets rule.
  `workshopTitle('connection'|'harness', draft)` takes `name`.
- **`OfficeWorkshopLibrary.unit.test.ts`**:
  - Connection: read found / not found. Save new with a secret → `add(input, 'tok')`. Save a change with a blank secret →
    `update`, and no `signIn`. A change with a secret → `update` then `signIn`. An unknown secrets key is refused. The
    sign-in field when `sign-in: none` is refused. `secretFields` gives `[]` for `none`, `kept` follows `signedIn`, and
    gives `[]` for an invalid draft.
  - Harness: read of a built-in → `BuiltInHarnessFailure`. Save new with all values → `create` with the exact env. A new
    one with a missing value → `InvalidHarnessFailure('Type a value for API_KEY.')`. A change keeps an untyped current
    value and drops a removed name. An unknown key is refused. `secretFields` sets `kept`.
  - `floorId` is ignored for both. `context('connection')` lists the types; `context('harness')` is `undefined`.
- **`Workshops.unit.test.ts`**: the view carries `secretFields` after a turn. `save(id, secrets)` hands them to the
  library. They appear in **no** published event, journal entry or transcript (assert on the fakes' recorded calls).
- **`AppRules` / `AppsService.unit.test.ts`**: the change brief names the folder and "keep its name". `change` starts a
  task on `app.floorId`. Not found → `AppNotFoundFailure`. A blank request → `InvalidAppFailure`.
- **e2e with the fake ACP agent only** (`test/fixtures/fake-acp-agent.mts`), beside
  `app/office-lifecycle/PlaybookWorkshops.e2e.unit.test.ts`. Never real credentials.
  - `ConnectionWorkshops.e2e.unit.test.ts`: the agent writes a bearer CONNECTION.md. `workshops.save` with
    `{ 'sign-in': 'tok-e2e' }` → the connection is in the snapshot with `signedIn: true`, and `FakeConnectorClients`
    received the token. The string `tok-e2e` is absent from the serialized snapshot, the workshop folder
    (`FakeWorkshopFolders`) and the transcript store. A change workshop renames it and keeps the sign-in.
  - `HarnessWorkshops.e2e.unit.test.ts`: the same for a HARNESS.md with `## Environment API_KEY`. A draft with
    `API_KEY=x` is refused and the workshop stays open.
  - `apps.change` starts a task whose prompt names the app's folder.
- **Console** (`*.test.tsx`):
  - `WorkshopDialog`: the change title when `targetId` is set (en and pt). `WorkshopSecrets` shows one password field
    per `secretField`, and `run` is called with only the non-blank values; the fields are empty after save.
  - `PlaybooksTab.test.tsx`: the change dialog is named "Change a playbook with an agent" (fix the three wrong
    assertions).
  - For each of the seven places in the table: the agent button is first and has no outline class, and the manual
    button has the outline class. Assert on the variant's class, the same way existing tests check variants (or
    `data-variant`, if the button primitive sets it).
  - Connections, Apps and Harnesses: the agent button opens the right workshop or form; the card's change button opens it
    with `targetId` (apps: `ChangeAppForm` runs `apps.change`). A built-in harness has no change button.
    `WorkshopsList` shows open connection and harness workshops.
  - The `LibraryPage` header per tab.

## Risks

- **A user pastes a secret into the chat.** It is kept in the transcript. Mitigation: the hint, the persona rule, and the
  `carriesSecret` / `NAME=value` refusals stop it reaching the saved shape. They do not stop it reaching the transcript.
  Likelihood: medium. Impact: high. Owner: this plan (hint and ADR).
- **`carriesSecret` is a heuristic**: it can miss an odd secret or refuse an odd but innocent address. Keep it narrow and
  tested. The user can still add the connection by hand.
- **`updateHarness` may not replace `env`** (unverified): see 8; check it in T8.
- **Apps run as a task, not in the dialog**: a different surface. It is accepted for the reasons in Decision 3.

## Gate

From the root: `npm run lint`, `npm run typecheck`, `npm run test:coverage`, `npm run build`. Never force-push.

## Questions only the user can answer

1. **Harness environment: are all values typed by hand?** The plan treats every env value as a secret, so even
   `LOG_LEVEL=debug` is typed in the save form. The alternative lets the draft carry values the agent marks as not
   secret, which is less safe and relies on the agent's judgment. Recommended: all by hand.
2. **Apps change through a task on the floor**, not in the workshop dialog (Decision 3). Is that acceptable, or must
   every entity use the same dialog even if the agent cannot try the app's commands?
