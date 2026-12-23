---
title: Add Cubo to the ACP clients directory
channel: GitHub PR agentclientprotocol
proposed: 2026-12-23
status: published
published: 2026-12-23 https://github.com/agentclientprotocol/agent-client-protocol/pull/3189
approved-by: standing
headline: docs(clients): add Cubo to Teams and automation
link: https://github.com/agentclientprotocol/agent-client-protocol/blob/main/docs/get-started/clients.mdx
notes: File checked 2026-12-23. Its "Add a listing" section asks for one row in alphabetical order under the matching table, linking the project's homepage or ACP setup, with a short description. Teams and automation fits (roles that delegate); Desktop and web workspaces is the fallback. The row goes between CompozyOS and Dirigo; cells are padded to the table's current widths (153 and 117 characters), so prettier --check should pass; run it in your fork before opening and keep the last line of the description only if it does. Recent merged listings (#3145, #3141) used the title pattern "docs(clients): add X to <table>". Open from your own fork; re-fetch the file first in case rows moved.
---
## PR title

docs(clients): add Cubo to Teams and automation

## Row (in the "Teams and automation" table, after CompozyOS, before Dirigo)

```markdown
| [Cubo](https://github.com/joaosousafranco/cubo)<br />macOS, Windows, Linux                                                                              | Run a team of agents with roles that delegate to each other and bring finished work to a review desk.               |
```

## PR description

Adds [Cubo](https://github.com/joaosousafranco/cubo) to the **Teams and automation** table in `docs/get-started/clients.mdx`, in alphabetical order.

Cubo is an open-source (Apache-2.0), local-first desktop app for macOS, Windows and Linux where ACP agents work as a team: agent types with roles delegate tasks to each other through an office MCP server, each task runs in its own git worktree, and finished work arrives at a review desk. Any ACP harness can join; Claude Code, Gemini CLI, Codex, OpenCode and Goose are built in.
