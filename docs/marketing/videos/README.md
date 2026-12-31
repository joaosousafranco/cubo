# Cubo marketing videos

Two kinds of video live here, with short on-screen headlines and no voice-over. The launch videos have a music track; the screen recordings are silent:

1. **Launch videos** (motion graphics, 1080p) lead every launch post: real UI cut out as floating cards on a dark stage. See [Launch videos](#launch-videos-motion-graphics).
2. **Screen recordings** (1280×720, light theme), recorded from the real app: nothing on screen is mocked up. See below.

## Launch videos (motion graphics)

| File | Format | Length | Size | For |
| --- | --- | --- | --- | --- |
| [`launch-30s.mp4`](launch-30s.mp4) · poster [`launch-30s-poster.png`](launch-30s-poster.png) | 16:9, 1920×1080, 30 fps | 30 s | 11.2 MB | The lead of the LinkedIn post, the r/ClaudeAI post and the README. |
| [`launch-reel.mp4`](launch-reel.mp4) · poster [`launch-reel-poster.png`](launch-reel-poster.png) | 9:16, 1080×1920, 30 fps | 19.3 s | 8.3 MB | The Instagram Reel (and any vertical placement). Same story, headline on top, cards below. |

H.264, yuv420p, `+faststart`, AAC 192 kbps stereo audio (the [music](#music)). The silent masters (`launch-30s-silent.mp4`, `launch-reel-silent.mp4`, same video stream byte for byte) are rebuilt by `motion/render.mjs` and not committed. The posters are real frames from the videos (the review beat).

**Style.** A dark stage in the brand ink (`#161A2B`) with an indigo glow, a floor line and a soft reflection. Real UI
element screenshots (taken at 2×) float as cards with rounded corners, a light glass edge and a soft shadow, in slow 3D tilt
and parallax; they slide in, stack and come to the front. A big headline on the left (on top in the reel) with one accent
word in `#A5A6FF`, changing about every 5 s. It ends on the Hub mark (from `docs/brand/cubo-icon.svg`) and the drawn wordmark
(`docs/brand/cubo-wordmark.svg`, recoloured `#F6F7FB`) with the one-liner and the call to action. "Cubo" is never set in a font.
A small footer says what is on screen: *Real UI · demo agents on a sample project*.

**Storyboard** (design time of the 30 s cut; the reel plays the same beats compressed, 19.3 s)

| Beat | Time | Headline | Cards | Claim |
| --- | --- | --- | --- | --- |
| 1 | 0.5–5 s | Give a **team a task.** | New task dialog | Give a task to a person, a type, or let the office choose. |
| 2 | 5.5–10 s | They split **the work.** | The isometric floor with the agents' bubbles; the wall listing who handed what to whom | A product owner hands the build and the review to colleagues. |
| 3 | 10.5–15 s | Only what needs you **reaches you.** | Attention center, the approval card (a ring pulses on **Allow**) | Approvals and questions in one place. |
| 4 | 15.5–20 s | Review, **then merge.** | Review packet (summary, the floor's check, changes); the diff with the merge / pull request / keep / drop choices (a ring pulses on **Merge into main**) | Summary, checks and the diff, then merge, pull request or keep the branch. |
| 5 | 20.5–25 s | Any ACP **harness.** | Claude Code, Gemini CLI, Codex, OpenCode, Goose | Mixed on one floor, or your own. |
| End | 25.5–30 s | Logo card | Hub mark, wordmark | *An office for your coding agents.* · Open source · free · on your machine · `github.com/joaosousafranco/cubo` |

Other products are named only on the harness cards, as the README does. The agents behind the cards are the demo ACP agent
described below, not a model.

### Music

| | |
| --- | --- |
| Track | **Beauty Flow** (synths, bass and percussion, 108 BPM, no vocals), 7:13 |
| Artist | Kevin MacLeod ([incompetech.com](https://incompetech.com)) |
| Track page | <https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1900008> (ISRC USUAN1900008) |
| Download | <https://incompetech.com/music/royalty-free/mp3-royaltyfree/Beauty%20Flow.mp3> |
| Licence | Creative Commons Attribution 4.0 (CC BY 4.0): <https://creativecommons.org/licenses/by/4.0/>; Incompetech's licence page: <https://incompetech.com/music/royalty-free/licenses/> and FAQ: <https://incompetech.com/music/royalty-free/faq.html> |

CC BY 4.0 allows commercial and social-media use and redistribution inside a video, **as long as the credit is given where
someone who wants to know where the music came from can find it** (not hidden). Paste this credit, as is, in the description of
every post or page that uses one of these videos (all six carry the music since 2026-12-23) (LinkedIn, Reddit, Instagram caption, the README or release page):

```
Beauty Flow by Kevin MacLeod (incompetech.com)
Licensed under Creative Commons: By Attribution 4.0
https://creativecommons.org/licenses/by/4.0/
```

Instagram and LinkedIn have no description field for a credit on the video itself: put the three lines at the end of the
caption (or the first comment). Nothing is added to the picture. The music was changed (cut, faded, loudness-normalised); the
credit above is all the licence asks. A track that needs no credit (for example one under the Pixabay Content License) would have to be downloaded by hand: it was not tried here, because Incompetech publishes its catalogue and files for automated use.

**Mix.** The 30 s cut starts at 0:08.889 of the track (16 beats in), the reel's 19.3 s at 1:40. Loudness normalised to
-16 LUFS (ffmpeg `loudnorm`, measured -16.0 and -16.2), 0.5 s fade in, 1.5 s fade out that ends with the logo card, AAC 192 kbps.
The video stream is copied untouched (`-c:v copy`).

**Files.** [`motion/assets/audio/beauty-flow-excerpt.mp3`](motion/assets/audio/beauty-flow-excerpt.mp3) is the first 2:10 of the
track, cut without re-encoding (5.2 MB), enough for both starts. CC BY allows redistributing it with the credit above. The
whole track is at the download link.

To add the music to a silent video (the stand-alone step, no re-render):

```bash
bash motion/add-music.sh launch-30s-silent.mp4   launch-30s.mp4   8.889
bash motion/add-music.sh launch-reel-silent.mp4  launch-reel.mp4   100
```

### Re-render (when the UI or the words change)

Needs Node 26 (`nvm use`), `ffmpeg` and the repository's `node_modules` (Playwright). It adds no dependency.

```bash
cd docs/marketing/videos
node motion/render.mjs wide launch-30s.mp4 --music 8.889   # ~7 min: one screenshot per frame, piped to ffmpeg; writes launch-30s-silent.mp4, then launch-30s.mp4 with the music
node motion/render.mjs reel launch-reel.mp4 --music 100    # ~5 min (without --music: a silent video only)
node motion/render.mjs wide launch-30s-poster.png --still 18.6      # a poster / any single frame
node motion/render.mjs reel launch-reel-poster.png --still 11.5
node motion/render.mjs wide /tmp/sheet.png --sheet 1:29:2           # contact sheet, a frame every 2 s, to check a change
```

- [`motion/scene.html`](motion/scene.html) is the one scene (`?f=wide` or `?f=reel`). Everything on screen is a function of time
  (`window.setTime(seconds)`): card keyframes (`CARDS`), headlines (`BLOCKS`), the end card, the reel's time compression
  (`remap`). Edit the words and the timing there.
- [`motion/render.mjs`](motion/render.mjs) sets the time, screenshots every frame with Playwright's Chromium and encodes with
  ffmpeg (`FFMPEG=/path/to/ffmpeg` if it is not on the path). The headline font is the system UI font (SF Pro on a Mac), so
  re-render on the same kind of machine for identical type.
- Contact sheets of the current videos: [`motion/contact-launch-30s.png`](motion/contact-launch-30s.png),
  [`motion/contact-launch-reel.png`](motion/contact-launch-reel.png).

### Re-capturing the cards (when the app's look changes)

The cards in [`motion/assets/cards/`](motion/assets/cards/) are element crops, taken at 2× in the light theme, from a real
office running the demo agent. Same private-folder setup as "Re-recording after a UI change" below, then:

```bash
# in $DEMO_DIR/scripts, after: zsh reset.sh
cp "$CUBO_REPO"/docs/marketing/videos/motion/capture/capture-shots.mjs .
node capture-shots.mjs                               # -> $DEMO_DIR/shots/full-*.png (drives one task end to end, ~2 min)
DEMO_DIR=$DEMO_DIR zsh "$CUBO_REPO"/docs/marketing/videos/motion/capture/crop-cards.sh
```

`crop-cards.sh` holds the crop rectangles in CSS pixels; adjust them if the layout moves. The capture hides the "Visitors"
box and the wall where a card should not show them.

## Series clips ("One thing Cubo does")

Clips for the weekly series in [STRATEGY.md](../STRATEGY.md) (LinkedIn 16:9, Instagram Reel 9:16), in the launch-video style
(dark stage, real UI cards, one accent word, the Hub mark end card, the same music with the same credit as above). Files are in
[`series/`](series/). H.264, yuv420p, `+faststart`, AAC 192 kbps, about -16 LUFS. In the 9:16 cuts the headline sits at the top and the
cards between y 850 and 1610, clear of Instagram's top and bottom bars; the footer sits just under the cards.

**Pace (since 2026-12-24).** The maintainer found the first cuts (16-21 s) too fast to follow, so every clip follows this rule:

- 30-60 s, the length the story needs: a single feature about 35-45 s, a use-case story up to 60 s.
- The headline is on screen within the first second, and one idea per beat.
- Each beat holds its caption long enough to read it at about 2.5 words a second plus 1.5 s, after it has come in
  (`render.mjs --check` lists the beats and warns about a short one). In practice 7-9 s a beat.
- Cards arrive and leave slowly (1.7 s, 1.1 s). Each beat pushes in on the part that matters (the field, the button, the bubble,
  the line): the card is cropped toward it and scaled up, a ring goes round it, and the rest of the card and the other cards dim.
- Captions are big and stay up for the whole beat (headline 108 px and sub 46 px in the 9:16, 96 px and 40 px in the 16:9), so the
  clip reads with the sound off at phone size. The music runs the whole length and fades out; the end card holds about 3 s.
- The footer says what is on screen: "Real UI · demo agents on a sample ...", or what a real-result shot is.

| Post | Files | Length | Size | Beats |
| --- | --- | --- | --- | --- |
| 1 · use case, 2026-12-29 | [`series-01-marketing-team-16x9.mp4`](series/series-01-marketing-team-16x9.mp4) · [`…-9x16.mp4`](series/series-01-marketing-team-9x16.mp4) · poster [`series-01-marketing-team-poster.png`](series/series-01-marketing-team-poster.png) | 59.6 s | 19.0 MB · 19.6 MB | A marketing team (director, writer, community manager) on a sample floor; the task "Plan the launch posts and answer comments"; the director hands the post to the writer and the replies to the community manager (bubbles, then the wall); the draft arrives for review ("Nothing is published until you approve it"). Then the real result: Cubo's own launch post on LinkedIn (the paragraph saying its marketing director wrote it; 11 reactions, 8 comments, 416 impressions), its analytics (416 impressions, 187 members reached, 131 video views, 19 engagements) and the growth dashboard app on the marketing floor (Is it working?, The numbers). |
| 2 · feature, 2026-12-31 | [`the-review-desk.mp4`](the-review-desk.mp4) (16:9) · [`series-02-review-desk-9x16.mp4`](series/series-02-review-desk-9x16.mp4) · poster [`series-02-review-desk-poster.png`](series/series-02-review-desk-poster.png) | 43.3 s | 9.1 MB · 11.6 MB | Finished work as a packet (who, summary); the check the office ran with its command; the diff; a line comment button; Merge / Ask for a pull request / Keep as branch / Drop. Harbor Shop cards of the launch videos. The 16:9 is now this series cut (1920×1080), no longer the 13 s screen recording. |
| 3 · use case, 2027-01-05 | [`series-03-folder-floor-16x9.mp4`](series/series-03-folder-floor-16x9.mp4) · [`…-9x16.mp4`](series/series-03-folder-floor-9x16.mp4) · poster [`series-03-folder-floor-poster.png`](series/series-03-folder-floor-poster.png) | 50.5 s | 12.1 MB · 13.1 MB | A floor that is a plain folder of documents; the task to the Content Writer; two tasks on their own copies; both back for review ("Open in Review"); the diff marked "Own copy"; Accept writes it to the folder (FEATURES.md J11). |
| 4 · feature, 2027-01-07 | [`series-04-attention-center-16x9.mp4`](series/series-04-attention-center-16x9.mp4) · [`…-9x16.mp4`](series/series-04-attention-center-9x16.mp4) · poster [`series-04-attention-center-poster.png`](series/series-04-attention-center-poster.png) | 43.5 s | 10.9 MB · 11.4 MB | The bell with its count, the "Needs you" bubble on the floor; Decide (the `npm install --save-dev vitest` approval, a finished task); Updates, then Health; a ring on **Allow**; "Nothing blocks anyone" and the task landing in review (FEATURES R2, G1). No question appears: the demo agent has none to ask. |
| 5 · feature, 2027-01-12 | [`series-05-race-16x9.mp4`](series/series-05-race-16x9.mp4) · [`…-9x16.mp4`](series/series-05-race-9x16.mp4) · poster [`series-05-race-poster.png`](series/series-05-race-poster.png) | 36.4 s | 9.9 MB · 10.0 MB | New task with Race 3 ("about 3 times the tokens"); three people on one task, own worktrees; the attempts side by side, then the one with no tests and a failed check; "Keep this one", the others dropped (FEATURES R16). |
| 6 · use case, 2027-01-14 | [`series-06-reviewer-and-tester-16x9.mp4`](series/series-06-reviewer-and-tester-16x9.mp4) · [`…-9x16.mp4`](series/series-06-reviewer-and-tester-9x16.mp4) · poster [`series-06-reviewer-and-tester-poster.png`](series/series-06-reviewer-and-tester-poster.png) | 35.8 s | 8.5 MB · 8.5 MB | Re-cut 2026-12-31 from 53.7 s to four beats, same cards: the lead's Flow row at "Ask for a review" / "Ask for tests"; a Code Reviewer and an Automation QA "just hired"; the reviewer's and the tester's own rows (read the diff, run the tests); one summary with what each found (FEATURES F1, F3, D4, L3). |
| 7 · feature, 2027-01-19 | [`give-a-team-a-task.mp4`](give-a-team-a-task.mp4) (16:9 only) | 44.1 s | 11.0 MB | Five people on the Harbor Shop floor; New task "Let customers apply a discount code at checkout" to Ada Lovelace; "Ada Lovelace is free and takes this task"; her bubble, then Grace writing the code and Edsger reading the diff; the wall's hand-overs. Now a series cut from the launch videos' cards, no longer the 20 s screen recording (its text was too small and its shots too short for the rule). |
| 8 · feature, 2027-01-21 | [`series-08-rewind-16x9.mp4`](series/series-08-rewind-16x9.mp4) · [`…-9x16.mp4`](series/series-08-rewind-9x16.mp4) · poster [`series-08-rewind-poster.png`](series/series-08-rewind-poster.png) | 38.2 s | 9.2 MB · 9.4 MB | The Turns tab with three turns; Replay's "Operation 2 of 2" and its step buttons; "Rewind to here" with the two files it puts back, then **Rewind**; the "Rewound" note in the conversation (FEATURES R16). |
| 9 · use case, 2027-01-26 | [`series-09-work-that-repeats-16x9.mp4`](series/series-09-work-that-repeats-16x9.mp4) · [`…-9x16.mp4`](series/series-09-work-that-repeats-9x16.mp4) · poster [`series-09-work-that-repeats-poster.png`](series/series-09-work-that-repeats-poster.png) | 56.7 s | 13.5 MB · 14.8 MB | The task to the Community Manager; the plan's "Schedule the next rounds" and "Repeats every 2 hours · decided to repeat it"; the wall clock and "next round in 1 h 59" on the floor; the board's clock and card countdown; the check line (`wc -l < comments/launch-post.md`); "Scheduled round 1" and "Round done" (FEATURES N1, N3). |
| 10 · feature, 2027-01-28 | [`series-10-mix-harnesses-16x9.mp4`](series/series-10-mix-harnesses-16x9.mp4) · [`…-9x16.mp4`](series/series-10-mix-harnesses-9x16.mp4) · poster [`series-10-mix-harnesses-poster.png`](series/series-10-mix-harnesses-poster.png) | 36.6 s | 9.0 MB · 9.3 MB | Three agent types on Claude Code, Gemini CLI and Codex; the Harnesses page ("Not probed yet") and "New harness"; the "Models per tier" fields; the floor's people. Footer "Real UI · harnesses configured, not run": nothing is started on those harnesses, and the tier values are examples (FEATURES H3). |
| 12 · feature, 2027-02-04 | [`series-12-test-browser-16x9.mp4`](series/series-12-test-browser-16x9.mp4) · [`…-9x16.mp4`](series/series-12-test-browser-9x16.mp4) · poster [`series-12-test-browser-poster.png`](series/series-12-test-browser-poster.png) | 44.9 s | 9.7 MB · 9.3 MB | The side pane with the agent's test browser; its tab tagged "Alan Turing"; the discount code typed in the cart; the task's Browser tab ("Watch only", "Code HARBOR10 applied"); one headless browser per task (FEATURES K8, K9, K11). |

The real-result shots in clip 1 ([`series/assets/proof/`](series/assets/proof/)) are the maintainer's launch post and its analytics,
cropped so no other person's face or name shows, and two crops of the growth dashboard app. The dashboard was read a few hours before
the LinkedIn shots, so its launch-post numbers are lower (378 impressions) than the analytics (416); the clip does not set them side by side.

Captions (the music credit above goes at the end of each, as for the launch videos):

- **series-01:** Cubo is not only for code. A Growth & Marketing Director, a Content Writer and a Community Manager on one floor: give them a task, they split the work, and a draft arrives for your review. Any work you can describe, you can staff. What would you staff first?
- **series-02:** Finished work arrives as a packet: a summary, the checks the floor ran and the diff with line comments. Then merge, ask for a pull request or keep the branch. What do you check first when you review?
- **series-03:** Not only code: a floor can be a plain folder of documents. Two tasks, each on its own copy, and the changes come back when you accept them. What folder would you hand to a team?
- **series-04:** One bell for all your agents. Decide holds only what waits on you: an approval, a question, or finished work to review. Updates and Health are for reading later. One click on Allow and the agent carries on. What would you want the bell to tell you first?
- **series-05:** Race 2 or 3 attempts at one task. Each attempt works in its own worktree, the review packet sets them side by side (who did it, the checks, the tokens, the summary), and "Keep this one" drops the rest with their branches. Would you rather review one answer or pick from three?
- **series-06:** Give a lead the task and it asks for a review and tests: the office hires a Code Reviewer and an Automation QA on the spot, they work alongside the engineer, and their reports reach the lead before you. Who would you add to every change?
- **series-08:** Every turn of a task is kept. Replay it step by step, or rewind to any turn: Cubo lists the files it will put back, then restores them and the conversation. Where would you rewind to first?
- **series-09:** Some work comes back: check the comments on a post every two hours and reply. Tell an agent once and it decides to repeat the job itself; the board shows a clock, "next round in 1 h 59" and a Repeats bar. An optional check runs first, without the model, and wakes the agent only when what it prints changed. What would you want checked every hour?
- **series-10:** Mix harnesses on one floor: each agent type picks its harness (Claude Code, Gemini CLI, Codex here; OpenCode, Goose or your own command also work). ACP has no tiers, so you map Pro, Standard and Lite to the model each harness runs, and a tier turns into a model each time a task starts. Which harness would you give your reviewer?
- **series-12:** Watch an agent test in its own browser: each task gets a headless test browser of its own, and its tab opens in the side pane tagged with the agent's name, live, while the agent clicks through your app. The task's Browser tab shows the same page, watch only. Would you rather read a test report or watch the run?

What is real and what is scripted: the floors, people, delegation, own copies, Review and Accept are the real office; the agent content (titles,
steps, the post text, the replies, the contract edits) is the demo ACP agent described under
[What the recordings are, honestly](#what-the-recordings-are-honestly). The three marketing roles are agent types made for the demo office
(they are not built in). The folder floor is the made-up "Harbor Café fit-out" (proposal, contract, notes).

Music starts in the track (`motion/add-music.sh`, set as each clip's `music` in `clips.js`): series-01 30 s, series-02 44.444 s, series-03 8.889 s, series-04 60 s, series-05 50 s, series-06 20 s, series-07 40 s, series-08 66 s, series-09 8 s, series-10 20 s, series-12 66 s. The excerpt is 130 s long, so a start plus the clip's length must stay under 130 s (`render.mjs` refuses otherwise).

### Re-making the series clips

The clips are data: [`series/clips.js`](series/clips.js) (per clip its beats in order; per beat the caption, its cards with their pose
per format, and the boxes to push in on), drawn by [`series/scene.html`](series/scene.html) and rendered by
[`series/render.mjs`](series/render.mjs). Needs Node 26, `ffmpeg` and the repository's `node_modules`.

```bash
cd docs/marketing/videos/series
node render.mjs series-01 wide --check                                   # the beats, the length, and any beat too short to read
node render.mjs series-01 reel /tmp/beats.png --beats                    # contact sheet, one frame per beat: check it at phone size
node render.mjs series-01 wide series-01-marketing-team-16x9.mp4         # ~3-4 min each, with the clip's music (--music <s> for another start)
node render.mjs series-01 reel series-01-marketing-team-9x16.mp4
node render.mjs series-02 wide ../the-review-desk.mp4                    # clip 2's 16:9 lives beside the launch videos
node render.mjs series-02 reel series-02-review-desk-9x16.mp4
node render.mjs series-03 wide series-03-folder-floor-16x9.mp4           # and reel -> …-9x16.mp4; the same for 04, 05, 06, 08, 09, 10, 12
node render.mjs series-07 wide ../give-a-team-a-task.mp4                 # clip 7: 16:9 only
node render.mjs series-01 wide series-01-marketing-team-poster.png --still 3.6   # a poster (the hook); the series-02 poster is the reel at 3.6
```

Renders run well in parallel (one Chromium and one ffmpeg each). Frames go to ffmpeg as JPEG and are converted to TV range `yuv420p`.

The silent masters (`*-silent.mp4`) are rebuilt by the render and not committed. The cards in `series/assets/cards/` come from a real
office on the demo agent; to re-capture them follow "Re-recording after a UI change" below (copy `recording/` to `$DEMO_DIR/scripts`),
then `CUBO_REPO=… DEMO_DIR=… zsh series/capture/run-capture.sh` (a new temporary `CUBO_HOME`, port 4617, never `~/.cubo`): it sets up
the "Launch" and "Fit-out" floors (`reset-series.sh`, `setup-series.mjs`, `series-script.mjs`), drives them
(`capture-launch.mjs`, `capture-folder*.mjs`) and crops the cards (`crop-series-cards.sh`).

Clips 5, 6 and 8 use the Harbor Shop floor of the launch videos, one fresh office per clip: copy `recording/` and `series/capture/` to `$DEMO_DIR/scripts`, build the demo agent with `recording/make-agent.mjs` (it now also gives a race's attempts different answers and token counts), then `zsh reset-series2.sh race|team|rewind` followed by `node capture-race.mjs`, `capture-team.mjs` or `capture-rewind.mjs`, and `zsh crop-series2-cards.sh` for the cards. Same temporary `CUBO_HOME`, port 4617, never `~/.cubo`.

Clips 9, 10 and 12 (`series/capture/`): copy `recording/` and `series/capture/` to `$DEMO_DIR/scripts`, build the demo agent with `recording/make-agent.mjs` (it now can also drive the task's own test browser: a step's `browser` list), then `zsh reset-series3.sh repeat|harness|browser` (new temporary `CUBO_HOME`, port 4617; `browser` also serves `shop-page.html` on port 4733 and refuses to start if something else holds it) followed by `node capture-repeat.mjs`, `capture-harness.mjs` or `capture-browser.mjs pane` and `… tab`, and `zsh crop-series3-cards.sh`. `series3-script.mjs` writes the demo agent's script.

Clip 4 (`series/capture/`): copy `recording/` and `series/capture/` to `$DEMO_DIR/scripts`, build the demo agent with `recording/make-agent.mjs`, then `zsh reset-series4.sh` (a product owner and three engineers on the Harbor Shop floor, new temporary `CUBO_HOME`, port 4617), `node capture-attention.mjs` (two tasks: one asks to install vitest, one finishes) and `zsh crop-series4-cards.sh`. The music excerpt in the repository is 130 s long, so a start plus the clip's length must stay under 130 s.

What is real and what is scripted in 9, 10 and 12: the repeat (the agent's `schedule_repeat` call, its check, the countdown, Run now and the "Scheduled round" marker), the Harnesses page and its tier fields, and the side-pane and Browser-tab streams of a real headless Chrome are the real office. The agent's words and steps are the demo ACP agent; in clip 12 it drives the task's test browser over CDP (the endpoint the office gives the session) instead of through `@playwright/mcp`. The comments being replied to are a three-line file. In clip 10 the Claude Code, Gemini CLI and Codex harnesses are only configured and never started (no sign-in), and the tier values (`opus`/`sonnet`/`haiku`, `gemini-pro`/`gemini-flash`/`flash-lite`, `gpt-5`/`gpt-5-mini`/`gpt-5-nano`) are examples typed into the real fields, not a recommendation; the demo page is a made-up Harbor Shop page. The people are named by the office (Grace Murray, Dale Carnegie; Alan Turing, Ada Lovelace).

## Screen recordings

Silent screen recordings with short on-screen captions, for the README and as longer cuts. All are 1280×720 (16:9), light theme, H.264 `.mp4`.

| File | Length | Size | Shows |
| --- | --- | --- | --- |
| [`demo-30s.mp4`](demo-30s.mp4) (and [`../../screenshots/demo.gif`](../../screenshots/demo.gif), 1280 px, 10 fps, loops) | 36 s | 1.3 MB (GIF 5.1 MB) | The whole story: a team on one floor, a task given, the product owner delegating to an engineer and a reviewer, an approval in the attention center, finished work at the review desk, the harness list, "Local · Free · Apache-2.0". |
| [`give-a-team-a-task.mp4`](give-a-team-a-task.mp4) | 44.1 s | 11.0 MB | Since 2026-12-24 a series cut (1920×1080, music), see [Series clips](#series-clips-one-thing-cubo-does), post 7. `node scenes.mjs clipTeam` below still records the old 20 s screen recording. |
| [`the-review-desk.mp4`](the-review-desk.mp4) | 43.3 s | 9.1 MB | Since 2026-12-24 a series cut (1920×1080, music), see [Series clips](#series-clips-one-thing-cubo-does), post 2. `node scenes.mjs clipReview` below still records the old 13 s screen recording. |
| [`the-attention-center.mp4`](the-attention-center.mp4) | 18 s | 0.6 MB | The bell: Decide (an approval and a piece of work to review), Updates and Health for later, one click on Allow. |

## Captions for the posts (one line each)

- **launch-30s / launch-reel:** An office for your coding agents. Give a team a task: they split the work, only what needs you reaches you, you review and merge. Any ACP harness, on your machine, free and open source.

- **demo-30s / README GIF:** A team of coding agents with roles that hand work to each other: you only see what needs you. Any ACP harness, on your machine, free and Apache-2.0.
- **give-a-team-a-task:** Give your agents roles: the product owner reads the task and hands the build and the review to colleagues.
- **the-review-desk:** Finished work waits for you as a packet: summary, checks, the diff with line comments, then merge, open a pull request or keep the branch.
- **the-attention-center:** One bell for all your agents: it asks only for approvals, questions and work to review.

## What the recordings are, honestly

The agents on screen are **a demo ACP agent**, not a model. It is the repository's fake ACP agent
(`packages/core-api/test/fixtures/fake-acp-agent.mts`) with a small scripted layer on top (`recording/make-agent.mjs`),
because the stock fake answers every prompt with an echo and names every task "Background named task". The layer adds only
agent *content*: the task titles, the pauses between steps, the step names the agent reports (`Read src/cart.ts`…), the
summaries, and the real files it commits. Everything else is the real office: the hiring of a team, `colleagues_delegate`
between people, worktrees, the approval policy of the run mode, the attention center, the review desk and the floor's check
(`git diff --check main...HEAD`, run for real).

- No real agent credentials, accounts or home folder were used: the office ran on a new temporary `CUBO_HOME` and port 4617.
- The three harnesses behind the team are three registrations of the demo agent ("Local agent A/B/C"). The Harnesses page in
  the demo shows the five built-in harnesses (Claude Code, Gemini CLI, Codex, OpenCode, Goose) as the app lists them; the demo
  agents appear below them. A real mixed-harness team (Claude Code next to Codex, say) needs those agents' own sign-ins, so
  it is not in these videos. **If you want that shot, record it by hand with real harnesses** (it only needs two agent types
  on different harnesses and one task).
- The team is set up with the starter-team call that accepting the onboarding interview makes (`floors.setUp`). The
  interview itself is not shown: its proposal comes from the model, which the demo agent does not have.
- The "Run mode" the dialog shows for the product owner is its own default (Plan first); the demo agent does not hold plan
  approvals, so work starts at once.
- The project is a made-up shop, **Harbor Shop** (catalogue, cart, checkout); tasks: "Let customers apply a discount code at
  checkout" and "Show how much more to spend for free shipping on the cart page".

## Scripts and storyboards

Each has the same shape: **goal**, **shots** (what is on screen, the action, the caption), **state it starts from**.
Captions are the only words; they fade in over the shot they name.

### 1. `demo-30s` (36 s) — the whole story

Goal: someone who has never heard of Cubo gets the three claims in order: a team with roles, any harness, local and free.
Starts from: a staffed floor (`zsh reset.sh`), nothing running.

| # | Time | On screen / action | Caption |
| --- | --- | --- | --- |
| 1 | 0–3 s | The isometric office of Harbor Shop: Ada (product owner), Alan (tech lead), Grace (engineer), Edsger (reviewer), Margaret (QA) at their desks. | A team of agents with roles, working on your computer |
| 2 | 3–9 s | Click **New task**, type "Let customers apply a discount code at checkout", choose **A specific person** (Ada), **Give to Ada Lovelace**. The "starting" wait is sped up ×4. | Give the team a task |
| 3 | 9–20 s | Bubbles over the desks (Read src/cart.ts, Write acceptance criteria…); the wall lists "Ada Lovelace hands … to Grace Hopper" and "… to Edsger Dijkstra"; both work in parallel. | The product owner hands work to colleagues |
| 4 | 20–24 s | Grace's desk turns orange; the Needs-you panel shows `npm install --save-dev vitest`; the cursor clicks **Allow**. | Only what needs you reaches you |
| 5 | 24–28 s | Ada's desk turns green; the panel offers **Open in Review**; click it; the packet opens (summary, the check passing, two new files); scroll to **Merge into main**. | Finished work waits at the review desk → Merge it, open a pull request, or keep the branch |
| 6 | 28–33 s | **More ▸ Harnesses**: Claude Code, Gemini CLI, Codex, OpenCode, Goose. | Any ACP harness: Claude Code, Gemini CLI, Codex, OpenCode, Goose or your own |
| 7 | 33–36 s | Same page. | Local · Free · Apache-2.0 |

### 2. `give-a-team-a-task` (20 s)

Goal: "I can give a task to a team and see it handed out." Starts from a staffed floor.
Shots: (1) the office, caption *Five roles on one floor*; (2) New task → typed task → Ada → Give (caption *Give the team a task*);
(3) the office while Ada works, the wall's hand-out lines appear, Edsger and Grace start (caption *The product owner hands work to colleagues*).

### 3. `the-review-desk` (13 s)

Goal: "I see what I am asked to merge." Starts from: the discount-code task finished (`node prep.mjs review`).
Shots: (1) the office, green "Ready for review", caption *Finished work comes to you*; click **Open in Review**;
(2) summary and the passing check (*A summary, and the checks the floor ran*); (3) scroll, click `applyDiscount.ts`, the diff opens with
its line-comment buttons (*The diff, with line comments*); (4) scroll to **Merge into main / Ask for a pull request / Keep as branch / Drop**
(*Merge it, open a pull request, or keep the branch*).

### 4. `the-attention-center` (18 s)

Goal: "Only what needs me reaches me." Starts from: one piece of work ready for review and one approval waiting
(`node prep.mjs attention`).
Shots: (1) the office with the Needs-you panel (*Agents work on their own until something needs you*); (2) click the bell
(*One bell, across every floor*); (3) **Decide** lists the approval and the work to review (*Decide: approvals, questions and work to
review*); (4) the **Updates** tab, hires and finished work to read later (*Updates and Health are for reading later*); (5) back to
**Decide**, click **Allow**; the second task's work lands in the review list (*Answer in one click*).

## Re-recording after a UI change

Needs Node 26 (`nvm use`), `ffmpeg` and the repository built (`npm run setup && npm run build`). The scripts are in
[`recording/`](recording/). They work in one private folder, `DEMO_DIR` (made with `mktemp -d`, readable by you only),
so no other user of the computer can read the demo office's key from its log or plant files the scripts run. Copy the
scripts there and link `node_modules` to the repository's, so `playwright` resolves.

```bash
export DEMO_DIR=$(mktemp -d /tmp/cubo-demo.XXXXXX) CUBO_REPO="$PWD"
cp -R docs/marketing/videos/recording "$DEMO_DIR/scripts" && ln -s "$PWD/node_modules" "$DEMO_DIR/scripts/node_modules"
mkdir -p "$DEMO_DIR/bin" "$DEMO_DIR/takes" && ln -sf "$(which node)" "$DEMO_DIR/bin/node"   # a path without a user name for the Harnesses page
cd "$DEMO_DIR/scripts"
node gen-script.mjs                                                        # demo-script.json: titles, steps, file contents
node make-agent.mjs "$CUBO_REPO/packages/core-api/test/fixtures/fake-acp-agent.mts"   # demo-acp-agent.mts

zsh reset.sh                         # new CUBO_HOME (temp), port 4617, Harbor Shop floor with the five-person team
node scenes.mjs demo                 # -> $DEMO_DIR/takes/demo-30s.webm (+ .json with the stretches to speed up)
node edit.mjs demo-30s 0.6           # -> $DEMO_DIR/takes/demo-30s.mp4 (drops the first 0.6 s, speeds up waits)
zsh gif.sh "$DEMO_DIR/takes/demo-30s.mp4" "$CUBO_REPO/docs/screenshots/demo.gif" 1280 10  # use 960 12 if it is over ~8 MB

zsh reset.sh && node scenes.mjs clipTeam        # clip 2
zsh reset.sh && node prep.mjs review    && node scenes.mjs clipReview      # clip 3
zsh reset.sh && node prep.mjs attention && node scenes.mjs clipAttention   # clip 4
# each: node edit.mjs <clip-name> 0.6   (clip-team-task, clip-review-desk, clip-attention-center)
```

Notes: `reset.sh` kills whatever listens on port 4617 and recreates `$DEMO_DIR/demo`, never touches `~/.cubo` and never
port 4517. `lib.mjs` starts Chromium from the Playwright cache (`chromium_headless_shell-1260`): change that folder name
if your Playwright version is another. If a selector no longer matches after a UI change, the failing scene saves
`$DEMO_DIR/fail.png`.
Captions sit at the bottom, or at the top where a dialog or the decision buttons are there (`t.caption(text, 'top')`).

The launch videos reuse this setup. Fixes made along the way: `lib.mjs` and `gen-script.mjs` used `D` before defining it (the line sat in the wrong place), and `reset.sh` aborted on `nvm use` outside the repo and waited too short for the office to start.
