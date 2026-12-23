---
title: CFP talk - Managing AI coding agents like a team (JNation)
channel: CFP JNation 2027
proposed: 2027-01-07
status: rejected
headline: Your next team members are AI agents: how to manage them like a team
link: https://sessionize.com/jnation-2027/
notes: REJECTED 2026-12-23: the maintainer does not want to give talks. JNation, 25-26 May 2027, Convento São Francisco, Coimbra. CFP closes 8 Jan 2027 23:59 GMT (verified on Sessionize 2026-12-23). Conference-day tech sessions are 25 or 50 min; submit as 50 min, topic Artificial Intelligence (secondary: Methodologies or Architectures). The maintainer is based in Portugal, which suits a Portuguese community conference. Broad audience (Java/JVM and web), so the talk avoids any one language or stack. Replace <maintainer bio> before sending.
---
## Title

Your next team members are AI agents: how to manage them like a team

## Abstract

Coding agents are now good enough to take real tasks, whatever your stack: a Spring service, a TypeScript front end,
a build script. Running one is easy. Running several at once quickly turns into juggling terminals, branches and
approval prompts, and you become the bottleneck for every "may I?".

This talk is about the engineering practice, not the models. I will show what worked when I ran coding agents the way
we run a development team: clear roles (product owner, tech lead, engineer, reviewer, QA) that hand work to each other,
one git branch and worktree per task so parallel work never collides, code review as the step that sets the pace, and
one place where questions arrive so a person decides only what needs a person. I will also cover why I kept the setup
vendor-neutral through the Agent Client Protocol, so agents from different vendors share one team.

The examples come from an open-source desktop app I built mostly with agents working inside it, with a hexagonal
architecture and 100% test coverage held throughout. Expect the failures too.

## What attendees take away

1. A team model for coding agents (roles, delegation, review) that works in any language or stack.
2. How to keep quality up when agents write most of the code: tests, review and small slices.
3. How to stay vendor-neutral with an open agent protocol, and where that is still rough.

## Speaker bio

<maintainer bio>
