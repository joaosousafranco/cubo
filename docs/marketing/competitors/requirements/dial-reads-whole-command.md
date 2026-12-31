# Dial reads whole command

Branch fix/dial-reads-whole-command, head 120167a1 (Guido). Gate green. Vint reviewing 8637b9a9..120167a1.
Next: Vint's fixes, merge fix/answers-name-their-card in (conflicts: DecideList.tsx, PermissionDesk.ts and its test),
Anders checks the merged result, second PR.

Accepted by Barbara: a line with several commands takes the strictest row (more asks, safer).

## Vint's review of 120167a1 (2026-12-28): changes needed, nothing high

- CatchUpDialog.tsx:159 cuts a title without saying so. With Guido.
- Guido adds a table test that compares the old reading with the new one.
- Names whole (Dorothy's L3) wins over Guido's cut names: detailCuts, terminalCard and CARD_NAME_MAX go in the merge.
Then: Anders on the merged result, second PR after the series.

## 3785eefa, merged with #139 (2026-12-28)
Vint: one small fix, StatusBadge.tsx:61 shows a cut title without saying so. With Guido, plus generated cases for
commands in parts. Anders is checking the security side of 3785eefa. Dorothy's fix/cards-say-what-they-do starts from
3785eefa and must merge the final head of this branch before its own review.

## Anders approved 60744c6b (2026-12-28)
7 million generated commands compared, old against new. Reading time linear.
Low, from this branch, with Guido before publishing: Attention.ts askKey ignores titleCut, so two requests
can share a row. Then push, PR, merge after #139's release (main 2f90acb6).
Nice to have: "…" at the end of an "Always" rule's name cut at 80 characters (DecideList.tsx).
