# PR #134 (rule reviewer judges the full request): reviews of b9f8b254, 2026-12-27

Paths under `packages/core-api/src/`. Nothing calls the reviewer yet.

## Anders: merge once #133 is in; M1 to M3 fixed before part 2 connects it. PO: fix them in #134.

- **M1 (medium). Text can be hidden from the reviewer and still run** (`domain/models/PayloadSecrets.ts:25`, `:31`): a real command between private-key marker lines,
  or a path shaped like a token, reaches the model as `[hidden]`.
  Fix: `sent()` reports whether it hid anything. If it did, "no rule applies" becomes "ask the person"; block and ask stand.
- **M2 (medium). "I cannot tell" can come out as "no rule applies"** (`domain/models/RuleReviewing.ts:149, 153, 167`; `RuleReviewer.ts:265-272`). With only block rules
  there is nothing to cite. `saysWhatRuns` (`:251`) also counts `{description}`, `[]` and `{command: ""}` as complete.
  Fix: the office decides, not the model. Missing or hidden text never ends as `none`; description-only or empty input counts as missing.
  Missing text: no model call, ask the person, list the unchecked block rules. The rule lives in `RuleReviewer`, not the desk.
- **M3 (medium). Different browser and terminal actions share one decision.** `web_type` leaves out `submit` and `append`; `web_click`, `web_press`, `web_select`,
  `web_eval` leave out the page address, and `web_click` the double click (`communication/tools/web-tools/WebTools.ts`); `terminal_send_keys` (`TerminalTools.ts:139`)
  and `terminal_run` leave out what the terminal is asking and the tab's folder. The page writes the element's label, joined to the typed text.
  Fix: `reviewInput` as separate fields (tool, page address, label, text, submit, append, double). Never reuse a decision for browser input or terminal tools.
- **L1.** Only `budget` lists the unchecked block rules (`RuleReviewer.ts:123, 293`). Fill `unchecked` for every failed check.
- **L2.** `PayloadSecrets.ts:28` is slow: 59,000 characters of repeated `-eyJ` take 1.75 s. Cap the first part at 1,024 characters; same cap on line 11.
- **L3.** A check can take about 120 s (`RuleReviewer.ts:229-251`). One deadline for the whole check.
- **L4 (low, on main).** Deeply nested input (`adapters/acp-translation/ACPTranslation.ts:504`): 124,000 characters became 248 million, 0.3 s and 300 MB. Dorothy's
  minutes-long hang was not reproduced. Fix, its own small change: walk the input with a loop, refuse more than 64 levels, no indentation.

Anders's tests against the PR's code were refused permission: findings are read, except where measured in plain Node or bash.

### PO decisions
- Something was hidden: ask only when the verdict is "no rule applies" (Anders's recommendation; follows the user's decision 4). Tell the user.
- Separate 200 for started tasks and the reset on restart: accepted.

### Part 2 must also include
- Every failed check goes to the person, even when the dial or an "allowed for good" rule would let it through; not marked as a `question` (those go to the director).
- Check the signal after `check()`. `forget` only when a root task is closed for good, not when a turn ends or sub-tasks run.
- On a too-long request, say the card shows only part of it.
- The reason as plain text to the person only, with a test that the agent and the director never receive it.
- `reviewInput` a required argument of the desk, with an explicit "none".
- Check how a repeating task's runs count against the 200.

## Vint: merge; 1 and 2 before part 2 (all sent to Dorothy)

1. Medium: `forget(root)` drops the shared count while a sub-task still uses it, so it gets a new 200 (`RuleReviewer.ts:110-112, 136`). `TasksService.close`
   closes the root (line 837) before its sub-tasks (line 840), and only direct ones.
2. No test covers `TaskRunner.ts:780` passing the full text on.
3. The result doesn't say the full text was missing (`RuleReviewing.ts:111`). Own cause, no model asked.
4. `too-long` doesn't name the block rules (`RuleReviewer.ts:123`).

- Open: which harnesses send the full input with the permission request? One that never does would make the office ask every time. Dorothy reports a table.

## Dorothy's report on f95440a6 (all eight items fixed)

- PO: the 1,024 token cap goes, a one-pass scanner replaces it. The two partial Codex requests count as `missing`. Both sent to Dorothy 2026-12-28; then Anders
  and Vint review `b9f8b254..<new head>` once.
- When #133 is merged in: `WebTools.ts` passes one more argument to `approve`; if #133 calls `decide`, it goes there.
- Where a check always asks, from reading each harness's source (nothing was run):

| Harness | Always asks |
| --- | --- |
| Claude Code 0.119.2, Goose | a tool with no arguments |
| Codex (codex-acp 2.14.0) | nothing normal; file edits and MCP calls use the earlier update |
| Gemini CLI | **commands, web fetches, MCP tools**: it sends only a title or names |
| OpenCode | unknown calls, MCP with no arguments |

- Gemini CLI needs the user's choice before part 2 connects anything.
- Privacy, tell the user: for terminal actions the checking model gets up to the last 4,000 characters of that tab's screen; known secrets are hidden first.

## Vint's re-review of 6d2756f6: merge after #133

- All four findings closed; removing each fix makes tests fail.
- When #133 is merged in (Dorothy): the PR body must name the new head; import `DESCRIPTION_KEYS` from the domain in `ACPTranslation.ts:44` instead of defining it twice.
- Part 2: wire `forget` to the close of a root task (nothing calls it yet). Tell the user that a tool whose only arguments are true/false switches always asks,
  on any harness.

## Clean-up
