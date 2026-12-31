# Competitor notes: Grok Bot (SpaceXAI)

Research step of the "Competitor analysis" playbook. Read on **2026-12-25** by the business analyst.
Public sources only. Each part is kept in three layers: **Observed** (what a source says, with its link), **Inferred**
(our guess, marked as one, with the reason), and **What it means for Cubo**.
"Not observed" means we found no mention. It does not mean the feature is missing.
**Check again:** 2027-03-25. The product changes almost daily (see the changelog below), and reviewers disagree on its price.

---

## 1. Sources (all read 2026-12-25)

| # | Source | Kind | Notes on trust |
| --- | --- | --- | --- |
| S1 | https://grok.com/product/bot | Vendor product page | Marketing claims |
| S2 | https://grok.com/pricing | Vendor pricing | Annual prices and the full 36-row table were not captured |
| S3 | https://grok.com/guides/bot (index), https://grok.com/guides/bot/grok-bot-101 (dated 2026-09-11), https://grok.com/guides/bot/grok-bot-for-admins (dated 2026-11-30) | Vendor docs | Most concrete vendor source |
| S4 | https://grok.com/marketplace | Vendor marketplace | — |
| S5 | https://grok.com/product/changelog ("Updated Dec 20, 2026") | Vendor changelog | Only entries from 2026-11-30 on were shown |
| R1 | https://www.therundown.ai/tools/grok-bot (reviewed 2026-08-31) | Review/directory | Membership upsell; the most detailed on security |
| R2 | https://makerstack.co/reviews/grok-bot-review/ (tested 2026-08-13) | Review | Paid placements and affiliate links disclosed. Score 7.0/10 |
| R3 | https://kompozy.io/reviews/grok-bot (verified 2026-08-13) | Review by a vendor | Pitches its own product. Score 3.2/5 |
| R4 | https://focusedsketchup.com/blog/grok-bot-puts-your-ai-teammates-on-one-computer/ (2026-10-15) | Opinion blog | Affiliate links; the author sells an alternative stack |
| R5 | https://101aitools.com/guides/reviews-grok-bot (undated, updated after 2026-09) | Directory | Sponsored listings |
| R6 | https://roo.beehiiv.com/p/grok-bot-cursor-infrastructure | Newsletter | Seen only in a search summary; not read in full |
| R7 | https://en.wikipedia.org/wiki/Grok_Build, https://en.wikipedia.org/wiki/SpaceXAI | Encyclopedia | Seen only in a search summary |
| R8 | https://blog.buildfastwithai.com/grok-bot-review, https://www.taskade.com/blog/grok-bot-explained, https://hokai.io/hub/agents/grok-bot, https://www.conv.news/story/3000036981 | Other reviews and news | Listed by search; not read |

Cubo side: `README.md`, `docs/FEATURES.md`, `docs/ROADMAP.md` in this repository.

**User voice caveat:** we found **no first-hand user comments**. All five reviews we read contain none. A search summary
mentions Hacker News comments about handing credentials to an agent and about how a company under the owner's control
handles data, but we found no primary thread. Treat user sentiment as second-hand.

---

## 2. Observed

### What it is and who it is for
- Tagline: "AI teammates that get work done." "Bots work with your entire team, know your business, take initiative,
  and come back with finished work." (S1)
- Aimed at business teams. Its calls to action are "Contact Sales", "Get a demo" and "Talk to our team", and it has
  Business, Enterprise and Startups pages. It names three areas: Support, Finance & Ops and Sales. (S1)
- Example bots: Support Bot, Invoice Bot, Payment Bot, Quote Bot, Sales Outbound, Talent Scout, Paid Media, Expense
  Manager, Bug Reproduction, Chief of Staff. (S1)
- Coding: the product page lists no coding feature. The closest is Bug Reproduction, which "drops a repro pack". (S1)
  Coding sits in the sibling product **Grok Build**, which is what the Cursor app was renamed on 2026-11-30. (R7, search summary)
- It is launched and run by the Cursor team on Cursor-hosted machines, and the security docs say there is no
  on-premises option. (R6, R7, search summaries; R1: retention "follows Cursor's terms")

### Features (vendor claims)
- **Where it works:** "Bots work right in Slack and Teams, like any teammate." Bots join Google Meet, Zoom or Teams
  calls, "listen in, jump into the chat… and follow through after." (S1) A Teams channels entry is dated 2026-12-18. (S5)
