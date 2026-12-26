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
  user outside the permission desk need the key as well as the token. The list is `COMMAND_APPROVAL` in the contract,
  which every new command must classify; a test fails for a command it does not list, or whose handler does not carry
  what the list says.
- A command that is looser only in some inputs (a task created in a run mode that does not ask first, or one the office
  may accept on its own) needs the key only then.
- A message sent to an agent without the key is not refused: the conversation marks it as not from the console.
- A task pinned to careful mode is answered by the user alone, never by the floor's director.
- The tray asks the office for a fresh link over its process channel. The terminal does so with Enter.
- Agent web and HTTP tools refuse the office's own addresses and ports, including redirects.
- The key is a header, not a cookie, because browsers send cookies to every port on the same host.

## Consequences

- **Easier:** an approval means a paired console made it, and the log says so.
- **Harder:** a restart, or a new browser, needs a fresh link before the next approval, and bookmarks show a pairing
  page.
- **Risks accepted:** a process running as the user that drives the user's real browser, or reads the browser's storage,
  is not stopped by this. A native confirmation (c) would be the next step if that becomes likely.
