# 0003 — npm workspaces, NestJS and the jsfsi-core libraries

## Context

Cubo grew as one package with four source roots (`src/server`, `src/web`, `src/desktop`, `src/shared`), a Fastify
server wired by hand in one composition function (`createOffice`), domain logic as loose functions over plain data, and
a home-made IoC on the web side. The other jsfsi codebases share one technical vision, written down in the
jsfsi-core-typescript templates and followed by their largest user: npm workspaces, a NestJS API on
`@jsfsi-core/ts-nestjs` and `@jsfsi-core/ts-nodejs`, a React console on `@jsfsi-core/ts-react`, hexagonal layers with
fixed folder names, classes over loose functions, and one set of naming and testing rules. Cubo follows that vision
from now on, so a person who knows one jsfsi codebase knows this one.

## Decision

### Workspaces

```
packages/
├── contract/   @cubo/contract  — the HTTP/WebSocket contract both sides validate against (zod schemas, views, events)
├── core-api/   @cubo/core-api  — NestJS server: the office, its agents, its MCP endpoint; serves the console's build
├── console/    @cubo/console   — React 19 + Vite SPA
└── desktop/    @cubo/desktop   — Electron tray shell that runs core-api
```

- Root `package.json` holds only workspaces, the shared toolchain (Biome, TypeScript, tsx, concurrently) and scripts
  that fan out with `--workspaces --if-present`. Every dependency is pinned exactly in the package that uses it.
- One root `biome.json` and one root `tsconfig.json`; each package extends it.
- `@cubo/contract` is the one shared package: the shapes on the wire. Each side still translates at its edge (the
  console's adapters parse every answer with the contract's schemas; core-api's controllers map domain models to
  contract views). Neither app imports the other.
- The fake ACP agent stays a core-api test fixture (`packages/core-api/test/fixtures/fake-acp-agent.mts`).

### core-api (NestJS)

```
src/
  main.ts                                  parse CLI options → configuration → AppFactory.start
  app/
    app.module.ts                          the composition root: spreads providers/<area>.providers.ts
    office-lifecycle/OfficeLifecycle.ts    loads the data, starts the routines, stops everything on the way out
    app-factory/AppFactory.ts              NestFactory + ts-nestjs createApp, listen, graceful shutdown
    <name>-configuration.service.ts        zod schema + ConfigModule.forRoot(registerAs(...parseConfig))
  communication/
    controllers/<feature>/<feature>.controller.ts   thin: SafeParams/SafeBody/SafeQuery, one service call, failure → HTTP
    controllers/<feature>/models/<name>.model.ts     request schemas (zod const + z.infer type)
    controllers/<feature>/<feature>.mappers.ts       domain → contract view (functions allowed here)
    gateways/events/                                 WebSocket /api/events
    middlewares/                                     the request guard (token, loopback host)
  domain/
    models/                                flat: models, value types and `XxxFailure extends Failure`
    services/<name>-service/Name.ts        @Injectable, returns Result, never throws, never logs
  adapters/<kebab>/Name.ts                 @Injectable; the only place that touches Node, git, Chrome, ACP, MCP…
  repositories/<name>-repository/Name.ts   JSON-file persistence per aggregate
test/
  test.setup.ts, fixtures/fake-acp-agent.mts
configuration/
  .env.test
```

- **Commands keep their wire contract.** `POST /api/commands/:name` with the `{ ok, value } | { ok: false, failure }`
  envelope stays, so the console needs no protocol change; it is served by one controller per command group
  (`floors.controller.ts` answers `floors.*`), each handler validating its body with `@CommandInput(name)` against
  `COMMANDS[name]`. A bad body answers `200 { ok: false, failure: InvalidCommandFailure }` through
  `CommandExceptionFilter` rather than `SafeBody`'s 400, which the console would not read; an unknown name answers
  `UnknownCommandFailure` from a fallback controller.
