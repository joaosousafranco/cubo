# Core API (NestJS)

The office server and the `cubo` command: NestJS 12 on Express through `@jsfsi-core/ts-nestjs`, compiled to CommonJS
(`dist/src/main.js`). The root [CLAUDE.md](../../CLAUDE.md) holds the principles; this file holds how core-api is
written. [Decision 0003](../../docs/decisions/0003-workspaces-and-nestjs.md) records why.

## Layout

```
src/
  main.ts                       parses the command line, writes the environment, AppFactory starts the office
  mcp-shim.ts                   stdio bridge to the office's MCP tools, for agents that cannot reach HTTP
  app/
    app.module.ts               imports the two config modules, spreads the provider lists, applies the request guard
    app-factory/                creates the Nest app (WsAdapter, createApp), listens, shuts down on signals/disconnect
    office-lifecycle/           start (OfficeLoading, OfficeRoutines, token), listening lines, stop; the e2e tests
    providers/<area>.providers.ts   adapters, tasks, people, workplace, tools, communication, models
    office-configuration.service.ts, office-data-folder/, startup-options/, data-folder-problem/
  communication/
    controllers/<group>/        commands (one controller per command group) and the HTTP reads
    gateways/events/            WS /api/events and OfficeEventHub (the OfficeEvents port)
    middlewares/request-guard/  bearer token and loopback Host check on every route
    mcp/                        McpController at /mcp
    tools/<family>/             the office's MCP tools, one ToolFamily class per family
  domain/
    models/                     types, failures and the @Injectable classes that own their behaviour
    ports/                      abstract classes: the DI tokens adapters implement
    services/<kebab>/           the office's services
  adapters/<kebab>/             ACP agents, Chrome, git, the file system, terminals, speech, the token file…
  repositories/<kebab>/         abstract repository token + its Json* implementation over OfficeDataFolder
test/                           TestModels, TestOffice (hand composition for domain tests), OfficeTesting (real
                                AppModule boot), CommunicationTesting, fakes, fixtures (fake ACP agent, fake MCP server)
configuration/.env.test         the environment the tests load
```

## Dependency injection

- Every service, adapter, repository, controller helper and model class is `@Injectable()` and takes only classes in
  its constructor. Tunable numbers are module constants or `protected` members a test subclass overrides — never
  primitive constructor parameters.
- Ports and repositories are abstract classes used as tokens and bound in the area's provider list:
  `{ provide: Worktrees, useClass: GitWorktrees }`, `{ provide: AgentRuntime, useExisting: CompactingRuntime }`.
- A constructor-injected class needs a runtime import; mark it so Biome keeps it:
  `// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference`.
- Cycles between services go through `@Inject(forwardRef(() => X))`, never used in the constructor body.
- Add a class to its area's `src/app/providers/<area>.providers.ts`; each list has a unit test that compiles it
  against empty stand-ins, and the e2e tests boot the whole `AppModule`.
- Configuration: `appConfigModuleSetup()` (APP_PORT, CORS_ORIGIN, JSON_BODY_LIMIT, LOG_LEVELS) and
  `configOfficeModuleSetup()` (CUBO_DATA_DIR, CUBO_HOST, CUBO_DEV, CUBO_OPEN, and the optional CUBO_ORIGINS: exact origins, comma-separated, that the console may be served from when the office listens for remote access, and the optional CUBO_REMOTE_EVENTS, written by `--remote-events`: with remote access on, event senders on other computers may reach sources that sign), both read through `ConfigService`.
  `main.ts` writes them from the command line (`StartupEnvironment`); tests load `configuration/.env.test`.

## Controllers

Thin: one service call, failures mapped with `isFailure(X)(failure)` (never `instanceof`). HTTP reads validate params
and queries with `SafeParams` / `SafeQuery` and zod schemas in the controller's `models/`:

```typescript
@Controller('api/snapshot')
export class SnapshotController {
  constructor(private readonly queries: OfficeQueries) {}

  @Get()
  async snapshot(): Promise<OfficeSnapshot> {
    const [snapshot, failure] = await this.queries.snapshot();
    if (isFailure(StorageFailure)(failure))
      throw new InternalServerErrorException(failureView(failure));
    return snapshot;
  }
}
```

**Commands** are the documented exception to `SafeBody`: the console expects `POST /api/commands/:name` to answer 200
with `{ ok: true, value } | { ok: false, failure }`. Each command group has a controller; `@CommandInput(name)` parses
the body with `COMMANDS[name]` from the contract, and `commandResult` turns the service's `Result` into the envelope:

