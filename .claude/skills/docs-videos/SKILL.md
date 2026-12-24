---
name: docs-videos
description: Re-record the in-app docs videos (the Docs page's walkthroughs, English and Portuguese) after a change to the console's screens, or add one. Use when a UI change makes a docs video out of date or when a new docs video is asked for.
---

The recipe is kept in [`docs/videos/README.md`](../../../docs/videos/README.md); the page and its catalogue are described in
[`docs/IN-APP-DOCS.md`](../../../docs/IN-APP-DOCS.md). Read both first.

1. `nvm use`, `npm run build` from the root (the office serves the built console).
2. Re-record what changed: `zsh docs/videos/make.sh <overview|giveTask|team|review|library|harnesses|all> [en|pt|both]`. It
   starts a throwaway office on port 4617 with `CUBO_HOME` in a temporary folder and the fake ACP agent, films the real
   console and writes `packages/console/public/videos/cubo-<video>-<lang>.mp4` and `.jpg` and `durations.json`.
   **Never** point it at `~/.cubo` or use real credentials.
3. A scene that fails left `fail.png` in the folder `make.sh` printed (`DEMO_DIR`): fix the scene in `docs/videos/record.mjs` or
   the caption plan in `docs/videos/plans/`. Buttons are named by the console's own dictionary keys (`t.label('floor.newTask')`).
4. Look at the result (a contact sheet is in the README). Copy the new lengths from `durations.json` into
   `DocsCatalogue.ts` (`minutes`).
5. `npm run test:coverage` in `packages/console` (the catalogue test checks every file is on disk, in both languages).

The videos are silent with burned-in captions, 1280×720, 1–2 minutes, free tools only; Portuguese is pt-PT.
