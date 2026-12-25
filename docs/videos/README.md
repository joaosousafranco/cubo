# Docs videos

The six walkthroughs on the console's **Docs** page (`/docs`), each recorded in English and in Portuguese (pt-PT):
`overview`, `giveTask`, `team`, `review`, `library` and `harnesses`. They have a voice-over (spoken locally with Piper, free) over
quiet music, and captions burned into the picture, 1280×720, each under 1.5 minutes, except the `overview` (under 2 minutes: it plays a real wait faster). They are stored in
[`docs/videos/media/`](media/) and the app loads them from GitHub (`main`), not from the installer; the catalogue that lists
them is `packages/console/src/ui/pages/docs/DocsCatalogue.ts` (see [IN-APP-DOCS.md](../IN-APP-DOCS.md)).

| File | What it is |
| --- | --- |
| `cubo-<video>-<en\|pt>.mp4` | H.264 yuv420p, `+faststart`, CRF 30, one AAC mono audio track at 48 kbps (voice and music) |
| `cubo-<video>-<en\|pt>.jpg` | The still image shown until the video is chosen: a real frame of it, 1280×720 |
| `durations.json` | The length of each file in minutes, written by `build.mjs`; copy it into the catalogue's `minutes` |
| `music/cubo-docs-music.m4a` | The background track (see *Music*) |

## What is recorded, honestly

The real console, on a **throwaway office**: a new `CUBO_HOME` in a temporary folder, port 4617, the Harbor Shop sample
repository and the repository's fake ACP agent with the scripted layer of
[`docs/marketing/videos/recording/`](../marketing/videos/recording/) as every harness. The people on screen are that demo agent,
not a model. Never your own `~/.cubo`, never real credentials, nothing private on screen. In the Portuguese recordings the
console is in Portuguese and the demo agent's words are translated (`lib/translate-script.mjs`).

## Voice-over: Piper and the voices

The narration is spoken by [Piper](https://github.com/OHF-voice/piper1-gpl) (PyPI `piper-tts`, by the Open Home Foundation and
the Home Assistant authors, GPL-3.0-or-later), a neural text-to-speech that runs on the machine: free, no account, nothing is sent
anywhere. It is a tool for recording only: it is **not** a dependency of any package and not in the installer.