```typescript
@Command('floors.rename')
async rename(@CommandInput('floors.rename') { floorId, name }: ParsedCommand<'floors.rename'>): Promise<CommandResult> {
  return commandResult(await this.floors.rename(floorId, name));
}
```

`UnknownCommandController` answers unknown names; `ConsoleController` (the built console and the SPA fallback) is
registered last, after `/mcp`.

## Repositories

An abstract token in `repositories/<x>-repository/<X>Repository.ts` (extends the `Repository<T>` port) and its
`Json<X>Repository` over `OfficeDataFolder.path('<file>.json')`. Domain services inject the token, never the JSON class.

## Edges and logging

- The domain imports only `domain/` and repository tokens; controllers reach adapters only through domain services
  (Biome `noRestrictedImports`).
- Logging only in adapters, through `CustomLogger` from `@jsfsi-core/ts-nestjs`. Nest's own lines follow LOG_LEVELS
  (warnings and errors by default), so the person sees only `Cubo is running at …`.

## Testing

- Vitest with `unplugin-swc` (decorator metadata), `src/**/*.unit.test.ts`, AAA comments, new tests grouped
  `describe('happy path' | 'error handling')`.
- Domain services: hand composition through `test/TestOffice.ts` / `test/TestModels.ts`, in-memory repositories and
  fakes, `mock<T>()` from `@jsfsi-core/ts-crossplatform` for collaborators a test does not exercise.
- Controllers, gateway, middleware, MCP: `createTestingApp` over a small module with mocked services, `supertest`.
- The office end to end: `test/OfficeTesting.ts` boots the real `AppModule` on a temp data folder and drives it over
  HTTP, with the fake ACP agent (`test/fixtures/fake-acp-agent.mts`) — never a real agent or the host's credentials.
- **Every test runs within Vitest's default 5 s and never raises its own timeout**: `test/test.setup.ts` fails one that
  does, and a `vi.waitFor` stays inside it (`timeout: 4_500`, `interval: 10`). A slow test is fixed at its cause: a fake
  in place of real work, fake timers in place of waiting (advance by the code's exported constant), a smaller example in
  place of a stress loop (`LeavingRace` runs 6 sweeps, not 30), a fake agent that pauses 20 ms between streamed updates
  (`FAKE_ACP_STREAM_MS`), not 100. A new test does not sleep to show something does not happen.
- **Test runtime.** Test files share their worker's modules (`isolate: false`, projects in `test/vitest-projects.mts`);
  a file that calls `vi.mock`/`vi.doMock` is detected and runs in the `unit-own-modules` project with its own module graph,
  which costs seconds: mock through IoC overrides instead. `test/test.setup.ts` undoes fake timers, stubbed env/globals and
  spies after each file, and `restoreMocks` restores spies before each test. The office end to end boots one `AppModule`
  per test on its own data folder (`OfficeTesting`): its state is the data folder, so unlike a stateless app it is not shared
  across a file's tests. What it spawns is cheap on purpose: the fake agent runs on Node's own type stripping
  (`node fake-acp-agent.mts`, no `tsx`: about 130 ms a start instead of 350), so keep it to erasable TypeScript syntax
  (no enums, namespaces or parameter properties).
- **Real-Chrome suites run apart.** A `*.chrome.*.test.ts` file drives this computer's Chrome (a launch costs seconds,
  and it skips where there is none), so coverage cannot rely on it: `npm run test` and `test:coverage` leave it out,
  `npm run test:chrome` runs it (`vitest.chrome.config.mts`, project `chrome`) and CI runs that after the coverage step.
  Files run one at a time, each launching Chrome once in `beforeAll` and sharing it across its tests; never raise a timeout. A global setup (`test/chrome.global-setup.ts`) starts and stops one
  Chrome first: the first Chrome on a fresh machine took 14 s to open (0.1 s after), more than a file's 10 s hook. The code
  these suites reach is covered by unit tests with fakes.
- **Clean output**: no `stdout |` / `stderr |` lines, fixed at the cause. Check with
  `env -u AI_AGENT -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT npm run test:coverage`: inside an agent, Vitest's agent
  reporter hides them. Keep `NODE_OPTIONS=--no-experimental-webstorage` on every `test*` script.
- Run with `env -u AI_AGENT -u CLAUDECODE` when started from an agent. 100% on every metric. Gate:
  `npx tsc -p tsconfig.json --noEmit`, `npx biome check src test`, `npx vitest run --coverage`, `npm run build`.
- `npm run dev` compiles with `tsc --watch` and runs `node --watch-path=dist dist/src/main.js --dev`: tsx cannot run
  the server, because it does not emit the decorator metadata Nest needs.
