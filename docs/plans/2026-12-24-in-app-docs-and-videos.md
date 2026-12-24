# In-app docs ("Docs") with videos

**Request.** A documentation section in the console that explains how Cubo works, with short videos, built the way
NexusVet's `/docs` is (`nexusvet/docs/features/docs-guide.md` and its `tutorial-video` skill).

**What we take from NexusVet:** one page at `/docs`, a typed catalogue (sections → questions as accordion items with
short numbered steps and "Good to know" tips), buttons named through the screen's own i18n keys (chips), a search over
the questions, deep links (`/docs#<section>-<topic>`), a Videos card with an overview plus one practical walkthrough per
area (poster until chosen, then one native `<video>` at a time), one recording per console language with fallback, a
catalogue test that keeps copy, keys and video files in step, and a repeatable recipe for the videos kept in the repo.

**What differs, and why:**

| NexusVet | Cubo | Why |
| --- | --- | --- |
| Videos in a GCS bucket behind the CDN | MP4 + JPG poster in `packages/console/public/videos/`, served by core-api from the console build | Cubo runs on the user's machine, offline, with no paid hosting ([distribution must be free]); `ConsoleController` already `sendFile`s any file of the build (Range requests included) |
| Narrated with Cloud Text-to-Speech | No voice-over: captions burned into the picture, in the recording's language | Free and offline; matches Cubo's existing video style (`docs/marketing/videos/README.md`); no paid TTS account |
| pt-PT primary, `en` fallback | `en` primary, `pt` mirrors it; fallback `en` | Cubo's `fallbackLng` is `en` |
| Recorded on production with a test pet and blurs | Recorded on a throwaway office (`CUBO_HOME` in a temp folder, fake ACP agent, sample repo) | Nothing private on screen, nothing to blur |

Decisions taken with defaults (the user asked not to be asked; revisit on review): **no voice-over**, **videos bundled**
(cost: ~20–30 MB more in the repo and in each desktop installer for 6 videos × 2 languages at 1280×720, CRF ~30). If the
user wants narration later, macOS `say` is the free option; if size becomes a problem, videos can move to GitHub Release
assets loaded over the network.

## The page

- **Route** `/docs` in `ui/app/AppRoutes.tsx`, inside `AppShell`. Page `ui/pages/docs/DocsPage.tsx`.
- **Menu**: a *Docs* entry (`nav.docs`, icon `CircleHelp`) in the More dropdown (`SETUP` in `ui/app/shell/MainNav.tsx`)
  and in the narrow-screen `MenuSheet`. No other page links in (as NexusVet).
- **Layout** (one column, `PageHeader`): title and subtitle → *First steps* (numbered: install / start, add a harness,
  make a floor on a project folder, hire people, give a task, review and merge) → search (*What do you need to do?*,
  accent- and case-insensitive, every word must match; empty state with *Show all sections*; while searching, first
  steps, section links and videos hide) → section links (Videos first) → **Videos** card → sections as accordions.
- **Sections** (ids), following `docs/USING-THE-OFFICE.md` and `docs/FEATURES.md`, describing only what exists:
  `basics` (what Cubo is: floors, people, agent types, harnesses, tasks), `floor` (office/board views, the wall, person
  drawer, dock, visitors), `work` (new task, attachments, interrupt and steer, needs your reply, palette, repeating
  tasks, automations, playbooks), `team` (agent types, skills, delegation, floor lead, notebook, staffing, models),
  `review` (attention center, review desk, task room, worktrees, merge / PR / keep / drop, rewind and race),
  `library` (playbooks, connections, apps, rules and guard rails), `setup` (harnesses, usage, office hours, themes and
  language, desktop tray app), `problems` (common problems).
- **Deep links**: every section `id="<section>"`, every question `id="<section>-<topic>"`, every video
  `id="videos-<video>"`; the hash opens and scrolls (keyed on the location key); a *Copy link* button on each.

## Videos

Six practical walkthroughs, one task each, 1–2 minutes (overview ≤ 3), recorded from the real console in each language:

| id | Group | Shows |
| --- | --- | --- |
| `overview` | — | A floor, a task given, people splitting it, the attention center, review and merge |
| `giveTask` | `work` | New task → choose person/type/anyone → attachments → watch it in the task room |
| `team` | `team` | Hire a person of an agent type, see a delegation on the wall, the person drawer |
| `review` | `review` | Attention center approval → review desk → diff → merge / pull request |
| `library` | `library` | A playbook and a rule; apps on the wall |
| `harnesses` | `setup` | Add a harness, pick a model, check usage |

- **Files**: `packages/console/public/videos/cubo-<id>-<lang>.mp4` and `.jpg` (H.264 yuv420p `+faststart`, no audio
  track, 1280×720, poster a real frame at the same size).
- **Catalogue**: `DOCS_OVERVIEW_VIDEO`, `DOCS_VIDEO_GROUPS` (one per section that has videos, in section order),
  `DOCS_VIDEOS` (flat). A video is `{ id, versions: { en, pt } }`, each `{ src, poster, minutes }`; copy under
  `docs.videos.items.<id>.{title,description}`.
- **Player**: poster is a button (*Watch: …*, `loading="lazy"`); choosing it puts `<video controls preload="none"
  autoPlay playsInline>` in its place with *Open video*, *Copy link*, *Close*. One open at a time. A
  `/docs#videos-<id>` link opens the player without autoplay. The version follows `i18n.language` (base code), else `en`;
  switching language swaps it live.
