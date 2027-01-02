# Cubo growth metrics

The numbers that say whether [the strategy](STRATEGY.md) works. Automatic rows come from
`node docs/marketing/scripts/collect-metrics.mjs joaosousafranco/cubo --append`, which reads
GitHub through the `gh` CLI's own sign-in, and `node docs/marketing/scripts/collect-social.mjs --append`, which reads
LinkedIn post analytics and Instagram Reels through the marketing Chrome window. Traffic numbers are GitHub's rolling 14-day window. "Outside" excludes the
owner, collaborators, bots and the maintainer's other accounts.

The maintainer's other accounts, excluded from outside numbers, are read from the Keychain item `github-exclude`
(comma-separated logins; see PUBLISHING.md), never written here.

## Targets

| Metric | Key | Goal | Source | Baseline | Target | Why it matters |
| --- | --- | --- | --- | --- | --- | --- |
| Stars | stars | growth | GitHub API | 0 | 300 | Social proof and GitHub search ranking |
| Unique visitors, 14 days | uniques14d | growth | GitHub traffic API | 27 | 1500 | Whether launches and links bring people to the landing page |
| Release downloads, total | downloads | growth | GitHub releases API | 262 | 2500 | People who try it (includes updates; read the trend, not the total) |
| Outside contributors | outsideContributors | growth | GitHub contributors API | 0 | 5 | The real sign of a living project |
| Outside issues | outsideIssues | growth | GitHub issues API | 0 | 25 | Users who care enough to report or ask |
| Outside PRs | outsidePrs | growth | GitHub issues API | 0 | 8 | Contributors in the making |
| Maintainer GitHub followers | authorFollowers | reputation | GitHub users API | 15 | 60 | Reputation carried beyond this repo |
| LinkedIn impressions, all Cubo posts | linkedinImpressions | reputation | LinkedIn post analytics (collect-social.mjs) | 0 | 15000 | Whether the posts reach the maintainer's network and beyond |
| LinkedIn engagements, all Cubo posts | linkedinEngagements | reputation | LinkedIn post analytics (reactions + comments + reposts + saves) | 0 | 500 | Whether people care enough to react, comment or share |
| LinkedIn followers gained from Cubo posts | linkedinFollowersGained | reputation | LinkedIn post analytics | 0 | 50 | Reputation that lasts beyond one post |
| Instagram Reel views | instagramViews | reputation | Instagram Reels grid (collect-social.mjs) | 0 | 5000 | Whether the clips reach people beyond the maintainer's network |
| Inbound opportunities | inbound | reputation | Manual (maintainer tells the director) | 0 | 3 | The point of the reputation goal: work, roles, collaborations |
| Mentions by others | mentions | growth | Manual (search) | 0 | 10 | Word of mouth: posts, newsletters, videos we did not write |

Targets are for 2027-03-31.

## Snapshots

| Date | Stars | Forks | Views 14d | Uniques 14d | Downloads | Outside contributors | Outside issues | Outside PRs | Author followers |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-23 | 0 | 1 | 201 | 27 | 262 | 0 | 0 | 0 | 15 |
| 2026-12-24 | 2 | 1 | 231 | 27 | 378 | 0 | 0 | 0 | 15 |
| 2026-12-25 | 2 | 1 | 339 | 82 | 409 | 0 | 0 | 0 | 15 |
| 2026-12-26 | 6 | 1 | 370 | 93 | 494 | 0 | 0 | 0 | 15 |
| 2026-12-27 | 7 | 1 | 390 | 103 | 514 | 0 | 0 | 0 | 15 |
| 2026-12-28 | 7 | 1 | 402 | 108 | 677 | 0 | 0 | 0 | 15 |
| 2026-12-29 | 7 | 1 | 398 | 117 | 785 | 0 | 0 | 0 | 15 |
| 2026-12-30 | 7 | 1 | 392 | 126 | 815 | 0 | 0 | 0 | 15 |
| 2026-12-31 | 7 | 1 | 383 | 128 | 841 | 0 | 0 | 0 | 15 |
| 2027-01-01 | 7 | 1 | 362 | 133 | 883 | 0 | 0 | 0 | 15 |
| 2027-01-02 | 7 | 1 | 301 | 123 | 902 | 0 | 0 | 0 | 15 |

## Social snapshots

Totals over every published post, from `node docs/marketing/scripts/collect-social.mjs --append` (LinkedIn post analytics, Instagram Reels). Engagements are reactions + comments + reposts + saves.

| Date | LinkedIn impressions | LinkedIn video views | LinkedIn engagements | LinkedIn followers gained | Instagram views | Instagram likes | Instagram comments |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-24 | 411 | 127 | 19 | 1 | 39 | 1 | 0 |
| 2026-12-25 | 494 | 158 | 23 | 1 | 40 | 1 | 0 |
| 2026-12-26 | 632 | 229 | 31 | 1 | 44 | 1 | 0 |
| 2026-12-27 | 726 | 288 | 33 | 1 | 44 | 1 | 0 |
| 2026-12-28 | 753 | 305 | 33 | 2 | 45 | 1 | 0 |
| 2026-12-29 | 787 | 333 | 35 | 2 | 47 | 1 | 0 |
| 2026-12-30 | 842 | 349 | 36 | 2 | 72 | 2 | 0 |
| 2026-12-31 | 894 | 367 | 40 | 2 | 78 | 2 | 0 |
| 2027-01-01 | 975 | 392 | 40 | 2 | 106 | 2 | 0 |
| 2027-01-02 | 1009 | 405 | 40 | 2 | 113 | 2 | 0 |

## Manual

Values that have no API we can use yet. Each row is the running total on that date.

| Date | Key | Value | Note |
| --- | --- | --- | --- |
| 2026-12-23 | linkedinPosts | 0 | Baseline |
| 2026-12-23 | linkedinReactions | 0 | Baseline |
| 2026-12-23 | instagramViews | 0 | Baseline |
| 2026-12-23 | inbound | 0 | Baseline |
| 2026-12-23 | mentions | 0 | Baseline: no outside mentions found |
| 2026-12-24 | linkedinPosts | 1 | Launch post, 347 impressions, 3 outside comments |
| 2026-12-24 | instagramViews | 35 | Launch Reel DhS2gbjI0zs, views shown on the profile grid |
| 2026-12-24 | mentions | 1 | Listed in the ACP clients directory (agentclientprotocol.com) |

## Referrers (latest 14 days)

As of 2027-01-02:

- linkedin.com: 12 unique
- github.com: 13 unique
- com.linkedin.android: 2 unique
- teams.public.onecdn.static.microsoft: 2 unique
