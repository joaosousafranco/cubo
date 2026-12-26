# 0008 — The console pairs with a one-time code, and approvals need the paired console

Status: proposed · 2026-12-26

## Context

Every `/api/` request carries the office's access token, kept in `<CUBO_HOME>/global/token`. One credential served the
console for everything, from reading a transcript to approving an agent's request. Cubo promises that approvals come
from the person at the console. Agents run on the same computer as the same OS user, so a credential kept in a file is
not enough to make that promise.

## Options

- **(a)** Agent-facing web and HTTP tools refuse the office's own address.
- **(b)** Approvals also need a key that only the console holds, made in memory when the console pairs with a one-time
  code.
- **(c)** Approvals also need a native OS confirmation (Touch ID, Windows Hello, polkit).
- **(d)** Keep one token.

## Decision

**(b)** with **(a)**.

- The link the office prints or opens carries a one-time code, valid once for 120 seconds, in the URL fragment.
- The console swaps it for the file token and a console key. Both are kept in the tab's session storage and shared with
  the browser's other Cubo tabs.
- The server keeps only a digest of each key, in memory. A restart ends every key.
- Commands that decide for agents, widen what they may do, change what runs, change standing instructions, or act as the
  user outside the permission desk need the key as well as the token. That includes opening a file with the system's
  opener (`files.open`) and writing, renaming, removing or committing files. The list is `COMMAND_APPROVAL` in the
  contract, which every new command must classify; a test fails for a command it does not list, or whose handler does
  not carry what the list says.
- A command that is looser only in some inputs needs the key only then: a task or automation in a run mode that does
  not ask first, one the office may accept on its own or that has a command to run, a person's notes, and closing a
  floor while deleting its folder (`deleteFolder`). Changing a person's type needs no key: hiring a person and creating a
  task for a type reach the same result.
- A message sent to an agent without the key is not refused: the conversation marks it as not from the console.
- The floor's director answers questions, not permission requests, and only for tasks that are not pinned. A task
  pinned by an event trigger is answered by the user alone.
- Raw workspace files never run at the office's origin. Every raw response carries a CSP `sandbox` directive without
  `allow-same-origin` (PDFs aside: a browser draws none inside a sandbox) and `X-Content-Type-Options: nosniff`. Only
  pictures, plain text, PDFs, sound, video and web pages are shown inline; any other type, including SVG and XML, is
  sent as a download.
- The office's snapshot lists a harness's environment by variable names only. The console treats values as write-only:
  a value left blank keeps the one the office holds.
- The tray asks the office for a fresh link over its process channel. The terminal does so with Enter.
- Agent web and HTTP tools refuse the office's own addresses and ports, including redirects.
- Every `/api` request that carries an `Origin` must carry a console origin, whatever its route or token: the office's
  port on each loopback name (one port up in development) and, when it listens for remote access, the address it was
  given. Remote origins come from configuration only: `CUBO_ORIGINS`, comma-separated exact origins (for a proxy,
  another name, or `https://`). An origin is never built from a request's own `Host` header, and remote access skips
  the host check, so a page that sets both to the same name would otherwise pass. A request with no `Origin` (an agent,
  the command line) is not a page and is judged by its token alone.
- The token may be given in the address only on the opening request of the two live sockets (`/api/events` and
  `/api/browser`, a WebSocket upgrade), where a browser cannot set a header. Anywhere else it must be a bearer header.
- Command bodies are JSON only: no form or plain-text body is parsed, so a page cannot send a command as a simple
  cross-site request.
- `Origin` only tells the console's own pages from other pages. The token (and, for approvals, the key) is the proof,
  since any program can write the header.
- Two doors are outside this guard on purpose: `/mcp`, which takes a per-task key, and `/events`, which takes a source
  secret and refuses browsers.
- The key is a header, not a cookie, because browsers send cookies to every port on the same host.

## Consequences

- **Easier:** an approval means a paired console made it, and the log says so.
- **Harder:** a restart, or a new browser, needs a fresh link before the next approval, and bookmarks show a pairing
  page.
- **Risks accepted:** a process running as the user that drives the user's real browser, or reads the browser's storage,
  is not stopped by this. A native confirmation (c) would be the next step if that becomes likely.
