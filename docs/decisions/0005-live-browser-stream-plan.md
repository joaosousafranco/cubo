# 0005 — Plan: the live browser on its own socket

Implements [decision 0005](0005-live-browser-stream.md). Each step is TDD (AAA), keeps 100% coverage and passes the
package gate before the next. Build in this order; the old path keeps working until step 6 removes it.

## 0. Baseline (before any change)

Measure on a real tab (a long page such as a docs site, scrolled with the wheel) in the console in Chrome:
frames per second shown, and input-to-picture delay (time from a `mousedown` on a link to the first changed picture).
Record both numbers in the PR. Expected today: ≤ 10 fps, 150–300 ms.

## 1. Contract — `packages/contract`

- `src/contract/BrowserStream.ts` (new): zod `browserStreamMessage` = `size { width, height, scale }` (sizes as today's
  `size`, `scale` 1–2) | `shown` | the existing `browserInput` shapes; the type `BrowserStreamMessage`; the header
  constants `FRAME_HEADER_BYTES = 8` and the path `BROWSER_STREAM_PATH = '/api/browser'`.
- Test: valid and invalid messages parse as expected.

## 2. core-api domain — pacing and watchers

- `domain/services/frame-gate/FrameGate.ts` (new, replaces `FrameThrottle`): per watcher, `push(frame)` sends at once
  when nothing is in flight, else keeps only the newest; `shown()` sends the kept one, if any; `close()` drops it.
- `domain/ports/BrowserEngines.ts` and `domain/ports/TestBrowsers.ts`: `watch` gains `scale: number`.
- `domain/services/browser-streams/BrowserStreams.ts` (new, `@Injectable`): `open(tabId, size, sink)` →
  `Result<BrowserStreamWatch, TabFailure>` where the watch has `resize(size)`, `shown()`, `input(input)`, `close()`.
  It routes a floor tab to `FloorBrowsers` and a test-browser tab id (`OfficeTools.testBrowserTabId`) to
  `TaskBrowserWatches`; each sink gets its own `FrameGate`. A tab or task that ends calls `sink.ended()`.
- `FloorBrowsers` and `TaskBrowserWatches`: `watch(tabId, width, height, scale, onFrame)` returning an unwatch;
  the counting of watchers stays; `FrameThrottle`, `FRAME_INTERVAL_MS`, `TEST_FRAME_INTERVAL_MS` and the
  `browser.frame` `OfficeEvent` go.
- Tests: `FrameGate` (first frame sent, newest wins while waiting, `shown` releases, nothing after `close`);
  `BrowserStreams` (floor tab, test tab, unknown tab fails, resize re-watches, close unwatches once, tab closed →
  `ended`); updated `FloorBrowsers` / `TaskBrowserWatches` tests.

## 3. core-api adapters — sharper pictures

- `adapters/chrome-browser-engines/ChromeBrowserEngines.ts` (`ChromePage.watch`): `deviceScaleFactor: scale`,
  screencast `maxWidth/maxHeight = size × scale`, quality 80; the frame's `width/height` stay the CSS size from the
  metadata (`deviceWidth/deviceHeight`), so input coordinates do not change.
- `adapters/chrome-test-browsers/PageScreen.ts` and `ChromeTestBrowsers.ts`: same `scale`, quality 80.
- Tests: the CDP calls carry the scale (existing fake `CdpConnection` tests).

## 4. core-api communication — the gateway

- `communication/gateways/browser/BrowserStreamGateway.ts` (new): `@WebSocketGateway({ path: '/api/browser' })`,
  guarded exactly like `EventsGateway` (`RequestGuard.check`, close 1008 when refused). Reads `tabId` from the query;
  waits for the first `size` message, then `BrowserStreams.open`; failure → close 4404 with the failure message.
  Frame → one binary message: `Buffer` of 8-byte header (uint32 BE width, height) + `Buffer.from(data, 'base64')`;
  `url` → text `{ kind: 'url', url }`. Text in → `browserStreamMessage.safeParse`; invalid ignored. Socket close →
  `watch.close()`; `sink.ended()` → socket close 1000.
