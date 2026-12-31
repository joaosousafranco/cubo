# PR #126 (RuleReviewer service, P5 S1e): Vint's review, 2026-12-27

Head reviewed: fe67809afe1a8b841065c341f0592462a44fcc3b. Verdict: fix 1 to 3 first; small. Nothing critical or high; no caller yet.
Security review: `pr126-security-findings.md`.

Paths are under `packages/core-api/src/domain/`.

## Before the merge

1. **Medium. A rules change mid-check can still end in `none`** (`services/rule-reviewer/RuleReviewer.ts:86-91`). Reproduced: a block rule added while
   the model is asked gives `none`. The version check only stops caching.
   Fix: if `rulesService.version !== version` and the verdict is `none`, ask again once under the new rules (counted), or return `failed`. Test it.
2. **Medium. Tests don't pin what the reviewer is sent** (`RuleReviewer.ts:137-141`). The suite passes with title, detail or paths removed, or the row
   fixed to `run`. Fix: one test that the instruction holds the title, detail, a path and `Dial row: network`.
3. **Low. Of two checks at once, a later `none` is returned although a `block` is kept** (`RuleReviewer.ts:89, 109-113`). Reproduced.
   Fix: `keep` returns the stricter decision and `check` returns that.

## Before S1f

4. **Low. A hung `cancel` means `close` is never called** (`services/office-oracle/OfficeOracle.ts:317-320`). Reproduced.
   Fix: limit `cancel` on its own, then call `close`.
5. **Low. A doubtful reply that cites rules can weaken `block` to `ask`** (`models/RuleReviewing.ts:139-142`). Reproduced with a repeated `rules` key and
   with a multi-line object followed by a one-line one. Fix: accept only one object with a single `"rules"` key; otherwise `unreadable`.
6. **Low. Other breaks the tests miss:**
   - the budget counted after the model answers, so checks at once can exceed it;
   - a rules change resets the budget;
   - `ask` ranked stricter than `block` in the cache;
   - `return await this.decided` losing its `await`;
   - `ask()` closing in the background, a change for existing callers;
   - the `end_turn` requirement applied to unmeasured questions.
7. **Nit.** `officeSecrets.list()` (`RuleReviewer.ts:176`), reading the harness and creating the scratch folder are outside the 30 s limit.
8. **Nit. A rejected `close` skips removing the scratch folder** (`OfficeOracle.ts:269`). Fix: `ending().finally(leave)`.

## Notes

- A cut request with only block rules can still be answered `none`: the user's open choice about long requests.
- `forget(taskId)` has no caller until S1f, so task entries stay until then.
- #125's findings are closed, apart from the leftovers in 4 and 5.
