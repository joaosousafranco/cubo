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
- Use Testing Library's `waitFor` (not `vi.waitFor`) and `test/settle.ts` so updates land inside `act`; the suite
  prints no act() warnings.
- 100% statements, branches, functions and lines. Gate: `npx tsc -p tsconfig.json --noEmit`, `npx biome check src test`,
  `npx vitest run --coverage`, `npx vite build`.
