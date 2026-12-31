# Brief to send: fixes from the reviews of 32e2f662 (Anders and Vint, 2026-12-28)

Sent to Guido on 2026-12-28 (without decision l), on top of `fix/answers-name-their-card` 9031cd8f. Heads before it: terminals 6cfb4ead, answers 9031cd8f, both local with a green gate.

Paths under `packages/core-api/src/domain/services/`.

## Must fix, test first
1. **Variable names (Anders, medium).** Given a `terminal/create` variable whose name is empty, very long, or holds `=` or a control character, then nothing starts, before the limits are read; the refusal does not repeat the name, and its text is in no error, log or transcript. (`PermissionDesk.checkCommand`, `ACPTranslation.terminalRunFrom`.)
2. **Floor director and queued questions (Vint, medium).** Given two questions asked together, when the second is shown, then the director is asked about it too. `askDirector` runs from `show()` with the same conditions. (`PermissionDesk.ts:159-163`, 432.)
3. **"Tell" level (Vint, medium).** Given `run: tell`, when a program starts with `terminal/create`, then the "went ahead" notice is given, as for a permission request, once. Check it against the "Acting as you" work already done. (`PermissionDesk.ts:237`.)
4. **Tests that protect the wiring (Vint, medium).** Each must fail when its piece is removed: `turnStarted` (`task-runner/TaskRunner.ts:1149`): stop, next turn, the terminal starts; `turnEnded` (1151): a card waiting at the end of the turn is withdrawn; three queued cards shown in order, each with its own answer id; the question guard and the `execute`-only guard on passes; two equal starts at once get one pass and one card.

## Small, same work
5. A permission card must not appear after a stop: `ask` checks `halted`, except the folder-access question, which a restarted task asks before `turnStarted`.
6. The queue has a limit per task (20); beyond it, refuse. Cut long titles and variable names on cards and say they were cut; escape text-direction characters.
7. `commandToStart` re-reads the task after the rules are read.
8. One private method for "pin, standing rule, dial", used by `ask` and `commandToStart`.
9. Console, `Attention.ts:92` `askKey`: the title is compared without upper/lower case, so two different commands can be grouped under one "Allow all". Compare it exactly.
10. Docs: "the very same command"; pt-PT "Um comando que acabou de permitir não volta a pedir autorização."; say that a task shows one card at a time.

## Decision l (the user has not answered yet)
- a. No pass when the harness adds variables the card did not name.
- b. "Always allow" for terminals only in the task's folder with no variables; hide the button otherwise.
- c. "Always allow" matches upper and lower case exactly, for all commands.

## Afterwards
Anders rechecks 1, 5, 6, 9 and l; Vint rechecks 2, 3 and 4. Double presses are covered by the card-id branch: ask Vint to try a fresh second click on a card that has just appeared.

## Fixes built: 8637b9a9 on `fix/answers-name-their-card` (2026-12-28), local, gate green
Holds the whole series: apps and checks, terminals, answers, main with #137. Anders (worktree `limits-apps-fixes`, detached) and Vint recheck. Then ONE PR for the series; it does not wait for j, k, l unless Anders says publishing first makes something worse. Next branch, Guido: `fix/dial-reads-whole-command` (a command in parts is read as run, not commit: on main today).

### Anders on 8637b9a9: one must-fix, then publish (2026-12-28)
- **M1, with Dorothy** (`limits-apps-fixes`, branch `fix/answers-name-their-card`): two answers with the same id make Reject count as Allow; needs a faulty or hostile harness. main misrecords it too; the pass is new in the series. Anders rechecks that small diff.
- L1 to L3 with Dorothy (invisible characters, "Acting as you" text, whole variable names). L4 and L5 with Guido on `fix/dial-reads-whole-command`.
- **main is exposed until the series is merged:** the dial's git pattern grows exponentially with repeated options and could freeze the office. Keep public text neutral.
- Publishing before j makes nothing worse; decide j soon, because the diff makes the page gap slightly easier to spot.
