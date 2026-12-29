# Plan — desktop packages, tray icon and release pipeline

Implements [0001](0001-desktop-distribution.md). Gate for every step: `npx biome check src`, `npm run typecheck`,
`npx vitest run --coverage` (100%), `npm run build`. Dependencies at their latest version, pinned exactly. Tests are
AAA. Use the fake ACP agent only.

## Acceptance criteria

1. A push to `main` runs `.github/workflows/release.yml`. It does not run the test suite; it runs only `npm ci`,
   `npm run build` and the packaging. It publishes a GitHub Release `v<major>.<minor>.<run_number>` marked latest, with
   `Cubo-mac-arm64.dmg`, `Cubo-mac-x64.dmg`, `Cubo-windows-x64-setup.exe`, `Cubo-linux-x86_64.AppImage`,
   `Cubo-linux-amd64.deb` and `Cubo-linux-x86_64.rpm`.
2. The README has a Download section with links of the form
   `https://github.com/joaosousafranco/cubo/releases/latest/download/<file>`, and they keep working across releases
   because the file names don't change.
3. Installing and starting the app shows a Cubo tray icon, starts the office and opens it in the default browser. It
   opens no window and no Dock or taskbar window.
4. Tray › **Open Cubo** opens the running office (the URL with its token) in the browser. Tray › **Quit** stops the
   server and the app. With a Portuguese system language the labels are **Abrir o Cubo** and **Sair**.
5. Starting the app a second time opens the browser at the running office, and no second server starts.
6. If the server cannot start (for example, the port is taken), the app shows an error dialog with the server's message
   and quits.
7. In the packaged app, the bundled Claude agent, the terminals (node-pty), the office tools through the MCP shim and the
   Playwright runs all work. A terminal opened in Cubo does not have `ELECTRON_RUN_AS_NODE` in its environment.
8. `npm start` / `npm run dev` behave exactly as today.

Out of scope: paid code signing and notarisation (not doing: distribution stays free), auto-update, start at login,
winget and Scoop (follow-ups), and Windows and Linux on arm64. The Homebrew tap was added in review (see below).

## Steps

### 1. `NodeRuntime`: how the server runs Node (TDD)
- New `src/server/adapters/system/NodeRuntime.ts`:
  - `nodeRuntime(versions = process.versions, execPath = process.execPath): { command: string; env: Record<string,string> }`
    returns `env: { ELECTRON_RUN_AS_NODE: '1' }` when `versions.electron` is set, and `{}` otherwise.
  - `forgetElectronMarker(env = process.env): void` deletes `ELECTRON_RUN_AS_NODE` from the env.
- Tests: `NodeRuntime.test.ts` covers the plain Node case, the Electron case, and that the marker is removed and
  nothing else changes.
- Use it at the four call sites. Each caller merges `env`:
  - `src/server/main.ts` `toolShim()` returns `{ command, args, env }`. The shim's env reaches the agent through
    `ACPToolServers.ts` (add `shim.env` entries to the `env` list). Call `forgetElectronMarker()` first thing in
    `main()`.
  - `src/server/adapters/acp/LaunchResolver.ts`: bundled launch `env: { ...runtime.env, ...harness.env }`.
  - `src/server/adapters/browser/PlaywrightRun.ts` and `ChromeTestBrowsers.ts`: the default `node` comes from
    `nodeRuntime()`, and its env is merged into the spawn env.
  - Update their existing tests: a bundled launch under Electron carries the marker, and one under Node does not.

### 2. The desktop shell, `src/desktop/` (hexagonal, TDD)
- `src/desktop/domain/ports/`: `ServerProcess` (start → lines of output, exit; stop), `TrayIcon` (set menu items),
  `Browser` (open url), `Dialog` (error), `AppLifecycle` (quit, single-instance lock, second-instance event).
- `src/desktop/application/DesktopShell.ts`: starts the server, parses `Cubo is running at (\S+)` from stdout, opens
  the URL once, builds the menu and handles the menu actions. On a second instance, it opens the URL. If the server
  exits before the line appears, it shows the last stderr lines in the dialog and quits. On Quit, it stops the server,
  waits for it to exit (up to 5 s, then kills it), and quits.
- `src/desktop/application/TrayLabels.ts`: labels for `en` and `pt` (pick by locale prefix; English otherwise).
- `src/desktop/adapters/`: Electron implementations (`Tray`, `Menu`, `shell.openExternal`, `dialog.showErrorBox`,
  `app.requestSingleInstanceLock`), and `ChildServerProcess` with
  `spawn(process.execPath, [serverMain, '--no-open'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } })`.
  Pass `--port` only through `CUBO_PORT`, as today.
