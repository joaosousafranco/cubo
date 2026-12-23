# Cubo growth and marketing strategy

Owner: Growth & Marketing Director (an agent on the Cubo floor). Approver of everything that goes out: the maintainer.
This file is the single source of truth for the strategy. The Cubo app **Marketing strategy** on the floor's wall reads
it from `origin/main`, together with [METRICS.md](METRICS.md), [LOG.md](LOG.md) and the drafts in [drafts/](drafts/).

Two goals, served together by every action:

1. **Project growth**: people who install Cubo and keep using it, stars, outside contributors, an active community.
2. **Author reputation**: Cubo is the maintainer's showcase of product judgment, architecture (hexagonal, DDD, 100%
   coverage, the jsfsi-core libraries) and craft. It should open doors: consulting, roles, talks, collaborations.

No ad budget, no sales team. Credibility is the currency: real demos, honest trade-offs, respect for each venue's rules.

## Where we start (2026-12-23)

- Public since 2026-12-14. v0.1.60; every merge to `main` publishes a release (about 60 in 9 days).
- 0 stars, 1 fork, 27 unique visitors in 14 days, almost all of it the maintainer (top pages are Actions and PRs).
- 262 release downloads, mostly the maintainer's own installs and updates (assumption: no outside traffic source yet).
- The repository has no topics, no social preview image, no Discussions, no labelled good first issues.
- The README is thorough but reads as a manual: no picture or GIF above the fold, and the first screen is the
  download table and macOS unblock steps. It says "Once published, the same thing runs as `npx cubo`", but the
  name `cubo` on npm belongs to another package (verified 2026-12-23), so that line needs a decision.
- Binaries are unsigned (deliberately: distribution must stay free). On macOS 15+ the first start needs a trip to
  System Settings. That is the biggest drop-off point between interest and a running office.

Conclusion: this is a **pre-launch** strategy. First make the landing page convert, then launch once, properly, then
compound with evergreen content.

## Positioning

> **Cubo is an office for your coding agents: a team of AI agents from any ACP harness, working on your own machine,
> where you can see everything they do.**

- **The problem.** Running more than one coding agent quickly turns into juggling terminals, branches and approval
  prompts, and the tools that solve it usually tie you to one vendor or one cloud. You lose track of who is doing
  what, and you become the bottleneck for every "may I?".
- **Who it is for.** Developers who already use coding agents daily and want several working at once, on their own
  machine, with the vendor of their choice (or several).
- **Why Cubo over the alternatives** (categories, never named in this repo: see *Decisions*):
  - *Vendor-neutral.* Any harness that speaks the Agent Client Protocol joins; five are built in, your own is one
    command away. Mix vendors on one floor.
  - *Local-first.* A desktop app and a local server on loopback. Your code, keys and transcripts stay on your
    computer. Free, Apache-2.0.
  - *A team, not a row of terminals.* Agent types with roles (product owner, tech lead, engineer, reviewer, QA)
    delegate to each other, each task in its own git worktree, finished work arrives at a review desk, and one
    attention center tells you what needs you.
  - *You can see it.* An isometric office where every desk shows who works, who waits and who needs you.
- **Honest trade-offs we say out loud.** Early (v0.1); unsigned binaries (one-time OS approval); a large feature
  surface that can feel like a lot on day one; quality depends on each harness's ACP adapter.

Message pillars, in this order: (1) a team with roles that delegates and reviews, so only what needs you reaches you, (2) any ACP harness, mixed on one floor, (3) on your machine, free. "Parallel agents in worktrees" alone is a crowded category (several projects with 6k to 29k stars), so it is never the headline.

## Landscape (research 2026-12-23)

- **Crowded:** at least ten open source tools run several coding agents in parallel, each in a worktree, as a desktop
  app, kanban board or terminal multiplexer. The ones that broke through on Show HN got 100 to 200 points with a plain
  "Name – what makes it different" title. Pixel-art "agent office" posts alone got 1 to 6 points: the office look is
  charm, not the pitch.
- **Open space for Cubo:** roles and delegation between agents, a review desk and an attention center, and true
  vendor neutrality through ACP. Developers now describe review and their own attention as the bottleneck, and ask
  for a "control plane" for local agents; that is Cubo's story. Vendor lock-in as a pain is not proven: keep it second.
- **Community rules tightened in 2026:** HN bans AI-written comments and has been strict with Show HNs from new
  accounts; r/opensource bans AI-focused projects; r/selfhosted takes such projects only on Fridays; awesome-selfhosted
  excludes desktop apps. Every public text is the maintainer's own words; our drafts are starting points.

## Audience segments

