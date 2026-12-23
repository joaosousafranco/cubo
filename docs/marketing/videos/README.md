# Cubo marketing videos

Silent screen recordings with short on-screen captions (no voice-over), for the README, LinkedIn, Reddit r/ClaudeAI and X/Bluesky.
All are 1280×720 (16:9), light theme, H.264 `.mp4`, recorded from the real app: nothing on screen is mocked up.

| File | Length | Size | Shows |
| --- | --- | --- | --- |
| [`demo-30s.mp4`](demo-30s.mp4) (and [`../../screenshots/demo.gif`](../../screenshots/demo.gif), 1280 px, 10 fps, loops) | 36 s | 1.3 MB (GIF 5.1 MB) | The whole story: a team on one floor, a task given, the product owner delegating to an engineer and a reviewer, an approval in the attention center, finished work at the review desk, the harness list, "Local · Free · Apache-2.0". |
| [`give-a-team-a-task.mp4`](give-a-team-a-task.mp4) | 20 s | 0.8 MB | New task → the product owner hands the build to an engineer and the review to a reviewer; the wall says who handed what to whom. |
| [`the-review-desk.mp4`](the-review-desk.mp4) | 13 s | 0.5 MB | Finished work as a packet: summary, the floor's check, the diff with line comments, and the merge / pull request / keep-the-branch choice. |
| [`the-attention-center.mp4`](the-attention-center.mp4) | 18 s | 0.6 MB | The bell: Decide (an approval and a piece of work to review), Updates and Health for later, one click on Allow. |

## Captions for the posts (one line each)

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
