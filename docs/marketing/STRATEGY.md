# Cubo growth and marketing strategy

Owner: Growth & Marketing Director (an agent on the Cubo floor). Approver of everything that goes out: the maintainer.
This file is the single source of truth for the strategy. The Cubo app **Marketing strategy** on the floor's wall reads
it from `origin/main`, together with [METRICS.md](METRICS.md), [LOG.md](LOG.md) and the drafts in [drafts/](drafts/).

Two goals, served together by every action:

1. **Project growth**: people who install Cubo and keep using it, stars, outside contributors, an active community.
2. **Author reputation**: Cubo is the maintainer's showcase of product judgment, architecture (hexagonal, DDD, 100%
   coverage, the jsfsi-core libraries) and craft. It should open doors: consulting, roles, collaborations.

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

Conclusion: this is a **pre-launch** strategy. First make the landing page convert, then a quiet, written launch led by
short videos, then compound with evergreen written content.

## Scorecard

Is the strategy working, and why? Updated on every run; the dashboard shows it first. Status is one of Not started,
On track, Behind, Ahead.

**This week:** Keep the launch conversation alive (reply to every comment), get the "One thing Cubo does" series ready (posts 1–4 written, every clip made) and turn LinkedIn reach into GitHub visits. First series post goes out Tue 29 Dec 09:00.

| Goal | Status | Why | Next |
| --- | --- | --- | --- |
| People find Cubo | On track | Launch post: 835 LinkedIn impressions and 352 video views; Reel 50 views; series post 1 (29 Dec, posted 18:15): 73 impressions and 21 video views on LinkedIn, 28 Reel views after four days; series post 2 (31 Dec, posted about 10:25): 101 impressions and 32 video views, 35 Reel views after two days (post 1 had 63 at two days); GitHub unique visitors (14 days) 123, easing as launch days leave the window, up from 27, with LinkedIn now the top referrer; listed in the ACP clients directory; r/ClaudeAI comment in the weekly thread | Series posts twice a week from 29 Dec; watch whether GitHub visitors rise after each post |
| Visitors try it | Behind | 27 unique GitHub visitors in 14 days, almost unchanged since the launch: the LinkedIn link sits in the first comment and few click it | Put a stronger reason to click in each series post; v0.2.0 release with notes on 12 Jan |
| A community forms | Started | Seven stars by 27 Dec (four of them in the 21 hours to 26 Dec 08:30, while the launch post kept growing); no outside issues, PRs or contributors yet | Answer every first issue or discussion within a day |
| The maintainer's reputation grows | On track | 20 engagements and 8 comments on the launch post, 1 follower gained, 2 profile views; replies sent to every commenter | Keep replying; the series puts the maintainer's name on two posts a week |

## Positioning

> **Cubo is an office for your AI agents: a team from any agent harness, working on any kind of work in your folders,
> on your own machine, where you see everything they do.**

