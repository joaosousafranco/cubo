# Cubo

A local web app (Fastify server + React SPA) where coding agents from any ACP harness work as an office. See
[README.md](README.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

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
- `Result`/`Fail` from `@jsfsi-core/ts-crossplatform` instead of throwing; no casts, no `any`.
- 100% coverage on every metric. Gate: `npx biome check src`, `npm run typecheck`, `npx vitest run --coverage`,
  `npm run build`.
- Dependencies: the latest version, pinned exactly.
- UI: shadcn-style components on Tailwind 4 and Radix; every text in English and Portuguese (pt-PT); light, dark and
  system themes.
- Runs on Windows, macOS and Linux.

## Testing agents

Tests and local checks use the fake ACP agent (`src/server/test/fixtures/fake-acp-agent.ts`). Never use the host's own
agent credentials.