- **Its own computer:** "Every Bot has its own computer." Bots use apps and websites "just like you would, even the
  hard-to-navigate ones" (Zendesk, Gmail and Salesforce are shown). (S1) R1, R3, R4 and R5 report that all of a
  person's Bots **share one** cloud computer, and quote the docs: "Do not use separate Bots as a security boundary."
- **Teach by showing:** "Show your Bot a workflow once. It remembers the steps and does them on its own after that." (S1)
  You teach it "by recording a task or by writing a prompt". (S3) R4 says a recording can be up to ten minutes long.
- **Initiative:** "Bots notice what's coming up and suggest what they can take on"; they "check in when your approval
  is needed." (S1)
- **Memory:** "Bots keep context from conversations, learn how your team works, and suggest ways to improve themselves."
  (S1) Team Bots build shared memory; suggested changes wait for an owner or manager to approve them; what a bot learns
  about one person "stays in that person's chats." (S3 admins) R4 says memory "cannot be read or corrected".
- **Many bots:** "Bots bring in other Bots when they need help, and your team sees every step." (S1) "Bots can message
  each other and trigger each other"; a bot can ask a "Chief of Staff bot" for a judgment call. (S3 101)
- **Schedules and events:** "A bot can set its own schedule or listen for events from other apps." (S3) "Routines can
  start when an event comes in" (2026-11-30). (S5) R1 reports a limit of 50 routines per Bot, with only 20 run records
  kept per routine.
- **Approvals:** "You choose which actions need a yes, like sending, spending, deleting, and publishing." (S1) Rules are
  written in plain language; a separate review agent "can allow, block, or escalate to you". (S3) Enterprise adds
  "Enforce Auto-review" and "Ask first" rules (external emails, payments, production deployments). (S3 admins)
  "auto-approve" entry dated 2026-12-11. (S5)
- **Human hand-back:** a bot hands the desktop back to you for a CAPTCHA or a 2FA login, or sends "a secure form for a
  password or an API key." (S3)
- **Integrations:** "the same MCP servers, plugins, and skills as Cursor"; built-in OAuth connectors that admins
  provision, each person using their own accounts (S3). Connector entries for QuickBooks, Search Console and Teams are
  dated 2026-12-02. (S5)
- **Roles and sharing:** Team Bots have Owners, Managers and Collaborators; sharing goes to a team or the whole
  organization; "Auto-add" places a bot in members' sidebars. (S3 admins, S5 2026-12-10)
- **Audit:** Enterprise has an Audit Log filtered to Grok Bot, and "Action Recording" with OpenTelemetry export. (S3 admins)
- **Marketplace:** "97 ready-made Bots from the Grok Bot team and the people who use it", in categories: Grok Bot Team 58,
  Sales 23, Marketing 27, Personal 17, Engineering 8, Product 8, Design 6, Operations 6, Recruiting & People 2. Listings
  have an "Add" button and show no price. (S4)
- **Clients:** "Grok Bot is on macOS, iOS and Marketplace." (S1) There is an Apple Watch app (2026-12-15). (S5) R1 says
  there is no Linux desktop app.
- **Recent pace (S5):** 16 Bot changelog entries between 2026-11-30 and 2026-12-20. Beyond work features, many are
  consumer ones: restaurant booking, flight search, Apple Health, spending cards, an in-chat cart. Bots can "build and
  publish web apps from your chat" (2026-12-14).

### Claimed results (vendor, not verified)
- "94% of tickets solved without a human"; invoice to paid went from "10 days" to "30 minutes"; a quote went from
  "3 days" to "Under 3 minutes". (S1)

### Price
- Vendor page (S2): Free $0, Plus $8, **Premium $30**, Super $100, Ultra $200 a month. Grok Bot is listed from Premium
  up: "Included with Premium, Super, and Ultra plans, and available for teams and enterprises." (S1) The vendor
  publishes no number of bots, compute hours or seats; there are only usage multipliers (4x, 15x and 50x of Plus). (S2)
  A changelog entry mentions usage cards with "Request higher limit". (S5)
- Reviews disagree. R2 and R5 (August–September) say access was limited to SuperGrok Heavy ($300), Cursor Ultra ($200)
  or Cursor Teams Premium ($120/seat). R1 and R4 say SuperGrok ($30) and Cursor Pro ($20) include it. R4 says the entry
  price fell "from $200 to $20 in fifteen days". R2 calls $120/seat "two to six times the sticker price" of Manus, Lindy
  or ChatGPT agent mode.

