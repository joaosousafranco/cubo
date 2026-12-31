# P5 S1f (desk wiring): what S1e hands over, 2026-12-27

Source: Guido's S1e report, PR #126, head fe67809afe1a8b841065c341f0592462a44fcc3b.

## Full text of a request (Guido's proposal)

- Add one field, `reviewInput`: the uncut title, the whole `rawInput`, every content item (diffs with path, old and new text) and the locations.
- The reviewer reads it and the cache key is its digest, so different raw input never shares a decision.
- The desk removes it before a request is stored or shown.
- `command` from `limits-design-note.md` fits inside it. `commandContext` does not: it is for matching limits and holds no diffs;
  file contents there would make limits refuse edits that only mention a command.
- For edits, today's `detail` drops diff content. Connector and terminal requests must fill the field themselves.

## To do in S1f

- Call `forget(taskId)` when a task ends.
- Handle `REVIEW_ONLY_GOING` (false today); it needs the desk's dial.
- A check that times out or errors records its time but no tokens: none come back.
- From `pr125-review-findings.md`: the cache key and the prompt must both use the full text.

From Vint's re-check of #126 at 00cb224c (approved), both nits:

- Reading the harness and creating the scratch folder are outside the 30 s limit (`OfficeOracle.ts:222`, `:233`). Start the deadline in `runNow`, before both.
- When a stricter decision was kept while a check ran, its result says `cached`, `ms: 0` and no tokens although the model was asked
  (`RuleReviewer.ts:131`). Return the kept verdict and rule with this call's model, ms and tokens.
- A cached decision is returned even if the signal was already aborted: S1f checks the signal after `check()` returns.

Security points M1 to M5: see `pr126-security-findings.md`.

## Waiting for the user

1. Request longer than what the reviewer can be sent: ask the person, or judge what fits?
2. Harness with no asking mode (OpenCode, Goose, unmapped custom) as the office's harness:
   today the check fails closed and the person is asked every time (recommended). The other choice runs the reviewer in the harness's own mode,
   where it could use tools unprompted while reading another agent's text.

## Conditions from the #132 security review (Anders, 4c8462fd), to build in S1f

- **Never compact a rule check (condition of S1f, medium once connected).** Tool use is hidden while a session compacts (`CompactingSession.ts:118`), and the
  verdict may rest on a summary of the rules. Fix: `CompactingRuntime.openSession` (line 35) returns `this.inner.openSession(request)` when
  `request.toolless` is set. Test: usage over the limit, no `/compact` prompt. Not yet tried.
- **A refused `fs/*` request counts as a reach (low).** `ACPConnector.ts` has no `fs/*` handler. Register both methods, call the session's refusal handler, then
  throw `methodNotFound`, as `ACPSessionRouting.onTerminal` does. Rename `onRefusedTerminal` to suit both.
- Test the rule check through the app's wiring (`OfficeOracle` > `CompactingRuntime` > `ACPAgentRuntime`): `RuleCheckReach.unit.test.ts` is the pattern.
- User decisions 1 to 5 are in `2026-12-27-user-decisions.md`.

## After part 1 (#134, Dorothy, b9f8b254): for part 2, and PO decisions

- Part 2 must: pass the text into `check()`; call `forget` when a task ends; check the abort signal after `check()` returns; handle `REVIEW_ONLY_GOING`; the
  checking state; the snapshot; the precedence matrix; test that the reason never reaches the agent and that no snapshot holds the full text.
- PO: when the full text is missing, always ask the person (same as too long). To be confirmed by Anders.
- PO: tasks started with `colleagues_start_task` have their own 200, and a restart resets the counts. Accepted.
- The connector's card shows input cut at 2,000 characters with no mark. Add a mark in part 2.
- Own fix needed: deeply nested raw input makes `JSON.stringify` run for minutes; `main` already does it in `ACPTranslation`. Anders rates it.
