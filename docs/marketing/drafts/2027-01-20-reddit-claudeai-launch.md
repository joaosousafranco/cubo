---
title: r/ClaudeAI launch post
channel: Reddit r/ClaudeAI
proposed: 2026-12-23 13:00 Europe/Lisbon
status: published
published: 2026-12-23 https://www.reddit.com/r/ClaudeAI/comments/1yrt2t1/i_built_a_free_desktop_app_where_claude_code/ (removed by the r/ClaudeAI moderators shortly after posting)
approved: dfd347a6986c
headline: I built a free desktop app where Claude Code agents work as a team (product owner, engineer, reviewer, QA)
link: https://github.com/joaosousafranco/cubo
media: docs/marketing/videos/launch-30s.mp4
flair: Built with Claude
notes: Upload docs/marketing/videos/launch-30s.mp4 with the post; the music credit at the end is required by its CC BY 4.0 licence. Checked 2026-12-23 in the subreddit itself: a flair is required and "Built with Claude" exists; rule 7 asks that a showcase helps educate and inspire, rule 9 asks for the relevant flair. Rewrite in your own words (AI-written posts get called out), disclose authorship as below, attach the demo GIF, and answer comments personally.
---
Disclosure: I am the author. Cubo is free and open source (Apache-2.0), and there is nothing to buy.

I use Claude Code every day, and once I had more than one session going I became the bottleneck: several terminals, several branches, permission prompts arriving from all sides, and finished work piling up for me to check. So I built Cubo, a desktop app where Claude Code agents work as an office on your own machine.

How it feels with Claude Code:

- Claude Code comes bundled, through the ACP adapter, and uses your own Claude sign-in. Install the app, open a project folder, and you can hire agents straight away.
- Agents have roles. Ten agent types are built in, including Product Owner, Tech lead, Software Engineer, Code Reviewer and Automation QA. A task to build or fix something goes to the product owner, who settles the requirements and hands code, tests and review to the others through the office's MCP tools.
- Each task works in its own git worktree, so agents do not step on each other.
- You see every transcript, plan, tool call and diff live, and you can steer or interrupt an agent mid-turn.
- Run modes (careful, plan first, balanced, autopilot) decide how much an agent does without asking. What the mode does not cover reaches you as a question.
- Finished work arrives at a review desk: a summary, your project's checks and the diff with line comments. You merge, open a PR or keep the branch.
- One attention center collects everything that needs you, across all your projects.

It is not Claude-only: any harness that speaks the Agent Client Protocol can join, and you can mix them on one floor. Everything runs on loopback; your code and transcripts stay on your computer.

Honest trade-offs: it is v0.1 and early. The binaries are unsigned, so macOS and Windows ask for a one-time approval on the first start (the README has the steps). And there is a lot in it; it can feel like much on day one.

Most of Cubo was built by Claude Code agents working inside Cubo.

I would like to hear what you think of the team model, and what got in your way in the first ten minutes.

https://github.com/joaosousafranco/cubo

Music in the video: Beauty Flow by Kevin MacLeod (incompetech.com)
Licensed under Creative Commons: By Attribution 4.0
https://creativecommons.org/licenses/by/4.0/
