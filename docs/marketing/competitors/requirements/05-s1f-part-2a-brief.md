To: Dorothy Vaughan (software-engineer)

Rule reviewer part 2A: connect it to the permission desk

You built part 1 (#134). This part makes the desk call it. Fei-Fei builds part 2B at the same time (what the reviewer is sent: adapters, web and terminal tools, secrets); stay out of those files and tell me if you need one.

Set-up: new worktree `cubo.worktrees/rule-reviewer-desk`, branch `feat/rule-reviewer-desk`, off the current origin/main (must contain 8d39805a). `nvm use`, then `npm run setup`.

Read first, in docs/marketing/competitors/requirements/:
- 05-design-note.md: §3.4 to §3.6, §5, §7, §10 row S1f. It was written against old code; the current code and the later notes win.
- 05-plain-language-rules.md: AC-8 to AC-22, AC-24, SR-3.
- 05-s1f-carryover.md, pr134-review-findings.md, pr134-anders-recheck.md, 2026-12-27-user-decisions.md.

Goal: on a floor with rules written in the person's own words, a permission request is checked against them before anything allows it, and the person decides whenever the check can't.

Build:
1. The desk calls `check()` with the full text (`reviewInput`, a required argument with an explicit "none"), in the order the design's precedence matrix gives: limits first and never overridden; then the check; the dial, "Always" rules and passes only after it. Include terminal and other office-tool requests that reach the desk, and the one-start command pass.
2. Every failed, unclear, too-long, missing or hidden-text check goes to the person, even where the dial or an "Always" rule would allow it. Not marked as a `question`, because those go to the director. The card lists the block rules that were not checked; when too long, it says it shows only part of the request.
3. Check the abort signal, and that the task has not ended or been restarted, after `check()` returns. A Stop during a check allows nothing and leaves no card.
4. Close the restart race while you are there: count starts in the desk (increment in `startBegins`), read the count on entry to `ask` and `commandToStart`, and refuse if it changed after the awaits. See asks-before-the-first-turn.md, item 1.
5. After a verdict, look at the target again (click position, page address, terminal screen); if it changed, check again, with a bound, then ask the person. If this needs Fei-Fei's files, define the port here and tell me.
6. `forget` only when a root task is closed for good, after its sub-tasks, not when a turn ends. Say how a repeating task's runs count against the 200 checks.
7. The "checking" state in the task and its snapshot, the contract fields the console will need (S1h follows), and cost and time per check (§3.6). `REVIEW_ONLY_GOING` handled using the dial.
8. The full text is removed before a request is stored or shown. The reason goes to the person only, as plain text.
9. Read requests: check those that carry a command; leave plain reads unchecked.
10. Gemini CLI, and harnesses with no asking mode, ask every time on floors with own-words rules (user decisions e and 5).
A floor with no such rules behaves exactly as today: no model call, no added delay.

Tests to include: the precedence matrix as its own commit; the reason never reaches the agent or the director; no snapshot, log or stored file holds the full text; Stop, close and restart during a check; `forget` with a sub-task still running.

Don't change, report with a recommendation: MCP forms shown as questions skip the reviewer and the director may answer them.

House rules: TDD, AAA, fake timers, 100% coverage, Result/Fail, no casts, no `any`, EN and pt-PT for any text, budgets never raised, no product names in the product. Only the fake ACP agent; CUBO_HOME in a temporary folder if you start the office. Small commits with `git commit -F <file>`, neutral wording, your real model in Co-Authored-By.
Run the full gate in the FOREGROUND to its end, with nothing left in the background when your turn ends: lint, typecheck, `env -u AI_AGENT -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT npm run test:coverage`, build, perf, test:scripts (no CUBO_HOME by hand for the last two).
Don't push, rebase or open a PR: Anders and Vint review first. A command refused within about 50 ms is a limit: don't work around it, tell me.
If the whole is too big for one turn, stop at a clean, green commit and say what is left.

Report: head sha, each item done or not, choices you made, anything the person will notice, open questions, and each gate command's result.

---
SENT to Dorothy 2026-12-28 after #146 (main d222b359), with changes: web actions go to the person until the next page-reading branch; no logins in addresses sent to the model; partly unread is never judged; connection writes include their address; 64 levels and 10,000 values.
Release only after the page-reading follow-up (keys, options, cover's link, decision o) or with web actions still going to the person.
Tell the user before connecting: the checking model sees up to 4,000 characters of a terminal's screen and text typed in web fields; a tool with only true/false arguments always asks.
