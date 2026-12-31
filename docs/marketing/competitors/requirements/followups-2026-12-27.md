# Follow-ups found on 2026-12-27, not started

## Dependencies with known vulnerabilities

`npm audit` on the current lockfile: 11 findings, 3 high, 6 moderate, 2 low. All were there before this week's PRs. No CI job runs the audit.

- **Shipped with the app (production dependencies):** `pptxgenjs` pulls in `image-size` (high): a crafted JXL, HEIF or ICNS image can hang the program.
  To check: can an image an agent or a website supplies reach it through the deck export? The suggested fix is an older `pptxgenjs` 4.0.0.
  `@jsfsi-core/ts-nestjs` pulls in `@nestjs/cli` and `minimatch` (low).
- **Build tools only:** `electron-builder` and what it pulls in (`minimatch`, `semver`; moderate), and `tar` (high; symlink and hang problems).
  `npm audit` reports a fix for `tar`.
- Next step: a supply-chain-security-engineer works out what is reachable and proposes updates in one PR.

## Left over from #128 (early interrupts)

- A message kept after an early interrupt is lost if the office restarts before the next message. Needs: the unsent text saved on the task as `recap` is,
  its attachments put back in the store, and the instructions recorded as sent only once they are.
- An interrupt just after the prompt went out, before the agent begins, can still be dropped by a real adapter.
- On a harness with no system prompt, a resumed session that compacts before its first prompt may put the preamble on `/compact` (from reading the code).

## Other office questions run with no asking mode

See the last section of `pr126-security-findings.md`. Medium, already on main. Reuse the fix for M1.

## Left over from the #129 review (Vint)
- Steer then stop after the turn started: the steer text is not recorded in the conversation, and its files go with an unrelated message. A turn that fails with a steer pending appears to lose it the same way. Low to medium; needs its own fix.
- After a sign-in failure the notebook, rules or brief are sent again. Low, extra tokens only.
- Clearing `sessionId` can discard a resumable conversation; a refinement is to clear it only when the agent produced nothing. Accepted for now.
- (Guido) A task dismissed while its own turn's prompt is being composed may still try to place that turn's files after its workspace is gone. Not fixed in #129.
- (Guido) A harness that sends its "please sign in" text as an agent message would have the kept draft dropped without a notice. Vint is rating it.

## Left over from #130 (Vint, 456ec2e7), before Approve install opens on Windows
- `WindowsInstaller.ts:44`: when winget says "already there" but lists nothing, the card says another version is installed. Give a reason with true text (`missing-after`).
- `WindowsInstaller.ts:138-144`: with several versions side by side, prefer the row equal to `plan.version`, otherwise the first.
- `--no-upgrade` on apt and winget comes from their documentation; try both on real systems, and which winget version added it.

## 2026-12-28: slow console tests
- `FilesPage` "change too large to compare" hit the 5 s limit twice while the machine load was above 40; `NeedsYouRail` and `NodeTaskCopies` once. Passed on the third run. Make them fast at the cause (small PR).

## 2026-12-28: #138 (Fei-Fei)
A change to an agent type, skill or model while a person works did not apply to the next queued or "send now" message. Fixed in #138; two loose ends being closed on the same PR. Then review by Vint, merge after #130.
#138 is now a97a7ead (CI green), with Vint. Left for later, lost messages: (1) opening the replacement session fails; (2) a message to a task with no session, stopped while it opens (older than #138); (3) two sends at the same instant (by reading, `TasksService.send`). Do them as one small task: a message a person sends is never lost.
Vint on a97a7ead: changes needed (2026-12-28). A stop ignored when a message follows it while the old session closes (new window from #138), and lost, late or old-version messages around the checkpoint at the end of a turn (on main too). All with Fei-Fei on #138, then Vint rechecks.

## #138, after Vint's recheck of 4485fd63 (2026-12-28)

With Fei-Fei: a rewind or start fresh must hold the task while it rewrites (lost message, closed session); late edit
in open() around keepHeld; a test title. Then a short recheck by Vint, then merge.

Later: opening a session has no timeout, so a harness that never answers keeps the task busy and messages wait
silently; "send now" as a turn ends shows an error and may attach a file twice on retry; a failed turn drops queued
messages; kept messages are lost on an office restart.

## #138 at fe847b05 (2026-12-28): CI green, Vint's last recheck asked
Decided by Barbara: a message queued before a rewind goes into the rewound conversation; Close drops the queue.
Later: a sub-task dismissed between its session opening and its turn starting can throw a TypeError (race, seen once
in a test); two messages at the same instant may put both sets of files on the first (attachment store).
Merge order: #140, then cards-say-what-they-do and #138, each with a fresh CI on main.

Vint approved #138 at fe847b05. With Fei-Fei now: merge of 11431581 (#140), then three tiny fixes (takeTurn on a task
closed in the gap, pumpIfQueued on a deleted task, start fresh dropping by count). Vint then reads only that.
Later: Close is not held during a rewind, so one landing while a rewind previews or restores can write to a closed
task (older than #138). The office has no handler for a rejection nobody handles: decide whether one should log and
keep it running.

Vint approved #138 at 2bca7702 (2026-12-28). Fei-Fei runs the gate to its end, pushes, CI; then merge after #141.
Guido: fix/asks-before-the-first-turn, from 2bca7702: a permission asked during set-up strands the task (on main too).
Its own PR after #138.

- 2026-12-28 (Vint): the docs video set-up no longer works. `docs/marketing/videos/recording/lib.mjs` looks for `token=` in the office log, which now prints a `#pair=` link; app installs need the console key too. Fix before the next recording.