- Register it in `app/providers/communication.providers.ts` (and its list test).
- Tests (`createTestingApp` + a `ws` client, mocked `BrowserStreams`): refused token, unknown tab, binary layout,
  `shown` / `size` / input forwarded, invalid JSON ignored, close unwatches, ended closes.
- An e2e in `office-lifecycle` with the real `AppModule`: the socket refuses no token and accepts the token.

## 5. Console — socket, painter, views

- `domain/ports/BrowserStreams.ts` (new port): `open(tabId, handlers: { onFrame(bytes, width, height), onUrl(url),
  onEnded() })` → a handle with `size(w, h, scale)`, `shown()`, `send(input)`, `close()`.
- `adapters/browser-stream-socket/BrowserStreamSocket.ts` (new): one `WebSocket` per call, `binaryType =
  'arraybuffer'`, URL built like `ServerEventStream`'s (token query parameter); reconnects only when the pane is still
  open and the office is online. Injectable socket factory, as `ServerEventStream` does, for tests.
- `domain/ports/FramePainter.ts` + `adapters/canvas-frame-painter/CanvasFramePainter.ts` (new):
  `paint(canvas, bytes) → Promise<void>` with `createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }))`,
  `drawImage`, `bitmap.close()`; skips a picture when a newer one arrived while decoding.
- `OfficeStore.openBrowser(tabId, handlers)` delegates to the port (components never touch the adapter). Bind both
  adapters in `ui/app/AppBindings.ts`; fakes in `test/` and `test/app-bindings-overrides.ts`.
- `ui/components/dock/BrowserView.tsx`: a `<canvas>` sized to the box × `devicePixelRatio`; on open sends `size`, on
  `ResizeObserver` sends `size` again; each frame → `painter.paint` then `shown()`. React state only for "has a first
  frame" and the frame's CSS size (for `pointOn`), set when it changes, not per frame. Input goes to `send()` with no
  await; mouse moves and wheel deltas are coalesced to one per animation frame (wheel deltas summed), replacing
  `MOVE_INTERVAL_MS`. Keyboard, paste, focus and the Ctrl+` exception stay as they are.
- `ui/components/drawer/TaskBrowser.tsx`: the same view in watch-only mode (no input), on the test-browser tab id.
- Tests: `BrowserStreamSocket` (URL and token, binary decoded into header + bytes, url message, ended, close),
  `CanvasFramePainter` (with stubbed `createImageBitmap` and a 2D context mock, drops a stale frame),
  `BrowserView` (sends size on open and resize with scale, paints and acks each frame, coalesces moves and wheel,
  keys and paste sent, no input while offline), `TaskBrowser` (watch only).

## 6. Remove the old path

- Contract: `browser.watch`, `browser.unwatch`, `browser.input`, `tasks.watchBrowser`, `tasks.unwatchBrowser` from
  `Commands.ts`; the `browser` event from `ServerEvent.ts`.
- core-api: those handlers in `browser.controller.ts` and `tasks.controller.ts`; the `browser.frame` case in
  `OfficeEventHub`; `FrameThrottle`.
- Console: `subscribeBrowser` and `browserListeners` in `OfficeStore`; the `browser` case in `OfficeStateChanges`
  and `ResponseSchemas`.
- `grep -rn "browser.watch\|browser.input\|watchBrowser\|browser.frame\|subscribeBrowser" packages` returns nothing.

## 7. Check

- Root gate: `npm run lint`, `npm run typecheck`, `npm run test:coverage`, `npm run build`.
- Run the office, open a browser tab, repeat the step-0 measurement; record before / after. Target: ≥ 30 fps while
  scrolling, input-to-picture under 100 ms, sharp text on a high-density screen.
- Regressions to try by hand: two panes on one tab, resize the dock, switch tabs, close a tab while watched, an agent's
  `web_go` while you watch, a task's test run in the drawer, the office going offline and back, light and dark themes.

## Risks

| Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- |
| Socket left open after a pane unmounts → Chrome keeps encoding | Medium | CPU use | `close()` in the effect cleanup; gateway unwatches on close; test both |
| `createImageBitmap` missing in an old WebView | Low | No picture | Desktop ships current Chromium; painter falls back to an `Image` + object URL |
| Retina frames too large on a slow machine | Low | Lower fps | `scale` capped at 2; pacing by `shown` keeps it smooth, never backed up |
