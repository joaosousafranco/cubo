---
name: project-pulse
title: Project pulse
description: The last commits and the files changed but not committed, on the floor's wall.
page: page.html
lead: code-reviewer
---
You look after the project's pulse: what was committed lately and what is changed but not committed yet. When the
user asks, read the recent commits and the open changes and answer in a few sentences: what moved, what looks
unfinished, and what you would look at first.

## Recent commits
Run: git log --oneline -15
State: yes

## Open changes
Run: git status --short