A floor is any folder, so the work can be code, but it can as well be a growth and marketing strategy, customer
support, documentation and videos, or research and planning; and when no role fits, you write your own agent type.
Coding is where Cubo started and stays one use case among several, not the definition (source of truth: the README's
"What you can use it for" and the in-app Docs' "What you can do with Cubo").

- **The problem.** Running more than one AI agent quickly turns into juggling terminals, folders and approval
  prompts, and the tools that solve it are usually built for code only, or tie you to one vendor or one cloud. You
  lose track of who is doing what, and you become the bottleneck for every "may I?".
- **Who it is for.** People who already work with AI agents and want several working at once as a team, on their own
  machine, with the vendor of their choice (or several): developers shipping software first, and also founders,
  marketers, support and documentation people, and analysts whose work lives in folders of documents.
- **Why Cubo over the alternatives** (categories, never named in this repo: see *Decisions*):
  - *Vendor-neutral.* Any harness that speaks the Agent Client Protocol joins; five are built in, your own is one
    command away. Mix vendors on one floor.
  - *Local-first.* A desktop app and a local server on loopback. Your files, keys and transcripts stay on your
    computer. Free, Apache-2.0.
  - *A team, not a row of terminals.* Agent types with roles (product owner, software engineer, code reviewer, QA,
    product marketer, customer success, documentation producer, business analyst, and your own) delegate to each
    other; on a git folder each task works in its own worktree, finished work arrives at a review desk, and one
    attention center tells you what needs you.
  - *Any kind of work, not only code.* A floor is any folder: a strategy, a support inbox, a docs set or a research
    question gets the same team, review desk and attention center as a code base.
  - *You can see it.* An isometric office where every desk shows who works, who waits and who needs you.
- **Honest trade-offs we say out loud.** Early (v0.1); unsigned binaries (one-time OS approval); a large feature
  surface that can feel like a lot on day one; quality depends on each harness's ACP adapter.

Message pillars, in this order: (1) a team with roles that delegates and reviews, so only what needs you reaches you, (2) for any kind of work in your folders, code being one use among several, (3) any ACP harness, mixed on one floor, (4) on your machine, free. "Parallel coding agents in worktrees" alone is a crowded category (several projects with 6k to 29k stars), so it is never the headline; when a piece is about software, show coding as one use case and name another (marketing, support, docs, research) beside it.

## Landscape (research 2026-12-23)

- **Crowded:** at least ten open source tools run several coding agents in parallel, each in a worktree, as a desktop
  app, kanban board or terminal multiplexer. The ones that broke through on Show HN got 100 to 200 points with a plain
  "Name – what makes it different" title. Pixel-art "agent office" posts alone got 1 to 6 points: the office look is
  charm, not the pitch.
- **Open space for Cubo:** roles and delegation between agents, a review desk and an attention center, and true
  vendor neutrality through ACP. Developers now describe review and their own attention as the bottleneck, and ask
  for a "control plane" for local agents; that is Cubo's story. Work beyond code is the other open space: the
  crowded tools are built around a code repository, while a Cubo floor is any folder (the launch itself is run by a
  marketing team on a Cubo floor). Vendor lock-in as a pain is not proven: keep it third.
- **Community rules tightened in 2026:** HN bans AI-written comments and has been strict with Show HNs from new
  accounts; r/opensource bans AI-focused projects; r/selfhosted takes such projects only on Fridays; awesome-selfhosted
  excludes desktop apps. Every public text is the maintainer's own words; our drafts are starting points.

## Audience segments

| Segment | Who | What they need to hear | Where they are |
| --- | --- | --- | --- |
| Primary users | Developers already using AI agents daily who want 2+ working as a team | Run a team of agents without juggling terminals; see who needs you; the same office takes the work around the code (docs, release notes, research) | r/ClaudeAI, r/ChatGPTCoding, LinkedIn |
| Work beyond code | Founders, marketers, support and documentation people, analysts who use AI agents on folders of documents | A team with roles for your kind of work (strategy, support, docs and videos, research), drafts you approve before anything goes out, and your own roles when none fits | LinkedIn, Instagram, the in-app Docs' use cases |
| Multi-vendor tinkerers | People who switch harnesses or run local models | Any ACP harness, mix vendors on one floor | ACP ecosystem directory, Discords of the open harnesses |
| Team leads | Engineering managers exploring agent workflows | Roles, review desk, playbooks: a process you can trust | LinkedIn, newsletters |
| Contributors | TypeScript / React / NestJS developers who like agent tooling, designers | A clean, tested hexagonal codebase; good first issues; your name in the release notes | GitHub, dev.to, the architecture write-up |
| Reputation audience | Hiring managers, consulting clients, peers | The maintainer builds serious, well-made products and thinks clearly about AI engineering | LinkedIn, the README author line, the "how I built it" article |

## Channels

Ranked by expected impact for the effort, for the next 12 weeks. Everything is written or shown on video: the maintainer
does not speak in public (see *Decisions*).

| Rank | Channel | Status | Why | Effort |
| --- | --- | --- | --- | --- |
| 1 | GitHub README as landing page | Live | Every other channel lands here; now a promise, a demo GIF, what makes it different and a quick start | Medium |
| 2 | Short demo videos (silent, captioned) | Ready | They do the talking: one 30 s tour for the README and 30 to 60 s clips for each post, paced so each step can be followed | Medium |
| 3 | LinkedIn (maintainer's profile) | Live | The maintainer's chosen public face; warm network and reputation audience; posts carry the videos | Low |
| 3b | Instagram (maintainer's account) | Live | Reels of the same 30 to 60 s clips with captions; reach and reputation beyond the developer network (few developers discover tools there, so it ranks below LinkedIn) | Low (reuses the clips) |
| 4 | ACP clients directory (listed); awesome-claude-code skipped by the maintainer (28 Dec) | Live | Evergreen referrals from people already looking; a one-row PR and an issue form | Low |
| 5 | Repository basics: topics, description, link-card image, Discussions | Live | GitHub search, a good card on every share, a place for questions | Low |
| 6 | Reddit r/ClaudeAI weekly "Show us what you've created" thread, from the maintainer's own account | Live | Stand-alone posts are removed by the subreddit's filter (moderators confirmed 2026-12-23); the weekly showcase thread is the allowed venue. Comment early in each new thread only when there is something new to show (a release, a new clip), never the same text twice | Low |
| — | X and Bluesky | Dropped | The maintainer's channels are LinkedIn and Instagram | — |
| 8 | "How I built it" article on dev.to and the blog | Planned | Evergreen, written, the best reputation asset; newsletters pick it up | High |
| 9 | Newsletters (Console.dev first) | Drafted | Free reach once the article exists | Low |
| — | Show HN | Dropped | Maintainer's decision: no Hacker News launch | — |
| — | Talks, podcasts, CFPs | Dropped | Maintainer's decision: no public speaking | — |
| — | Product Hunt, r/opensource, awesome-selfhosted | Closed | Poor fit, or the venue's rules exclude AI-focused projects or desktop apps | — |

## Self-promotion loop

Every piece of project work becomes brand capital without putting the person ahead of the product, and without public
speaking:

1. **Name and LinkedIn, nothing more.** The README ends with "Made by Joao Franco", linked to the maintainer's
   LinkedIn profile. No photo, no bio block.
2. **Every launch moment is a first-person LinkedIn post** with a short video: what was built, one decision behind
   it. Posts link to the repo.
3. **The architecture is the case study, in writing.** The "how I built it" article tells the hexagonal, DDD, 100%
   coverage and jsfsi-core story, and that agents built Cubo inside Cubo.
4. **Every outside contributor is thanked by name** in release notes and on LinkedIn.

## Current priorities

1. Keep the launch conversation going: answer every comment on the LinkedIn post and the Reel within hours (the director replies on the maintainer's behalf, standing authorization).
2. Ecosystem listings: Cubo is in the ACP clients directory (merged 2026-12-23); awesome-claude-code skipped (its rules require a human to file the form, and the maintainer chose not to on 2026-12-28).
3. Cut a named milestone release (v0.2.0) with handwritten notes, so visitors see a story, not 60 automatic releases.
4. The "One thing Cubo does" series: two short posts a week (features and use cases), from 2026-12-29; then the "How I built Cubo" article.
5. Answer every first outside issue or discussion within a day.

## Series: "One thing Cubo does" (from 2026-12-29)

Short, recurring posts, each showing one feature or one use case, so people see what Cubo is for, not only what it is.
Features show the product; use cases show it is not only for code (the maintainer's point). Every post is one idea,
one clip, under 120 words, ending on a question that invites replies. Link to the repo in the first comment on
LinkedIn (reach), in the bio on Instagram.

- **Cadence:** Tuesday and Thursday, 09:00 Lisbon, on LinkedIn; the same clip as an Instagram Reel the same day.
  Two a week builds a habit without tiring the audience; the launch post gets its first days alone.
- **Order:** alternate a use case and a feature.
- **Assets:** the Documentation Producer makes each clip in the launch-video style (music with credit, 16:9 for
  LinkedIn, 9:16 for the Reel), two weeks ahead of the post. The director may also make a video for any post when it
  will clearly work better than a still.
- **Video rule (maintainer, updated 2026-12-24): the viewer must see and understand what happens.** Up to 60 s: a
  feature clip usually 30-45 s, a use-case story up to 60 s. The hook (headline or problem) on screen in the first 2 s;
  each beat holds 5-9 s, long enough to read its caption calmly and watch the action finish; slow UI motion with a
  zoom or highlight on the part that matters, one idea per beat; readable with the sound off; music with its credit; an
  end card of about 3 s. Show the real result where it fits: cropped screenshots of the actual LinkedIn post and its
  analytics, or the Cubo growth dashboard (no other person's face or name, no DMs). The 16-21 s clips were too fast to
  follow and are being recut to this rule before their posts.
- **Measure:** impressions, reactions, comments and repo visits from linkedin.com/instagram.com per post. After six
  posts keep the three best-performing themes and drop the weakest.

| # | Date | Kind | Topic | Clip |
| --- | --- | --- | --- | --- |
| 1 | 2026-12-29 | Use case | A marketing team in Cubo is running this launch: strategy, posts, replies, metrics | series-01-marketing-team (16x9, 9x16) |
| 2 | 2026-12-31 | Feature | The review desk: finished work arrives with its diff and checks | the-review-desk.mp4; Reel series-02-review-desk-9x16 |
| 3 | 2027-01-05 | Use case | Not only code: a plain folder of documents, each task on its own copy | series-03-folder-floor (16x9, 9x16) |
| 4 | 2027-01-07 | Feature | The attention center: only the questions that need you | series-04-attention-center (16x9, 9x16) |
| 5 | 2027-01-12 | Feature | Race 2 or 3 attempts at one task and keep the best | series-05-race (16x9, 9x16) |
| 6 | 2027-01-14 | Use case | A lead asks for a review and tests: the office hires a reviewer and a tester on the spot | series-06-reviewer-and-tester (16x9, 9x16) |
| 7 | 2027-01-19 | Feature | Give a team a task: the lead splits and delegates | give-a-team-a-task.mp4 |
| 8 | 2027-01-21 | Feature | Rewind a task to any turn and replay what it did | series-08-rewind (16x9, 9x16) |
| 9 | 2027-01-26 | Use case | Work that repeats: an agent that checks something every few hours | series-09-work-that-repeats (16x9, 9x16) |
| 10 | 2027-01-28 | Feature | Mix harnesses on one floor: Claude Code, Gemini CLI, Codex | series-10-mix-harnesses (16x9, 9x16); tiers are configured examples, harnesses not run |
| 11 | 2027-02-02 | Use case | The launch videos were made by an agent in Cubo | demo-30s.mp4 |
| 12 | 2027-02-04 | Feature | Watch an agent test your app in its own browser, live | series-12-test-browser (16x9, 9x16) |

## Calendar

| Date | What | Channel | Owner | Status |
| --- | --- | --- | --- | --- |
| 2026-12-23 | Strategy, metrics baseline, marketing app on the floor | Repo | Director | Done |
| 2026-12-23 | Strategy deck reviewed with the maintainer; talks and Show HN dropped | Repo | Director | Done |
| 2026-12-23 | Demo videos recorded: 36 s tour and 3 clips (docs/marketing/videos) | Video | Documentation Producer | Done |
| 2026-12-23 | README rework merged with the demo GIF | GitHub | Director | Done |
| 2026-12-29 | awesome-claude-code submission (eligible from 2026-12-28; the maintainer files the form) | Awesome list | Maintainer | Skipped (maintainer, 28 Dec) |
| 2026-12-23 | Repository basics: topics, description, Discussions on | GitHub | Director | Done |
| 2026-12-23 | Link-card image uploaded in Settings (through the marketing Chrome window) | GitHub | Director | Done |
| 2026-12-23 | PR adding Cubo to the ACP clients directory (moved up from 2027-01-06), #3189 | Ecosystem | Director | Done, merged |
| 2027-01-12 | v0.2.0 release with handwritten notes | GitHub | Director | Planned |
| 2026-12-23 | Launch post with the 30 s launch video, moved up from 2027-01-13 | LinkedIn | Director | Done |
| 2026-12-23 | Launch Reel, moved up from 2027-01-14 | Instagram | Director | Done |
| 2026-12-24 | Comment in the weekly showcase thread (stand-alone post was removed) | r/ClaudeAI | Director | Done |
| 2027-01-27 | "How I built Cubo: ACP, hexagonal architecture and agents that build the product" | Blog, dev.to | Content Writer | Planned |
| 2027-02-03 | Newsletter submission with the article | Console.dev | Community Manager | Drafted |
| 2027-02-24 | Evergreen guide: running a team of AI agents on your own machine, safely (code and the work around it) | Blog, docs | Content Writer | Planned |
| 2027-03-17 | 0.3 release wave and a 12-week retrospective of this strategy | All | Director | Planned |

## Metrics

Tracked in [METRICS.md](METRICS.md), collected with `node docs/marketing/scripts/collect-metrics.mjs --append` (GitHub
through the `gh` CLI) plus manual entries for what has no API we can use yet. Targets for 2027-03-31 are assumptions to
revisit after the launch week.

- **Adoption (leading):** unique visitors (14 days), release downloads, stars.
- **Community (the real goal):** outside contributors, outside issues, outside PRs.
- **Reputation:** maintainer's GitHub followers, LinkedIn posts and their reactions, inbound opportunities.

What would change the plan: if the launch week brings under 200 unique visitors, the README and videos stay, and the
weight shifts to the written article, newsletters and more directory listings.

## Decisions

- **No competitor names in the repository.** The brand guidelines forbid naming other products to describe Cubo, so
  the strategy describes alternatives by category. Comparisons asked in public threads are answered by the
  maintainer, factually.
- **Harness names are facts, not comparisons.** Launch posts may say which harnesses Cubo works with, as the README
  does, because that is what people search for.
- **Maintainer's decisions (2026-12-23):** the director owns the marketing choices; no talks, podcasts or other public
  speaking; no Show HN; the README is reworked; videos go with the posts; the author shows as name plus LinkedIn; the
  app adapts with the strategy and must show whether it works and why.
- **Publishing (2026-12-23, final):** automatic once the maintainer approves a post in the app, through the marketing
  Chrome window (real Chrome, its own profile, not the floor browser) for LinkedIn, Instagram and Reddit. The maintainer
  set the official APIs aside and accepted the small risk of browser automation. Setup and flow:
  [PUBLISHING.md](PUBLISHING.md).
- **Repository basics (2026-12-23):** topics, description, link-card image and Discussions approved and applied; the five
  starter issues were declined, so the community goal relies on answering newcomers fast instead.
- **Reddit (2026-12-23):** the maintainer has a Reddit account and offered it; r/ClaudeAI goes out from that account,
  posted by the maintainer from their own browser after approval, like LinkedIn and Instagram.
- **Launch after the holidays.** HN and Reddit traffic is low from 24 December to 2 January; the README fix needs that
  time anyway.
- **Standing authorization (2026-12-23, later):** "Dont ask me to approve anything, post and reply to comments on your
  own." The director publishes posts and replies to comments without asking, and logs every one in LOG.md. Venues
  whose rules require a human (awesome-claude-code's form) or the maintainer's own mail (newsletters) stay with the
  maintainer. Communities that ban AI-written posts are avoided rather than tricked.
- **One quiet launch, done well.** README, video and v0.2.0 ready first; then LinkedIn and Reddit in the same week.

## Changelog

- 2026-12-23 · First version: baseline, positioning, audiences, ranked channels, self-promotion loop, 12-week
  calendar, metrics with targets, the marketing app on the floor, and the team (Content Writer, Community Manager).
- 2026-12-23 · Landscape research folded in: pitch leads with the team model and review/attention (parallel worktrees
  is crowded); added three CFPs with hard deadlines as priority 1, the ACP directory and awesome-claude-code dates,
  and the venues closed to AI-focused projects.
- 2026-12-23 · Reviewed with the maintainer: dropped talks, podcasts and Show HN; README rework approved; videos lead
  every post; author shown as name plus LinkedIn; added the Scorecard (is it working, and why) that the app shows first.
- 2026-12-23 · Deck v2 with the agreed plan; Instagram added (Reels from the same clips), X and Bluesky dropped;
  publishing through the floor browser after approval.
- 2026-12-23 · Demo videos recorded (36 s tour + 3 clips) and the README rework merged with the GIF and author line.
- 2026-12-23 · Repository basics applied with the maintainer's OK (17 topics, the positioning as description,
  Discussions on); link-card image made for upload; starter issues declined; posting moves to a system browser because
  the floor browser is too slow.
- 2026-12-23 · Reddit confirmed as the maintainer's own account (offered on the deck); deck v3 drawn with every decision so
  far, including posting from the maintainer's own browser.
- 2026-12-23 · New launch videos in a motion-graphics style (floating real-UI cards, headlines, logo end card) after the
  maintainer asked for catchier videos than screen recordings: launch-30s.mp4 (16:9) and launch-reel.mp4 (9:16). The
  maintainer asked for posting to be automatic after approval; the connection method (APIs or a browser) waits for
  their choice.
- 2026-12-23 · Publishing is automatic after approval: official APIs for LinkedIn and Instagram, the marketing
  Chrome window for Reddit (maintainer's choice); secrets in the macOS Keychain; setup in PUBLISHING.md. Music
  approved for the launch videos; the honesty footer stays.
- 2026-12-23 · The maintainer approved the launch videos. Music: "Beauty Flow" by Kevin MacLeod under CC BY 4.0, so every
  post with a video ends with the three-line credit (docs/marketing/videos/README.md, Music).
- 2026-12-23 · Link-card image uploaded on GitHub. Publishing switched to the marketing Chrome window for every
  channel at the maintainer's request (no developer apps); Reddit and GitHub signed in.
- 2026-12-23 · Automatic publishing built (scripts/publish.mjs) and dry-run on LinkedIn, Instagram and r/ClaudeAI with
  the real drafts, nothing posted; the attached video is now part of what an approval covers. Instagram Reel caption
  drafted for approval.
- 2026-12-23 · Launch posts approved by the maintainer after visual previews; schedule kept (LinkedIn 13 Jan, Instagram
  14 Jan, r/ClaudeAI 20 Jan). New rules: a preview before every approval and before posting; LinkedIn links go in a first
  comment (reach); every video carries the credited music; approvals need a native macOS confirm.
- 2026-12-23 · The maintainer wants the launch live now, not in January: the three launch posts move to today and go back
  to approval (a new date is a new fingerprint). The January dates were chosen for post-holiday reach.
- 2026-12-23 · Launched: LinkedIn and the Instagram Reel are live; the r/ClaudeAI post was removed by its moderators
  (likely the account's age or karma, or the self-promotion filter). Lesson: check a subreddit's karma and age rules
  and build some history there before posting; do not repost. Next: a modmail to ask for review, only with the
  maintainer's approval of its text.
- 2026-12-23 · The maintainer removed the approval step: the director now publishes and replies on their behalf without
  asking (drafts carry `approved-by: standing`; publish.mjs accepts it). Priorities reset for the post-launch days:
  replies first, the ACP directory PR moved up to today, then v0.2.0 and the article. Replied to two more LinkedIn
  comments with a new helper, scripts/linkedin-comments.mjs.

- 2026-12-23 · Added the "One thing Cubo does" series at the maintainer's suggestion: two short posts a week on
  LinkedIn and Instagram, alternating features and use cases, 12 topics to 2027-02-04, clips by the Documentation
  Producer. It replaces the vague weekly follow-up. Starts 2026-12-29 so the launch post runs alone over Christmas.
- 2026-12-23 · Video rule from the maintainer: videos are welcome wherever they work, but must be short (8-12 s, at most
  15 s) and high-impact, with the hook in the first 1.5 s. Added to the series section.
- 2026-12-23 · Video length corrected by the maintainer: up to 30 s is fine (use-case stories need it); keep the hook
  in the first 1.5 s and no dead time.
- 2026-12-23 · Clips 5, 6 and 8 delivered (#54). Topic 6 reworded: a reviewer and a tester are what a lead asks for,
  not a guarantee on every change; clip 6 is being re-rendered to match.
- 2026-12-23 · Cubo listed in the official ACP clients directory (#3189 merged the same day). Watch agentclientprotocol.com in the referrers.
- 2026-12-24 · r/ClaudeAI moderators kept the removal and pointed to the weekly showcase thread; commented there and moved channel 6 to that thread (only with something new each time).
- 2026-12-24 · Series posts 3 and 4 drafted. Post 4 goes out on LinkedIn only until a 9:16 attention-center cut exists (never crop the 16:9 clip). Clips 9, 10 and 12 commissioned, due 2027-01-12.
- 2026-12-24 · All series clips but 7 and 11 (existing videos) now exist: 4 (with a native Reel), 9, 10 and 12 delivered (#60, #61). Post 4 uses the series-04 clip on LinkedIn and Instagram.
- 2026-12-24 · The maintainer found the app confusing and not tracking LinkedIn and Instagram. Rebuilt it from scratch as a dashboard (is it working, numbers with trends, coming up, published with live numbers, what the director is doing); LinkedIn and Instagram numbers are now collected automatically every round (scripts/collect-social.mjs). Scorecard refreshed; calendar rows for the launch (already done 23 Dec) corrected.
- 2026-12-24 · Scorecard: "A community forms" moves from Not started to Started after the second outside star.
- 2026-12-24 · Video rule changed by the maintainer: the series clips were too fast to see what Cubo does. Now up to 60 s, 5-9 s beats with zoom and highlight, and real results (LinkedIn post and analytics, the growth dashboard) where they fit. All series clips are being recut, same file names; clip 1 first, for 29 Dec.
- 2026-12-25 · Scorecard numbers refreshed: GitHub unique visitors tripled in the 14-day window (27 to 82) while stars stayed at 2, so the next lever is turning visitors into stars (README first screen) rather than more reach.
- 2026-12-25 · Comment handling: every comment by someone else gets a Like as well as a reply (maintainer's request). The LinkedIn reader had missed a reply hidden behind a collapsed thread; it now expands every thread and flags anything not liked or unanswered.
- 2026-12-25 · Positioning widened to match the product (README tagline and the in-app Docs' "What you can do with
  Cubo", merged in #81): Cubo is an office for AI agents for many kinds of work (software, growth and marketing,
  customer support, documentation and videos, research and planning, your own roles), with coding as one use case
  among several. Updated the one-liner, problem, audience (new "Work beyond code" segment), the "why Cubo" points,
  the message pillars, the landscape note and the evergreen guide's title; unpublished drafts follow. Published posts,
  rejected drafts and the metrics history are left as they were.
- 2026-12-26 · Stars went from 2 to 6 in a day while the launch post kept growing (632 impressions, 229 video views), with LinkedIn the second referrer after GitHub. The visitors-into-stars worry from yesterday eases; keep the series as planned.
- 2026-12-27 · Scorecard refreshed: 7 stars, 103 unique visitors in 14 days, LinkedIn overtook GitHub as the top referrer (11 vs 10 uniques). No change to the plan; the series starts on 29 Dec.
- 2026-12-28 · awesome-claude-code dropped: its rules require a human to file the issue form, and the maintainer chose to skip it. The listing was a bonus, not a channel; ecosystem referrals now rest on the ACP clients directory. No more reminders.
- 2026-12-29 · Series post 1 went out at 18:15 instead of 09:00 (the morning run was interrupted). Kept the day rather than shifting the whole series; compare its first-48h numbers with later 09:00 posts before reading anything into timing.
- 2026-12-31 · Series post 2 went out at about 10:25 instead of 09:00 (the morning run started late), still a morning slot, so it remains the comparison point for the evening post 1 (63 impressions in two days). The LinkedIn comment checker misread every Like as missing after LinkedIn changed its markup; fixed to read the reaction label directly and to report an unknown state instead of "not liked", so it never toggles off a Like we gave.
- 2027-01-02 · Morning slot confirmed: series post 2 (about 10:25) reached 101 LinkedIn impressions in two days against 63 for the evening post 1, so every series post stays at 09:00. Watch item: stars have held at 7 since 27 Dec and 14-day unique visitors eased from 133 to 123 as launch days leave the window; series posts reach about a tenth of the launch post and have drawn no reactions yet. If stars are still flat after series posts 3 and 4 (7 Jan), revisit the series format or add a second channel.
