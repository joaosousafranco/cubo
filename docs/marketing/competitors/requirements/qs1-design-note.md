# Design note Q-S1: the console pairs with a one-time code, and approvals need the paired console

*Niklaus Wirth (Tech lead), 2026-12-25, for Barbara Liskov (Product owner). Input: `09-threat-model.md` §2 and §5
(SC-1 to SC-7), and the user's decision of 2026-12-25: **(b)**, a key held only by the console, **plus (a)**, agent
tools refuse the office's own address. I read the code at `dcd55b82`. No code was changed.*

## 0. Summary

- **Three credentials, each with one job:**
  - the **file token** (`<CUBO_HOME>/global/token`, as today) is for reading and chatting;
  - a **launch code**, made in memory, valid once for 120 s, travels in the link;
  - a **console key**, made in memory when the console swaps the code, is needed by every approval-class command
    (§3). Only a digest of it is kept, in server memory. An office restart ends it.
- **The link carries only the launch code**, in the URL fragment (`#pair=…`), so it never reaches a server log or a
  proxy. The startup line no longer prints the token.
- **The console keeps the token and the key in `sessionStorage`, never `localStorage`.** Tabs share them over a
  same-origin `BroadcastChannel`. The old `localStorage` token is deleted on first load.
- **The tray and the terminal ask the running office for a fresh link** over channels an agent can't reach: the tray
  uses the child-process IPC channel it already has, and the terminal uses an Enter key press on the office's own
  terminal. No HTTP route makes a launch code, so the file token can't make one either.
- **One deviation from the threat model:** the key is sent as a request header (`Cubo-Console-Key`), not as an
  `HttpOnly` cookie. Browsers don't scope cookies by port, so a cookie set by `127.0.0.1:4517` would also be sent to
  every other server on `127.0.0.1`, including the dev servers agents start. The key would then leak to an
  agent-controlled port. §1.4 has the reasoning, and Karen should read it again.
- **Agent tools refuse the office's address** in four places:
  - the office browser, at the Chrome protocol level, which also covers redirects, subresources and page scripts;
  - the office browser tools, which check first so the agent gets a clear message;
  - the office's HTTP tools;
  - a permission-desk rule that refuses harness fetch and command requests naming the address.
- **Five slices, about 3 to 4 engineer-days in all.** QS1-D can start now, in parallel with QS1-A. QS1-A, B and C go in
  order. C must be on `main` before proposal 9's S4b and proposal 6's slice 6.

## 1. Pairing

### 1.1 The flow

```
office start / tray "Open console" / Enter in the office's terminal
   │  ConsolePairing.mintCode()  → 32 random bytes, base64url; digest kept with expiresAt = now + 120 s
   ▼
http://127.0.0.1:4517/#pair=<code>          (fragment: not sent to the server, not in a Referer)
   │  the browser opens it; the console reads the fragment and removes it at once (history.replaceState)
   ▼
POST /api/pair { code }                     (no file token needed; loopback Host; Origin must be a console origin)
   │  ConsolePairing.exchange(code) → the code is used up; a new console key (32 random bytes) is made;
   │  its digest goes into the in-memory key set
   ▼
200 { token: <file token>, key: <console key> }
   │  console: sessionStorage['cubo.session'] = { token, key }; BroadcastChannel('cubo-pairing') offers it to other tabs
   ▼
every request: Authorization: Bearer <token>;  approval-class commands also: Cubo-Console-Key: <key>
```

### 1.2 Server rules (`ConsolePairing`)

| Rule | Value | Why |
| --- | --- | --- |
| Code | 32 bytes from `randomBytes`, base64url. Only its SHA-256 digest is kept, with `expiresAt` | It can't be guessed. A memory dump of the map holds no code |
| Code lifetime | `LAUNCH_CODE_TTL_MS = 120_000`, single use | SC-2 |
| Codes held at once | `MAX_LAUNCH_CODES = 10`. A new code beyond that drops the oldest | Memory stays bounded |
| A used code shown again within its lifetime | **The key it was swapped for is revoked.** The answer is `PairingFailure('used')`, and a warning is logged | If anything else swaps the code first, the user's own swap fails, and the other key stops working at once |
| Key | 32 bytes, base64url. Only its digest is kept, in memory, never on disk, never on the event socket, never logged | SC-3 |
| Keys held at once | `MAX_CONSOLE_KEYS = 20`. The oldest is dropped | Each new browser or pairing adds one |
| Restart | Codes and keys are gone, because they live in memory only | SC-4 |
| Failed swaps | `PAIRING_FAILURES_PER_MINUTE = 10` across all callers, then 429 | Hygiene only. A 256-bit code can't be guessed by brute force |
| Remote mode (`CUBO_HOST` not loopback) | The same pairing. The printed link carries the remote host and the code | The threat model's note: sign-in is parked, so the printed link is how remote access pairs |

### 1.3 What the console stores, and where

