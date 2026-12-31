# Competitor analysis: Grok Bot (SpaceXAI)

Write step of the "Competitor analysis" playbook, by the product owner, on **2026-12-25**.
Built on the research notes in [grok-bot-notes.md](grok-bot-notes.md). Source tags (S1–S5 vendor, R1–R8 reviews) and
Cubo feature ids (FEATURES / ROADMAP) point there and to `docs/FEATURES.md` and `docs/ROADMAP.md`.
**Status:** draft for the user's approval. Nothing here is decided or published.
**Check again:** 2027-03-25. The product ships several changes a week and its price has changed since August (S5, R2, R4).

---

## 1. Summary

**What it is.** Grok Bot sells "AI teammates" to business teams in support, finance and sales (S1). The bots work
inside Slack and Teams, join video calls, and use a cloud computer with a browser, so they can work in apps that
have no API. You can teach a bot a task by recording yourself doing it once. Bots remember past work, run on schedules
or when an event comes in, hand work to each other, and ask before actions you list in plain language (S1, S3). It runs
only on Cursor-hosted machines (R1, R6, R7). It comes with the $30 to $200 a month plans, and earlier reviews quoted
$120 to $300 (S2, R2, R5).

**How it compares.** Grok Bot and Cubo both offer a team of AI agents with roles that pass work to each other. Their
first buyers differ. Grok Bot sells to business teams who live in chat apps. Cubo is for one person who works in
folders on their own machine. Grok Bot does not compete with Cubo for the coding job: that sits in its sibling product
(R7).

**The main finding.** Every review we read criticises Grok Bot on **trust**: the bots share one cloud machine, memory
can't be read, usage limits aren't published, you can't choose the model, and trained bots can't be exported (R1–R5).
Cubo already answers each of these: it is local, open source, works with any harness and model, shows every step
with a replay, and has a review desk. That is our clearest message against it.

