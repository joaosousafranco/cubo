# Limits on app page runs and check rules (j, k): review of 9676f928

Branch `fix/limits-page-runs`. Guido built it. Send to Guido only when Anders has reported too (one colleague per worktree).

## Vint, 2026-12-28: changes needed, small; the five criteria are met (read, nothing run)

1. **Refused playbook check goes to the person** (`PlaybookRunner.ts:206-219`, inside `runGate`). Track whether a check was refused and whether one that ran failed.
   `stuck: true` only when something was refused and nothing that ran failed; the path at line 83 then blocks the task without using a send-back. Another check failed too: keep
   sending back. `PlaybookRunner.unit.test.ts:223` changes to the blocked state, `sentBack` 0, nothing sent; add the mixed case. Reviews need no change.
   PO: also carry `refused?: CommandRefusal` through the gate result and word it with `useRefusalText`, because `PlaybookSteps.tsx:135` would show the person English text written for an agent.
2. **Docs sentence is wrong** (`DocsEn.ts:366`, `DocsPt.ts:368`): a click on a button inside an app's page IS read.
   EN "What you start with {apps.run} or the command palette, or type in a terminal, is not read."
   PT "O que iniciar com {apps.run} ou com a paleta de comandos, ou escrever num terminal, não é lido."
   Check that `{apps.run}` resolves there; check the playbooks answers after item 1.
3. Nits, PO wants all of them:
   - Repeats fill the 10 kept runs (`AppsService.ts:384-405`): no new record while the last page refusal is the same command line and reason. Replaces the 60 s rule.
   - A dropped repeat sends the page nothing: it must still get a `cubo:state`.
   - Test: a refused `tool` or `automation` run is never dropped or remembered as a page refusal.
   - PT: `apps.refusal.limit` "recusou o comando"; Docs apps answer "as que iniciar".
   - A changed command line refused by the same limit is a new record (falls out of the first nit).
4. Left as it is: the red note stays until the page next starts the command (true as history); an older office or tab shows the raw key `apps.by.page`.

Vint's remark that `npm ci && npm test` may be refused: no built-in limit on this floor matches `npm ci`. Release note: check rules now read the limits too.

## Anders, 2026-12-28: changes needed
1. Medium, new: the refusal note moves the Run buttons under the pointer (`AppPage.tsx`). With Guido.
2. Medium: **decision n for the user.** An app chooses its titles, so its command can come first in the palette, which shows no command line
   (`usePaletteItems.tsx`). A (recommended): show the command line and ask for Enter once more (`confirm: true` exists). B: read limits for palette runs.
   C: list app commands after Cubo's own. D: leave it, say so in Docs.
3. Low: the Run row hides the end of a long line (`AppScreen.tsx`). With Guido.
4. Low: a refusal can drop out of the 10 kept runs and its repeat not be recorded. With Guido, joined with Vint's nit.
After Guido: Anders rechecks 1 and 2, Vint rechecks the rest.

## 2026-12-28: Guido's fixes done, 9dd651fa, gate green. Anders and Vint recheck 9676f928..9dd651fa
All seven items done; also the app dialog hangs from the top and rows keep their size.
Docs videos not checked (Vint names them). Palette (n) waits for the user.

## Vint's recheck of 9dd651fa: changes needed, small. For Guido once Anders has rechecked too
All earlier findings fixed. No docs video needs re-recording. New `refused` field: optional, old and new versions get along.
1. A long unbroken line (state, output, or a 44-character title at 360 px) widens the dialog and moves Run sideways (measured: x 867 to 2251). `AppScreenDialog.tsx:44`, `AppScreen.tsx:136, :248`.
   Fix: `grid-cols-[minmax(0,1fr)]` on that `DialogContent` (tried, works). Check the side pane too.
2. A refused check still reads "kept failing" (`PlaybookSteps.tsx:136`, `en.ts:2052, 2829`, `pt.ts:2093, 2881`): own wording for the header and the notification when `playbook.refused` is set.
3. Mixed gate after the send-backs run out (`PlaybookRunner.ts:696`, `PlaybookRules.ts:295`): name each refused check beside its reason; don't say nothing started when others ran.
4. Focus the page's frame after closing the note; label it "Dismiss note" with a 24 px target; keyboard reach for the lead note box (`AppScreen.tsx:203`).

## Anders's recheck of 9dd651fa: changes needed
1. High: the page can scroll the box it shares with the Run buttons (`AppScreenDialog.tsx`, `AppsDock.tsx`).
2. Medium: `apps_install` can swap rows on an update (`AppsService.ts`) or put a new app on screen (`AppsDock.tsx`).
3. Medium: newer runs push out an open result and rows jump (`AppScreen.tsx`).
4. Low: a long name runs past the note (`AppPage.tsx`).
PO: Guido closes 1 to 3 by layout and state, which costs the person nothing, with Vint's points. Anders rechecks, then it is released.
**Decision q for the user**, the extra guard: A (recommended) ignore a click on Run until the button has been still for 500 ms, dimmed meanwhile; keyboard unchanged. B ask once more when a limit denies the clicked command. C no guard.

## Guido, 2026-12-28: all eight items done, head 3039b6858c9692dbc5d4738d2a123c8a200938a0 (gate green, main merged in)
Page and commands have separate places; an open app stays as opened until "Load new version" (console only, no server change); one `RunButton` (the q guard goes there); `refusedChecks` replaces the old field.
The person notices: dialog always 90% of the window tall; page 320 px instead of 384 at 800 px; description hidden at 640 px or less.
With Anders and Vint for recheck.

