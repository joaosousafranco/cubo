# 0001 — Ship Cubo as a desktop app with a tray icon

Status: accepted · 2026-12-14 · signing decided 2026-12-15: no paid signing

## Context

Cubo runs today as `npm install && npm start`: a Fastify server (`dist/server/main.js`) that serves the SPA and opens
the browser. Users need Node and a clone of the repository. We want a standalone install on macOS, Windows and Linux,
packages built on every push to `main`, download links in the README, and a tray icon from which the user opens Cubo
in the browser.

What the code makes non-negotiable for any packaging:

- **The server starts Node children with `process.execPath`.** The bundled Claude adapter
  (`src/server/adapters/acp/LaunchResolver.ts:16`), the MCP shim (`src/server/main.ts:96`), the Playwright runs
  (`src/server/adapters/browser/PlaywrightRun.ts:95`, `ChromeTestBrowsers.ts:84`). So the package needs a real Node
  runtime on disk, and `node_modules` on disk (they are found with `require.resolve`).
- **Native modules**: `node-pty` (terminals) and `onnxruntime-node` (through `@huggingface/transformers`, speech).
  Both ship prebuilt N-API binaries per OS and CPU, so each OS must be packaged from an install made on that OS.
- Children inherit the server's environment (`AgentProcess.ts:65`), data lives in `~/.cubo` (`StartupOptions.ts`).
- The repository is public (`joaosousafranco/cubo`), so GitHub Releases can host the files.

## Options

| | A. Electron shell (tray) + server as a child | B. Bundled Node + our own tray helper | C. Node single executable (SEA) | D. Tauri tray + Node sidecar |
|---|---|---|---|---|
| Tray | Mature `Tray`/`Menu` on all three OSs | No mature Node tray library: `systray2` last published 2022, `@trayjs/trayjs` 0.0.10, `tray-icon-node` 0.1.2 | Same problem as B | Mature (Rust) |
| Node runtime | Electron's, run as Node with `ELECTRON_RUN_AS_NODE=1` | Official Node binary copied in | The SEA binary can't run other scripts, so the `execPath` children break | Official Node binary as a sidecar |
| Installers | `electron-builder`: dmg, NSIS, AppImage, deb, rpm in one config | Hand-written per OS (hdiutil, Inno Setup/WiX, nfpm) | Hand-written | Tauri bundler + sidecar plumbing |
| Toolchain | Node only | Node + an immature library, or Go/Rust for a helper | Node; native addons outside the binary | Rust + Node |
| Size | Largest (~+90 MB for Electron) | ~+40 MB for Node | Smallest | Medium |
| Code change in the server | One helper for "run Node", used at the four `execPath` call sites | None | Rewrite how children start | None |

C is out: the `execPath` children and native addons fight the single-binary model. D brings Rust into a TypeScript-only
repository just to draw an icon. B is the lightest download, but its tray rests on libraries that are either
unmaintained or at version 0.0.x, and every installer would be ours to write and maintain.

## Decision

**A. An Electron shell that owns only the tray and the server's lifecycle.** Cubo stays a web app opened in the user's
browser; Electron never opens a window. `electron-builder` produces every package and the workflow attaches them to a
GitHub Release.

- The shell starts the built server as a child process: `process.execPath dist/server/main.js --no-open` with
  `ELECTRON_RUN_AS_NODE=1`, reads its `Cubo is running at <url>` line, opens that URL once, and shows a tray menu:
  **Open Cubo**, **Quit** (pt-PT: **Abrir o Cubo**, **Sair**). The server runs with an IPC channel; Quit closes it
  and the server stops cleanly on `disconnect`, the same way on every OS (a signal would end it on Windows without
  stopping its agents). It also stops when the app dies, and it is killed if it has not stopped after 5 s.