- **Recipe kept in the repo**: `docs/videos/` (README with the rules above + scripts), reusing
  `docs/marketing/videos/recording/` (`prep.mjs`, `rec.mjs`, `make-agent.mjs`, `reset.sh`): one plan JSON per video
  and language (scenes: script + caption text), a Playwright scene script per video run in both languages, and an
  `ffmpeg` build step that burns captions and writes the MP4 and poster. A project skill `.claude/skills/docs-videos/`
  points at it (like NexusVet's `tutorial-video`) so the next run re-records after a UI change. Always
  `CUBO_HOME=$(mktemp -d)` and the fake ACP agent; never the user's `~/.cubo` or real credentials.

## Code layout

| File | What |
| --- | --- |
| `packages/console/src/ui/pages/docs/DocsCatalogue.ts` | Typed `const` data: `DOCS_SECTIONS` (id, icon, topics `{ id, steps, tips, chips, labels }`), `FIRST_STEPS`, video constants |
| `packages/console/src/domain/services/docs-service/DocsService.ts` | Class: `findTopics(query, texts)` (normalise accents/case, every word) and `pickVersion(video, language)`; bound in `AppBindings` |
| `packages/console/src/ui/pages/docs/DocsCopy.ts` | Turns catalogue entries into i18n keys, interpolation values and searchable text (hook/function, UI layer) |
| `packages/console/src/ui/pages/docs/DocsPage.tsx`, `DocsSection.tsx`, `DocsTopic.tsx`, `DocsText.tsx` (`Trans` with `<chip>` tags), `DocsChip.tsx`, `DocsVideos.tsx`, `DocsVideoTile.tsx`, `useDocsHash.ts` | The page |
| `packages/console/src/ui/components/primitives/accordion.tsx` | shadcn-style accordion on `radix-ui` (already a dependency; no new package) |
| `packages/console/src/ui/i18n/en.ts`, `pt.ts` | `nav.docs`, `docs.*` (pt-PT written natively) |
| `packages/console/src/ui/app/AppRoutes.tsx`, `shell/MainNav.tsx`, `shell/MenuSheet.tsx` | Route and menu entry |
| `packages/console/public/videos/*` | The recordings |
| `docs/IN-APP-DOCS.md` | The feature doc (NexusVet's `docs-guide.md` equivalent: page, writing rules, adding a question, adding a video) |
| `docs/videos/` + `.claude/skills/docs-videos/SKILL.md` | The recording recipe |
| `CLAUDE.md` (root) | One line: a user-facing change updates its question in `/docs` in the same change (see `docs/IN-APP-DOCS.md`) |

**Writing rules** (in `docs/IN-APP-DOCS.md`): one question per topic, phrased as the user asks it; ≤ 7 short steps,
≤ 3 tips; buttons named only through the screen's own key as a chip; plain words; no other product named (harnesses are
"your agent harness"); describe only what exists — read the component and its locale string before writing a step.

## Steps for the engineer

1. Accordion primitive + test.
2. `DocsService` (search and version picking) test-first; bind in `AppBindings`.
3. `DocsCatalogue` + `DocsCopy` + copy in `en.ts`/`pt.ts`, section by section, with `DocsCatalogue.test.ts` (below)
   driving it.
4. Page components, route, menu entries, tests.
5. Record the six videos × two languages with the `docs/videos/` recipe; put them in `public/videos/`; fill `minutes`.
6. `docs/IN-APP-DOCS.md`, `docs/videos/README.md`, the skill, the CLAUDE.md line; link `/docs` from
   `docs/USING-THE-OFFICE.md`.
7. Gate from the root: `npm run lint`, `npm run typecheck`, `npm run test:coverage` (100%, clean output with
   `env -u AI_AGENT -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT`), `npm run build`. Note the installer size before/after.

## Tests that show it works

- `DocsCatalogue.test.ts`: in both locales every counted step/tip exists and none past the count; every chip/label key
  exists; each topic's copy uses exactly the chips/labels it declares; every video has both versions, each `src` and
  `poster` exists under `public/videos/`, ends in its language and shares its name; every video has title/description in
  both locales and no orphan `docs.videos.items.*` key. `Keys.test.ts` keeps en/pt parity.
- `DocsService.test.ts`: accents and case ignored; all words required; no match → empty; `en-GB` → `en`; missing
  language → `en`.
- `DocsPage.test.tsx` (and per-component tests): renders sections and first steps; typing filters and opens matches;
  empty state and *Show all sections*; `#work-newTask` opens and scrolls to that question; `#videos-review` opens that
  player with no autoplay; poster click opens the player and closes any other; *Close*; *Copy link* writes the address;
  language switch swaps the video source.
- `MainNav`/`MenuSheet` tests: the *Docs* entry navigates to `/docs`; `AppRoutes.test.tsx`: `/docs` renders the page.
- Smoke (functional QA, per floor rule): build, start the office with `CUBO_HOME` in a temp folder, open the console,
  floors show, *More → Docs* opens and one video plays.

## Delivery

The user asked for a direct push to main; the floor's rules override that: the work goes through this task's branch and
a PR, merged with `gh pr merge <n> --merge --admin --match-head-commit <sha>` once CI is green, then the pipelines on
main are watched to green and local `main` is checked against `origin/main`.

[distribution must be free]: the user's standing decision: no paid signing or services for Cubo's packages.