**What to bring in.** Grok Bot does three things better that our users would value. It hands control back to the
person when it hits a login wall. It learns a task from being shown it once. And it offers a catalogue of ready-made
bots. Section 6 ranks eight ideas. **Recommended first:** (1) make it plain in the UI that the floor notebook can be
read and edited, and (2) agents that notice deterministic work, turn it into scripts with the tools installed, and
propose tools to install when one is missing (opening 9). **Dropped (the user's call, 2026-12-25):** "teach by
showing", replaced by opening 9: rather than learning from a recording, agents should work out what is deterministic
and script it. **Not now (the user's call, 2026-12-25):** the login hand-back, because it is not the time for Cubo to deal with
sign-ins or remote execution. **Dropped (the user's call, 2026-12-25):** a gallery of starter teams, because Cubo
already sets up the team for each task from the task and the floor's context, so a catalogue to pick from adds little.

**What to avoid.** Its consumer features (travel, shopping, health; S5) and its shared cloud machine. Reviewers distrust
both, and neither fits our users' jobs.

**Confidence.** Medium. All evidence comes from the vendor or from reviewers paid by affiliates or placements. We found
no first-hand user comments and did not sign up (notes §6).

---

## 2. Comparison

| Job | Grok Bot | Cubo | Who leads |
| --- | --- | --- | --- |
| A team of role-based agents that pass work to each other | Bots message and trigger each other; a "Chief of Staff" bot (S3) | Agent types, sub-tasks, a director who watches the floor (FEATURES C, F, R13c) | Even |
| Choose the AI vendor and model | No model choice; the model isn't named (R4, R5) | Any ACP harness (Claude Code, Gemini CLI, Codex, OpenCode, Goose, custom), a model per task (FEATURES Q) | **Cubo** |
| Data stays on your machine | No: cloud only, no on-premises option (R1, R6, R7) | Local server on `127.0.0.1`, desktop app (README) | **Cubo** |
| Price | $30–$200/month, earlier $120–$300; no published limits or spend cap (S2, R2, R4, R5) | Free, Apache-2.0; the user pays for their own harness (README) | **Cubo** |
| See every step the agent took | "Your team sees every step" (S1); audit log and action recording only on Enterprise (S3) | Full transcript (tool calls, diffs, thoughts, cost), with a Turns tab and replay (FEATURES Q, ROADMAP 3.2) | **Cubo** |
| Review finished work before it lands | Not observed beyond approval check-ins (S1) | Review desk with summary, checks, diff and line comments (README) | **Cubo** |
| Approvals before risky actions | Rules in plain language, checked by a review agent; Enterprise "Ask first" (S1, S3) | Run modes, an autonomy dial per floor, guard rails, attention center (FEATURES H, M, R9) | Even (theirs is easier to write) |
| Memory of how the team works | Per bot and shared; can't be read or corrected (S3, R4) | Floor notebook, proposed and approved, readable (FEATURES R15) | **Cubo** |
| Work on schedules or events | Self-set schedules, event triggers, 50 routines per bot (S3, S5, R1) | Schedules, file changes, failed checks, inside office hours (FEATURES N, R11) | Grok Bot (events from apps) |
| Use websites with no API | Cloud computer and browser with saved logins (S1, S5) | Floor browser with persistent sign-ins and the `web` tool (FEATURES K4, K5) | Even |
| Hand control back at a login wall | Hands the desktop back for a CAPTCHA or two-factor login, and asks for secrets in a secure form (S3) | Live floor browser pane exists (K4); secrets are typed in a dialog (L23); no hand-back flow | **Grok Bot** |
| Teach a task by showing it once | Record a task of up to ~10 min (S1, S3, R4) | Skills written by hand or "with an agent" (FEATURES L22) | **Grok Bot** |
| Ready-made bots or teams | Marketplace with 97 bots (S4) | The team is set up for each task from the task and the floor's context; built-in types and skills, git registries per floor (FEATURES L3, L6, L11) | Even (different answers to the same need) |
| Work from Slack, Teams or calls | Yes (S1, S5) | No; the office calls no chat service itself (ROADMAP "No vendor or company services") | **Grok Bot** (by design for Cubo) |
| Phone and watch | iOS, Apple Watch (S1, S5) | Browser console with `--host` for remote use (FEATURES Q) | **Grok Bot** |
| Roles and sharing across a company | Owners, Managers, Collaborators; sharing across the organization (S3) | One local user | **Grok Bot** (not our buyer) |
| Keeps working with the laptop closed | Yes, in the cloud (R1, R2) | No: runs while the machine runs | **Grok Bot** (the trade-off of being local) |
| Linux and Windows | No Linux desktop app (R1) | Windows, macOS, Linux (README) | **Cubo** |
| Release pace | 16 changelog entries in three weeks (S5) | — | Grok Bot |

---

## 3. Grok Bot's strengths (what it does well)

1. **It works where people already talk.** Slack, Teams, video calls, the phone and the watch come first on its page
   (S1, S5). Nobody has to open a new app.
2. **Teach by showing.** Recording a task once is the feature reviewers praised most (R4: "genuinely good design").
3. **It works in apps with no API.** A real browser on its own computer, with saved logins (S1). Reviewers name this
   as a reason to choose it (R1, R2, R3, R5).
4. **Approval rules anyone can write.** You list what needs a yes ("sending, spending, deleting, publishing") in plain
   words, and a review agent checks them (S1, S3). R1 calls the guidance "unusually concrete".
5. **A large catalogue.** 97 ready-made bots, added with one click (S4).
6. **It keeps working when you disconnect,** in the cloud (R1, R2).
7. **It ships fast.** The changelog moves almost daily (S5), and the entry price fell "from $200 to $20 in fifteen days"
   (R4).

## 4. Grok Bot's weaknesses (what reviewers criticise)

1. **Security.** All of a person's bots share one machine and its sessions. The docs warn "Do not use separate Bots as
   a security boundary", and deleting a bot leaves its files and logins behind (R1, R3, R4, R5). Reviewers also raise
   prompt injection and handing over live business credentials (R1, R2).
2. **Opacity.** You can't read or correct memory, and the model isn't named (R4, R5).
3. **Cost you can't predict.** No published allowance and no spend cap: "an hourly routine can use a week's allowance
   in a day" (R1, R4, R5).
4. **Lock-in.** It runs only in the cloud, you can't export trained bots, and you can't choose the model (R1, R4, R5).
5. **Reliability.** It is a beta with no uptime commitment. It stalls on UI changes, login walls and rate limits, and
   it may "report incomplete work as finished" (R1, R2, R3: unattended reliability 2.8/5).
6. **A thin audit trail.** Only 20 run records are kept per routine, which "may be insufficient as a compliance audit
   trail" (R1).
7. **Losing focus.** Recent entries add restaurants, flights, health and shopping (S5). Our guess (notes I4): it is
   widening into a consumer assistant.

## 5. Cubo's position

- **Defend:** local and private, any harness and model, free and open source, the full transcript and replay, the
  review desk, and Linux and Windows. Each one answers a criticism above, so these belong in our message.
- **Accept, by design:** no chat-app presence built in, no cloud execution with the laptop closed, no company roles.
  Each would break a stated principle (ROADMAP "No vendor or company services"; the local, single-user office) or
  serve a buyer we don't target.
- **Close the gap:** agents that script deterministic work and propose the tools for it, approval rules in plain words, a notebook that shows it can be read and
  edited, and possibly triggers from connector events. See below. (The login hand-back is parked; ready-made teams
  are dropped because Cubo sets up the team from the task.)

---

## 6. Openings for Cubo, ranked

Method: value against effort, with fit to our principles as a gate. Effort is a rough size (S, M, L) from what already
exists. It is not an estimate from the engineers. "Fit" checks the rules in `CLAUDE.md`: harness-neutral, no office
scripting language, no vendor services.

| Rank | Opening | Value | Effort | Fit | Builds on | Recommendation |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | **Hand-back at a login wall.** When an agent in the floor browser hits a CAPTCHA, two-factor login or a password field, it raises a hand in the attention center. The hand opens the live browser pane for the user, and the agent carries on when the user is done. | High: answers the top reliability criticism (R3) and keeps secrets out of the transcript | S–M | Good: the office's own browser and tools | K4, K5, attention center, L23 | **Not now:** the user decided on 2026-12-25 that it is not the time for Cubo to handle sign-ins or remote execution |
| 2 | **Show that memory is visible and editable.** In the UI and the in-app Docs, say that every notebook entry can be read, edited and removed. | Medium: a direct contrast with "opaque memory" (R4) | S | Good | R15 | **Do next** (UI text and Docs; a small build) |
| 3 | **A gallery of starter teams.** A curated starter registry (for example a support desk, release notes, competitor watch), each team installed in one click. | High: answers the marketplace and speeds up the first run | M | Good: git registries, no hosted store | L3, L6, L11 | **Dropped:** the user decided on 2026-12-25 that it adds little, because Cubo already sets up the team for each task from the task and the floor's context |
| 4 | **Teach by showing.** Record a run in the floor browser (and later the terminal), then turn the recording into a draft skill in the workshop. | Very high: the feature reviewers praised most, and our biggest gap | L | Good, if the draft is a normal skill any harness can read | K4, K5, L22 | **Dropped:** the user decided on 2026-12-25 it is not worth it now; replaced by opening 9 |
| 5 | **Approval rules in plain words.** Write a guard rail as a sentence ("ask before sending an external email or spending money"), checked by a reviewer agent next to the run modes. | Medium: makes guard rails easier to set up | M | Check: it must stay a sentence an agent reads, not a rule language | M, H, R9 | **Plan**, after a design note from the tech lead |
| 6 | **Triggers from connector events.** Start an automation when a connector reports an event, next to the schedule, file-change and failed-check triggers. | Medium | M | **Open question:** the office must receive events without calling vendor services itself | R11, connectors | **Needs a decision** |
| 7 | **Reach the office from where you are.** An opt-in relay of attention-center items and task replies to a chat the user picks. | Medium for our buyer | M | **Conflicts** with the ROADMAP rule unless the user adds it as a connector | Connectors, apps | **Needs a decision.** Our assumption: never built in. At most a documented recipe with a user-added connector |
| 8 | **A dated, sourced comparison** ("your agents, your machine, your model") for the README or the site | Medium (marketing) | S | **Check:** `CLAUDE.md` says not to name another product in docs. A comparison that names it may need an exception or a version without names | This document | Hand to marketing **only after the user approves** |
| 9 | **Agents turn deterministic work into scripts, and propose the tools.** Agents notice work a program does exactly, especially when it repeats across tasks, and write a kept script with the tools already installed, without being asked. When a tool is missing (for example `jq`, `pandoc`), they propose installing it, with the install command for the user's system and a check that it is the real package; the user approves and the agent installs it with its own tools. A *Tools for scripts* list shows what is on the machine, and every new task starts with it. | High: deterministic, cheaper and repeatable runs, the user's preferred answer to "teach by showing" | M | Good: the office still runs no script and adds no scripting language; agents use their harness's tools | R21, R22 (`scripts_propose`, Scripts tab) | **Next.** Installing a tool is a supply-chain risk: the approval, package check and where it installs are trade-offs to put to the user in the requirements |

**Don't do:** consumer-assistant features, a shared cloud machine for agents, or company roles and sharing for now.
**Not now:** handling sign-ins (opening 1) or remote execution (the user, 2026-12-25).

---

## 7. Decisions (the user, 2026-12-25)

1. **Build all of:** 2 (visible notebook), 9 (agents script deterministic work and propose tools), 5 (approval rules in
   plain words) and 6 (connector event triggers).
2. **Connector events (opening 6):** yes. Automations also keep their schedule trigger, as today.
3. **Chat relay (opening 7):** no. It stays as it is today.
4. **Naming competitors (opening 8):** no. Published material does not name Grok Bot. If a comparison is ever
   published, it describes "cloud AI teammates" without naming the product.
5. **Parked or dropped:** 1 (not the time for sign-ins or remote execution), 3 (teams are set up automatically),
   4 (replaced by 9).
6. **Approval rules (opening 5):**
   - The reviewer runs on the office harness at the Standard tier.
   - Its timeout is 30 s, and on failure it falls back to asking the user (B, C).
   - Its cost gets no line of its own on the Usage page.
   - The unused "outside" dial row (C-7) is fixed first, as a separate change.
   - The director, triage and staffing calls are not looked at.
7. **Tool installs (opening 9):**
   - Tools are checked for and installed in the system.
   - Each OS uses its package manager when there is one, falling back to the OS's own package file: on Debian apt, else a
     .deb; on macOS brew, else a .dmg. Cubo searches for the best one to use.
   - Every install needs the user's approval.
   - Versions are shown.
   - Shipped as PR #86 (S1): agents propose scripts on their own.
8. **Connector events (opening 6):** they come in through A, a local event endpoint on this computer.
9. **After the security reviews** (09- and 06-threat-model.md, both private):
   - **The approval key:** approvals need a key that only the console holds, paired with a one-time code. Agent tools
     refuse the office's own address.
   - **Opening 9:** every recommendation is accepted.
     - Package files come only from Cubo's list, signed or pinned.
     - v1 takes .dmg and .msi, with no .deb. Windows uses winget first, then .msi.
     - Agents can't type into the user's terminal tabs.
     - Global installs are blocked, and sudo is blocked by a limit the user can switch off.
   - **Opening 6:** every recommendation is accepted.
     - An automation with an event trigger runs all its rounds in careful mode.
     - Remote images in replies show as links, and the console gets a Content-Security-Policy.
     - Only digests of event secrets are stored.
     - Allow rules cover reads only in event rounds.

## 8. Limits of this analysis

- All evidence is from the vendor or from reviewers paid by affiliates, placements or their own competing product. We
  have no first-hand user voice (notes §1, §6).
- We did not use the product. Its behaviour, annual prices, whether marketplace bots cost money, and the product video
  are unchecked (notes §6).
- R6, R7 and R8 were seen only in search summaries.
- Effort sizes are the product owner's rough reading, not engineering estimates.

## 9. Sources

All read on 2026-12-25 by the business analyst. Full list with notes on how far to trust each:
[grok-bot-notes.md §1](grok-bot-notes.md#1-sources-all-read-2026-12-25).

- S1 Product page: https://grok.com/product/bot
- S2 Pricing: https://grok.com/pricing
- S3 Guides: https://grok.com/guides/bot, https://grok.com/guides/bot/grok-bot-101, https://grok.com/guides/bot/grok-bot-for-admins
- S4 Marketplace: https://grok.com/marketplace
- S5 Changelog: https://grok.com/product/changelog
- R1 The Rundown: https://www.therundown.ai/tools/grok-bot
- R2 MakerStack: https://makerstack.co/reviews/grok-bot-review/
- R3 Kompozy: https://kompozy.io/reviews/grok-bot
- R4 Focused Sketchup: https://focusedsketchup.com/blog/grok-bot-puts-your-ai-teammates-on-one-computer/
- R5 101 AI Tools: https://101aitools.com/guides/reviews-grok-bot
- R6 Roo newsletter (summary only): https://roo.beehiiv.com/p/grok-bot-cursor-infrastructure
- R7 Wikipedia (summary only): https://en.wikipedia.org/wiki/Grok_Build, https://en.wikipedia.org/wiki/SpaceXAI
- Cubo: `README.md`, `docs/FEATURES.md`, `docs/ROADMAP.md`
