# Desktop

The tray app: Electron runs the built core-api (`@cubo/core-api`'s `dist/src/main.js`, found with `require.resolve`)
as a child process with `ELECTRON_RUN_AS_NODE`, and opens the office in the person's browser. The built console ships
beside it (`@cubo/console` is a dependency, so it lands next to core-api in the package). Packaging is
electron-builder (`electron-builder.yml`); see [the distribution decision](../../docs/decisions/0001-desktop-distribution.md)
— every package is free to build and to install (no paid signing).

```
src/
  main.ts                           composition root: Electron app, tray, the server process, the shell
  adapters/<kebab>/                 ChildServerProcess, LoginShellPath, electron-adapters (Electron only, not unit-tested)
  domain/
    models/ ports/                  TrayLabels; ServerProcess and the app/tray/browser/dialog ports
    services/<kebab>/               DesktopShell (starts, reopens, stops), TrayLanguage
```

- The server is stopped by closing the IPC channel, which it hears the same way on Windows, macOS and Linux.
- Tests are `*.unit.test.ts`. `DesktopShellWithServer.unit.test.ts` starts the real built server under Electron as
  Node; `test/build-server.ts` (vitest global setup) compiles contract and core-api first, because Nest needs the
  decorator metadata only the TypeScript compiler writes. Each of its tests gets a server, home folder and port of its
  own through a `test.extend` fixture and the file runs `describe.concurrent`, so the starts overlap (a start is about a
  second); a server that takes longer than a test's 5 s is a failure, not a wait.
- Every test runs within Vitest's default 5 s and never raises its own timeout: `test/test.setup.ts` fails one that does.
- 100% coverage on every metric (Electron adapters and `main.ts` excluded). Gate: `npx tsc -p tsconfig.json --noEmit`,
  `npx biome check src test`, `npx vitest run --coverage`, `npm run build`.