| Item | Before | After |
| --- | --- | --- |
| File token in the link | `?token=…` in the startup line, the browser's command line and the history | Never. The link holds only `#pair=<code>`, which is used up within seconds |
| File token in the browser | `localStorage['token']`, kept for good | `sessionStorage['cubo.session']`, per tab. It survives a reload and is cleared when the tab closes. The legacy `localStorage['token']` is deleted on load |
| Console key | none | `sessionStorage['cubo.session']`, next to the token |
| New tab, same browser | Read `localStorage` | Asks on `BroadcastChannel('cubo-pairing')`. Any open, paired tab answers with `{ token, key }`. The channel is same-origin (scheme, host **and port**), so no other local port hears it |

**What this costs the user:** opening the bare address (`http://127.0.0.1:4517/`) with no Cubo tab open, from a
bookmark or a fresh browser window, now shows a **Pair this browser** page and no longer the office. To open the office, use
the tray's *Open console*, or press Enter in the terminal where Cubo runs. **What it buys:** the token is out of the
history, the startup line and long-lived browser storage. The console key is the actual control.

### 1.4 Why a header and not a cookie (deviation from 09-threat-model §2 (b) 2)

- **Cookies ignore the port.** A cookie set for `127.0.0.1` is sent to `127.0.0.1:5173`, `:3000`, or any other port.
  Agents run dev servers on loopback all the time, and the user opens them to look at the work. The browser would send
  the approval cookie to that server, and the agent would get the key. `__Host-` cookies would fix the scoping, but
  they need HTTPS, which loopback doesn't have.
- **A header can't be forged across sites.** A cross-origin page can't set a custom header without a CORS preflight,
  so there is no CSRF path. SC-7's `Origin` check stays as a second layer.
- **A CSP covers scripts.** `script-src 'self'` is added to the header that D2 (proposal 6, TM-22) introduces. §5,
  slice QS1-C.

### 1.5 The pairing endpoint and the request guard

- `RequestGuard.check` lets `POST /api/pair` through **without** the file token. It still applies:
  - the loopback `Host` check (421);
  - an `Origin` that is one of the console's origins (403 otherwise; a missing `Origin` is refused too, because
    browsers always send it on `POST`).
- `GET /api/pair/status` needs the file token, and reads `Cubo-Console-Key`. It answers `{ paired: boolean }`. The
  console calls it after each event-socket reconnect, so after an office restart it can show "Approvals need this
  browser paired again" before the user clicks anything.
- **Console origins** (`ConsoleOrigins`, a domain model filled in by `OfficeLifecycle.listening`):
  - `http://127.0.0.1:<webPort>`, `http://localhost:<webPort>` and `http://[::1]:<webPort>`;
  - with `CUBO_DEV`, the dev web port (`port + 1`): Vite proxies `/api` with `changeOrigin`, which rewrites `Host`
    but keeps the browser's `Origin`;
  - in remote mode, `http://<CUBO_HOST>:<port>`.

## 2. Re-pairing

| Situation | What happens |
| --- | --- |
| **Office restart, tabs open** | The file token is the same file, so reading, chatting and the event socket reconnect as today. The key is gone. After the reconnect, `GET /api/pair/status` says `paired: false`. The console shows a quiet banner, "Approvals need this browser paired again", with one line: "Open Cubo from the tray menu, or press Enter in the terminal where Cubo runs." The tab that opens from the new link pairs and broadcasts the new `{ token, key }`, so **every open tab is paired again at once**. The new tab can stay open or be closed |
| **An approval clicked while unpaired** | 403 `ConsoleKeyRequiredFailure`. The console shows the same message in a dialog, keeps the card as it was, and does **not** retry by itself. Once a broadcast brings the new key, the dialog closes and the user clicks again. The click is not replayed, so nothing runs that the user didn't click in a paired console |
| **Several tabs** | One pairing serves every tab in that browser, through `BroadcastChannel`. A new tab with no `sessionStorage` asks the channel, waits up to `PAIRING_ASK_MS = 300`, and shows the pairing page if no tab answers |
| **Another browser, or a private window** | That browser pairs on its own, from a new link. Each pairing adds a key (at most 20 held) |
| **Tab reload** | `sessionStorage` survives the reload. No re-pairing |
| **Browser restart with session restore** | `sessionStorage` may be restored with the tab. If the office restarted in between, the banner shows; if not, the key still works. This is browser behaviour, and it is acceptable |
| **Tray app, office start** | Unchanged on the tray's side: the server prints `Cubo is running at http://127.0.0.1:4517/#pair=<code>`, and `DesktopShell` opens it (the existing `RUNNING_AT` pattern still matches) |
| **Tray app, *Open console* later, or a second instance** | `DesktopShell.open()` no longer re-opens the stored URL, whose code is used up. It sends `{ kind: 'open-console' }` over the IPC channel `ChildServerProcess` already opens (`stdio: [..., 'ipc']`). The server answers `{ kind: 'console-link', url }` with a fresh code, and the tray opens that. Only the parent process holds that channel |
| **CLI (`cubo` in a terminal)** | The startup line shows the link with a code, and the browser opens it when `CUBO_OPEN` is set. The office then prints `Press Enter for a new console link.` When stdin is a TTY and there is no IPC parent, each Enter prints a new link and opens it. Only whoever controls that terminal can press it. If Cubo was started inside an office terminal tab, see §6 risk R1 |
| **Remote mode** | As the CLI. The link the startup line shows is the pairing link |

