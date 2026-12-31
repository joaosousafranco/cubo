To: Fei-Fei Li (software-engineer)

Rule reviewer part 2B: make what the reviewer is sent complete and safe

The rule reviewer (#134, on main) judges permission requests against rules the person writes in their own words. Nothing calls it yet. Dorothy is connecting it to the permission desk at the same time (part 2A: `PermissionDesk`, `RuleReviewer`'s callers, `TaskRunner`, `TasksService`, snapshots, contract). Stay out of those files; tell me if you need one. Your part is the adapters, the web and terminal tools and the secret patterns.

Set-up: new worktree `cubo.worktrees/rule-reviewer-input`, branch `fix/rule-reviewer-input`, off the current origin/main (must contain 8d39805a). `nvm use`, then `npm run setup`.

Read first, in docs/marketing/competitors/requirements/: 05-s1f-carryover.md, pr134-review-findings.md, pr134-anders-recheck.md. Line numbers there are from older commits, and some items may already be fixed: check the current code first and say which.

Build, tests first:
1. A rule check is never compacted: `CompactingRuntime.openSession` returns the inner session directly when `request.toolless` is set. Test: usage over the limit, no `/compact` prompt.
2. A refused `fs/*` request during a tool-less check counts as the model reaching for a tool. Register both `fs` methods in `ACPConnector`, call the session's refusal handler, then throw `methodNotFound`, as `ACPSessionRouting.onTerminal` does. Rename `onRefusedTerminal` to suit both. Ordinary sessions must behave as today.
3. Test the check through the app's own wiring (`OfficeOracle` > `CompactingRuntime` > `ACPAgentRuntime`), following `RuleCheckReach.unit.test.ts`.
4. The 30 s limit covers the whole check: start the deadline in `runNow`, before reading the harness and creating the scratch folder (`OfficeOracle`).
5. The person's card and the limits use the filled-in request too (`ACPAgentRuntime.ts:115-124`): a linked Codex MCP approval shows only "Permission requested" today. A limit must never read less than it does now.
6. A connector's card shows input cut at 2,000 characters with no mark: add one, in EN and pt-PT.
7. Web actions also send the element's visible text and the link or form address, as separate fields, because a page chooses its own labels (`PageScripts.ts`). Page text is data: nothing in it may pass for another field.
8. Focus inside `<object>`, `<embed>`, a frame on an XHTML page or a custom element with a closed shadow root counts as unread (`PageScripts.ts:285-299`): report it as missing.
9. `PayloadSecrets.hideKnown` hides `github_pat_` tokens: one shape and a test. Build test tokens from pieces so no scanner sees a real-looking one.
10. A late update after a turn ends must not create an entry again (`ACPToolCalls.ts:54-57`).
11. Deeply nested input (`ACPTranslation.ts:504`): walk it with a loop, refuse more than 64 levels, no indentation. Refused means the person is asked, never that anything is allowed, and the limits must not miss a command because of it. If this isn't small, leave it and tell me why.

For item 5 or 7, if Dorothy's desk needs a new field, keep it optional and name it in your report.

House rules: TDD, AAA, fake timers, 100% coverage, Result/Fail, no casts, no `any`, budgets never raised, no product names in the product. Only the fake ACP agent; CUBO_HOME in a temporary folder if you start the office. Small commits with `git commit -F <file>`, neutral wording, your real model in Co-Authored-By.
Run the full gate in the FOREGROUND to its end, with nothing left in the background when your turn ends: lint, typecheck, `env -u AI_AGENT -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT npm run test:coverage`, build, perf, test:scripts (no CUBO_HOME by hand for the last two).
Don't push, rebase or open a PR: Anders and Vint review first. A command refused within about 50 ms is a limit: don't work around it, tell me.

Report: head sha, each item done, already fixed or left with the reason, anything the person will notice, and each gate command's result.
