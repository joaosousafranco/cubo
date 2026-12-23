---
title: Show HN launch post
channel: Hacker News
proposed: 2027-01-13 08:30 US Eastern
status: rejected
headline: "Show HN: Cubo – Coding agents from any ACP harness, working as a team"
link: https://github.com/joaosousafranco/cubo
notes: REJECTED 2026-12-23: no Show HN, by the maintainer's decision. HN bans AI-written posts and comments and is strict with new-account Show HNs - rewrite this in your own words before posting, post from your own established account, and answer every comment personally all day. Submit as a link post to the repo with this text; README landing, demo GIF and v0.2.0 must be live first. Rules checked against the brief (Show HN prefix, no superlatives); re-read news.ycombinator.com/showhn.html on the day.
---
Cubo is a free, open-source desktop app (macOS, Windows, Linux) where coding agents work as a team on your own machine. You open a project folder as a floor, hire agents into departments and give them tasks. An isometric office shows who is working, who is waiting and who needs you.

I built it because running more than one coding agent made me the bottleneck. Starting them in parallel was easy. Keeping up with them was not: several terminals, several branches, a steady stream of "may I?" prompts, and a pile of finished work to review.

So Cubo is organised as a team, not a row of terminals. Agents have roles (product owner, tech lead, software engineer, code reviewer, QA) and hand parts of a task to each other through the office's own tools. Each task works in its own git worktree. Finished work arrives at a review desk as a packet: a summary, the project's checks and the diff with line comments; you merge, open a pull request or keep the branch. One attention center collects only what needs you: approvals, questions and work to review.

It is not tied to one vendor. Cubo speaks the Agent Client Protocol, so any harness that speaks ACP can join. Claude Code comes bundled; Gemini CLI, Codex, OpenCode and Goose are built in, and you can register your own command. You can mix them on one floor. The server listens on loopback only, so your code, keys and transcripts stay on your computer. Apache-2.0.

The trade-offs: it is v0.1 and early. The binaries are unsigned, because I want distribution to stay free, so the first start needs a one-time approval in macOS or Windows (the README has the steps). There is a lot in it, which can feel like too much on day one. And how well an agent behaves depends on its harness's ACP adapter.

I would like feedback on the team model most of all: does handing work between roles help you, or get in the way? And what would make your first ten minutes easier?
