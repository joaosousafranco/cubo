# Cubo

A local web app (NestJS server + React SPA, and a tray app) where coding agents from any ACP harness work as an office.
See [README.md](README.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Packages

npm workspaces under `packages/`, each with its own CLAUDE.md for how it is written:

| Package | What it is |
| --- | --- |
| [`contract`](packages/contract/CLAUDE.md) | `@cubo/contract`: the wire contract and shared vocabulary both apps import |
| [`core-api`](packages/core-api/CLAUDE.md) | `@cubo/core-api`: the office server, NestJS on Express (`@jsfsi-core/ts-nestjs`), the `cubo` command |
| [`console`](packages/console/CLAUDE.md) | `@cubo/console`: the React SPA (`@jsfsi-core/ts-react`), served by core-api once built |
| [`desktop`](packages/desktop/CLAUDE.md) | `@cubo/desktop`: the Electron tray app that runs the built core-api |

Node 26.15.1 and npm 11.21.3 (see `.nvmrc`; `engine-strict`); run `nvm use` before any npm command. Install with
`npm run setup` (`npm ci --legacy-peer-deps`: `@jsfsi-core/ts-react` lists peers the console does not
use). To move every dependency to its latest version, run `npm run update:deps` and then `npm run setup:clean`, which
regenerates the lockfile. Dependency install scripts run only for the packages approved in the root `allowScripts`
(`npm install-scripts ls` lists new ones to review).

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
- Runs on Windows, macOS and Linux.

## Testing agents

Tests and local checks use the fake ACP agent (`packages/core-api/test/fixtures/fake-acp-agent.mts`). Never use the host's own
agent credentials.
