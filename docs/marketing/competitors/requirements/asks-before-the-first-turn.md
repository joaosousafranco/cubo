# Asks before the first turn

Branch `fix/asks-before-the-first-turn`, head 963dce1e6670d7f67914d19d3bca00406d8c64ed. Vint approved on 2026-12-28.

## Follow-ups

1. **Low, new with this change.** An old session's request still waiting on the rule reads when its turn fails, with the task restarted within those milliseconds, resumes as if it belonged to the new start. It gets only what the current dial, rules or the person's answer would allow. `PermissionDesk.ts` (`startBegins`), called from `TaskRunner.ts`.
   Fix: count starts in the desk; read the count on entry to `ask` and `commandToStart`, refuse if it changed after the awaits.
2. An "allow" given before the turn loses its one-start pass; costs a second question. Left as it is.
3. Requests made inside `session/new`, resume and load are still cancelled. `session/new` is not cheap to improve; resume and load are easier because the id is known.
4. A dead agent process's card can still be answered, to no effect.
