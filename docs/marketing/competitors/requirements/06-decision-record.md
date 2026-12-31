# 0010 — Connector events start automations through a local endpoint

Status: proposed (draft) · 2026-12-25 · Deciders: the user (way in **A**, and D1 to D6, chosen 2026-12-25), Niklaus
Wirth (Tech lead), Karen Spärck Jones (Security architect)

> Draft for `docs/decisions/0010-connector-events-local-endpoint.md`. 0008 is the console pairing for approvals
> (Q-S1) and 0009 is the office running approved installs; both land first. Check the number when it is merged.
> Requirements:
> [06-connector-event-triggers.md](06-connector-event-triggers.md). Build plan: [06-design-note.md](06-design-note.md).
> Read against `cubo` `origin/main` at `dcd55b82`.

## Context

An automation is one task that repeats (`TaskRepeats`, `Repeat`). Its round starts only on the schedule's tick, every
2 s (`REPEAT_TICK_MS`). The `files`, `failingCheck` and `app` triggers only decide whether a due round is quiet or does
work. To react to "a new issue" or "a failed deploy", the user has to poll today. That costs tokens or a check command,
and it adds delay.

The user wants an automation to **start when an event arrives** from a service the floor uses, **and to keep its
schedule as today**. Three rules limit the design:

- **The office never calls or polls a vendor service** (ROADMAP). The event has to come to the office.
- **The office has no inbound endpoint today.** It listens on `127.0.0.1:4517`. `RequestGuard` refuses a non-loopback
  `Host` (this stops DNS rebinding), and every `/api/` request needs the office's single access token, which has full
  power. Agents reach `/mcp` with a per-task key.
- **An event is outside content.** Whoever controls an issue's text decides part of what an agent that runs commands is
  told (ASVS L2, abuse case AC-1).

If nothing is decided, automations keep polling, and the competitor feature (opening 6) stays out of reach.

## Options

| | A. Local event endpoint | B. Agent reports with an office tool | C. Office holds MCP subscriptions | D. Event folder | E. Recipe only |
| --- | --- | --- | --- | --- | --- |
| Push without polling | Yes | Usually an agent polls with its tools | Yes, where the server supports it | Yes (file watch) | No |
| Works for internet webhooks | Through a forwarder the user runs | No | Partly. Holding a session open to an HTTP server comes close to "the office talks to a vendor" | Through a forwarder that writes files | No |
| New door into the office | Yes: one HTTP path, with its own secret per source | No (the tool key exists) | No, but long-lived sessions | No network door. Any process of the user can write | No |
| Cost to build | Medium | Small | Large (reconnects, leaked processes) | Medium (half-written files, watching on three systems) | None |
| Main risk | Local processes and browser pages can try the door | An agent tricked into reporting (AC-3) | Breaks "connect, ask, disconnect" | Same exposure as A, with no secret | Does not deliver the feature |

## Decision

**A, a local event endpoint**, chosen by the user. The schedule and today's triggers stay exactly as they are. The
event trigger is **a separate field beside `trigger`** (`RepeatInput.onEvent`), not a new `TriggerKind`, because it
starts rounds instead of gating them.

The endpoint's shape:

1. **Path:** `POST /events/<sourceId>` on the office's own port, **outside `/api/`**. It is a terminal Express handler,
   mounted in `AppFactory.create` before `createApp` adds the JSON parser, CORS and the Nest middlewares. It answers
   every request itself and never calls `next()`. So the office token is never asked for or accepted there, and the
   source secret is accepted nowhere else (SR-3). It also answers no CORS preflight (SR-5).
2. **Its own checks, cheapest first, before the body is read:**
   - POST only;
   - a loopback `Host` (the same rule as `RequestGuard`);
   - no `Origin` and no `Sec-Fetch-*` header;
   - a loopback peer address, read from the socket, **in every mode** (SR-6, S4 a): today the user cannot switch this;
   - one global cap on unauthenticated requests;
   - no compressed body;
   - **the secret**, in `Authorization: Bearer` (never the URL), compared in constant time against a stored digest;
   - **then** a rate limit per source of 60 a minute, counting authenticated requests only, so a sender with no
     secret can't starve or pause a source;
   - the source is not paused (423).

   Then the raw body is read, at most 64 KB, within a deadline.
3. **Each source has its own secret:** 32 random bytes with an `evs_` prefix, shown once. **Only its SHA-256 digest is
   kept**, in `event-source-secrets.json` beside `connector-secrets.json`. "Make a new secret" ends the old one at
   once. Source ids are random. Managing sources (create, new secret, signing, resume) needs the paired console
   (0008).
4. **The payload is data:** it reaches the agent only in a fenced block with a nonce. Every `<` is escaped, so the
   payload cannot close the fence. Control, direction and zero-width characters are stripped. Values that look like
   secrets, and every office secret, are hidden. Only `type`, `id`, `summary`, `occurredAt` and **the `data` fields the
   user picked** get through. There are none until the user picks some. The event never chooses the floor, the agent,
   the run mode or the instruction.
5. **Security defaults the user kept:**
   - A replayed `id` is refused for 24 hours.
   - HMAC signing is offered per source, off by default (S2 b), with its own signing key, shown once. Remote senders
     require signing.
   - At most 12 event rounds an hour per automation (the user can set 1 to 60).
   - **While an automation has an event trigger, every round of it runs in careful mode**, scheduled rounds and its
     sub-tasks included. Standing "always allow" rules then cover reads only. The task's own mode is never changed;
     the pin is worked out from the trigger, so removing the trigger lifts it.
   - An agent that proposes an event trigger gets a **stored proposal** that only the paired console can approve. No
     dial, rule, director or agent can approve it.
   - "No match" and a paused automation answer 202. A source paused for flooding answers 423.
   - Payloads are never logged or kept in history. Only metadata is.
   - The console serves a Content-Security-Policy and shows agents' remote images as links (its own change, merged
     first).

Main reason: A is the only way that gives real push and also lets internet webhooks reach the office (through the
user's own forwarder) without breaking "the office never calls a vendor". Every program, on all three systems and in
any language, can POST JSON.

## Consequences

**Easier.** Any local tool, script or forwarder can start an automation with one HTTP call. "Send a test event"
proves a source works end to end. The schedule is untouched, so existing automations do not change.

**Harder.** The office has a second door, so its tests must cover each refusal (wrong host, `Origin`, remote peer,
wrong secret, the office token used as the secret, the secret in the query, too large, too deep, too many,
duplicate). There is a new secret per source to look after. Internet webhooks still need a forwarder the user picks and
runs. The Docs describe it in general words and name no product.

**Risks accepted.**
- An agent running as the user can read the office token, and with it start event rounds. Source management and
  approvals need the paired console (0008), and the secrets file holds only digests.
- A real, authenticated event can still carry text that misleads a careful agent (AC-1). The careful pin, the field
  picker and the fence reduce that risk. They do not remove it.
- Scheduled rounds of an automation that also starts on events are no longer unattended. That is the price of the pin.
- Events, queues and held events are **not kept across restarts**. The sender's retry is the sender's business (BR-6).
  Held events lost this way get a line in the source history. The 24-hour list of seen ids **is** kept, so a restart
  does not reopen replays.
- The signing key is stored plain, because HMAC needs it. On Windows, `0o600` protects it only as well as the folder
  it sits in.

**Work that follows.** Slices 1 to 6 in the design note. A Docs topic in `setup` (EN and pt-PT). An addition to
`docs/ARCHITECTURE.md` on the new door. If a second way in (B or D) is wanted later, it gets its own record. That
record reuses `EventIntake` below the HTTP layer and adds the hop count (BR-12).
