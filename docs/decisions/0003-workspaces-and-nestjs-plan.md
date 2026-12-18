# 0003 plan — moving core-api onto NestJS dependency injection

The recipe every change in this migration follows. The decision and the target layout are in
[0003-workspaces-and-nestjs.md](0003-workspaces-and-nestjs.md).

## Where things stand

- Ports (`src/domain/ports/`) are abstract classes: Nest tokens the in-memory test fakes still satisfy.
- Each aggregate has an abstract repository token (`repositories/floors-repository/FloorsRepository.ts`) and its JSON
  implementation (`JsonFloorsRepository.ts`), which reads its path from `OfficeDataFolder`.
- `app/app.module.ts` is the composition root; `app/office/Office.ts` (the old hand-written one) goes away.
- Domain tests keep composing services by hand (`test/TestOffice.ts`) with the fakes; HTTP and WebSocket tests boot
  `AppModule` through `createTestingApp`.

## Converting a class

1. Add `@Injectable()` (from `@nestjs/common`) to every domain service, adapter, repository implementation and office
   tool class.
2. **Constructor parameters are classes only**, so Nest can read them from `design:paramtypes`:
   - a port → its abstract class; another service, adapter or repository → that class;
   - `Pick<X, 'a' | 'b'>` narrowing → `X` itself;
   - a callback or a bag of callbacks that reaches another service (`{ save: (text) => agentTypes.saveManifest(text) }`)
     → inject that service and call it; when the two services need each other, break the cycle with
     `@Inject(forwardRef(() => Other)) private readonly other: Other` on **both** sides, and never use the other in the
     constructor body;
   - a path under the office's data folder → `OfficeDataFolder` and `folder.path('copies')` in the constructor;
   - a number or string with a default (limits, timeouts, the `git` program) → a module-level constant, with the
     parameter removed; when a test needs another value, give the class a second, test-only constructor path through a
     subclass in the test, never a primitive constructor parameter;
   - an optional collaborator (`rules?: RulesService`) → required; a test that needs it absent passes a fake that does
     nothing.
3. Every runtime import of an injected class carries
   `// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference` (Biome would turn it into
   `import type`, which erases the reference Nest needs). Type-only uses stay `import type`.
4. Logging only in adapters, through `new CustomLogger(ClassName.name)` from `@jsfsi-core/ts-nestjs`, structured
   `(message, metadata)`. Domain services never log.
5. Register the class in your area's provider list, `src/app/providers/<area>.providers.ts`
   (`export const <area>Providers: Provider[] = [...]`). Port bindings go there too:
   `{ provide: Worktrees, useClass: GitWorktrees }`. Never edit `app.module.ts`; it spreads the lists.
6. Keep the tests compiling and passing: update `test/TestOffice.ts` and the unit tests for the new constructor. A test
   may use `mock<T>({ … })` from `@jsfsi-core/ts-crossplatform` for a collaborator it does not exercise. No casts, no
   `any`.

## Areas

| Area | Owns | Provider list |
| --- | --- | --- |
| adapters | `src/adapters/**`, `src/repositories/**`, `src/domain/ports/**` bindings | `adapters.providers.ts` |
| tasks | services: acting-log, compacting-runtime, conversations, frame-throttle, notice-board, office-bootstrap, agent-type-moves, office-oracle, office-queries, permission-desk, review-desk, session-contexts, settings-service, slot-watch, task-* (browser-watches excepted), tasks-service, transcript-book, turn-reader, usage-ledger, usage-queries | `tasks.providers.ts` |
| people | services: agent-type-namer, agent-types-service, automations, floor-director, floor-interview, floor-lead, floors-service, harnesses-service, hire-namer, notebook-service, playbook-library, playbook-runner, rules-service, staff-service, teamwork-service, temporary-staff, visitors-service | `people.providers.ts` |
| workplace | services: apps-service, connectors-service, deck-exports, design-studio, files-service, floor-browsers, floor-chats, floor-library-service, floor-terminals, folder-skills, harness-folder-sync, office-workshop-library, side-pane-test-browsers, skill-advisor, skill-library, skill-sources, speech-service, task-browser-watches, workshops | `workplace.providers.ts` |
| tools | `src/communication/tools/**`, `src/communication/mcp/**` | `tools.providers.ts` |
| communication | `src/communication/controllers/**`, `gateways/**`, `middlewares/**`, `http/**` | `communication.providers.ts` (controllers in `communication.controllers.ts`) |

## Done when

`npx tsc -p tsconfig.json --noEmit`, `npx biome check src test`, and
`env -u AI_AGENT -u CLAUDECODE npx vitest run --coverage` (100% on every metric) pass in `packages/core-api`, and
`npm run build` produces `dist/src/main.js`, which starts the office.
