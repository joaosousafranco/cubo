---
name: marketing-social-post
description: Write a social post, launch post or submission for Cubo as an approval-ready draft in docs/marketing/drafts/, in the exact format the marketing app shows under Pending approvals. Use for any text meant to go out on HN, Reddit, X, Bluesky, LinkedIn, Mastodon, dev.to, newsletters or CFPs.
---

# Marketing social post

Every piece of text that will go out in the maintainer's name is a draft file first. Nothing is published until the
maintainer approves that exact text (in the marketing app or in chat), and a changed draft needs approval again.

## File

`docs/marketing/drafts/<YYYY-MM-DD>-<channel>-<slug>.md`, where the date is the proposed publication date.

```markdown
---
title: Short name for the approval list
channel: Hacker News | Reddit r/<sub> | X | Bluesky | LinkedIn | Mastodon | dev.to | Newsletter <name> | CFP <event>
proposed: 2027-01-13 08:30 US Eastern
status: pending-approval
headline: The title field, only for venues that have one (HN, Reddit, dev.to, newsletters, CFPs)
link: https://github.com/joaosousafranco/cubo
notes: One line for the maintainer, not published (why this venue and time, rules checked)
---
The exact text to publish, nothing else. For a thread, separate posts with a line holding only <!-- next -->
```

`status` is one of `draft` (not ready), `pending-approval` (shown in the app), `approved`, `published`, `rejected`.
Only `pending-approval` drafts show under Pending approvals.

## Rules for the text

1. **Lead with the problem or the demo**, never with adjectives. No "revolutionary", "game-changer", "supercharge",
   "seamless", emojis as bullets, or hashtags beyond one or two where the venue expects them.
2. **First person, the maintainer's voice**: plain, specific, a little dry. Say what it does, what it does not do yet,
   and one honest trade-off (early, unsigned binaries, large surface).
3. **Respect the venue**: check its current self-promotion rules before writing and note them in `notes`. HN: the title
   starts "Show HN: ", no superlatives, the text says what it is, why you made it, and invites feedback. Reddit: follow
   the subreddit's flair and ratio rules, disclose that you are the author.
4. **Facts only**: every claim matches the README or the running app. Harness names are fine as "works with" facts;
   never compare Cubo with another named product in the post.
5. **Fit the length**: X 280 characters a post, Bluesky 300, LinkedIn up to about 1,300 characters before "see more"
   matters, HN text 4 to 8 short paragraphs.
6. **Privacy**: no email address, phone or private detail of the maintainer; links only to the repo, the docs and
   the maintainer's public profiles when the strategy says so. The repository is public: in drafts, notes and
   `LOG.md` never write the name or handle of a person who commented or replied ("a commenter"), nor the
   maintainer's account handles other than the LinkedIn profile in the README (Instagram links as
   `https://www.instagram.com/reel/<code>/`).

## After writing

Add a line to `docs/marketing/LOG.md` (`delivered`), then the director reviews it against
`docs/marketing/STRATEGY.md`. Publishing happens only after approval, with the approved text unchanged; then set
`status: published` and add the post's link to the *Published* list in `LOG.md`.
