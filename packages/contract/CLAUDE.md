# Contract

What core-api and the console share, and nothing else: the wire contract and the office's shared vocabulary. Both
apps import it as `@cubo/contract/<folder>/<File>`; it compiles to CommonJS with declarations (`dist/`), and the apps'
tsconfig and vitest configs alias it to `src/` so tests and typechecks need no build.

```
src/
  contract/   the wire: COMMANDS (each command's zod input), the snapshot and server-event views, files, usage, folders
  kernel/     the vocabulary both sides compute with: words and limits (Apps, Designs, Review…), ids, transcripts,
              compaction, folder access, models
```

- A change here is a change to the wire: the console and core-api move together, in the same change.
- No runtime dependency beyond `zod`; no Node or browser APIs.
- Logic lives in class methods (see the root CLAUDE.md); constants and types are fine as they are.
- Every test runs within Vitest's default 5 s and never raises its own timeout: `test/test.setup.ts` fails one that does.
- 100% coverage on every metric for `kernel/` (`contract/` holds schemas and types and is excluded). Gate:
  `npx tsc -p tsconfig.json --noEmit`, `npx biome check src`, `npx vitest run --coverage`, `npm run build`.