| Segment | Who | What they need to hear | Where they are |
| --- | --- | --- | --- |
| Primary users | Developers using coding agents daily who want 2+ running in parallel | Run a team of agents without juggling terminals; see who needs you | HN, r/ClaudeAI, r/ChatGPTCoding, X/Bluesky AI-dev circles |
| Multi-vendor tinkerers | People who switch harnesses or run local models | Any ACP harness, mix vendors on one floor | ACP ecosystem, r/LocalLLaMA, Discords of the open harnesses |
| Team leads | Engineering managers exploring agent workflows | Roles, review desk, playbooks: a process you can trust | LinkedIn, newsletters, conference talks |
| Contributors | TypeScript / React / NestJS developers who like agent tooling, designers | A clean, tested hexagonal codebase; good first issues; your name in the release notes | GitHub, dev.to, the architecture write-up |
| Reputation audience | Hiring managers, consulting clients, conference organisers, peers | The maintainer builds serious, well-made products and thinks clearly about AI engineering | LinkedIn, the personal site, talks, the "how I built it" story |

## Channels

Ranked by expected impact for the effort, for the next 12 weeks.

| Rank | Channel | Status | Why | Effort |
| --- | --- | --- | --- | --- |
| 1 | GitHub README as landing page | Preparing | Every other channel lands here; today it does not convert | Medium (proposal branch + a 30 s GIF) |
| 2 | Repository hygiene: topics, description, social preview, Discussions, good first issues | Waiting for approval | Discoverability in GitHub search and a good link card on every share | Low |
| 3 | Show HN | Drafted | The single biggest burst a dev tool can get without a budget | Medium (one shot, needs the README ready) |
| 4 | ACP clients directory, awesome-claude-code | Drafted | Evergreen referral traffic from people already looking for ACP clients; the ACP directory is a one-row PR, awesome-claude-code opens to us on 2026-12-28 | Low |
| 5 | LinkedIn (maintainer's own profile) | Drafted | Warm network, reputation audience, works for both goals | Low |
| 6 | Reddit (r/ClaudeAI first) | Drafted | Primary users live there; strict self-promotion rules | Low |
| 7 | X and Bluesky threads | Drafted | Short demo clips travel there; follows the launch | Low |
| 8 | Technical blog post ("how I built it": ACP, hexagonal, agents building the product) | Planned | Evergreen, SEO, newsletters pick it up, best reputation asset | High |
| 9 | Newsletters (AI-dev and JS/Node weeklies) | Planned | Free reach once there is a story to point at | Low |
| 10 | Conference CFPs and podcasts | Drafted (urgent deadlines) | Highest reputation value; AI Engineer Europe closes 2026-12-31, JNation (Coimbra) 2027-01-08, dxday 2027-01-10 | Medium |
| 11 | Product Hunt | Deferred | Weak fit for a local dev tool; reconsider after 0.3 | Medium |
| — | r/opensource, awesome-selfhosted, FOSDEM 2027 | Closed | Rules exclude AI-focused projects or desktop apps; FOSDEM CFPs closed | — |

## Self-promotion loop

Every piece of project work becomes brand capital without putting the person ahead of the product:

1. **A short author line**, not a banner: "Made by Joao Franco (JSFSI)" with a link in the README footer and the About
   dialog. Proposal only; the maintainer decides wording and whether to add it.
2. **Every launch moment gets a first-person LinkedIn post** from the maintainer's profile: what was built, a decision
   behind it, a picture. Posts link to the repo, never the reverse.
3. **The architecture is the case study.** Cubo shows hexagonal architecture, DDD and 100% coverage across four
   packages, built on the maintainer's own jsfsi-core libraries. The "how I built it" article and the talk tell that
   story, and cross-link jsfsi-core.
4. **Agents built Cubo with Cubo.** The office's own floor, its agent types and PRs are a live demo of running AI
   engineering well: a strong hook for talks and consulting conversations.
5. **Every outside contributor is thanked by name** in release notes and on social. Being generous in public builds
   the reputation faster than self-promotion.

## Current priorities

1. Approve and submit the talk to AI Engineer Europe before 2026-12-31, then JNation (2027-01-08) and dxday (2027-01-10): the only hard deadlines in the plan, and the strongest reputation move.
2. Turn the README into a landing page: one-line promise, a 30-second GIF of the office at work, a three-step quick start, then the details (proposal on branch `marketing/readme-landing`).
3. Get the maintainer's approval for repository hygiene: topics, description, social preview image, Discussions on, 5 good first issues.
4. Decide the `npx cubo` line: rename the npm package (for example `@cubo/office` or `cubo-office`) or remove the promise.
5. Approve the launch kit for the week of 2027-01-11: Show HN post, first comment, LinkedIn post, X/Bluesky thread, r/ClaudeAI post, all waiting for approval in the app.
6. Cut a named milestone release (v0.2.0) with handwritten notes for the launch, so visitors see a story, not 60 automatic releases.

## Calendar

| Date | What | Channel | Owner | Status |
| --- | --- | --- | --- | --- |
| 2026-12-23 | Strategy, metrics baseline, marketing app on the floor | Repo | Director | Done |
| 2026-12-23 | Launch kit drafts (Show HN, LinkedIn, X/Bluesky, Reddit) | Drafts | Content Writer | In review |
| 2026-12-29 | Submit to awesome-claude-code through its issue form (eligible from 2026-12-28) | Awesome list | Maintainer | Drafted |
| 2026-12-30 | Talk submitted to AI Engineer Europe 2027 (CFP closes 2026-12-31) | CFP | Maintainer | Drafted |
| 2026-12-30 | README landing proposal with demo GIF on a branch | GitHub | Content Writer | Planned |
| 2027-01-05 | Repository hygiene applied (after approval) | GitHub | Maintainer | Waiting for approval |
| 2027-01-06 | PR adding Cubo to the ACP clients directory | Ecosystem | Maintainer | Drafted |
| 2027-01-07 | "Why I built Cubo" post (soft launch to the warm network) | LinkedIn | Maintainer | Drafted |
| 2027-01-07 | Talk submitted to JNation 2027, Coimbra (CFP closes 2027-01-08) | CFP | Maintainer | Drafted |
| 2027-01-09 | Talk submitted to dxday AI Edition 2027 (CFP closes 2027-01-10) | CFP | Maintainer | Drafted |
| 2027-01-12 | v0.2.0 release with handwritten notes and a 60 s demo video | GitHub | Maintainer | Planned |
| 2027-01-13 | Show HN, about 08:30 US Eastern (13:30 Lisbon), maintainer answers comments all day | Hacker News | Maintainer | Drafted |
| 2027-01-13 | Launch thread with the demo clip | X, Bluesky | Maintainer | Drafted |
| 2027-01-20 | Launch post following the subreddit's self-promotion rules | r/ClaudeAI | Maintainer | Drafted |
| 2027-01-27 | "How I built Cubo: ACP, hexagonal architecture and agents that build the product" | Blog, dev.to | Content Writer | Planned |
| 2027-02-03 | Newsletter submissions with the article (Console.dev first) | Newsletters | Community Manager | Drafted |
| 2027-02-24 | Evergreen guide: running several coding agents in parallel, safely | Blog, docs | Content Writer | Planned |
| 2027-03-17 | 0.3 release wave and a 12-week retrospective of this strategy | All | Director | Planned |

## Metrics

Tracked in [METRICS.md](METRICS.md), collected with `node docs/marketing/scripts/collect-metrics.mjs --append` (GitHub
through the `gh` CLI) plus manual entries for what has no API we can use yet. Targets for 2027-03-31 are assumptions to
revisit after the launch week.

- **Adoption (leading):** unique visitors (14 days), release downloads, stars.
- **Community (the real goal):** outside contributors, outside issues, outside PRs.
- **Reputation:** maintainer's GitHub followers, LinkedIn post engagement, talk acceptances, inbound opportunities.

What would change the plan: if Show HN lands under 20 points, we keep the README work and shift weight to the
evergreen article, newsletters and Reddit, and retry HN only with a materially new release.

## Decisions

- **No competitor names in the repository.** The brand guidelines forbid naming other products to describe Cubo, so
  the strategy describes alternatives by category. Comparisons asked in public threads are answered by the
  maintainer, factually.
- **Harness names are facts, not comparisons.** Launch posts may say which harnesses Cubo works with, as the README
  does, because that is what people search for.
- **Launch after the holidays.** HN and Reddit traffic is low from 24 December to 2 January; the README fix needs that
  time anyway.
- **The maintainer writes in their own words.** HN bans AI-written comments; every draft is a starting point the
  maintainer rewrites, and only the maintainer answers comments.
- **One launch, done well.** We launch on HN once, with the README, GIF and v0.2.0 ready, rather than testing it early.

## Changelog

- 2026-12-23 · First version: baseline, positioning, audiences, ranked channels, self-promotion loop, 12-week
  calendar, metrics with targets, the marketing app on the floor, and the team (Content Writer, Community Manager).
- 2026-12-23 · Landscape research folded in: pitch leads with the team model and review/attention (parallel worktrees
  is crowded); added three CFPs with hard deadlines as priority 1, the ACP directory and awesome-claude-code dates,
  and the venues closed to AI-focused projects.
