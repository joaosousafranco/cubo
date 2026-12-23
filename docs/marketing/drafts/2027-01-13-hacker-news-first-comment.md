---
title: Show HN first comment (how it works)
channel: Hacker News
proposed: 2027-01-13 08:35 US Eastern
status: rejected
link: https://github.com/joaosousafranco/cubo
notes: REJECTED 2026-12-23: no Show HN, by the maintainer's decision. Post as the first comment under your own Show HN, minutes after submitting. HN bans AI-written comments - rewrite it in your own words, then answer replies personally. "What's next" is an assumption from STRATEGY.md priorities; confirm it matches your plans.
---
Some notes on how it works, for those who like the internals.

Harnesses: each one is a command Cubo starts as a child process that speaks ACP (JSON-RPC over stdio). The office renders the session (transcript, plan, tool calls, file diffs) and maps its four run modes (careful, plan first, balanced, autopilot) to each harness's own modes. Permission requests the run mode does not cover come to you as questions.

Delegation: every agent gets an MCP server from the office, over loopback HTTP with a key for its task, or through a small stdio bridge for harnesses without HTTP MCP. Handing work to a colleague is a tool call (colleagues_delegate): it starts a sub-task for an agent of another type in the same worktree, and that sub-task's last reply comes back to the lead as a report. Sub-tasks cannot delegate in turn, which keeps the tree shallow.

Isolation: on a git repository each task gets its own worktree (<repo>.worktrees/<name> on a branch office/<name>). On a folder that is not a repository, it gets a copy-on-write copy, and accepting merges its changes back line by line.

Code: a NestJS server and a React SPA in TypeScript, hexagonal architecture and DDD, with 100% test coverage per package. An Electron tray app runs the built server. Tests talk to a fake ACP agent, never to real credentials.

Most of Cubo was built by agents working in Cubo itself: the merged PRs come from office/<name> branches, one per task, and each reached main through a pull request.

What's next: a v0.2 milestone, a shorter first start, good first issues for anyone who wants to contribute, and more testing across the harness adapters. If you run a harness I have not tried, I would like to hear how it goes.