### What reviewers praise
- "The most convincing execution of the AI-teammate idea so far" (R2). "A compelling early attempt to turn AI agents
  into durable teammates" (R1).
- Work keeps going in the cloud after you disconnect; it can use apps that have no API; it remembers across sessions;
  bots work in parallel (R1, R2, R3, R5).
- One bot per job, teaching by recording, and routines kept apart from skills: "genuinely good design" (R4).
- The vendor's guidance on approvals and stale data is "unusually concrete" (R1).

### What reviewers criticise
- **Security:** the Bots share one machine and its sessions; "Deleting a Bot does not remove shared-computer files or
  browser sessions" (R1, R3, R4, R5). Prompt injection (R1). Live credentials to business systems need "a security
  review most teams have not done yet" (R2).
- **Reliability:** an early beta with no uptime commitment (R2). Browser agents "stall on UI changes, login walls, and
  rate limits" (R3, unattended reliability 2.8/5); computer-use loops are slow (R5); bots may "report incomplete work as
  finished" (R1).
- **Cost:** the allowance is not published and there is no spend cap; "an hourly routine can use a week's allowance in a
  day" (R4, R5, R1).
- **Lock-in and data:** no model choice (R5); no export of trained bots when you cancel (R4); cloud storage is required
  (R1); 20 run records kept "may be insufficient as a compliance audit trail" (R1).
- **Opacity:** the model is not named (R4); memory can be neither read nor edited (R4).
- Verdict lines: "a smart idea on the wrong infrastructure" (R4); "The entry fee is brutal and it is still early beta" (R2).

### Alternatives reviewers name beside it
- Manus, Lindy, ChatGPT agent mode (R2); Kompozy pitches itself (R3). We did not profile them.

---

## 3. Inferred (our guesses, each with its reason)

- **I1. Grok Bot and Cubo serve different first buyers.** Grok Bot sells to business functions (support, finance,
  sales) in chat apps they already use. Cubo sells to an individual maker who works in folders on their own machine.
  *Reason:* S1's examples and sales calls to action, against Cubo's README. Overlap is the shared idea of "a team of AI
  agents with roles."
- **I2. "Teammate where you already chat" is their main pull.** *Reason:* Slack/Teams/meetings lead S1, and the
  changelog adds chat surfaces often (Teams channels, Apple Watch, iOS).
- **I3. Trust is their weakest point and Cubo's natural strength.** *Reason:* every review we read raises the shared
  machine, opaque memory, unpublished limits or data terms. Cubo is local, open source, multi-vendor, with a transcript
  of every step.
- **I4. The product is widening toward a consumer assistant.** *Reason:* in S5, restaurant, flight, health and shopping
  entries appear beside work ones. We do not know why.
- **I5. Pricing is still moving.** *Reason:* sources from August to December give different entry plans.

---

## 4. Side by side (jobs our users hire for)

