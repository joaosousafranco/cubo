# In-app docs (the Docs page)

The console has a **Docs** page at `/docs`, opened from *Docs* at the foot of the floors sidebar (and from the same place in the menu on narrow screens; with no floors yet, from *More ▸ Docs* in the bar). It
explains how Cubo works, in English and Portuguese (pt-PT), with short videos.

## What the page has

- **First steps**: six numbered steps, from install to the first merge.
- **A search** that ignores accents and capitals; every word must match. While searching, the first steps, the section links and
  the videos hide, and the first match opens. An empty result offers *Show all sections*.
- **Section links**, **Videos**, then **nine sections** of questions that open one at a time: `basics`, `useCases`, `floor`, `work`, `team`,
  `review`, `library`, `setup`, `problems`. A question has a short answer, numbered steps and *Good to know* tips.
- **Links that can be shared**: `/docs#<section>-<topic>` opens and scrolls to a question, `/docs#videos-<video>` opens a video's
  player (without playing it). Each question and open video has a *Copy link* button.
- **Videos** ([how they are recorded](videos/README.md)): a still image until chosen, then one player at a time (a native
  `<video>` with controls). The recording follows the console's language (English when a version is missing).

## Where things are

| What | Where |
| --- | --- |
| The structure: sections, questions (with how many steps and tips each has), videos | `packages/console/src/ui/pages/docs/DocsCatalogue.ts` |
| The words | `packages/console/src/ui/i18n/docs/DocsEn.ts` and `DocsPt.ts` (under `docs.*` in the dictionaries) |
| The page | `DocsPage.tsx`, `DocsSection.tsx`, `DocsTopic.tsx`, `DocsVideos.tsx`, `DocsVideoTile.tsx` in the same folder |
| Search and the choice of a video's language | `DocsService` (`domain/services/docs-service`) |
| The videos | `docs/videos/media/`, recorded with [`docs/videos/`](videos/README.md) |

## Writing a question

- **One question per topic**, phrased as the user asks it ("How do I give a task?"), not as the feature is named.
- **At most seven short steps and three tips.** A step is one action. Steps are for what to do; put the why in the answer or a tip.
- **Name buttons and headings with `{dictionary.key}`**, the key of the text the screen shows (`{floor.newTask}`,
  `{review.merge}`). The page shows it as a chip with the screen's own words in the user's language, so the docs follow any
  renaming. Never type a button's name out. Any other text in braces is read as a key.
- Plain words; no jargon the screen does not use. Harnesses are "agent harnesses"; do not name other products.
- **Describe only what exists.** Read the component and its locale string before writing a step, and run it.
- English first, then Portuguese written natively (formal, pt-PT), with the same number of steps and tips.

## Add or change a question

1. Add the copy under `docs.sections.<section>.topics.<topic>` in `DocsEn.ts` and `DocsPt.ts`: `q` (the question), `a` (the
   answer), `s1…` (steps), `t1…` (tips).
2. Add or update `{ id, steps, tips }` for it in `DOCS_SECTIONS` in `DocsCatalogue.ts`.
   A question about rules written as sentences takes `sentenceRules: true`: the page and its search leave it out while
   the office does not check them (`snapshot.sentenceRules`).
3. `DocsCatalogue.test.ts` fails until both languages have every step and tip the catalogue counts, none more, and every `{key}` names
   a real text.

**A change users can see updates its question in the same change** (a renamed button needs nothing, a moved or new feature
needs a step or a question), and a UI change that makes a video wrong means re-recording it ([`docs/videos`](videos/README.md);
the `docs-videos` skill).

## Add a video

See [Add a video](videos/README.md#add-a-video): the plans and the scene, then the catalogue entry and the title and
description under `docs.videos.items.<id>`.

## Choices worth knowing

- Voice-over and music: a narrator says what each burned-in caption says (Piper, a free local text-to-speech used only when
  recording, never in a package or the installer: English `en_GB-cori-high` is a model by Bryce Beattie trained on LibriVox public-domain recordings, pt-PT
  `pt_PT-tugão-medium` is fine-tuned on a CC0 dataset from the `en_US-hifi_tts_92` base model, both from rhasspy/piper-voices (MIT);
  the Hi-Fi TTS dataset behind it needs the attribution given in the README) over a quiet CC0 instrumental made by `docs/videos/lib/make-music.mjs`. Licences and setup:
  [videos/README.md](videos/README.md).
- Videos are not in the installer: they live in the repository (`docs/videos/media/`, about 16 MB) and the page loads them from
  `raw.githubusercontent.com` on `main` (`DOCS_MEDIA_URL`). So they need a network, and a new or re-recorded video shows in the app
  only once it is merged to `main`.