| Language | Voice | Source and licence of the voice |
| --- | --- | --- |
| English (Great Britain) | `en_GB-cori-high` | Model by Bryce Beattie, from [rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices) (MIT); trained on LibriVox public-domain recordings read by Cori Samuel ([model card](https://huggingface.co/rhasspy/piper-voices/blob/6f75de497640247e030d7607ac2a5fe335b6f8e9/en/en_GB/cori/high/MODEL_CARD)) |
| Portuguese (Portugal, pt-PT) | `pt_PT-tugão-medium` | From [rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices) (MIT); fine-tuned on a CC0 dataset ([OHF-Voice/voice-datasets](https://github.com/OHF-Voice/voice-datasets)) from the `en_US-hifi_tts_92` base model ([model card](https://huggingface.co/rhasspy/piper-voices/blob/6f75de497640247e030d7607ac2a5fe335b6f8e9/pt/pt_PT/tug%C3%A3o/medium/MODEL_CARD)) |

**Required attribution:** trained on the Hi-Fi Multi-Speaker English TTS Dataset © NVIDIA Corporation (Bakhturina et al.,
Interspeech 2021, <https://www.openslr.org/109/>), licensed under CC BY 4.0 (<https://creativecommons.org/licenses/by/4.0/>);
model adapted by fine-tuning.

Check the model card again if you swap a voice: some Piper voices are non-commercial or need attribution.

Get them once:

```bash
# macOS (tested) and Linux
python3 -m venv ~/.cache/cubo-docs-voices/venv
~/.cache/cubo-docs-voices/venv/bin/pip install --only-binary=:all: -r docs/videos/piper-requirements.txt   # wheels only: no install script runs
export CUBO_PIPER=~/.cache/cubo-docs-voices/venv/bin/piper                            # or have piper on PATH
zsh docs/videos/lib/get-voices.sh                                                      # the two voices, about 180 MB
```

**The pins.** [`piper-requirements.txt`](piper-requirements.txt) holds `piper-tts` and every package it pulls in, each at an
exact version (`==`), so the same wheels install on every machine until someone changes the file. There are no hashes: the
versions are fixed, the wheels are not. `make.sh` and `get-voices.sh` do not install Piper; this command is the only install
step. To bump (a new Piper, or a security fix in one of its add-ons): in a **new** venv run
`pip install --only-binary=:all: piper-tts==<new>`, then `pip freeze` and copy the result into the file (keep the header
comment). Check each new or changed name is the real PyPI project (name, publisher, repository), then prove it: from a fresh venv
built with the command above, speak one line with each voice, for example
`echo 'Olá' | "$CUBO_PIPER" -m ~/.cache/cubo-docs-voices/voices/pt_PT-tugão-medium.onnx -f /tmp/test.wav`. The wheels
are per platform and Python version: if a pin has no wheel for yours, bump on that platform and commit the result.

`get-voices.sh` also runs from `make.sh`. It downloads from the commit `6f75de497640247e030d7607ac2a5fe335b6f8e9` of the voices
repository (never `main`), over HTTPS only (redirects included), to a temporary file, and checks the **SHA-256 of every file on
every run**, files already there included: a file that does not match is not installed (a bad existing one is downloaded again)
and the script fails. `CUBO_VOICES` moves the voices folder (default `~/.cache/cubo-docs-voices/voices`). Piper's own
`download_voices` fails on the accent in `tugão`, which is why the script uses `curl`. To move to another commit or voice, change
`REVISION` and the hashes in the script together, after reading the new model card.

**Windows:** `make.sh` is a zsh script, so run everything in WSL (the Linux commands above). To fetch the voices by hand instead
(a machine that cannot run the script), download the four files from
`https://huggingface.co/rhasspy/piper-voices/resolve/6f75de497640247e030d7607ac2a5fe335b6f8e9/<folder>/<file>` (folders
`en/en_GB/cori/high` and `pt/pt_PT/tug%C3%A3o/medium`), put them in `CUBO_VOICES`, and check each one with
`certutil -hashfile <file> SHA256` (on macOS and Linux: `shasum -a 256 <file>`) against:

| File | SHA-256 |
| --- | --- |
| `en_GB-cori-high.onnx` | `470b4dd634c98f8a4850d7626ffc3dfc90774628eeef6605a6dd8f88f30a5903` |
| `en_GB-cori-high.onnx.json` | `9e7fb5b5671612c22f3c81cbe46c1ae87b031a4632bcb509e499dad6f1e2adec` |
| `pt_PT-tugão-medium.onnx` | `f90d87efaa88ba0d24018f7e74a0ea3feeddeb407bf46332322a3824e9451219` |
| `pt_PT-tugão-medium.onnx.json` | `511b014b3baeeb7dabc0c96b35ebdc1a039e9436f6912ec94cd85e6a7a6a533e` |

## Music

`music/cubo-docs-music.m4a` is an original instrumental (slow pads and a few sparse bells), **made by
[`lib/make-music.mjs`](lib/make-music.mjs)** from plain sine waves: no recording or sample from anyone else. It is dedicated to
the public domain under **CC0 1.0** (<https://creativecommons.org/publicdomain/zero/1.0/>); `node docs/videos/lib/make-music.mjs`
writes the same notes again (the bytes of the `.m4a` depend on the AAC encoder of the ffmpeg used). In a video it plays very quietly, is pushed down further (`sidechaincompress`) while the voice
speaks, and fades in and out over 2.5 s.

## Record them again (after a UI change)

Needs Node 26 (run `nvm use` first: `make.sh` does not switch Node itself), `ffmpeg`, Piper with the two voices (above), and the repository built
(`npm run setup && npm run build`: the office serves the built console). From the repository root:

```bash
zsh docs/videos/make.sh all both      # every video, both languages (about 60 minutes)
zsh docs/videos/make.sh review pt     # one video, one language
```

For each video, `make.sh` first speaks the plan's `voice` lines (`narrate.mjs`), then starts a fresh office
(`start-office.sh <language> [empty|review|attention]`, which uses the private `DEMO_DIR` that `make.sh` made with `mktemp -d`),
films it (`record.mjs <video> <language>`) and builds the MP4, the still image and `durations.json`
(`build.mjs <video> <language>`). Then:

1. Copy the lengths from `durations.json` into `DOCS_OVERVIEW_VIDEO` and `DOCS_VIDEO_GROUPS` in `DocsCatalogue.ts`.
2. Watch the videos, and listen to them (or a contact sheet:
   `ffmpeg -i <file>.mp4 -vf "fps=1/6,scale=426:-1,tile=3x4" -frames:v 1 sheet.png`).
3. `npm run test:coverage` in `packages/console`: `DocsCatalogue.test.ts` checks that every file is on disk.

A scene that fails leaves `fail.png` in `DEMO_DIR` (a screenshot of where it stopped); the usual cause is a button renamed.

## How a video is made

| Piece | What it does |
| --- | --- |
| `plans/<video>.<language>.json` | The plan: `scenes` (the captions, in order), `voice` (what the narrator says for each caption: the same words in a slightly longer natural sentence, one line per scene, never another product's name), `poster` (the second of the still image) and the texts the scene types or looks for (`task`, `title`, `hireType`, `engineer`, `file`, `rule`, `harnessName`, `harnessCommand`) |
| `record.mjs` | One scene script per video (Playwright, through the marketing recorder). It names every button with `t.label('<dictionary key>')`, the console's own text in that language, so a renamed button needs no edit here |
| `lib/DocsTake.mjs`, `lib/labels.mjs` | The recorder with the console set to the language. `say(n)` shows caption *n* and starts its narration (first waiting for the line before to end), `read()` waits for the narration to end, and the take notes when each line started |
| `lib/narrate.mjs`, `lib/get-voices.sh`, `lib/make-music.mjs` | Piper speaks the `voice` lines; the voices' download; the music |
| `build.mjs` | `ffmpeg`: the take's waits play faster, 1280×720, CRF 30; each voice line is placed where its caption appeared, the music is mixed under it; it fails if two lines overlap, if a line of the plan was not started by the take or has no length, or if the narration would be cut; the sound ends with the picture; writes the still image and the length |
| `start-office.sh`, `lib/translate-script.mjs`, `lib/prep-library.mjs` | The throwaway office, the Portuguese demo script, and the app on the wall for the library video |

## Rules for a video

- One task per video; each caption is one short sentence naming what to do, in the words of the screen. Captions at the top
  when the bottom of the screen matters.
- The narration says what the caption says (or a slightly longer natural sentence about the same step), in the same words as
  the screen, and the take waits for it: a step never starts while the line before is still being spoken.
- Real screens only: nothing mocked up. A video shows only what exists.
- Voice-over and quiet music, free tools only (Playwright, `ffmpeg`, Piper). Keep each file under about 3 MB and each video under 1.5 minutes (the overview under 2, because it shows nine steps and a real wait, played faster under a caption that says so).
- English and Portuguese cover the same steps; the Portuguese is written natively (formal pt-PT), not machine-translated.

## Add a video

1. Write `plans/<id>.en.json` and `plans/<id>.pt.json`, each with its `voice` lines.
2. Add a scene `async <id>(t)` to `record.mjs` and, when it needs a state, a mode to `start-office.sh` / `make.sh`.
3. `zsh docs/videos/make.sh <id> both`.
4. Add it to the catalogue (`DOCS_VIDEO_GROUPS`) and its title and description under `docs.videos.items.<id>` in `DocsEn.ts` and
   `DocsPt.ts`.
