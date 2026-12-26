# Cubo

A local web app (NestJS server + React SPA, and a tray app) where coding agents from any ACP harness work as an office.
See [README.md](README.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Packages

npm workspaces under `packages/`, each with its own CLAUDE.md for how it is written:

| Package                                   | What it is                                                                                           |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| [`contract`](packages/contract/CLAUDE.md) | `@cubo/contract`: the wire contract and shared vocabulary both apps import                           |
| [`core-api`](packages/core-api/CLAUDE.md) | `@cubo/core-api`: the office server, NestJS on Express (`@jsfsi-core/ts-nestjs`), the `cubo` command |
| [`console`](packages/console/CLAUDE.md)   | `@cubo/console`: the React SPA (`@jsfsi-core/ts-react`), served by core-api once built               |
| [`desktop`](packages/desktop/CLAUDE.md)   | `@cubo/desktop`: the Electron tray app that runs the built core-api                                  |

Node 26.15.1 and npm 11.21.3 (see `.nvmrc`; `engine-strict`); run `nvm use` before any npm command. Install with
`npm run setup` (`npm ci --legacy-peer-deps`: `@jsfsi-core/ts-react` lists peers the console does not
use). Dependency install scripts run only for the packages approved in the root `allowScripts`. To update Node, npm
and every dependency, follow [docs/UPDATING-DEPENDENCIES.md](docs/UPDATING-DEPENDENCIES.md) step by step.

## Principles

- **The UI concepts and features are what matter; under the hood are ACP harnesses.** Agents are Claude Code, Gemini
  CLI, Codex and any other harness that speaks the Agent Client Protocol. Do not bring in concepts that only exist in
  one vendor's agent SDK (its scripting languages, capability modules, accounts, organisation-specific services), and
  do not name another product in code, UI text or docs.
- **No office scripting language.** When work needs to run deterministically, the agent uses the tools it already
  has: its harness's own tools (Claude Code and the others run commands, edit files and use their MCP servers), the
  office's MCP tools, or the project's own commands (tests, build, shell scripts). When no tool can do it, the agent
  asks the user. Do not add a scripting language or script runner to the office for this.
- **Built-in agent types and skills** describe how to work with those tools; they never depend on a feature only one
  harness has.

## How the code is written

- TypeScript, hexagonal architecture, DDD; TDD with AAA tests (`// Arrange`, `// Act`, `// Assert`).
- `Result`/`Fail` from `@jsfsi-core/ts-crossplatform` instead of throwing; no casts, no `any`. Lean on the jsfsi-core
  libraries (`ts-crossplatform`, `ts-nodejs`, `ts-nestjs`, `ts-react`) before writing a helper of our own.
- **Layout:** `domain/{models,ports,services/<kebab>}`, `adapters/<kebab>`, `repositories/<kebab>` (core-api),
  `communication/` (core-api's controllers, gateways, middlewares, MCP tools), `ui/` (console). Folders are kebab-case;
  files are PascalCase and named exactly after the class they hold; no barrel files.
- **Edges:** the domain sees only its models, its ports and repository tokens; adapters and controllers reach each
  other only through domain services. Biome's `noRestrictedImports` enforces this per layer.
- **Classes over loose functions:** logic in `domain/`, `adapters/` and `repositories/` lives in class methods,
  internals as private methods; collaborators come through the constructor and are composed at the composition root
  (core-api's Nest providers, the console's `AppBindings`). Module constants are fine; React components, hooks and
  controller `*.mappers.ts` stay functions. No static-only classes.
- **Dependency injection in core-api:** `@Injectable()` classes, abstract classes as ports and repository tokens,
  `// biome-ignore lint/style/useImportType: NestJS DI needs runtime class reference` on runtime imports of injected
  classes. See [the decision](docs/decisions/0003-workspaces-and-nestjs.md).
- 100% coverage on every metric, per package. Gate, from the root: `npm run lint`, `npm run typecheck`,
  `npm run test:coverage`, `npm run build`.
- Dependencies: the latest version, pinned exactly.
- UI: shadcn-style components on Tailwind 4 and Radix; every text in English and Portuguese (pt-PT); light, dark and
  system themes.
- **A change users can see updates its question in the in-app Docs** (`/docs`) in the same change, and re-records a docs
  video it makes wrong: see [docs/IN-APP-DOCS.md](docs/IN-APP-DOCS.md).
- Runs on Windows, macOS and Linux.

## Testing

TDD, 100% coverage, AAA. These rules hold in every package; each package's CLAUDE.md (_Testing_) holds its helpers.

- **Every test runs in milliseconds and never waits on the clock.** Vitest's 5 s default is never raised: each
  package's setup file fails a test that sets its own timeout. A slow test is made fast at its cause (a fake or mock in
  place of real work, fake timers in place of waiting, a unit test in place of a booted office, the part rendered
  instead of the page), never given more time. No test asserts how long something took.
- **Time moves only by fake timers**, advanced by the code's own exported constant; a delay the code keeps private is
  exported for its test. Show that something does not happen by advancing to `DELAY - 1`, never by sleeping.
- **Unit tests are the default**: the class under test with its collaborators faked or mocked (`mock<T>()`, IoC
  overrides). Booting the whole office or spawning a process is kept for the few tests only that can prove it.
- **Files share their worker's modules** (`isolate: false`). A file that calls `vi.mock` is detected and keeps its own
  module graph, so it costs seconds: mock through IoC overrides instead.
- **Parallel-safe and order-independent**: unique ids and temp folders per test, state held in memory fresh per test,
  no test leaning on another's leftovers.
- **Deterministic**: fixed dates and exact expected values, nothing from the machine (no network, no credentials, no
  real `~/.cubo`).
- **Clean output**: no `stderr |` / `stdout |` lines and no `act(` warnings, fixed at the cause, never silenced
  globally. Check with `env -u AI_AGENT -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT npm run test:coverage`: inside an agent,
  Vitest's agent reporter hides that noise.

## Testing agents

Tests and local checks use the fake ACP agent (`packages/core-api/test/fixtures/fake-acp-agent.mts`). Never use the host's own
agent credentials.

A script that boots an office outside the unit tests (perf, docs-video recording, smoke checks) sets `CUBO_HOME` to a temporary
folder and first runs `scripts/lib/fake-office-home.mjs seed <folder>`, which makes the fake agent that folder's office harness:
opening a floor starts the interview, which runs on the office harness, and a fresh folder's is the real Claude Code.
The step refuses a folder outside the system temp folder unless it holds a `.cubo-test-home` file, the real `~/.cubo`, and a folder other than a set `CUBO_HOME`.
`bootOffice` (`scripts/perf/lib/office.mjs`) refuses to boot on any other harness; `npm run test:scripts` covers the step.
