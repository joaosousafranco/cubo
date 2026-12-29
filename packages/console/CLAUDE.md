# Console (React SPA)

The office in the browser: React 19, Vite, Tailwind 4, shadcn-style components on Radix. It talks to core-api over
HTTP (`/api/commands/:name`, `/api/snapshot`, the files and usage reads) and one WebSocket (`/api/events`), with the
types from `@cubo/contract`. The root [CLAUDE.md](../../CLAUDE.md) holds the principles; this file holds how the
console is written.

## Layout

```
src/
  main.tsx                         renders <AppProviders bindings={AppBindings}>
  adapters/<kebab>/Class.ts        the browser and the network: HttpOfficeClient, ServerEventStream, LocalStore, Pptx, Zip…
  domain/
    models/                        types, failures and the classes that own their behaviour (OfficeSelectors, TaskTree…)
    ports/                         what the domain needs from adapters (OfficeClient, KeptValues, DeckFiles, Downloads)
    services/<kebab>/Class.ts      OfficeStore, PreferencesService, DocumentsService
  ui/
    app/                           AppBindings (composition root), AppProviders, App, routes, app-wide hooks
    components/<feature>/          feature components; primitives/ holds the shadcn-style building blocks
    pages/<page>/                  routed pages
    i18n/ styles/ theme/
test/                              app-bindings-overrides.ts, renderWithOffice.tsx, fakes, setup
vite/                              the build's own plugins, each a class with its test
```

Folders are kebab-case, files PascalCase after the class or component they hold, no barrels.

## Dependency injection

Every adapter, domain service and model class is bound once in `src/ui/app/AppBindings.ts` with
`@jsfsi-core/ts-react`'s `BindingType`, each built with its collaborators from the container:

```typescript
{ type: ServerEventStream, dynamicValue: once((context) => new ServerEventStream(context.get(ResponseSchemas))) },
```

`once()` memoises each value: the provider builds a new container on every render, and the office's state and its
socket must outlive that. Components reach a class only with `useInjection(Class)` (or `useService` for a call whose
result they render) — never by importing an adapter, and never by `new`. Only `AppBindings.ts` imports adapters.

## Edges

- The UI asks one domain-service or model method; domain services reach adapters only through the types in
  `domain/ports/`. A domain file never imports from `adapters/` or `ui/`.
- Heavy technical work (reading a deck, zipping files, saving downloads, the event stream) lives in an adapter.
- Commands go through `OfficeStore.run`; its refusals reach the person through `CommandRefusals`, in one place.

## Classes over loose functions

Logic in `domain/` and `adapters/` lives in class methods, internals as private methods; plain module constants are
fine. React components and hooks are functions. A UI helper that needs a model method receives the model instance as a
parameter from the component that injected it.

## i18n and themes

Every text in English and Portuguese (pt-PT, formal) through `react-i18next` (`src/ui/i18n`); light, dark and system
themes through `src/ui/theme`. The saved theme and language are applied in `App`'s layout effect, before the first
paint.

## Testing

- Vitest + Testing Library on jsdom; `*.test.ts(x)` beside the code; AAA comments (`// Arrange`, `// Act`,
  `// Assert`); components grouped `describe('Render' | 'Behavior' | 'Error handling')`.
- Render through `test/renderWithOffice.tsx`, which mounts `AppProviders` with `AppBindingsOverrides`: by default the
  office and preferences talk to `FakeOfficeClient`, so no test reaches the network. Replace a class with
  `overrides: [{ type: X, instance: mock<X>({ … }) }]` — not `vi.mock` of our own modules.
- **Fast:** `vitest.config.mts` runs test files in the `shared-modules` project (`isolate: false`: files share their
  worker's modules and document); a file with `vi.mock`, `vi.doMock` or `vi.resetModules` is detected and runs in
  `own-modules` with a fresh module graph, which costs seconds: prefer IoC overrides. `test/setup.ts` resets what a
  file may leave behind (real timers, unstubbed globals and env, cleared storage, English) and fails a test that raises
  its own timeout above 5 s: no `timeout:` option, no `, 20_000` on a test, `findBy` or `waitFor`; a slow test is
  fixed at its cause.
- **User:** interact through `setupUser()` (`test/user.ts`, `delay: null`), or the `user` from `renderWithOffice`;
  never `userEvent.setup()` or `userEvent.click` directly. Without the delay a key or click no longer yields a turn,
  so after one that opens a Radix menu or starts async work, `await flushPromises()` before reading focus.
- **Waiting:** `waitFor`/`findBy*` only for something that appears in the DOM; for anything else (`client.commands`,
  `document.activeElement`, `locationSpy`, a mock's calls) use `eventually(...)` from `test/flush.ts`, which retries
  every turn of the event loop instead of every 50 ms and prints no DOM per try. `flushPromises()` (same file) lets
  resolved promises land inside `act`; `test/settle.ts` does the same for a test with nothing on screen to wait for.
- **Time** moves by fake timers (`vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })`, faking only what the
  test needs) advanced inside `act` by the code's own exported constant (`HOVER_DELAY_MS`, `REPLAY_STEP_MS`), never by
  waiting real time; absence is shown at `DELAY - 1`. `test/setup.ts` hands Testing Library the fake-timer advance, so
  `findBy` works under fake timers; it restores real timers after each test.
- **Clean output:** no `stderr |` or `stdout |` lines and no `act(` warnings. Wrap what changes state outside React
  (`FakeThemeEnvironment.switchSystem`, `client.emit`) in `act`, and `settle()` a test that renders and asserts at
  once. Check with `env -u AI_AGENT -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT npx vitest run --coverage`: inside an
  agent, Vitest's agent reporter hides that noise.
- Render the part a test is about, not the whole page.
- 100% statements, branches, functions and lines. Gate: `npx tsc -p tsconfig.json --noEmit`, `npx biome check src test`,
  `npx vitest run --coverage`, `npx vite build`.
