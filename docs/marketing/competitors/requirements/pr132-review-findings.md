# PR #132 (office questions ask first): Vint's review, 2026-12-27

Head 961964dd. Verdict: merge once CI passes.

1. Low. A harness that never answers the mode change now breaks ordinary questions (`services/office-oracle/OfficeOracle.ts:453`): with `setMode` never
   resolving, a naming question failed after 90 s and its prompt was never sent. Fix: for questions without `askingMode`, give `setMode` a short limit
   of its own, then send the prompt anyway. To be sent to Dorothy together with Anders's findings.

#126's findings 4, 5, 6 and 8 are confirmed fixed on main (77fa7c47).
Not proven: a real Claude sign-in with the no-tools session. Ask the user to try it before own-words rules are switched on.

## Anders's security review of 961964dd: merge, nothing first

Tested against the pinned adapter 0.119.2 and a fake model server, dummy credentials. With the no-tools session: no tools offered, no user MCP server or
hook ran, and sign-in from `apiKeyHelper`, `env` in user settings and a stored OAuth file still reached the server. Not proven: Keychain, token refresh.

- To Dorothy in #132 (low): refused `terminal/create` and declined forms fail the check; child-session activity; returned mode compared; `persistSession: false`.
- **Medium, still on main, reduced by #132: the other office questions can run tools without asking** (`OfficeOracle.ts:356`): on Claude, whatever the
  user's own allow rules permit; the director and turn reader read agents' text in the task's folder. Keep out of GitHub until fixed.
  User to choose: A no tools for all office questions (recommended; also turns the user's hooks off there; machines with company-managed MCP settings may
  refuse such sessions, so a fallback is needed); B no tools but keep hooks; C leave.
- OpenCode and Goose have no asking mode: those questions run as before there. User to choose: keep, or not ask at all.
- Managed MCP settings may make every rule check fail closed (not reproduced).
- Accepted: a tool call after the response; managed-policy hooks.

# PR #131 (dependencies): Elizabeth, 2026-12-27
None of the 11 findings was reachable: the deck export never loads `image-size` (Chrome draws the slides, only PNGs reach `pptxgenjs`).
Kept as exact overrides. Follow-up: `ts-nestjs` is the user's library; moving `@nestjs/cli` to its dev dependencies removes two findings at the source.
The main checkout has adapter 0.118.1 installed, not the pinned 0.119.2: its node_modules is out of date.

## #132 at 2002f2b6: what stays open (Dorothy)
- Activity under a child id never announced with `subagent_update` can't be tied to its parent, and is ignored.
- A harness that reports another mode only in a notification, not in its reply, is not caught.
- `persistSession: false`: to be confirmed by Anders's probe.

## Anders's re-check of 2002f2b6: do not merge yet
1. Medium: `onReach` dropped by `CompactingSession.ts` `ContextWatch`, so refused terminals, declined forms and announced subagents don't fail the check in the
   app. Sent to Dorothy, with 3.
2. Low, follow-up, already on main: `TaskRunner.setAskingMode` (~1512) and `applyRunMode` (~1449) record the mode asked for, not the one the harness kept.
   Fix: also require `session.controls.currentModeId === modeId`; record the kept mode.
3. Low: a mode report before the `set_mode` reply is missed (`OfficeOracle.ts:456-463`).
Confirmed on adapter 0.119.2: `persistSession: false` leaves no transcript.
Accepted: events after the turn's end; a non-rule question whose mode change takes over 5 s runs in the harness's starting mode.
Lesson for S1f: test through `CompactingRuntime`, the wiring the app uses.
