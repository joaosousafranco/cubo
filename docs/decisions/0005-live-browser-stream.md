# 0005 — The live browser streams on a socket of its own

Status: proposed · 2026-12-21

## Context

The dock's browser (and a task's test browser) is a headless Chrome the office drives over DevTools. Agents drive the
same tabs through the office's `web_*` tools and their own Playwright, so the person and the agents must see one
browser. The person sees it as pictures and drives it by sending input.

Today every step of that loop is slow:

| Step | What happens now | Cost |
| --- | --- | --- |
| Picture rate | `FrameThrottle` passes at most one picture per 100 ms (floor tabs) or 125 ms (test browser) | At most 10 fps, and Chrome still encodes the frames that are dropped |
| Transport | Each JPEG goes base64 inside JSON on the shared `/api/events` socket | +33% bytes, `JSON.parse` + zod over hundreds of KB per frame, and it queues behind office events |
| Painting | A React state update per frame sets a `data:` URL on an `<img>` | Re-render plus a synchronous decode on the main thread, per frame |
| Input | Every mouse move, wheel tick and key is an HTTP `POST /api/commands/browser.input`, awaited through the guard, zod and CDP | Tens of ms per event; moves are throttled to 50 ms; wheel ticks queue up |
| Sharpness | `deviceScaleFactor: 1`, JPEG quality 70 | Blurry text on high-density screens, which reads as "laggy" too |

## Options

| | A. Dedicated binary stream (recommended) | B. Show the real page (iframe / proxy) | C. Native view in the desktop app | D. Video (WebRTC / encoder) |
| --- | --- | --- | --- | --- |
| What it is | `WS /api/browser` per watched tab: raw JPEG bytes out, input in, paced by the viewer; painted on a canvas | Load the URL in an `<iframe>`, or through a rewriting proxy | Electron `WebContentsView` over the pane | Encode the tab as H.264/VP8 and stream it |
| Same browser as the agents | Yes | No: a second browser, cookies and state differ | No, unless the agents drive Electron instead of Chrome | Yes |
| Works in a plain browser tab | Yes | Partly: `X-Frame-Options` / CSP block most sites | No, desktop only | Yes |
| Windows, macOS, Linux | Yes, nothing new | Yes | Yes, desktop only | Needs a native encoder or a headful Chrome with tab capture |
| Change | Medium: one gateway, one adapter, canvas view | Small, but breaks the shared-browser feature | Large; two engines to keep | Large and heavy |
| Expected result | Frame rate bounded by Chrome's paints and the viewer (30–60 fps on loopback), input in a few ms, sharp | Native, for the few pages that allow it | Native | Smooth, but latency of an encoder |

B and C break the principle that the person and the agents share one browser; D adds a heavy native dependency for a
loopback link that has the bandwidth for JPEG frames. CDP screencast is not itself the bottleneck: the 10 fps cap, the
JSON/base64 transport, per-frame React and HTTP input are.

## Decision

**A.** A watched tab gets its own WebSocket, `WS /api/browser?tabId=…&token=…`, guarded like `/api/events`:

- **Out:** one binary message per picture: an 8-byte header (width, height as uint32, CSS pixels of the page) and the
  JPEG bytes. A URL change (the test browser follows its page) goes as a JSON text message `{ kind: 'url', url }`.
- **In:** JSON text messages, parsed with the contract's schema: `{ kind: 'size', width, height, scale }` (first one
  starts the watch, later ones resize), `{ kind: 'shown' }` after a picture is painted, and the existing
  `BrowserInput` shapes for mouse, wheel, key and text. Input is fire-and-forget; an invalid message is ignored.
- **Pacing:** the viewer's `shown` replaces the fixed interval. The server keeps at most one picture in flight per
  socket and, while it waits, only the newest one. A fast viewer gets every paint; a slow one never builds a backlog.
- **Lifetime:** opening the socket watches, closing it unwatches. A tab or task that ends closes its sockets.
- **Sharpness:** the viewer sends its `devicePixelRatio` (capped at 2) as `scale`; Chrome renders at
  `deviceScaleFactor = scale` and the screencast at CSS size × scale, JPEG quality 80. Input stays in CSS pixels.
- **Painting:** the console decodes with `createImageBitmap` (off the main thread) and draws on a `<canvas>`, with no
  React state per frame.

The `browser.watch`, `browser.unwatch`, `browser.input`, `tasks.watchBrowser` and `tasks.unwatchBrowser` commands, the
`browser` server event and `FrameThrottle` are removed. Navigation, tabs and the agents' `web_*` tools are unchanged.

## Consequences

- The live view is limited by Chrome's own paint rate and the link, not by a constant.
- A second socket per visible browser pane; there is one pane per dock, so in practice one or two.
- The wire format is binary and versioned only by the header; a change to it needs both apps at once (they always
  ship together).
- Retina screens send about four times the pixels; on loopback that is fine, and `scale` is capped at 2.
- jsdom has no canvas or `createImageBitmap`: painting lives in a console adapter so components stay testable.
