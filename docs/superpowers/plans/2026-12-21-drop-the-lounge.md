# Drop the lounge: people without work leave at once

## Decision

**Context.** Today a person with no work goes to the floor's *lounge*: a dismissed helper, a helper whose lead's task
closed, a lead whose task closed. They wait there until the floor's "release after N hours" passes (48 by default; an
hourly routine checks), or until the user fires the lounge, or new work picks them. The user wants the lounge gone: a
dismissed colleague leaves at once.

**Options.**
1. *Only dismissal fires.* Others still wait, now at their desk, and leave after N hours. Small change, but a waiting
   room under another name stays, and so do the timer, the countdown and the setting.
2. *Nobody waits without work (chosen).* As soon as a person has no work, they leave the office. The lounge, the
   release timer, the countdown, the "keep for N hours" setting and "Fire everyone in the lounge" all go.

**Consequences.** New work no longer reuses an idle person of its type; it hires (or, with hiring off, goes to the least
busy person of the type). Each task already opens its own session, so nothing is lost there. A hand-off between
playbook steps lets the previous step's person go. Fired people cannot come back by name: "delegate to them by name to
bring them back" goes away from every text.

**Who stays without work** (the only exceptions):
- the floor's lead (head desk) and the floor director (their desk task never closes);
- a person whose task is *stopped* (a stopped task is open and can restart);
- a helper not dismissed whose lead's task is still open (unchanged: they keep their desk until the task closes);
- someone hired by hand who has not had a task yet (they wait for their first one);
- someone whose agent type fits queued work on their floor that waits for a free person (they take it).

The user did not answer the two questions asked (idle people after a task closes; hand hires); the plan follows the
recommended answers above. If the user prefers "only dismissal fires", drop steps 3–5 and keep the timer.

## Server (core-api, contract)

1. **`StaffService.releaseFree(floorId?: string)`** replaces `releaseIdle` and `fireLounge`. For each member (of the
   floor, when given): skip if floor lead, `withoutWorkSince` is undefined, they never had a task, or
   `fitsQueuedWork`; else `remove(member, { kind: 'released', name, agentTypeId })`. Returns the ids let go. Add a
   `Staffing.hadWork(staffId, tasks)` (any task with their `staffId`) to keep the rule in the model.
2. **Call it where work ends**, after the work closed:
   - `TeamworkService.dismiss` — after saving `dismissedAt`. The reply (`Teamwork.describeDismissal`) says they left the
     office, or that they still work on another task and stay (check `withoutWorkSince` first to pick the text).
   - `TasksService.close` — after the task and its sub-tasks closed (covers sub-task reports, which close through it).
   - `TasksService.stop` — sub-tasks still *queued* are dismissed there; their people may now be free.
   - `PlaybookRunner` after `runner.handOver` succeeds — the previous step's person.
   - `FloorsService` where it dismisses tasks (line ~254), if the floor stays open.
   `TasksService`/`PlaybookRunner` → `StaffService` may need `forwardRef`, as `TeamworkService` already does.
3. **Safety net:** `OfficeRoutines` runs `releaseFree()` at start and every `RELEASE_CHECK_MS` (keep the hour), for
   anything closed while the office was down or by a path not listed above.
4. **Remove** `staff.fireLounge` (contract `Commands.ts`, `staff.controller.ts`), `LoungeFiring`, `releaseIdle`,
   `StaffingPolicies.releaseDue` and `staffingPolicy`, `StaffingPolicy`, `release`/`releaseAfterHours` from
   `FloorStaffing`, the `floors.setStaffing` input (keep `autoHire`), `releaseAt` in `OfficeQueries` and the snapshot
   (`OfficeSnapshot.ts`), `withoutWorkHours` in `Notices.ts`. Check that stored floors and notices with the old keys
   still load (zod strips unknown keys unless `.strict()`; add a test with an old stored floor).
5. **Texts:** `Task.ts` (`dismissedAt` doc), `Teamwork.ts` (line 51 and `describeDismissal`), `ColleagueTools.ts`
   (`colleagues_dismiss` description), `TasksService.stop` doc, `BuiltInSkills.ts` and `.claude/skills/delegate-work/SKILL.md`
   (same text: "`colleagues_dismiss` with their name lets them go: they leave the office."). Grep `lounge` and
   `bring them back` until only history docs match.

## Console

6. Remove `OfficeSelectors.loungeOf` and the `idle` count of `FloorActivity` (or count people without work from tasks, if
   a counter still shows it — check its users); `FireLoungeDialog`, the `fireLounge` dialog kind and palette item, the
   FloorBar menu entry and button, the board's lounge column, the scene's lounge room (`OfficeLayout` `Lounge*`,
   `loungeSpots`, `layoutOffice(groups, lounge)` → `layoutOffice(groups)`, `OfficeScene`, `PersonBubbles`,
   `WorkSignMark`), `--scene-lounge*` and `.lounge-sway` in `global.css`, the "keep people" control in `SlotsPopover`,
   `ReleaseCountdown` and its uses (`PersonDrawer`, `BoardView`, `OfficeScene`), `toast.releasedAfter`.
   The few people who still have no work (hand hires, a stopped task) sit idle at their desk in their department.
7. i18n `en.ts` and `pt.ts`: drop the lounge, fire-lounge and keep-hours keys; reword the floor intro (en.ts ~114) and
   any text naming the lounge, in both languages.

## Docs

8. `README.md`, `docs/FEATURES.md`, `docs/ONBOARDING.md`, `docs/ROADMAP.md`, `docs/brand/GUIDELINES.md`,
   `docs/brand/names.html`: say that a person leaves as soon as they have no work. Leave dated specs/plans as history.

## Tests that show it works

- `StaffService.unit.test.ts`: `releaseFree` lets go a person whose only task closed; keeps the floor lead, a person
  with a stopped task, a helper on an open task not dismissed, a hand hire with no task yet, a person whose type fits
  queued work; scoped to the floor given. Replace the `releaseIdle`/`fireLounge` tests.
- `TeamworkService.unit.test.ts`: dismissing a helper removes them from staff and the reply says they left; dismissing a
  helper who leads another open task keeps them and says so; a running sub-task is cancelled first.
- `TasksService` unit tests: closing a task lets its lead and its helpers go; stopping keeps them.
- `PlaybookRunner` unit test: after a hand-over the previous step's person is let go.
- `Staffing` unit test for `hadWork`; `StaffingPolicies` test for `setStaffing` keeps only `autoHire`; an old stored
  floor with `releaseAfterHours` still loads.
- `staff.controller.unit.test.ts`: `staff.fireLounge` is gone (remove its tests).
- Console: `OfficeLayout.test.ts` lays out departments only; `FloorPage.test.tsx`, `CommandPalette.test.tsx`,
  `PeopleDialogs.test.tsx`, `OfficeSelectors.test.ts`, `FloorLeads.test.ts` lose their lounge cases; a person without
  work renders at their desk.
- Gate from the root: `npm run lint`, `npm run typecheck`, `npm run test:coverage` (100%), `npm run build`; then
  `grep -ri lounge packages .claude README.md docs --exclude-dir=node_modules` matches only dated history docs.
- Functional check with the fake ACP agent: a lead delegates, then dismisses the helper → the helper disappears from
  the floor at once and a "released" notice shows; a finished task's people leave when it closes.
