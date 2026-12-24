# Docs videos

The six walkthroughs on the console's **Docs** page (`/docs`), each recorded in English and in Portuguese (pt-PT):
`overview`, `giveTask`, `team`, `review`, `library` and `harnesses`. They are silent, with captions burned into the picture
(no voice-over: a narrator needs a paid text-to-speech service, and Cubo's packages stay free), 1280×720, 1–2 minutes
(the overview up to 3). They ship inside the app, in [`packages/console/public/videos/`](../../packages/console/public/videos/),
so they play offline; the catalogue that lists them is `packages/console/src/ui/pages/docs/DocsCatalogue.ts`
(see [IN-APP-DOCS.md](../IN-APP-DOCS.md)).

| File | What it is |
| --- | --- |
| `cubo-<video>-<en\|pt>.mp4` | H.264 yuv420p, `+faststart`, no audio track, CRF 30 |
| `cubo-<video>-<en\|pt>.jpg` | The still image shown until the video is chosen: a real frame of it, 1280×720 |
| `durations.json` | The length of each file in minutes, written by `build.mjs`; copy it into the catalogue's `minutes` |

## What is recorded, honestly

The real console, on a **throwaway office**: a new `CUBO_HOME` in a temporary folder, port 4617, the Harbor Shop sample
repository and the repository's fake ACP agent with the scripted layer of
[`docs/marketing/videos/recording/`](../marketing/videos/recording/) as every harness. The people on screen are that demo agent,
not a model. Never your own `~/.cubo`, never real credentials, nothing private on screen. In the Portuguese recordings the
console is in Portuguese and the demo agent's words are translated (`lib/translate-script.mjs`).

## Record them again (after a UI change)

Needs Node 26 (`nvm use`), `ffmpeg`, and the repository built (`npm run setup && npm run build`: the office serves the built
console). From the repository root:

```bash
zsh docs/videos/make.sh all both      # every video, both languages (about 40 minutes)
zsh docs/videos/make.sh review pt     # one video, one language
```

For each video, `make.sh` starts a fresh office (`start-office.sh <language> [empty|review|attention]`, which keeps its private
`DEMO_DIR` in `$TMPDIR/cubo-docs-videos.dir`), films it (`record.mjs <video> <language>`) and builds the MP4, the still image
and `durations.json` (`build.mjs <video> <language>`). Then:

1. Copy the lengths from `durations.json` into `DOCS_OVERVIEW_VIDEO` and `DOCS_VIDEO_GROUPS` in `DocsCatalogue.ts`.
2. Watch the videos (or a contact sheet: `ffmpeg -i <file>.mp4 -vf "fps=1/6,scale=426:-1,tile=3x4" -frames:v 1 sheet.png`).
3. `npm run test:coverage` in `packages/console`: `DocsCatalogue.test.ts` checks that every file is on disk.

A scene that fails leaves `fail.png` in `DEMO_DIR` (a screenshot of where it stopped); the usual cause is a button renamed.

## How a video is made

| Piece | What it does |
| --- | --- |
| `plans/<video>.<language>.json` | The plan: `scenes` (the captions, in order), `poster` (the second of the still image) and the texts the scene types or looks for (`task`, `title`, `hireType`, `engineer`, `file`, `rule`, `harnessName`, `harnessCommand`) |
| `record.mjs` | One scene script per video (Playwright, through the marketing recorder). It names every button with `t.label('<dictionary key>')`, the console's own text in that language, so a renamed button needs no edit here |
| `lib/DocsTake.mjs`, `lib/labels.mjs` | The recorder with the console set to the language, `say(n)` for caption *n* and `read()` for time to read it |
| `build.mjs` | `ffmpeg`: the take's waits play faster, 1280×720, CRF 30, no audio; writes the still image and the length |
| `start-office.sh`, `lib/translate-script.mjs`, `lib/prep-library.mjs` | The throwaway office, the Portuguese demo script, and the app on the wall for the library video |

## Rules for a video

- One task per video; each caption is one short sentence naming what to do, in the words of the screen. Captions at the top
  when the bottom of the screen matters.
- Real screens only: nothing mocked up. A video shows only what exists.
- Silent, no music, free tools only (Playwright, `ffmpeg`). Keep each file under about 3 MB.
- English and Portuguese cover the same steps; the Portuguese is written natively, not machine-translated.

## Add a video

1. Write `plans/<id>.en.json` and `plans/<id>.pt.json`.
2. Add a scene `async <id>(t)` to `record.mjs` and, when it needs a state, a mode to `start-office.sh` / `make.sh`.
3. `zsh docs/videos/make.sh <id> both`.
4. Add it to the catalogue (`DOCS_VIDEO_GROUPS`) and its title and description under `docs.videos.items.<id>` in `DocsEn.ts` and
   `DocsPt.ts`.
