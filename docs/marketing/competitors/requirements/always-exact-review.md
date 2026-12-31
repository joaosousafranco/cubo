# "Always" exact match: both reviews of c2af9ca7

Branch `fix/always-exact`, Dorothy. 2026-12-28. The digest is sound and every M2 case asks again.

## Anders, medium
1. **A typed title rule starts terminal commands.** `PermissionDesk.ts` -> `RuleMatching.ts`. Fix: only `exact` rules cover `commandToStart`.
2. **"Always" on a card that doesn't show what it keeps.** `ExactRequests.ts`, `ACPAgentRuntime.ts`, `ACPTranslation.ts`. Fix: offer only when the card shows the input or command whole,
   never when `detailCut` is set or text was cut.
3. **An edit that doesn't say what changes.** `RuleReviewing.ts`, `ExactRequests.ts`. Fix in `RuleReviewing`: edits need a diff or a value other than a path; commands need a command. The rule reviewer uses the same check.

## Anders, low
4. `ExactRequests.ts`: add the one-time allow option's name to the digest.
5. `ExactRequests.ts`: a request where `saysWhatRuns` is false gets its own Needs-you row.
6. `ExactRequests.ts`: use HMAC with an office key, as `ProposedPlans` does, not plain SHA-256; don't send a rule's digest to the console.
7. `WorkshopDialog.tsx`: other spellings of `kind: allow` save as a typed rule without the warning. Use the server's parsed kind; correct the guide in `WorkshopRules.ts` (`*` does
   not match anything for `allow`).
8. `ConnectorsService.ts`: add the sign-in kind and a marker that changes with the secret, never the secret.
9. `ExactRequests.ts`: add "own copy" or "floor's folder" to the digest.
- Typed rules: match exactly, upper and lower case and spacing too (decision l(c)); the form also says that agents choose their titles.
- Workshops with several one-time allows: refuse, nobody is there to choose.

## Vint
See always-rule-exact-match.md, "Vint on c2af9ca7", points 2 to 6.

## Decision p, for the user: making "Always" match again
- **A (recommended by Anders and PO):** for `execute` requests with a command the card shows, leave out a text `description` and a numeric timeout (also in the derived `detail` and the title copy). Everything else
  stays in: title, tool, kind, command, arguments, folder, variables, background and sandbox flags, extra permissions, server, option name, any unknown field. `browser_run_tests` may say "in the task's folder".
  Elsewhere the card says the rule holds only for this task's folder.
- B: strict, hide where it can't match again. C: strict, say so on the card.
- D: a placeholder for the task's folder everywhere. Anders advises against it.

## Release
One release for this branch and `fix/rule-reviewer-input` (PO agrees): apart, the digest of a plain `npm test` changes between the two. If they must be apart: this one first, 1 to 3 fixed, `detail` out of the digest.
`Attention.ts`: digest is the row key, `detailCut` for display. `Task.ts`: keep all omitted fields. Anders rechecks the merged commit once.

## 2026-12-28: Dorothy's fixes done, 3a9bdb27d0a66f08cebe0b49ba738670c8bf7d73, main merged in
Lint, typecheck, coverage 100% and build pass. **perf and test:scripts not reported: run them on the combined commit.** Decision p not built (`ExactRequests.matchedWords`: drop the field from `input` and its copies in
`content`). Vint 6 needed no change.
For Fei-Fei when combining (Fei-Fei merges this branch into `fix/rule-reviewer-input`):
- Build the card (`permissionRequestFrom`) from the completed tool call too, or a request by id alone never gets "Always".
- Keep the ellipsis as the end of cut card text: that is how "Always" knows it was cut (prefer `detailCut` if the desk can read it).
- The command must be under `command`, `cmd`, `script` or `code`, or be the whole input.
- `Task.ts`: keep all omitted fields. `Attention.ts`: digest is the row key, `detailCut` for display.
- Wire up: dial takes the stricter reading; limits and abilities use the reported kind; partly unread input always asks.
Then Anders and Vint recheck the combined commit once.

## 2026-12-28: combined with `fix/rule-reviewer-input`, f8c40208de908a178ef8cc7c8ba2ce491e673cf0 (whole gate and test:chrome green)
With Anders and Vint for the final recheck. On approval: one PR from `fix/rule-reviewer-input`; remove both worktrees after the merge.
A request asked by id alone asks once more when later sent in full.

## Vint on f8c40208: APPROVED. Low, for the next branch
1. `PermissionDesk.ts`: carry `partlyUnread` into the done-as-you list and show the note there.
2. `en.ts`, `pt.ts`: add "It is always asked about, and cannot be saved with “Always”." / "É sempre perguntado e não pode ser guardado com “Sempre neste piso”."
3. `RuleMatching.ts`: a typed rule can look as if it should apply when the agent asked under another title; say so on the card or in `byTitleHint`.
4. `RulesTab.tsx`: two exact rules with one title look the same; show the creation date.
5. One helper for `toolKind ?? reportedKind` (`PermissionPolicy`, `ExactRequests`, `RuleMatching`, `PermissionDesk`).

## Anders on f8c40208: APPROVED, nothing blocks. 60,000 generated requests against main: 0 looser, 8,284 stricter
Follow-ups with Dorothy on `fix/cards-and-limits-points`: Vint 1 to 5 and Anders's points. Page reading with Fei-Fei on `fix/page-reading`.