| Job | Grok Bot (evidence) | Cubo (evidence) |
| --- | --- | --- |
| A team of role-based agents that pass work to each other | Yes: bots trigger and message each other, Chief of Staff bot (S3) | Yes: agent types, sub-tasks, a director who watches over the floor (FEATURES C, F, R13c) |
| Choose the AI vendor and model | Not observed; "No model choice" (R5); model not named (R4) | Yes: Claude Code, Gemini CLI, Codex, OpenCode, Goose and custom harnesses over ACP; a model per task (FEATURES Q) |
| Runs on your own machine, your data stays local | No: Cursor-hosted only (R6/R7 summary, R1) | Yes: `127.0.0.1` server, desktop app (README) |
| Price | $30–$300/month, or $120/seat (S2, reviews disagree) | Free, Apache-2.0 (README); the user pays their own harness |
| See every step the agent took | "your team sees every step" (S1); admin Audit Log and Action Recording on Enterprise (S3) | Full transcript: tool calls, diffs, thoughts, cost; Turns tab with replay (FEATURES Q, ROADMAP 3.2) |
| Approvals before risky actions | Plain-language rules, a review agent, Enterprise "Ask first" (S1, S3) | Run modes, autonomy dial per floor, guard rails, attention center (FEATURES H, M, R9) |
| Review finished work before it lands | Not observed beyond "check in when your approval is needed" (S1) | Review desk with summary, checks, diff and line comments (README) |
| Work on schedules or events | Self-set schedules, event triggers, routines (S3, S5) | `schedule` tool for repeats; automations on schedule, file change or failed check, inside office hours (FEATURES N, R11) |
| Remember how the team works | Memory per bot and shared Team-Bot memory; changes wait for an owner's approval (S1, S3) | Floor notebook, proposed by people and approved (FEATURES R15) |
| Use websites with no API | Cloud computer with its own browser, kept sign-ins (S1, S5 "saved logins") | Floor browser with persistent sign-ins; `web` tool (FEATURES K4, K5) |
| Teach a workflow by showing it once | Yes: record a task, up to ~10 min (S1, S3, R4) | Not observed: skills and agent types are written as text, by hand or "with an agent" (FEATURES L22) |
| Work from Slack / Teams / meeting calls | Yes (S1, S5) | Not observed; the roadmap says the office calls no chat vendor service itself (ROADMAP line 44); reachable only through a connector |
| Mobile / watch | iOS, Apple Watch (S1, S5) | Not observed; the browser console with `--host` for remote use (FEATURES Q) |
| Ready-made bots/teams to install | Marketplace with 97 bots (S4) | Built-in agent types and skills; git registries of skills and types per floor (FEATURES L3, L6, L11) |
| Roles and sharing across a company | Owners/Managers/Collaborators, org sharing (S3) | Not observed: one local user |
| Linux | No desktop app (R1) | Yes (README) |

---

## 5. What it means for Cubo

**Where Cubo is stronger (and should say so):** local and private, free and open source, any vendor and model, a full
transcript and replay, a review desk for finished work, Linux and Windows. Each of these answers a criticism that
reviewers made of Grok Bot (shared cloud machine, unpublished limits, no model choice, lock-in, opaque memory).

**Where Grok Bot is stronger:** it meets people in Slack, Teams, meetings and on the phone; it learns a workflow by
being shown it; it has a large marketplace of ready-made bots; it keeps working with your laptop closed; it handles
team roles and sharing; and it ships very fast.

**Ideas worth bringing to Cubo (candidates for the product owner; none is decided):**
1. **Teach by showing.** Record a run of the floor browser (or terminal) and turn it into a skill draft in the workshop.
   It builds on the floor browser (K4/K5) and "Write with an agent" (L22). This was the feature reviewers praised most.
2. **A gallery of ready-made teams and agent types.** A curated starter registry (support desk, release notes,
   competitor watch…) installed with one click on top of git registries (L11). It answers the marketplace without a
   hosted store.
3. **Talk to the office from where you are.** An optional connector (or app) that relays attention-center items and
   task replies to a chat the user picks, kept vendor-neutral and opt-in. **Open question:** does this conflict with the
   ROADMAP rule that the office never calls a chat service itself? (Our assumption: only through a user-added
   connector, never built in.)
4. **Event triggers for automations.** Start a task when a connector reports an event, beside the existing schedule,
   file-change and failed-check triggers (R11).
5. **A visible, editable memory.** We already have the notebook (R15). Make it plain in the UI and the docs that every
   memory can be read, edited and removed, as a direct contrast with the "opaque memory" criticism.
6. **Plain-language approval rules.** Let a guard rail be written as a sentence ("ask before sending an external email
   or spending money"), checked by a reviewer agent, beside the run modes.
7. **Hand-back for logins.** When an agent in the floor browser hits a CAPTCHA or 2FA, raise a hand in the attention
   center that opens the live floor browser for the user, and ask for secrets in a secure dialog (as L23 does).
8. **Positioning, not a feature:** a dated, sourced comparison ("your agents, your machine, your model") for the README
   or the site. It needs the user's approval before anything is published.

**Avoid:** consumer-assistant features (shopping, travel, health), which are off our users' jobs; and a shared cloud
machine, which is what reviewers distrust.

---

## 6. What we could not check

- Annual prices, the full plan comparison table, and the Teams/API pricing tabs (S2 was not expanded).
- Whether marketplace bots are free (no price is shown).
- The real behaviour of the product (we did not sign up; no account was used).
- First-hand user comments (no primary Reddit or Hacker News thread was found).
- R6, R7 and R8 were seen only in search summaries.
- The product video on S1.
