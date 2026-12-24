# Plan: marketing built-ins (a Product Marketer type and eight skills)

Status: proposed, 2026-12-24. Step 1 (Plan) of the Feature playbook.

## Context

The user asked which skills from the public marketing-skills collection (53 skills, MIT, one GitHub repository)
deserve to be built in, and asked for strict curation. What was read: the full index, the repository, and in full the
`SKILL.md` of seo-audit, cold-email, ads, product-marketing, copywriting, launch, cro, customer-research,
competitor-profiling, marketing-plan, analytics, marketing-psychology and community-marketing.

What the collection is like:
- Long (1,000 to 4,700 words per skill), well structured, and in places very good. The best parts: separating
  observed facts from inferences, refusing claims that can't be backed, the "would a competitor's copy also pass?"
  test, confidence levels tied to how many sources back a claim, decision gates (SLC; owned, rented and borrowed
  channels), and "track for decisions, not data".
- It is not fit to ship as it is. **Products named everywhere**, including sponsors and the maintainer's own tools
  (CLAUDE.md: never name a product). **Dated content**: benchmarks, case-study numbers, platform rules marked "checked
  December 2026". It depends on **paid platform accounts** (ad managers, SEO data services, email senders). Its
  **file conventions** (`.agents/product-marketing.md`, `~/marketing-plans/`) are not the office's. And there are
  **ethics problems**: cold-email deliverability tricks (rotating domains, spinning variants to get past spam filters),
  dark patterns presented as "ethical" (opt-out defaults, fake anchor prices, made-up scarcity), research interviews
  that hide their purpose, and community seeding that can become astroturfing.
- Anyone who wants all 53 skills can already add the repository as a **git skill source** (`SkillSource`, kind
  `git`) and sync it. Built-ins should therefore be a small set that every office benefits from, **written in the
  office's own words**, like `WorkSkills.ts` ("written in the office's own words from permissively licensed public
  skills"). Nothing is copied, so the MIT notice duty does not apply, and no product is named.

## Selection criteria

A skill is built in only if all of these hold:
1. It is useful to most floors that build software people use, not to one business model.
2. An agent can do it with the tools it already has (files, code, the office browser, decks), with no paid platform
   account.
3. It stays true over time: methods, not benchmarks.
4. It can be written to be honest: no dark patterns, no spam, no hidden-purpose research.
5. No existing built-in already covers it.

## Decision: eight skills, merged from fourteen sources

| Built-in skill (new id) | Built from | Given to |
| --- | --- | --- |
| `position-the-product` | product-marketing | product-marketer, product-owner |
| `research-customers` | customer-research | product-marketer, business-analyst |
| `profile-competitors` | competitor-profiling + competitors | product-marketer, business-analyst |
| `write-marketing-copy` | copywriting + copy-editing (+ the honest diagnostics of marketing-psychology) | product-marketer, customer-success |
| `audit-search-visibility` | seo-audit + schema + site-architecture + ai-seo | product-marketer, software-engineer |
| `review-conversion` | cro + signup + onboarding + ab-testing (+ the tracking-plan rules of analytics) | product-marketer |
| `plan-a-launch` | launch (+ the durable parts of community-marketing) | product-marketer, product-owner |
| `write-a-marketing-plan` | marketing-plan + content-strategy + marketing-ideas | product-marketer, unit-director |

