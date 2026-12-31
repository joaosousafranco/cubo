# PR #126 (RuleReviewer service, P5 S1e): Anders's security review, 2026-12-27

Head reviewed: fe67809afe1a8b841065c341f0592462a44fcc3b. Verdict: merge; nothing first. M1-M5 and L1-L3 before or in S1f.
Read from code and docs only: Anders's probes were refused permission, so nothing here was reproduced by running it.
The last section is about code already on main.

Paths are under `packages/core-api/src/`.

## Before S1f

- **M1 (medium). The reviewer's session can still use tools** (CWE-693). Asking mode covers only tools that ask; the office never sees the rest.
  - Claude Code `default`: read-only shell commands, reads in the scratch folder, anything the user's own allow rules permit; the adapter loads
    user, project and local settings and all built-in tools. Gemini CLI `default`: web search, `read_file`, `grep_search`, `read_mcp_resource`.
    Codex `read-only`: cached web search, MCP tools marked read-only; which shell reads skip approval isn't settled.
  - Fix, every harness: in a question with `askingMode`, any `tool` activity or mode change cancels the session and fails the check
    (`onActivity`, `OfficeOracle.ts:295`, ignores both). It may not stop the first call.
  - Fix, bundled Claude adapter: open the session with no built-in tools, only the office's MCP servers, hooks off (`ACPAgentRuntime.ts:79`).
    Check that sign-in through user settings still works.
  - Test: a fake session emits a `tool` activity, then `{"rules":[],"reason":"x"}`: expect `failed`; the code returns `none` today.
  - Correct the comment at `OfficeOracle.ts:48-51`.
- **M2 (medium). A cached "none" can cover a different action** (CWE-345). `ACPTranslation.detailOf` uses `rawInput` only when there is no text content;
  the key (`RuleReviewing.ts:179`) and the prompt use only title, detail, paths and kind. Codex network approvals carry the command only in raw input.
  Fix: key and prompt from the full text; when it is missing, don't reuse the decision and tell the reviewer something is missing.
  Test: two requests that differ only in `rawInput.command` cause two model calls.
- **M3 (medium). The budget multiplies, and running out weakens "block"** (`RuleReviewer.ts:79, 84`). Each sub-task gets its own 200.
  Exhausted means the person is asked, never a silent pass, but a "block" becomes a question. A timed-out check records no tokens.
  Fix: count on the root task; show "review limit reached" with the block rules not checked; count timed-out checks visibly. (user choice 3)
- **M4 (medium). Action text may go to a second model provider** (`RuleReviewer.ts:129`): the reviewer uses the office's harness, not the task's.
  AB-7 accepted this only for "same provider and harness". (user choice 2)
- **M5 (medium). `reviewInput` as first proposed is not safe.** S1f must:
  - Keep it off `PermissionRequest`, which is saved as `pendingPermission` (`TaskLifecycle.ts:217`) and passed to the director. Pass it as a separate
    argument; test that no stored task, snapshot or director prompt holds it.
  - Cap its size on arrival; over the cap, never judge a part as the whole. (user choice 4)
  - Digest the full original text, before any cutting or hiding.
  - Not run `PayloadSecrets.hide` on what is sent: it hides to the end of the line, so it could hide the command from the reviewer.
    Hide only exact office secrets and fixed token shapes.
  - Label the fields, so an agent-written description can't pass as the command. Send old and new text for diffs.
  - Make it required for connector and terminal requests. Connectors cut their input at 2,000 characters unmarked (`ConnectorsService.ts`, `allowed`).
  - Never send the reason back to the agent; show it as plain text.
- **L1.** The echo check compares only the detail (`RuleReviewer.ts:180-184`). Compare with everything sent.
- **L2.** `decided` awaits the secret list outside the 30 s limit and doesn't check the signal again (`RuleReviewer.ts:176`), so an abort can still
  return `none`. Bound it; S1f checks the signal after `check()` returns.
- **L3.** The mode is set only if different (`OfficeOracle.ts:380`). Always set it.

Also possible: the Claude adapter accepts `persistSession`, which could stop the harness keeping its own transcript of the prompt.

## Choices put to the user (recommended option first)

1. Reviewer's tools: fail on any tool use, plus no tools on Claude Code.
2. Second provider: use the office's harness and say so in Docs and where rules are written; or the task's harness.
3. Budget: 200 shared by a task and its sub-tasks; or 200 each.
4. Request too long: ask the person; or judge what fits.
5. No asking mode: ask every time (as built); or run in the harness's own mode.

## Already on main, outside #126 (needs its own change)

**Medium: other office questions set no mode at all.** Only the reviewer uses `askingMode`. The floor director and the turn reader also read agents'
text, and the director's session opens in the task's folder. With no default mode in the user's settings, the Claude adapter starts sessions in `auto`
when available (`session-mode.js`, `resolveInitialPermissionMode`), where many tools run without asking. The class comment "with every tool refused"
is wrong there too. M1's fix can be reused.

## Clean-up
