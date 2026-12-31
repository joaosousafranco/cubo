# PR #127 (Approve install card): Vint's review, 2026-12-27

Head reviewed: 90c47369f35c12056e87747c1d00f58227d40ac4. Verdict: fix first. #124's findings 1-4 are closed and its 8 breaks are caught.
Security re-check: `pr127-security-findings.md`.

Paths are under `packages/`. `Service` means `core-api/src/domain/services/tool-proposals-service/ToolProposalsService.ts`.

## Before the user's real install

1. **Medium. The card followed in Library disappears when the install ends** (`console/src/ui/pages/rules/ScriptsTab.tsx:52`). Reproduced.
   With no view picked, the tab shows Proposals only while something waits or is under way, then jumps to Kept and hides the result, a failure included.
   Fix: keep the view it opened on, or set `chosen` once Proposals has been shown. Test it.

## In this PR

2. **Medium (accessibility). Focus is lost after Approve or Approve again in Library** (`console/src/ui/components/drawer/ToolProposalCard.tsx:208`,
   `ScriptsTab.tsx:99`). Reproduced. Because `onApproved` is passed, the card never focuses its status line.
   Fix: focus the status line first, then call `onApproved`. The bell's note still takes focus after it.
3. **Low. A stale card can start a second run** (`Service:82`). `approve` accepts `failed`, `expired` and `cancelled` with the same digest, so a browser that
   lost its connection can run again an install that failed. Never two at once. From the code.
   Fix: send the state or attempt the card showed, and refuse a mismatch.
4. **Low. The cause of `office-error` is thrown away** (`Service:295`). Fix: log it, with secrets hidden.
5. **Low. An approval still queued when Cubo stopped** (`Service:166`, text `end.office-stopped`) says "The approval expired" and "Cubo stopped before the
   install ended", but nothing ran. Fix: its own wording.
6. **Low. A failure after approving from the bell is easy to miss.** The bell doesn't bring it back.
   PO decision: a `failed` proposal waits in the bell until the person approves again, skips or declines. Not `cancelled` or `expired`.
7. **Low. pt-PT** (`console/src/ui/i18n/pt.ts:1274-1280`): "Instalada a versão 1.7.1.", and the same for the two "Aprovada a…, instalada a…" lines.
8. **Nit.** A decline that lands before the run says both "declined before the install began" and "declined on this floor", under "The install failed."

Later, not here: installed cards pile up in Library with no way to dismiss them.

## Breaks the tests missed (7 of 24 new ones)

- The "plan changed" warning shows only on pending cards, not ended ones.
- "No task is waiting" ignores approved and installing.
- An old refusal message isn't cleared on the next try.
- Library opens on Kept while an install is only `approved` (with finding 1).
- The approval expiry is sent for states other than `approved`.
- Minor: the overdue mark no longer checks the proposal is still installing; the overdue callback isn't passed on after the first wait.

Not checked: the card in a real browser, any real install.

## Re-check at 0ca1781d: approved, once the Mac test passes and the security re-check is clean

Findings 1-8 are closed. Three small leftovers for a follow-up PR on top of #127, so the head the user tries is the head that merges:

1. **Low. Clearing an old failure touches its replacement** (`Service:494-522`, from the code). With a newer proposal of the same tool waiting, "Use what's
   installed" on the old card refuses further proposals from the task, and Decline on it declines the new one too.
   PO decision: a failed proposal that a newer one of the same tool on the floor replaced stops waiting in the bell, and clearing it from Library
   tells no task and declines nothing else.
2. **Low. Catch up says "An agent asks to install X" for a failed install** (`console/src/ui/components/dialogs/CatchUpDialog.tsx:186`).
   Use `attention.toolFailed` when the state is `failed`; add a test.
3. **Nit. A package declined while its approval was queued ends as `failed`** (`Service:341`), so the bell asks about it again.
   PO decision: it must not wait in the bell; end it as `declined` if the state moves allow it cleanly.
