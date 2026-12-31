# Commit messages and limits: Anders's review of 144ad464, 2026-12-28

Branch `fix/limits-commit-messages`. Paths under `packages/core-api/src/domain/models/`.

Verdict: changes needed. No hidden command found (2,257 skipped messages through bash 3.2, zsh, dash and ksh). With Guido, amending.

1. **Medium:** `RuleMatching.ts:29`, second `GIT_FOLDERS` pattern: quadratic time, repeated per limit (1,570 ms at 19,200 characters, was 10 ms). New in this branch, not on main. Fix: one forward pass, readings worked out once per text.
2. **Medium:** two conditions have no test (`CommandLine.ts:54` nothing after the tag; `CommandLine.ts:238` `)"` after the closing tag). The code refuses both lines today.
3. **Low:** `CommandLine.ts:352` and the two guards at `RuleMatching.ts:28-29` untested; commit message sentence too broad.

Next: Guido's fix, Anders's recheck, then push and PR after #135 merges.

## Fix, 2026-12-28
Head now fe889d78d6be52f697235027329d76cf1513c7ac (amended). New CommandReadings.ts, one pass; 6.2 ms at 96,000 characters. Gate green. Comparison identical on 2.6 million lines. With Anders for the recheck.

**Anders approved fe889d78.** Guido is adding the last tests (tests only, no new review). Push after #135 merges (the branch holds its commits).

Final head 1d7a9ed9ee0bb59b031cdb339ecaf20d6dbccf99: tests only since fe889d78, gate green. Ready to push after #135.