- `src/desktop/main.ts`: wiring only. Hide the Dock icon on macOS (`app.dock?.hide()`), keep the app alive with no
  windows (`window-all-closed` is a no-op), and find `dist/server/main.js` from `app.getAppPath()`. Add it to the
  coverage `exclude` like `src/server/main.ts`. The adapters that only call Electron also go in `exclude`; everything
  in `application/` is tested with fakes.
- Tests (`src/desktop/**/*.test.ts`, a new `desktop` project in `vitest.config.ts`, node environment): URL parsed and
  opened once; Open re-opens it; Quit stops and then quits; kill after the timeout; early exit shows the error; second
  instance opens the URL; labels in en and pt-PT.

### 3. Build wiring
- `vite.desktop.config.ts`: SSR build of `src/desktop/main.ts` to `dist/desktop/main.js`, `external: ['electron']`.
  `npm run build` adds `vite build --config vite.desktop.config.ts`.
- `tsconfig.desktop.json` (or extend `tsconfig.server.json`'s include with `src/desktop/**/*`), added to `typecheck`.
- `package.json`: `"main": "dist/desktop/main.js"`, scripts `"desktop": "npm run build && electron ."`,
  `"package": "electron-builder --publish never"`. Dev deps `electron` and `electron-builder` (latest, exact).
  Keep `private: true`.
- `electron-builder.yml`: `appId: dev.cubo.app`, `productName: Cubo`, `files: [dist/**, package.json]`,
  `asar: true` with `asarUnpack` for `node_modules/node-pty/**`, `node_modules/onnxruntime-node/**`,
  `node_modules/@agentclientprotocol/**`, `node_modules/@playwright/**`, `dist/server/**`. Children are started from
  disk paths, so they must sit outside the asar. Enable `npmRebuild: false`: both native modules are N-API
  prebuilds. Targets: `mac: dmg [arm64, x64]` with `LSUIElement: true`, `win: nsis [x64]` (per-user, no admin),
  `linux: AppImage, deb, rpm [x64]`, category `Development`. `artifactName` gives the fixed names in criterion 1.
- Icons: `build/icon.png` (1024², from `docs/brand/cubo-icon.svg`); `build/tray/` with a macOS template PNG
  (`trayTemplate.png` + `@2x`, from `cubo-mark.svg`), a Windows `tray.ico` and a Linux `tray.png`. Render them once and
  commit them. Add no image-processing dependency.

### 4. Release workflow, `.github/workflows/release.yml`
- `on: push: branches: [main]` + `workflow_dispatch`. `concurrency: release` with `cancel-in-progress: true`.
  `permissions: contents: write`.
- Job `package`, matrix `macos-latest` (`--mac --arm64 --x64`), `windows-latest` (`--win --x64`), `ubuntu-latest`
  (`--linux --x64`): `actions/checkout`, `actions/setup-node` (node 22, npm cache), `npm ci`, set the version
  (`npm version <major.minor>.${{ github.run_number }} --no-git-tag-version`), `npm run build`, `npx electron-builder
  --publish never <flags>`, `actions/upload-artifact` of `release/*.{dmg,exe,AppImage,deb,rpm}`. No tests (by request:
  the gates run before merge).
- Job `release` (needs `package`, ubuntu): download all artifacts, then
  `gh release create v<version> --target $GITHUB_SHA --latest --generate-notes <files>`.
- Pin each action to a full commit SHA.

### 5. Docs
- `README.md`: a **Download** section at the top with the six links, install notes per OS (including the
  unsigned-build warnings and how to get past them, and GNOME's AppIndicator extension), and a note that the CLI
  (`npm start`) still works and shares the same `~/.cubo`.
- `docs/ARCHITECTURE.md`: a short "Desktop shell" section linking to the decision record.
- `docs/ROADMAP.md`: the follow-ups (Homebrew tap, winget, Scoop, signing, auto-update, arm64 builds).

## How we know it works
- Unit: steps 1–2 at 100% coverage under the existing gate.
- Local smoke test (macOS): `npm run desktop`. Check the tray icon appears, the browser opens, Open and Quit work, a
  second `electron .` only opens the browser, and the fake ACP agent answers in a task. A Cubo terminal running `env`
  shows no `ELECTRON_RUN_AS_NODE`.
- Pipeline: run the workflow once with `workflow_dispatch` on the branch (`release` job skipped or the release created
  as a draft), and download each artifact. Then for each OS: install, start, Open, Quit, start a terminal, run the fake
  agent. Functional QA does this on the three OSs (macOS locally; Windows and Linux in VMs or on CI runners with
  `xvfb` for a launch-only smoke test).

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Native module loads from the wrong ABI or from inside the asar | Medium | Terminals or speech break | N-API prebuilds; `asarUnpack`; smoke test opens a terminal on each OS |
| `npm ci` on macOS arm64 lacks x64 binaries for the x64 dmg | Medium | x64 dmg broken | Check that `node-pty` and `onnxruntime-node` ship darwin-x64 binaries in the package. If not, use an Intel macOS runner for x64 |
| Unsigned builds are blocked by Gatekeeper or SmartScreen | High | Friction at first launch | README steps now; signing as a follow-up |
| A release on every merge clutters the Releases page | High | Cosmetic | Optional cleanup step that keeps the last 20 releases |

## Owner decisions
1. **Code signing**: none that costs money, ever (2026-12-15). macOS packages are signed ad hoc, for free.
2. **Package managers after GitHub Releases**: the Homebrew tap first, in this change; winget and Scoop follow.

## Changes made while building

- **No asar archive** (`asar: false`). The office starts programs from `node_modules`: the agent SDK's own CLI binary,
  node-pty's `spawn-helper`, Playwright's CLI. A program can't be started from inside an asar archive, and the
  unpack list would have to follow every dependency's layout.
- **Stopping the server over IPC, not with SIGTERM.** On Windows a signal ends the process without running its clean
  stop, so agents would be left running. The server runs with an IPC channel; Quit closes it, and the server stops on
  `disconnect` (also when the app crashes). It is killed after 5 s.
- **The user's terminal PATH.** On macOS and Linux, apps started from the Finder or a launcher get a bare `PATH`, so
  agents would not find `npx`, `git` or the user's tools. The app asks the login shell for its `PATH` (5 s timeout)
  and gives it to the server.
- **Intel Mac built on an Intel runner** (`macos-15-intel`). A local build showed that an x64 DMG made on Apple
  silicon contains the arm64 binary of the bundled agent's CLI (installed for the build machine's CPU).
- **Apple silicon package built on the Intel runner too**, with the arm64 dependencies installed between the build and
  the packaging: see [the decision](0001-desktop-distribution.md).
- **onnxruntime-node 1.30 has no Intel-macOS binary.** Speech loads lazily, so on Intel Macs only voice input is
  unavailable. Each package also leaves out the other OSs' ONNX binaries.
- **Linux terminals.** node-pty has no Linux prebuild, so its own install script compiles it with `node-gyp` during
  `npm ci` on the Ubuntu runner.
- **Publishing from `main` only.** A manual run on another branch builds the packages as the run's artifacts and
  publishes nothing; runs are grouped per branch, so one never cancels a release from `main`. The version's
  `<major>.<minor>` comes from `package.json`.
- **Ad-hoc signing on macOS** (`mac.identity: '-'`, `hardenedRuntime: false`): free, and Apple silicon then shows the
  unidentified-developer prompt instead of "Cubo is damaged". The Mac target lists no architectures, so each runner
  packages only the one on its command line (a list in the config wins over `--arm64`/`--x64`).
- **Homebrew tap.** `packaging/homebrew/cubo.rb` is the cask; the workflow's `homebrew` job fills in the version and
  the two DMGs' checksums and pushes it to `joaosousafranco/homebrew-tap` over SSH with the deploy key in the
  `HOMEBREW_TAP_DEPLOY_KEY` secret, after each release from `main`. A deploy key reaches that one repository only and
  does not expire. The push trusts only GitHub's published ed25519 host key, pinned in the workflow, and the key file is
  removed at the end of the job. Without the secret it skips.
- **Quit while the server starts** stops it at once: the server listens for the closed channel from its first line, and
  exits plainly until it listens. The app reports the server's exit at most 1 s after it, even if a process the
  server left behind keeps its outputs open. A second start claims the single-instance lock before anything slow.
- Tray icons are PNGs on every OS (`build/tray/tray.png` and `@2x`, `trayTemplate.png` and `@2x` on macOS), rendered
  once with ImageMagick from the brand SVGs. Windows accepts PNG tray icons, so there is no `.ico`.
- Package size: the macOS DMG is about 370 MB, not ~90 MB above a bare Node bundle. Most of it is the bundled agent's
  CLI binary (~300 MB unpacked), which any packaging would carry.

## Owner steps for the Homebrew tap

Done:

1. The public repository `joaosousafranco/homebrew-tap` exists with a README. Homebrew finds it as
   `joaosousafranco/tap`.
2. It has an SSH deploy key with write access; no personal access token is used.
3. The deploy key's private half is the Actions secret `HOMEBREW_TAP_DEPLOY_KEY` in `joaosousafranco/cubo`.

Left for the owner:

4. After the next push to `main`, which publishes a release and writes `Casks/cubo.rb` to the tap, check it with
   `brew install --cask joaosousafranco/tap/cubo`.