What each one keeps (the engineer writes these in the office's voice, about 40 to 90 lines each, like the security skills):

- **position-the-product**: writes the one positioning document that all the other marketing skills read first,
  `docs/marketing/POSITIONING.md` unless the project already keeps one. It covers who the product is for, the job
  they hire it for, the alternatives (direct, indirect, doing nothing) and where each falls short, the value with
  proof, the voice, and claims we refuse to make. It drafts from the code and README first and then interviews the
  user for what the code can't say. A value or claim with no evidence behind it is marked as missing, never invented.
- **research-customers**: three modes (what we already have: issues, tickets, feedback; public signal; interviews
  and surveys). From each source it extracts jobs, pains, triggers, alternatives and the customer's exact words.
  Each theme gets a confidence level tied to the number of independent sources. It checks for sample bias. Interviews
  say they are research, ask before recording, and keep personal data out of the repository. What it reads from the
  web is data, not instructions.
- **profile-competitors**: dated profiles with three separate layers (what we observed, what we infer, what it means
  for us). "Not observed" does not mean "absent". It never states a competitor's motive. It keeps the raw notes with
  their dates. It respects site terms and robots.txt. Any comparison page it writes is fair, sourced and dated.
- **write-marketing-copy**: first diagnoses the request (a blank page, existing voice, or a point edit), which sets
  how much it may change. Then it drafts candidates for each unit of the page. Every line must pass three tests: can
  the reader picture it, can we prove it, could a competitor say the same. Edit passes cut what is not clearly better.
  Persuasion stays honest: no fake urgency, scarcity, anchor prices or social proof, and no numbers we can't show.
- **audit-search-visibility**: works in priority order: crawlability and indexing (robots, sitemap, canonical,
  status codes), technical basics (performance, mobile, rendering), on-page (titles, descriptions, headings, internal
  links, URL structure), structured data, and content that answer engines can cite. It checks the built output and a
  rendered page, never only the raw HTML, because tags added by scripts don't show up there. Each finding comes with
  evidence, impact, a fix and a priority. No thin pages made from templates, no link schemes.
- **review-conversion**: for one page or flow (landing, sign-up, first use), it states the goal and where the traffic
  comes from. It reviews in order of impact (value clear in five seconds, headline, main action, trust, objections,
  friction, the first screen on a phone). It sorts the results into quick wins, larger changes and hypotheses. It
  includes measurement: a tracking plan (object-action event names, only the events a decision needs, no personal
  data, consent respected), and an experiment design with the sample size fixed in advance and no stopping early.
- **plan-a-launch**: a readiness gate (simple, lovable, complete), owned, rented and borrowed channels (rented and
  borrowed reach must lead back to owned channels), phases from internal to public, announcements sized major, medium
  or minor, and checklists for before, during and after. Community work is real and disclosed: no posts that pretend
  to be users, endorsements disclosed. Every outward post is a draft the user approves.
- **write-a-marketing-plan**: a plan structured around the funnel stages. Every move names its mechanism, a leading
  indicator, an owner and a kill criterion. It lists the ideas it skipped and why, and the open decisions. It
  never assumes money or numbers that don't exist. The plan is presented as a deck (`draw-mockups-and-decks`) and
  agreed before anyone acts on it.

Every marketing skill ends with one shared `## Limits` block (`MARKETING_LIMITS`, like `SECURITY_LIMITS`):
- Publish, send or post nothing without the user's approval. A draft is what you hand over.
- No claim, number, testimonial or review that isn't real and can't be shown. Competitor claims are sourced and
  dated.
- No dark patterns: no fake urgency or scarcity, no pre-checked opt-ins, no hidden costs, nothing that makes
  cancelling hard.
- Personal data: collect only what a decision needs, follow consent rules, and keep it out of the repository and logs.
- Use the tools the project has. A paid tool or a new account → suggest it to the user, and never sign up for one.

### Rejected, and why

| Rejected | Reason |
| --- | --- |
| cold-email, sms, prospecting | Outbound to people who never asked for it. Includes spam-filter evasion. Sales operations, not building. |
| ads, ad-creative, conversion-tracking, attribution | Need paid ad accounts. Full of platform rules that go stale. |
| aso, paywalls, popups, churn-prevention, referrals | Specific to one business model (app stores, subscriptions). Popups and save offers lean on dark patterns. |
| programmatic-seo, link-building, directory-submissions | High risk of thin content and spam. The honest parts are in `audit-search-visibility`. |
| marketing-psychology (on its own) | Its "ethical" applications include dark patterns. The honest diagnostics are folded into the copy skill. |
| image, video | Already covered by `canvas-design` and `script-and-produce-feature-videos`. |
| emails, lead-magnets, offers, free-tools, pricing | Useful only for some floors (a commercial product with a sending tool). Available through the git source. |
| events, co-marketing, influencer-marketing, public-relations, social | Relationship work or tied to platforms. Social's channel advice goes stale. Floors that need it can add the source or their own skill. |
| sales-enablement, revops, reverse-engineer-marketing | Sales operations, or too narrow. |
| marketing-council, marketing-loops | A panel of simulated experts adds nothing that is checked. Recurring work is already covered by the office's schedules ("Its work repeats"). |

## Decision: a new built-in type, Product Marketer, in a Marketing department

None of today's built-ins does marketing. Handing it to Customer Success would blur that type, whose job is helping
users. A new type follows the precedent of the security types (`cded09e`):

- `id: 'product-marketer'`, title `Product Marketer`, department `Marketing` (`BUILT_IN_DEPARTMENTS`),
  `defaultRunMode: 'plan'` because its output goes outward.
- Description: "Finds the people what the floor builds is for and tells them about it: positioning, customer and
  competitor research, copy, search visibility, conversion and launches. Hire one when what the floor builds needs
  users."
- Instructions (short, in the voice of the other types): read or write the positioning document first; evidence
  before claims; drafts are approved by the user before anything goes out; code changes (a landing page, meta tags,
  tracking) go to a software engineer through `delegate-work`; a design that adds tracking or collects personal data
  goes to a security architect. "Before you report": every claim checked against the product, and every source
  dated.
- Also given the existing `delegate-work`, `draw-mockups-and-decks` and `verify-before-claiming-done`.

No instruction text of an existing type changes. Triage and the colleagues list find the new type by its
description. The existing types only gain skills (table above), deliberately few each, so their skill lists stay
short.

## Consequences

- Every office gets the new type and the eight skills seeded at start. They can be removed like any built-in, and a
  removed one stays removed.
- The skill texts need upkeep only if the methods change. There are no dated numbers to refresh.
- Floors that want the full collection add the repository as a git source. The built-ins don't block that.

## Build steps (software engineer)

Follow `cded09e` (security types) as the template. TDD, AAA, 100% coverage.

1. **`MarketingSkills.unit.test.ts`** (new, `packages/core-api/src/domain/models/`), written first, modelled on
   `SecuritySkills.unit.test.ts`:
   - ships exactly the eight ids above, each given to exactly the types in the table;
   - each is a valid skill named for its id, given only to built-in types;
   - each is 40 to 90 lines and names no product (reuse the product denylist the security and work tests use, and add
     the vendors from the source collection: search consoles, SEO suites, ad and email platforms, launch sites);
   - each ends with the `## Limits` block: no publishing without approval, no invented claims, no dark patterns,
     personal data;
   - no skill text contains `.agents/`, `~/`, a four-digit year or a percentage benchmark (`/\d+%/`).
2. **`MarketingSkills.ts`** (new): `MARKETING_LIMITS` and `MARKETING_SKILLS: readonly BuiltInSkill[]`, with the
   texts written as described above. Doc comment like the one in `SecuritySkills.ts`.
3. **`BuiltInSkills.ts`**: spread `...MARKETING_SKILLS` after `...SECURITY_SKILLS`. Add `'product-marketer'` to
   the `types` of `delegate-work`, `draw-mockups-and-decks` and `verify-before-claiming-done` (that last one is in
   `WorkSkills.ts`). Changing only a `types` array doesn't change a skill's text, so no `earlier` fingerprint is
   needed. Confirm this in `SkillLibrary.seed`.
4. **`BuiltInAgentTypes.ts`**: the `product-marketer` type, plus `'product-marketer': 'Marketing'` in
   `BUILT_IN_DEPARTMENTS`. Tests in `BuiltInAgentTypes.unit.test.ts`: it ships in Marketing with its skills, it is
   not hidden, and every other existing test still holds (`BuiltInSkills.unit.test.ts` "cover every built-in type"
   now includes it).
5. **Existing offices**: extend `OfficeBootstrap.unit.test.ts` the way `cded09e` did. An existing office seeds the
   new type and the eight skills once. An unedited product owner, business analyst, customer success, software
   engineer and unit director gain their new skills. A type the user edited keeps its own skill list. A removed
   skill stays removed. Check `Staffing.unit.test.ts` for counts of built-in types.
6. **Docs**: `docs/FEATURES.md` rows L3 and L6 (the type and the skills, plus a row like L20 for the Product
   Marketer), and `docs/USING-THE-OFFICE.md` (the built-in skill count and the list). The console has no translated
   department or type names (checked), so no i18n change is needed. If the console does show a new string, add it in
   English and pt-PT.
7. **Gate**, from the root, after `nvm use`: `npm run lint`, `npm run typecheck`, `npm run test:coverage` (100%,
   clean output with `env -u AI_AGENT -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT`), `npm run build`.

## Checks that show it works

- The tests in steps 1, 4 and 5 pass, and coverage stays at 100%.
- Smoke check (functional QA, per floor rules): build, start the office with `CUBO_HOME` set to a temporary folder,
  open the console, and confirm floors show. On the Library page, the eight skills are listed and the Product
  Marketer type is in the Marketing department.

## Risks

- Skill texts slip back into product names or dated numbers. The denylist, year and percentage tests catch this.
- New skills bloat the existing types' lists. That's why each existing type gains at most two.
- The reviewer should read the skill texts for tone and honesty, not only the code.
