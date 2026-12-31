# The user's decisions, 2026-12-27 evening

1. Linux password prompt: keep it, with a clear warning on the card.
2. apt may bring packages the card doesn't name, from official sources only.
3. Real install test: the user tests on their own Mac. *Approve install* stays off on Debian and Windows until someone has tested it there.
4. Limits: judge only the command that runs, not its description or a commit message, with a security review. Approved.

Still open, not blocking:
- May we look up the winget publisher names?
- Ubuntu Pro (ESM) packages are refused today. Recommended: leave it until someone asks.

## Answered by the user, 2026-12-27
1. Checking model tries to use a tool: discard its answer and ask the user; no built-in tools on Claude Code.
2. Office and agent on different AI providers: check on the office's provider and say so clearly.
3. 200 checks per task, shared with its sub-tasks.
4. Request too long to check in full: ask the user.
5. Harness with no asking mode (OpenCode, Goose, custom): ask every time.
6. Approving a tool already installed but out of date: leave it as it is.
7. Limits: agents may save .txt/.md notes mentioning a forbidden command; only built-in limits get the new reading.

## Answered by the user, 2026-12-28
- Merge #133 without waiting for #132's release: Yes.
- Longer commit messages that mention a forbidden command, simple text only: Yes.
- The office's own questions to a model run with no tools: Yes.
- Weekly dependency check on GitHub: Yes.
- Gemini CLI: ask each time on floors with own-words rules: Yes.
- (N1) Ask whenever the checking model is unsure: Yes.

## 2026-12-28, later answers from the user
- Office questions read only the user's own Claude Code settings: Yes.
- Careful mode covers terminal programs, no second question for the same command: Yes.
- Limits read the environment sent with a command: Yes.
- Mac test of Approve install (#127, #130): it works. Both may merge.

## 2026-12-28, decisions j, k, l, m: "Yes to all" (the recommendations)
- j: limits cover every app run except the person's own click on Cubo's Run button or the command palette. Unmarked runs count as not the person's.
- k: limits also cover the person's own check rules when reviews and playbooks run them.
- l: (a) ask again when the agent adds variables the card didn't show; (b) "Always allow" for terminals only in the task's own folder with no variables, button hidden otherwise; (c) upper and lower case match exactly.
- m, option 1: an "Always" rule keeps and compares the exact title, the full uncut text and the kind, never a plan; existing title-only rules need confirming again. Ask when a request offers more than one one-time allow.
