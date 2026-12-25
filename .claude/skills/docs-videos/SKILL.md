---
name: docs-videos
description: Re-record the in-app docs videos (the Docs page's walkthroughs, English and Portuguese) after a change to the console's screens, or add one. Use when a UI change makes a docs video out of date or when a new docs video is asked for.
---

The recipe is kept in [`docs/videos/README.md`](../../../docs/videos/README.md); the page and its catalogue are described in
[`docs/IN-APP-DOCS.md`](../../../docs/IN-APP-DOCS.md). Read both first.

1. `nvm use`, `npm run build` from the root (the office serves the built console). Piper and
   its two voices must be installed (README, *Voice-over*: `CUBO_PIPER` names `piper`; `lib/get-voices.sh` fetches the voices). Piper's Python add-ons are pinned in
   `docs/videos/piper-requirements.txt` and installed with `pip install --only-binary=:all: -r` that file; to bump a pin, follow
   README, *Voice-over* (new venv, `pip freeze`, check each package on PyPI, narrate a line with both voices).
2. Re-record what changed: `zsh docs/videos/make.sh <overview|giveTask|team|review|library|harnesses|all> [en|pt|both]`. It
   starts a throwaway office on port 4617 with `CUBO_HOME` in a temporary folder and the fake ACP agent, films the real
   console and writes `docs/videos/media/cubo-<video>-<lang>.mp4` and `.jpg` and `durations.json`.
   **Never** point it at `~/.cubo` or use real credentials.
3. A scene that fails left `fail.png` in the folder `make.sh` printed (`DEMO_DIR`): fix the scene in `docs/videos/record.mjs` or
   the caption plan in `docs/videos/plans/`. Buttons are named by the console's own dictionary keys (`t.label('floor.newTask')`).
4. Look at the result (a contact sheet is in the README). Copy the new lengths from `durations.json` into
   `DocsCatalogue.ts` (`minutes`).
5. `npm run test:coverage` in `packages/console` (the catalogue test checks every file is on disk, in both languages).

The videos have burned-in captions, a Piper voice-over (English `en_GB-cori-high`, public domain; pt-PT `pt_PT-tugão-medium`,
CC0 dataset) and quiet CC0 music (`docs/videos/music/`, made by `lib/make-music.mjs`), 1280×720, each under 1.5 minutes, free tools only;
Portuguese is pt-PT. Piper is a recording-time tool: never a dependency, never in the installer. When you change a caption,
change its `voice` line in the plan with it (same words, a slightly longer natural sentence, pt-PT written natively, never
another product's name).