- **Ports are abstract classes in `domain/ports/`**, bound in the module with `{ provide: Port, useClass: Adapter }`
  — nexusvet's port mechanism. Cubo keeps one for every edge the domain reaches, not only where production has two
  implementations, because its test suite runs the real domain against in-memory implementations of each port
  (`test/InMemory*.ts`, `test/Fake*.ts`): those are the second implementation. An abstract port holds only abstract
  public members, so the in-memory ones satisfy it structurally. Each aggregate's repository is an abstract token
  (`repositories/floors-repository/FloorsRepository.ts`) with its JSON implementation beside it
  (`JsonFloorsRepository.ts`).
- **Domain tests compose the domain by hand** (`test/TestOffice.ts`) from those in-memory implementations; HTTP,
  WebSocket and MCP tests boot `AppModule` through `createTestingApp` with `{ type, value }` overrides.
- Configuration through `appConfigModuleSetup()` and package configuration services; CLI flags are written into the
  environment before the module boots, so the same schemas validate them.
- Logging only in adapters, with `CustomLogger` from `@jsfsi-core/ts-nestjs`.
- Build with `tsc -p tsconfig.build.json` (decorator metadata), tests with Vitest + `unplugin-swc`.

### console

```
src/
  adapters/<kebab>/Name.ts                 HTTP (HttpSafeClient + contract schemas), WebSocket, browser APIs
  domain/models/                           flat: types, failures and the classes that own their behaviour
  domain/ports/                            what the domain needs from adapters
  domain/services/<name>-service/Name.ts   orchestrate adapters through ports, return Result
  ui/app/AppBindings.ts                    inversify bindings (the composition root)
  ui/app/, ui/components/, ui/pages/, ui/i18n/, ui/styles/, ui/theme/
test/
  setup.ts, app-bindings-overrides.ts
```

- `IoCContextProvider`, `useInjection`, `useService` and `createBindingsOverrides` from `@jsfsi-core/ts-react`.
  Its `firebase` peer is not used by Cubo; installs use `--legacy-peer-deps`, as the other jsfsi codebases do.
- Components call domain services directly (`useService` to load, `useInjection` + a handler to act); no custom hooks
  wrap services. Tests render through `AppProviders` with `AppBindingsOverrides`.

### desktop

`packages/desktop/src/{adapters,domain/{models,ports,services}}`, under the folder rules below; it starts
`@cubo/core-api`'s built `dist/src/main.js` (found with `require.resolve`) and ships `@cubo/console`'s build beside it.

### Rules every package follows

- Folders kebab-case, files and classes PascalCase and equal; a class's folder is named after it
  (`domain/services/floors-service/FloorsService.ts`). `find packages/*/src -type d -name '*[A-Z]*'` returns nothing.
- No barrel files. `import type` for types (with the NestJS DI `biome-ignore` on injected classes).
- Logic lives in class methods; no exported or module-level functions in domain, adapter or repository code (React
  components and controller mappers excepted). Collaborators come through the constructor.
- Public service methods take a named domain model. Models are `type`s and never derived with `Pick`/`Omit`/`Partial`.
- `Result`/`Fail`/`isFailure` from `@jsfsi-core/ts-crossplatform`; no `instanceof` on failures; no `any`, no casts.
- Tests: core-api `*.unit.test.ts` with `describe('happy path' | 'error handling' | 'logging')`; console
  `*.test.tsx` with `describe('Render' | 'Behavior' | 'Error handling')`; AAA comments; 100% coverage on every metric.

## Consequences

- Every file moves, and the server's wiring is rewritten as a Nest module. The wire protocol, stored data and UI do not
  change; Nest's own start-up lines follow LOG_LEVELS, so `cubo` still prints only its link.
- The server cannot run under tsx (esbuild writes no decorator metadata): `npm run dev` compiles with `tsc --watch`
  and runs the built `main.js` under `node --watch-path`, and the desktop tests compile contract and core-api before
  they start the real server. tsx stays for the test fixtures and the MCP shim's source fallback.
- The built console is served by a Nest controller (`ConsoleController`, registered last) instead of `@fastify/static`.
- Cubo's own principles stay: ACP harnesses only, no office scripting language, English and pt-PT, three themes,
  Windows/macOS/Linux.
