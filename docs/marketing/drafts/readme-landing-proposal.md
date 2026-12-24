---
title: README landing page proposal (top of README)
channel: GitHub README
proposed: 2026-12-30
status: published
link: https://github.com/joaosousafranco/cubo
notes: APPROVED 2026-12-23 by the maintainer ("do the readme rework"); applied to README.md, merging once the demo GIF exists. Replaces README.md from the top down to (not including) "## Download"; everything from Download on stays. Needs docs/screenshots/demo.gif recorded first (30 s; until then use docs/screenshots/future-light.jpg). Facts copied from the README. The two extra proposals below the marker are for you to decide; they go on branch marketing/readme-landing, never main directly.
---
<p align="center">
  <img src="docs/brand/cubo-mark.svg" alt="" width="72" height="72"><br>
  <img src="docs/brand/cubo-wordmark.svg" alt="Cubo" width="120">
</p>

<p align="center"><strong>An office for your coding agents: a team from any ACP harness, working on your own machine, where you see everything they do.</strong></p>

<p align="center">
  <a href="#download">Download</a> · <a href="docs/ONBOARDING.md">Onboarding</a> · <a href="docs/FEATURES.md">Features</a>
</p>

<p align="center">
  <img src="docs/screenshots/demo.gif" alt="A 30-second tour: hiring a team, giving it a task, the product owner delegating to an engineer and a reviewer, and the finished work arriving at the review desk" width="900">
</p>

## What makes it different

- **A team, not a row of terminals.** Agents have roles (product owner, tech lead, software engineer, code reviewer, QA) and give parts of a task to each other. Each task works in its own git worktree.
- **Finished work comes to you for review.** It arrives at a review desk as a packet: a summary, the floor's checks and the diff with line comments. On git you merge, open a pull request or keep the branch.
- **Only what needs you reaches you.** One attention center sorts approvals, questions and work to review, across all floors. Run modes decide how much an agent does without asking.
- **Any vendor, on one floor.** Cubo talks the [Agent Client Protocol](https://agentclientprotocol.com) (ACP). **Claude Code** comes bundled; **Gemini CLI**, **Codex**, **OpenCode** and **Goose** are built in, and you can register your own harness command from the UI.
- **On your machine, free.** A desktop app for macOS, Windows and Linux with a server on `127.0.0.1` only. Your code, keys and transcripts stay on your computer. Open source under Apache-2.0.

## Quick start

1. **Install the desktop app** from [Download](#download), or on macOS with Homebrew:

   ```bash
   brew install --cask joaosousafranco/tap/cubo
   ```

   The packages are not signed with a paid certificate, so the first start needs a one-time approval; [Download](#download) shows how on each system.
2. **Open Cubo.** It lives in the tray (the menu bar on macOS) and opens the office in your browser.
3. **Add a project folder as a floor, hire a team and give it a task.** The onboarding interview reads the folder and proposes a starter team. While they work you see their transcripts, plans, tool calls and diffs; when an agent needs your OK, the attention center asks you.

New here? [docs/ONBOARDING.md](docs/ONBOARDING.md) walks you to a first finished task. [docs/FEATURES.md](docs/FEATURES.md) lists every feature.

<!-- ===== End of the proposed top. Proposals below are for the maintainer, not part of the README top. ===== -->

## Also proposed

**1. A "Made by" footer line** at the very end of README.md, below *License*. Wording and whether to add it are yours:

```markdown
Made by <maintainer name> · <site>
```

**2. Replace the `npx cubo` sentence.** The README says "Once published, the same thing runs as `npx cubo`. The package is still marked `private` until we decide to publish it." The name `cubo` on npm belongs to another package, so that promise cannot be kept as written. Proposed replacement, in *Running it from source*:

```markdown
Cubo is not published on npm: run it from the desktop app or from source as above.
```

If you later publish under another name (for example a scoped package), the line becomes "The same thing runs as `npx <that name>`". The *Using an LLM gateway* section also shows `… npx cubo` in its export example; with this change it would read `… npm start`.