## 3. Commands that need the console key

### 3.1 The rule I used

A command is **approval-class** if, sent by anyone other than the user, it would do one of these:

1. **Decide something an agent asked for or proposed** (answer, accept, keep, approve, ship).
2. **Widen what agents may do without asking** (rules, limits, run modes, dials, office acceptance).
3. **Change what program runs, or with what environment or credentials** (harnesses, connectors, apps, skill
   sources).
4. **Change text that other agents follow as standing instructions** (agent types, skills, playbooks, kept notebook
   entries).
5. **Act as the user outside the permission desk** (typing into terminals, writing project files, running app
   commands as "you").

Reading, chatting, creating tasks at the floor's own defaults, navigation, layout and destructive housekeeping
(close, drop, remove) stay on the file token.

### 3.2 Karen's list, checked against the handlers

| Command (Karen's list) | Handler checked | Verdict |
| --- | --- | --- |
| `tasks.answer` | `tasks.controller.ts:86`, answers the desk's pending request | **Key**, confirmed |
| `rules.add`, `rules.update`, `rules.remove`, `rules.accept` | `rules.controller.ts:13–33`; `update` can switch a built-in limit off | **Key**, confirmed |
| `tasks.setRunMode`, `floors.setAutonomy`, `floors.setTypeDial` | `tasks.controller.ts:223`, `floors.controller.ts:91,101` | **Key**, confirmed |
| `scripts.keep`, `scripts.setScope`, `scripts.update` | `scripts.controller.ts:12,19,41`; `update` changes the text of a kept script | **Key**, confirmed. `scripts.drop` and `scripts.remove` stay plain |
| `harnesses.create`, `harnesses.update`, `harnesses.setEnvironment` | `harnesses.controller.ts:13–27`: the command, args, env and mode map | **Key**, confirmed |
| `agentTypes.create`, `agentTypes.update`, `agentTypes.saveManifest` | `agent-types.controller.ts:21,28,60`: `defaultRunMode`, `tools`, `mayRun`, `mayWrite` and instructions | **Key**, confirmed |
| `apps.grant`, `apps.install` | `apps.controller.ts:38,58`: grants and install from a folder | **Key**, confirmed |
| `skillSources.install`, `connectors.add`, `settings.update` | `skill-sources.controller.ts:55`, `connectors.controller.ts:13`, `settings.controller.ts:18` (`defaultRunMode`, `finishOnItsOwn`) | **Key**, confirmed |
| `terminals.write` | `terminals.controller.ts:19`: types into a floor terminal and doesn't pass the desk | **Key**, confirmed |
| `tool-proposals/:id/approve\|decline`, `DELETE /api/tools/declines/:tool` | Not built yet (proposal 9, S4a-4) | **Key**, built in with `@NeedsConsoleKey()` from the start |

### 3.3 Others I found

| Command | Why | Verdict |
| --- | --- | --- |
| `harnesses.setCompaction` | The `command` mode sets a command the office runs | **Key** |
| `agentTypes.copy` | It copies a type, with its run mode and tools, onto a floor | **Key** |
| `apps.reinstall`, `apps.setGlobal` | They re-read an app's folder (commands, grants), or widen it to every floor | **Key** |
| `apps.run` | It runs an app's project command as `'you'` (`apps.controller.ts:94`), outside the desk | **Key** |
| `apps.create`, `apps.change` | **Verify in QS1-C:** if they write the app's command list, they need the key. If they only start a workshop, they are plain | Engineer checks and records it in the PR |
| `skillSources.add`, `skillSources.update` | They point the office at an outside source that later installs text agents follow | **Key** |
| `connectors.update` | It changes a connector's URL or command | **Key** |
| `skills.add`, `skills.update`, `skills.copy`, `playbooks.add`, `playbooks.update` | Standing instructions for every agent on the floor | **Key** |
| `notebook.keep`, `spec.keep`, `libraryProposals.keep` | They turn an agent's proposal into floor content that other agents read | **Key** |
| `workshops.save` | It saves an agent-written draft (a type, harness, connector or skill), with secrets, into the library (`Workshops.ts:244`) | **Key**. `workshops.answer` is a multiple-choice pick (`Workshops.ts:218`), so it stays **plain** |
| `tasks.keep`, `tasks.keepAttempt`, `tasks.ship` | They accept an agent's work into the project, and `ship` can merge or push | **Key** |
| `tasks.playbookMoveOn` | It is the user's gate between playbook stages (`byYou`) | **Key**. `playbookSendBack` stays plain, because it is the stricter choice |
| `tasks.setFinishOnItsOwn` | It lets the office accept the work without the user | **Key** |
| `floors.setUp` | It applies a starter team **with an autonomy preset** | **Key** |
| `files.create`, `files.write`, `files.rename`, `files.remove`, `files.commit` | They edit project files outside the desk | **Key** |
| `tasks.create`, `automations.create`, `automations.update` | They carry `runMode` and `finishOnItsOwn` | **Key only when looser:** when `runMode` is `streamlined` or `yolo`, or `finishOnItsOwn` is `true`. Otherwise plain, so creating work at the defaults keeps working on the token |

### 3.4 How the list is kept exhaustive

- `packages/contract/src/contract/CommandApproval.ts` declares
  `COMMAND_APPROVAL: { readonly [N in CommandName]: 'key' | 'plain' | 'key-when-looser' }`. TypeScript then refuses a
  new command until someone has classified it.
- A core-api unit test reads every `@Command(name)` handler's metadata, and checks that each name marked `key` or
  `key-when-looser` carries the guard metadata.
- Non-command routes (the tool and event-trigger proposal approvals, event-source secrets) use
  `@NeedsConsoleKey()` directly. Proposal 6's routes that hand out or reset a source secret, and resume a flood-paused
  source, take it too.

## 4. Refusing the office's own address

### 4.1 What counts as the office's address (`OfficeAddresses`)

A domain model, filled in once the office listens:

- **Ports:** the office port, and with `CUBO_DEV` the dev web port. The MCP endpoint shares the office port. Harnesses
  reach it through their own MCP client or `mcp-shim`, never through a web or fetch tool, so they are not affected.
- **Hosts:**
  - `localhost`, any `*.localhost`, all of `127.0.0.0/8`, `::1`, `::ffff:127.0.0.0/104`, `0.0.0.0` and `::`;
  - every address of the machine's own interfaces (LAN, VPN), from a `MachineAddresses` port;
  - `CUBO_HOST`.
- **`refuses(url)`:**
  - parses the URL with WHATWG `URL`, which normalises `127.1`, `2130706433` and `0x7f.0.0.1` to `127.0.0.1`;
  - looks at `http`, `https`, `ws` and `wss` only;
  - fills in the default port (80/443) when the URL has none;
  - refuses when the host **and** the port match.
- **`named(text)`:** finds every URL and `host:port` pair in a text, and refuses if any one is refused. The desk rule
  uses it.

### 4.2 Where it is enforced

| Path | Enforcement | Notes |
| --- | --- | --- |
| **Floor browser, every request** (`ChromeBrowserEngines`) | `Fetch.enable` on each target, with patterns `*://<host>:<port>/*` for each refused host (narrow, so other traffic isn't slowed). `Fetch.requestPaused` → `Fetch.failRequest({ errorReason: 'BlockedByClient' })`. Auto-attach (`Target.setAutoAttach`, `flatten`) puts the same patterns on iframes and workers. This covers navigations, link clicks, `window.open`, subresources, and `fetch`/XHR from `web_eval` | **Yes.** Each redirect hop arrives as its own paused request |
| **`web_open`, `web_go`** (`WebTools`) | `OfficeAddresses.refuses(url)` before the permission desk is asked. The answer is "The office's own console is not open to agents." (SC-6) | The first hop here. Redirects at the Chrome level |
| **Office HTTP tools** (`ConnectorTools` → the HTTP API adapter) | The request URL is checked, and redirects are followed **manually** (`redirect: 'manual'`, at most 5 hops), with each `Location` checked | Covers redirects |
| **Connector and MCP connection URLs** (`connectors.add` / `update`) | A URL that names the office is refused when it is saved. These commands need the key anyway | n/a |
| **Harness fetch and command requests** (`PermissionDesk.ask`) | A new always-on check, **before** the limits, dial, standing rules and director: a `fetch`-kind request, or an `execute`-kind request, whose title, detail or raw input `named()` refuses is denied with the same message | Applies under every run mode |
| **Office terminal tools** (`terminal_run`, `terminal_send_keys`) | They already go through `PermissionDesk.ask` with `execute` (Q-S4, verified), so the desk check applies | Applies under every run mode |

## 5. Slices

Every slice is a PR from a fresh branch off `origin/main`, built test-first with AAA tests and 100% coverage. Each
passes `npm run lint`, `npm run typecheck`,
`env -u AI_AGENT -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT npm run test:coverage` (clean output) and `npm run build`.
Every text is in EN and pt-PT. Fake timers are advanced by the exported constants, and no test touches the real
`~/.cubo`. One colleague per worktree.

### QS1-A — Fresh console links from the tray and the terminal · small/medium · **first**

Pure plumbing. The link still carries the token in this slice, so nothing breaks.

- **Files:**
  - `core-api/src/domain/ports/ConsoleLinkChannel.ts`:
    `abstract class ConsoleLinkChannel { abstract onRequest(listener: () => void): void; abstract send(url: string): void }`.
  - `core-api/src/adapters/process-console-link-channel/ProcessConsoleLinkChannel.ts`: `process.on('message')` /
    `process.send` when an IPC parent exists. Otherwise a stdin TTY line reader, where Enter means a request and
    "send" prints `Cubo console link: <url>` and opens the browser through `BrowserLauncher` when `CUBO_OPEN`.
    `process`, `stdin` and `stdout` are injected through a small facade, so the test drives them.
  - `core-api/src/app/office-lifecycle/OfficeLifecycle.ts`: extract `consoleLink(): string` from `listening()`.
    After listening, wire `channel.onRequest(() => channel.send(this.consoleLink()))`. Add the line
    `Press Enter for a new console link.` (TTY only).
  - `desktop/src/domain/ports/ServerProcess.ts`: add `requestConsoleLink(): void` and a `consoleLink(url)` handler.
  - `desktop/src/adapters/child-server-process/ChildServerProcess.ts`: `child.send({ kind: 'open-console' })`, and
    `child.on('message')` → `consoleLink`.
  - `desktop/src/domain/services/desktop-shell/DesktopShell.ts`: the first open uses the `RUNNING_AT` URL. Later opens
    and second instances call `requestConsoleLink()` and open the URL that comes back.
- **Tests:**
  - `ProcessConsoleLinkChannel.unit.test.ts`: an IPC message `{ kind: 'open-console' }` → `send` posts
    `{ kind: 'console-link', url }`; any other message → ignored; TTY Enter → one line printed; no TTY and no IPC →
    no listener.
  - `OfficeLifecycle` e2e (existing file): the request answers with a link to this office.
  - `DesktopShell.unit.test.ts`: the start opens the printed URL; the second *Open console* calls
    `requestConsoleLink` and opens the URL it gets; a second instance does the same.
  - `ChildServerProcess.unit.test.ts`: send and receive over a fake child.
- **Done when:** the tray's *Open console* opens a link the server made just then, and Enter in a TTY prints a new
  one.

### QS1-B — Open the console with a one-time pairing code · medium/large · after A

- **Files (core-api):**
  - `domain/ports/RandomSecrets.ts` with `abstract bytes(count: number): string` (base64url), and
    `adapters/node-random-secrets/NodeRandomSecrets.ts` over `randomBytes`. If `random-ids` already gives
    cryptographic bytes, reuse it and say so in the PR.
  - `domain/models/ConsoleOrigins.ts`: `listen(address, dev, remoteHost)` and `allows(origin)`.
  - `domain/models/PairingFailure.ts`: `reason: 'unknown' | 'expired' | 'used' | 'too-many'`.
  - `domain/services/console-pairing/ConsolePairing.ts`, with `Clock`, `RandomSecrets` and `TextDigest` (the existing
    digest port):
    ```ts
    export const LAUNCH_CODE_TTL_MS = 120_000;
    export const MAX_LAUNCH_CODES = 10;
    export const MAX_CONSOLE_KEYS = 20;
    export const PAIRING_FAILURES_PER_MINUTE = 10;
    mintCode(): string;
    exchange(code: string): Result<{ key: string }, PairingFailure>;
    holds(key: string | undefined): boolean;
    ```
  - `communication/controllers/pairing/pairing.controller.ts`: `POST /api/pair` (a zod body `{ code }`) →
    `{ token, key }`; `GET /api/pair/status` → `{ paired }`.
  - `communication/middlewares/request-guard/RequestGuard.ts`: the `/api/pair` exemption with the `Origin` check.
    `GuardedRequest` gains `method`.
  - `app/office-lifecycle/OfficeLifecycle.ts`: `consoleLink()` builds `…/#pair=${pairing.mintCode()}`. The startup
    line keeps its `Cubo is running at ` prefix, with no token.
  - Providers in `adapters.providers.ts` and `communication.providers.ts`.
- **Files (console):**
  - `adapters/session-store/SessionStore.ts` (like `LocalStore`, over `sessionStorage`).
  - `adapters/console-session/ConsoleSession.ts` replaces `AccessToken.ts`. It keeps `eventsUrl` and `browserUrl`, and
    adds `start(): Promise<'paired' | 'unpaired'>` (read the fragment → replace history → `POST /api/pair` → store →
    broadcast; else `sessionStorage`; else ask the channel for `PAIRING_ASK_MS = 300`), `token()`, `key()` and
    `forgetKey()`. It deletes `localStorage['token']`. `BroadcastChannel` is injected.
  - `adapters/http-office-client/HttpOfficeClient.ts`: takes the token from `ConsoleSession`.
  - `ui/app/AppBindings.ts`: composes `ConsoleSession`.
  - `ui/pages/pairing/PairThisBrowserPage.tsx`: "Open Cubo from the tray menu, or press Enter in the terminal where
    Cubo runs." The text adapts when the code was `used` or `expired`.
  - `i18n/en.ts`, `i18n/pt.ts`.
- **Tests:**
  - `ConsolePairing.unit.test.ts`:
    - a code swaps once;
    - at `LAUNCH_CODE_TTL_MS - 1` it is accepted, at `LAUNCH_CODE_TTL_MS` it is `expired` (SC-2);
    - a second swap gives `used` **and** the first key stops being held;
    - the 11th code drops the oldest;
    - the 21st key drops the oldest;
    - the 11th failure in a minute gives `too-many`, and the swap works again after 60 s;
    - nothing held equals the plain code or key (only digests).
  - `RequestGuard.unit.test.ts`:
    - `POST /api/pair` with no token and a console `Origin` → allowed;
    - with `Origin: http://127.0.0.1:5173` → refused;
    - with no `Origin` → refused;
    - with a wrong `Host` → 421;
    - `GET /api/pair` → not exempt.
  - `pairing.controller.unit.test.ts`: 200 with `{ token, key }`; each failure maps to 401 with
    `{ name: 'PairingFailure', reason }`.
  - `OfficeLifecycle` e2e: **SC-3**. After start:
    - the returned lines hold `#pair=` and not the token;
    - every file under the temp `CUBO_HOME` (except `global/token` itself) and the captured log hold neither the
      token nor the key from a real swap;
    - the event stream holds neither.
  - `ConsoleSession.test.ts`:
    - the fragment code is swapped and removed from the URL;
    - the token is never written to `localStorage`, and the legacy key is removed;
    - a second session on the same fake channel gets `{ token, key }` from the first;
    - with no answer within `PAIRING_ASK_MS` → `unpaired`.
  - `PairThisBrowserPage.test.tsx`: EN and pt-PT; `used` shows "This link was already used".
- **Done when:**
  - the tray, the CLI and dev mode each open a working console from a code;
  - the token is in no link, startup line or `localStorage`;
  - a second tab works with no new link.

### QS1-C — Approval commands need the paired console · medium · after B · **gate for proposal 9 S4b and proposal 6 slice 6**

- **Files:**
  - `contract/src/contract/CommandApproval.ts`: §3.4. `contract/src/kernel/ConsoleKey.ts`:
    `CONSOLE_KEY_HEADER = 'Cubo-Console-Key'`, `CONSOLE_KEY_REQUIRED = 'ConsoleKeyRequiredFailure'`.
  - `core-api/src/communication/middlewares/console-key/needs-console-key.decorator.ts`: `NeedsConsoleKey()` sets the
    metadata. `Command(name)` in `command.decorator.ts` applies it when `COMMAND_APPROVAL[name] !== 'plain'`.
  - `core-api/src/communication/middlewares/console-key/ConsoleKeyGuard.ts`: a Nest `CanActivate`, registered as
    `APP_GUARD`. With the metadata, it needs `ConsolePairing.holds(header)` **and** `ConsoleOrigins.allows(origin)`.
    For `key-when-looser`, it reads the parsed body and needs the key only when `runMode ∈ {streamlined, yolo}` or
    `finishOnItsOwn === true`. Refusal: HTTP 403 with
    `{ ok: false, failure: { name: 'ConsoleKeyRequiredFailure' } }`.
  - `core-api/src/domain/ports/SecurityLog.ts` and `adapters/logger-security-log/LoggerSecurityLog.ts` (over
    `CustomLogger`): one entry per approval-class request,
    `{ command, verdict: 'allowed' | 'refused', by: 'console-session' | 'token-only' }`, with no header or token value
    (SC-1, SC-5).
  - The console's built page gets `Content-Security-Policy: script-src 'self'` on top of TM-22's `img-src`, in
    `ConsoleController`. **Coordinate with Linus's D2 PR:** whichever merges second adds its directive to the same
    header.
  - `console/src/adapters/http-office-client/HttpOfficeClient.ts`: sends `Cubo-Console-Key` when the session has a
    key. A 403 with `ConsoleKeyRequiredFailure` → `forgetKey()`, and a typed failure the UI can recognise.
  - `console/src/ui/components/pairing/PairAgainDialog.tsx` and `PairAgainBanner.tsx`. The banner is driven by
    `GET /api/pair/status` after each event-socket reconnect. Both close when a broadcast brings a key.
  - The Docs (§6).
- **Tests:**
  - `ConsoleKeyGuard.unit.test.ts`, one test each:
    - **SC-1:** for every name marked `key` in `COMMAND_APPROVAL` (looped), the file token and no key → 403, and the
      mocked service is never called;
    - a valid key with a console `Origin` → allowed;
    - a valid key with a foreign `Origin` → 403 (**SC-7**);
    - a revoked or unknown key → 403;
    - `tasks.create` at the defaults with no key → allowed; with `runMode: 'yolo'` and no key → 403; with
      `finishOnItsOwn: true` and no key → 403;
    - **SC-5:** the security log gets `by: 'console-session'` on success and `verdict: 'refused'` on refusal, and
      neither entry holds the key or the token.
  - `CommandApproval` coverage test: every `@Command` handler whose name is `key` carries the guard metadata.
  - e2e in `OfficeTesting`: **SC-4.** Pair; a `rules.update` with the key → ok. Restart the office on the same data
    folder → the same key → 403, `GET /api/snapshot` with the token → 200, `GET /api/pair/status` → `paired: false`.
  - `HttpOfficeClient.test.ts`: the header is sent; a 403 gives the typed failure and forgets the key.
  - `PairAgainDialog.test.tsx` / `PairAgainBanner.test.tsx`: EN and pt-PT; the dialog closes on a broadcast; the click
    is not replayed.
  - `ConsoleController` unit test: the CSP header holds `script-src 'self'`.
- **Done when:** SC-1, SC-4, SC-5 and SC-7 pass, and the smoke check (tray or CLI → console → floors shown) works.

### QS1-D — Agent tools stay off the office's own address · medium · **parallel with A–C, can start now**

- **Files:**
  - `core-api/src/domain/models/OfficeAddresses.ts`: §4.1. It exports `OFFICE_ADDRESS_REFUSAL`, the sentence agents
    see.
  - `core-api/src/domain/ports/MachineAddresses.ts` and an adapter over `os.networkInterfaces()`. Reuse
    `node-machine` if it fits.
  - `OfficeLifecycle.listening`: fills in `OfficeAddresses`.
  - `communication/tools/web-tools/WebTools.ts`: the pre-check in `web_open` and `web_go`.
  - `adapters/chrome-browser-engines/ChromeBrowserEngines.ts`: the `Fetch` patterns and the `requestPaused` handler
    on each target, plus auto-attach for iframes and workers. The patterns come from `OfficeAddresses`.
  - The HTTP API adapter behind `ConnectorTools`: a manual redirect walk, checking each hop.
  - `domain/services/permission-desk/PermissionDesk.ts`: the always-on check in `ask`, first. Merge-order note: proposal
    6's D4 change and proposal 9's S5 touch the same area, so serialise the merges.
- **Tests:**
  - `OfficeAddresses.unit.test.ts`, table-driven:
    - `http://127.0.0.1:4517/`, `http://localhost:4517`, `http://[::1]:4517`, `http://127.1:4517`,
      `http://2130706433:4517`, `http://0.0.0.0:4517`, `http://app.localhost:4517`, `ws://127.0.0.1:4517/api/events`
      and `http://<LAN ip>:4517` are each refused;
    - `http://127.0.0.1:5173` and `https://example.com` are allowed;
    - in dev, `:4518` is refused as well;
    - `named('curl -s 127.0.0.1:4517/api/snapshot')` → refused.
  - `WebTools.unit.test.ts`: **SC-6.** `web_open` and `web_go` on the office address → the refusal text, and the
    desk's `ask` is never called.
  - `ChromeBrowserEngines.unit.test.ts` (fake CDP):
    - `Fetch.enable` gets the patterns for every refused host;
    - a paused request to the office → `failRequest('BlockedByClient')`;
    - a paused request elsewhere → `continueRequest`;
    - a redirect hop to the office (a second `requestPaused`) → failed;
    - an attached iframe target gets the same patterns.
  - HTTP API adapter test: a 302 to `http://127.0.0.1:4517/` → refused, and no request goes to it.
  - `PermissionDesk.unit.test.ts`: on autopilot with a standing allow-all rule, a `fetch` request for the office URL
    and an `execute` request `curl http://localhost:4517/…` are each denied with `OFFICE_ADDRESS_REFUSAL`, before
    limits, standing rules or the director.
  - The `*.chrome.*` suite: one real-Chrome test where a page redirects to the office address, and the navigation
    fails.
- **Done when:** SC-6 passes, and the redirect and subresource cases fail at the Chrome level.

### QS1-E — Decision record 0008 · small · lands with QS1-C (or before)

- `docs/decisions/0008-console-pairing-for-approvals.md` (draft in §9) and `docs/ARCHITECTURE.md`: the request
  guard paragraph gains pairing and the console key.

## 6. Docs and risks

### Docs (in-app `/docs`, `DocsCatalogue.ts`, `DocsEn.ts`, `DocsPt.ts`)

- **QS1-B:** the question on opening Cubo (start, tray, first launch) says the link is good once and for a short time.
  A bookmark shows *Pair this browser*. To open the console, use the tray's *Open console*, or press Enter in the
  terminal where Cubo runs.
- **QS1-C:** a new question, "Why does Cubo ask me to open it again before I approve?" It covers approvals (answers,
  rules, run modes, kept scripts, installs) needing the paired console, and that a restart ends the pairing while
  reading and chatting carry on. It also says to start Cubo in your own terminal, not in an office terminal tab.
- **QS1-D:** the browser question says agents can't open the office's own console, and that to test another Cubo they
  run it on another port and data folder.
- The permissions and rules questions stop saying "only you can approve" without the qualifier, and say "only a
  paired console can approve".
- **Videos:** re-record any docs video whose address bar shows `?token=` (the launch and first-floor videos are
  likely). `docs-videos` skill, in the QS1-B PR.

### Risks

| # | Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- | --- |
| R1 | Cubo was started **inside an office terminal tab**, so an agent can press Enter there and get a fresh link | Low | High | The Docs say to start Cubo in your own terminal. Proposal 9's SC-24 (agents type only into tabs they opened) closes it for tabs the user opened. **Check in QS1-A:** if the office can tell it runs under its own pseudo-terminal (an env marker the office sets in its terminals), it disables the Enter channel and prints why |
| R2 | Users find re-pairing after every restart annoying | Medium | Low | Reading and chatting keep working. The prompt appears only on the first approval, and one link re-pairs every tab |
| R3 | A command added later and misclassified as `plain` | Medium | High | The exhaustive `COMMAND_APPROVAL` type plus the coverage test. Code review checks the classification on every new command |
| R4 | The CSP breaks something the console loads (fonts, workers, PDF preview) | Medium | Medium | Add it on the built console only, run the smoke check and the docs videos, and widen only what is named |

## 7. Planned PR titles

1. QS1-A: "Let the tray and the terminal ask the office for a fresh console link"
2. QS1-B: "Open the console with a one-time pairing code"
3. QS1-C: "Require the paired console for approval commands"
4. QS1-D: "Keep agent web and HTTP tools off the office's own address"
5. QS1-E: "Record decision 0008: console pairing for approvals" (may fold into QS1-C)

PR descriptions say what the change does and its tests.

## 8. Open questions for the user

| # | Question | My recommendation |
| --- | --- | --- |
| Q-K1 | Header instead of cookie (§1.4), a deviation from the threat model | Header. Karen re-reads §1.4 before QS1-C |
| Q-K2 | The bare address no longer opens the office without a link (§1.3) | Accept. It is the cost of keeping the token out of `localStorage` |

## 9. Decision record draft: `docs/decisions/0008-console-pairing-for-approvals.md`

> **0008 — The console pairs with a one-time code, and approvals need the paired console**
>
> Status: proposed · 2026-12-25 · Deciders: the user, Niklaus Wirth (Tech lead), Karen Spärck Jones (Security
> architect)
>
> **Context.** Every `/api/` request carries the office's access token, kept in `<CUBO_HOME>/global/token`. One
> credential served the console for everything, from reading a transcript to approving an agent's request. Cubo
> promises that approvals come from the person at the console. Agents run on the same computer as the same OS user,
> so a credential kept in a file is not enough to make that promise.
>
> **Options.** (a) Agent-facing web and HTTP tools refuse the office's own address. (b) Approvals also need a key that
> only the console holds, made in memory when the console pairs with a one-time code. (c) Approvals also need a native
> OS confirmation (Touch ID, Windows Hello, polkit). (d) Keep one token.
>
> **Decision.** (b) with (a).
> - The link the office prints or opens carries a one-time code, valid once for 120 seconds, in the URL fragment.
> - The console swaps it for the file token and a console key. Both are kept in the tab's session storage and shared
>   with the browser's other Cubo tabs.
> - The server keeps only a digest of each key, in memory. A restart ends every key.
> - Commands that decide for agents, widen what they may do, change what runs, change standing instructions, or act as
>   the user outside the permission desk need the key as well as the token. The list is `COMMAND_APPROVAL` in the
>   contract, which every new command must classify.
> - The tray asks the office for a fresh link over its process channel. The terminal does so with Enter.
> - Agent web and HTTP tools refuse the office's own addresses and ports, including redirects.
> - The key is a header, not a cookie, because browsers send cookies to every port on the same host.
>
> **Consequences.**
> - **Easier:** an approval means a paired console made it, and the log says so.
> - **Harder:** a restart, or a new browser, needs a fresh link before the next approval, and bookmarks show a pairing
>   page.

## Added by the product owner after the PR #89 review (2026-12-26): requirements for QS1-B

- **R1 must be closed in QS1-B.** The office marks its own terminals with an environment variable. When `cubo` runs
  with that marker, the terminal's Enter channel is off (`keyboard: false`), and no launch code is ever printed to that
  terminal. Only the tray mints links in that setup. Cost, accepted: no Enter path for a user who runs Cubo inside an
  office terminal tab; they use the tray.
- **The startup link's code** must not stay usable from terminal scrollback: cover it in the same way (no code printed
  when the marker is set), and keep the code single-use with its 120 s lifetime.
- **`/api/pair`** must not accept a code just because the `Origin` header looks right. A non-browser client can forge
  it; the pairing's protection is that the code never reaches an agent.
- A security-focused code review is required on QS1-B.