- Single instance: a second launch opens the browser at the running office and exits.
- Inside the server, a new `NodeRuntime` adapter says how to run Node: `process.execPath`, plus
  `ELECTRON_RUN_AS_NODE=1` only when it runs inside Electron. The server removes that variable from its own
  `process.env` at start, so agents and terminals don't inherit it. Otherwise any Electron app a user starts from a
  Cubo terminal would run as Node.
- Nothing else in the server or the SPA changes. The data folder (`~/.cubo`), the port (4517) and the access token stay
  the same, so the CLI and the desktop app share one office.

### Distribution channels

| OS | Now (this change) | Later (separate tasks) | Not doing |
|---|---|---|---|
| macOS | `.dmg` arm64 and x64 on GitHub Releases; a Homebrew cask in our own tap (`joaosousafranco/homebrew-tap`), updated by the workflow | | Mac App Store (sandbox blocks running agents in user folders); the official Homebrew cask list (it asks for signed, notarised apps) |
| Windows | NSIS installer `.exe` x64 on GitHub Releases | winget manifest (`wingetcreate` from the workflow), Scoop bucket | Microsoft Store (same reason) |
| Linux | `.AppImage`, `.deb`, `.rpm` x86_64 on GitHub Releases | Homebrew on Linux via the same tap; an apt repository if users ask | Snap and Flatpak (their sandboxes block agents from working in arbitrary folders and terminals) |

The package managers (Homebrew, winget, Scoop) all point at the GitHub Release files, so GitHub Releases come first and
the rest are small follow-ups. Each one needs versioned releases, which this change sets up.

Both Mac packages are built on GitHub's Intel machines (`macos-15-intel`), because a free account often gets no Apple
silicon one. The arm64 job builds with the machine's own dependencies, then installs arm64's
(`npm ci --os=darwin --cpu=arm64 --ignore-scripts`) before packaging, and `scripts/lib/check-mac-app.mjs` blocks the
release unless every native file includes arm64, apart from node-pty's x64 prebuild, the parts the office needs are
there and the signature verifies. The x64 app gets the same check, which only warns of what onnxruntime-node lacks for
Intel Macs and blocks on anything else. The app is never started on Apple silicon by the workflow.

This is for now: GitHub [retires its macOS 15 machines](https://github.com/actions/runner-images/issues/15456),
`macos-15-intel` among them, on 29 November 2027.

When GitHub has no runner for a packaging job, the job is cancelled and the release is left unpublished;
`.github/workflows/release-retry.yml` reruns the failed jobs (at most twice) only for that signature, never for a real failure.

## Consequences

- The installers are bigger than a bare Node bundle. This is the price of a reliable tray and of one packaging tool.
- `electron` and `electron-builder` become dev dependencies, pinned exactly. Electron's Node must satisfy
  `engines.node >=22.12`.
- **No paid signing, ever** (owner, 2026-12-15): distribution stays free. macOS packages are signed ad hoc
  (`mac.identity: '-'`, no hardened runtime), which costs nothing and turns Apple silicon's "Cubo is damaged" into the
  usual unidentified-developer prompt. The first start then needs System Settings › Privacy & Security › Open Anyway
  (or `xattr -d com.apple.quarantine`); right-click › Open no longer does it since macOS 15. Windows SmartScreen shows
  "More info › Run anyway". The README and the cask's caveats say so; the cask does not strip the quarantine. Free
  Windows signing through SignPath Foundation stays possible if the project is accepted.
- **Homebrew tap**: `brew install --cask joaosousafranco/tap/cubo`. The cask (`packaging/homebrew/cubo.rb`) names each
  release's versioned DMGs, so its checksums stay valid; the workflow fills in the version and checksums after each
  release from `main` and pushes it to the tap over SSH with a deploy key (the `HOMEBREW_TAP_DEPLOY_KEY` secret), and
  skips it when the secret is missing.
- Linux tray: GNOME shows tray icons only with the AppIndicator extension. The app opens the browser on start anyway,
  so it stays usable without the icon.
- Agents launched with `npx` (Codex, Gemini) still need Node and npm on the user's machine. The bundled Claude adapter
  does not.