## Vint, 2026-12-28: 3039b685 CHANGES NEEDED (one). Earlier findings all closed. Send to Guido with Anders's recheck, one brief
1. **Medium, blocks:** the page's resize handle does little (`AppScreen.tsx:274-276`, `AppPage.tsx:142,156,183-188`): at 1280x800 the maximum is 345 px while the handle says 800. Fix: a chosen height takes room from the commands down to one row (7rem, not 12rem); the handle's maximum comes from the measured space; in the dialog, "Show on the floor wall" moves into the scrolling part (+50 px).
PO, fix too:
2. Side pane: when the open app is removed, the first app takes its place, so its Run buttons appear where the old ones were. Show nothing, or say the app was removed; same in the dialog, which closes without a word.
3. Focus ring cut at the edges (`AppScreen.tsx:269,274`). 4. The update note hides the app's title (`UpdatedNote.tsx:16`, `AppScreenDialog.tsx:71`).
5. Long descriptions cut with no way to read them (`AppScreenDialog.tsx:64`, `AppsDock.tsx:101`): a way that works with keyboard and touch, not only `title`.
6. The page is fetched again after every command run (`useOpenApp.ts:52`, `updatedAt`). 7. Focus after "Load new version" goes to the title or page.
Left as it is: page dropped and added back shows the old one with the note. `overflow-clip` fine; no docs video is wrong; many commands: 2 of 12 in view, scroll fine.

## Anders, 2026-12-28: 3039b685 CHANGES NEEDED (one Medium). HIGH and both MEDIUM closed, in three browsers
M1 Medium: a click on a Cubo toast runs the command under it (`AppPage.tsx`, `global.css`, `dialog.tsx`), in smaller windows; not in the side pane.
L1 Low: names pretend to be Cubo's words (closing quotes, direction characters) in app titles, `Run:` lines, rule titles.
Decision q: useful as an extra layer once M1 is fixed.
With Guido: Vint's points, M1 and L1, in one brief.

## Guido, 2026-12-28: all nine points done, head e9dc1b4c7284307d03747b6e0c665dd503a9a2ee (gate green, checked in three browsers)
With Anders and Vint for the final recheck. Then: merge main in, push, PR, release.

## Vint, 2026-12-28: APPROVED e9dc1b4c. Waits for Anders; then ONE brief to Guido:
- `shrink-0` on the separator (`HeightHandle.tsx:111`): the height it announces is up to 9 px off after the window shrinks (Vint tried it).
- `max-h-12` instead of `max-h-10` (`AppDescription.tsx:12`), so a cut description shows there is more.
- A tab in a name becomes a space (`WrittenOutTexts.ts:48-51`).
- Merge main: only `DocsEn.ts` and `DocsPt.ts`, tip `t3`. Keep both sides' sentences, with their pt-PT versions. Gate again.
Left as it is: the page can't be made smaller than its default in most windows.

## Anders, 2026-12-28: e9dc1b4c ONE SMALL CHANGE. M1, layout, removed app closed in three browsers
B1 usability, blocks: Open on a notice puts the drawer behind the app dialog (`sheet.tsx:20,24` to z-50). N1 app titles not checked (`AppRules.ts`). N2 fading notices, N3 two unquoted names.
All with Guido, plus Vint's touches and the merge of main; then Anders rechecks the diff, then release.

## 2026-12-28: Guido's fixes, head a660266878695d20c51639a9032dfda5fc37839b (main d222b359 merged in), gate green
- B1 done (z-50, three browsers); N1, N3, Vint's touches done; N2 dropped (the faded notice took clicks). New: drawer ignores clicks on notices (sheet.tsx).
- Merges with fix/page-reading without conflict. Anders asked for the last small recheck.
- Anders: OK to release a6602668, nothing blocks. PO: after #147 is on main, merge origin/main into fix/limits-page-runs, gate, push, PR.
- Follow-ups given to Guido on `fix/app-notices` (from a6602668): repeated notices need fixed ids (AppPage.tsx, CommandRefusals.tsx), one Sheet mounted for the queued-task drawer (sheet.tsx:20-25, PersonDrawer.tsx).
- Main a29c51d7 merged in: head 5421d346c3a45fc0b5bc04f143bb6ca3cdf35b47, pushed, PR opened (#148).
- Guido's follow-ups done: fix/app-notices c58ff218 (on a6602668), gate green; short review asked from Vint. Release after #148.
- Vint on c58ff218: OK to release. PO wants fixed first (Guido): a repeat can be hidden or lost (CommandRefusals.tsx:20, AppPage.tsx:149); "stays quiet" test can't fail; commandName quotable (AppsService.ts:379). Can wait: drawer's new name not announced to screen readers (PersonDrawer.tsx:36-42).
- Guido: fix/app-notices now 4d3a5fde7edb384e844cccba5dc9e0155761a18c (raiseNotice.ts, 1 s pause; commandName quotable; main merged), gate green. Short recheck with Vint. After #148 is on main: merge main in, push, PR, release.
- Vint: 4d3a5fde OK to release. PR #149 opened (tree equals #148 + this change), queued behind #148. Nit, can wait: notices pile up while the tab is in the background (raiseNotice.ts; reuse the old one while document.hidden).
