# PR #125 (rules reviewer core, P5 S1a-S1d): Vint's review, 2026-12-27

Head reviewed: c9056976e128f3fbb3d060b196e9c94f844e26de. Verdict: merge, nothing first. No production code reaches it yet.
Fix M1, L1, L3 and L4 before the desk is wired (S1f); do them all in the S1e PR where they fit.

Paths are under `packages/core-api/src/domain/`. L1-L3 were reproduced with a script; M1 and L4-L7 come from reading the code.

## Findings

- **M1 (medium). The 30 s limit doesn't cover cleanup** (`services/office-oracle/OfficeOracle.ts:268-269`).
  `session.cancel()` and `session.close()` are awaited with no limit, so a harness that never answers the close means
  `askMeasured` never returns and the person is never asked. A slow close delays every check.
  Fix: return first and close in the background, tracked so `shutdown()` waits for it, or bound the close.
  Test with a session whose `close` never resolves.
- **L1. Some doubtful replies read as "no rule"** (`models/RuleReviewing.ts:47, 134`).
  `{"rules":["r1"],"reason":"x","rules":[]}` and `{"rules":[],"reason":"x","ask":["r2"]}` both give `none`.
  Fix: for "none", require exactly the two keys (strict object) and a single `"rules"` key in the text.
- **L2. A stored rule with an unknown outcome crashes `answer()`** (`RuleReviewing.ts:65-70, 130`), e.g. `outcome: 'allow'` in a hand-edited file.
  Fix: `aliased` keeps only outcomes in `SENTENCE_OUTCOMES`. PO decision: such a rule counts as `ask`, never silently dropped.
- **L3. The format example names a real alias** (`RuleReviewing.ts:104`), and the prompt never says how to answer when no rule applies.
  Fix: use `rN` in the example, and add: if it falls under none, answer `{"rules": [], "reason": "…"}`.
- **L4. The turn's stop reason is ignored** (`OfficeOracle.ts`, after `:269`).
  Fix: a measured question fails unless the turn ended with `end_turn`.
- **L5. A session that opens too late** (`OfficeOracle.ts:257`): `void opening.then(...)` has no `.catch`; `shutdown()` doesn't wait for that close.
  Fix: catch it and track it with `asking`, without letting shutdown block on it forever.
- **L6. The prompt can start after the deadline** (`OfficeOracle.ts:298-299`). Fix: check the deadline first, or pass a function.
- **L7. The office's own secrets aren't hidden in reasons** (`RuleReviewing.ts:152`, `hide(reason, [])`).
  Fix in S1e: pass the office secret list in.

## Missing tests

- A hung `close` or `cancel` (M1).
- A stop reason other than `end_turn` (L4).
- The duplicate-key and extra-key replies (L1).
- Order of echo check and scrubbing: a reason quoting a whole token must be withheld, not shown as `[hidden]`.
- Aborting a measured question during the turn: the session is cancelled and closed.

## For later slices

- **S1f:** the cache key covers only what the office receives. Two requests with the same visible text but different raw input share a decision,
  so the full-text fix must cover the key as well as the prompt.
- **S1h:** a hand-edited rules file can hold a sentence rule: listed and counted, not enforced, only removable, no section in the Rules tab.
- **S1i Docs:** say that a model can be talked round, so a "block" rule in your own words is not a security boundary.
- Untested: how a real model answers this prompt.
- **S1h (added 2026-12-28, from the review of 043e302f):** `mayApply` appears only with `verdict: 'failed'`, `cause: 'unclear'`, an asking rule named, and a floor that also has blocking rules; it then sits beside `unchecked`, so one card shows both lists. Without blocking rules the same answer is a plain `ask`. A reason that names the folder is usually withheld (`reasonWithheld`), so expect that often. `PermissionReview` doesn't say which folder was judged: don't show one.
