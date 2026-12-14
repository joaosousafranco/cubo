---
name: single-file-web-app
description: "Build a small web app or game as one self-contained HTML file that works opened from disk, in the office's file viewer and in any browser."
---

# A web app in a single HTML file

## Self-contained

- Write one `.html` file: CSS in `<style>`, JavaScript in `<script>`. No build step.
- Download nothing it cannot live without. Draw with canvas or SVG and use system fonts. Add a CDN library only
  when the user asked for one.
- Make it work opened straight from disk (`file://`), in the office's file viewer and in a browser.

## Robust in any page

- **Storage** — a sandboxed preview or a private window refuses it. Wrap `localStorage` in try/catch and keep
  going in memory:

```js
const store = { get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
                set(k, v) { try { localStorage.setItem(k, v); } catch {} } };
```

- **Keys** — listen on `document`. Call `preventDefault()` for the arrow keys and space, so the page does not
  scroll. Make a start button or a click give the page focus.
- **Size** — fit the viewport: size the canvas from its container, use `devicePixelRatio` for sharpness. Games take
  touch or swipe as well as keys.
- **Time** — `requestAnimationFrame` with a fixed step, paused while the tab is hidden.
- **Overlays** — start, pause and game over sit centred over the board, not after it.

## Testable

- Keep the logic (rules, scoring, state) in plain functions apart from drawing and input, so a test can call them.
- Give the main controls an id or an accessible name, so a browser test can find them.

## Report

Say how to open it, what you checked by hand, and whether it needs tests that drive it in a browser
(`quality-gate`).
