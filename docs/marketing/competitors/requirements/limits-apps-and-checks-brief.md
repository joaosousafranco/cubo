# Brief to send: limits also cover app commands and later runs of scheduled checks

Sent to Guido van Rossum on 2026-12-28, with slice 3 (decisions g and h).

Goal: a limit the user set ("the office denies these") holds for a command whoever starts it: today an app's own commands and the later runs of a scheduled check start without the limits being read. For people who rely on limits to keep agents from doing something.

Where: new worktree `cubo.worktrees/limits-apps-and-checks`, branch `fix/limits-for-apps-and-checks`, from the current origin/main (df851341 or later; it has #133, #134, #135). #137 touches CommandLine.ts and RuleMatching.ts: leave those files alone, say if they must change. Local only, no push. Background: points 2 and 3 of limits-other-paths.md.

Slice 1, app commands (`apps_run` and app automations):
- Given a limit that denies the shell line an app command would run, with its arguments filled in, when an agent runs it with `apps_run`, then nothing starts and the agent gets the same kind of refusal as elsewhere, naming the limit.
- Given the same, when an app automation is due, then nothing starts, the refusal shows where that automation's failures show today, and it does not retry in a tight loop.
- Given a command no limit denies, then it runs exactly as today.
- Limits are the floor's, read at the moment of the run, not when the app was installed.
- Assumption: a person clicking a command in the app's page works as today. Report what that path does now and whether the office can tell the two apart safely (an agent must not pass as the person).

Slice 2, scheduled checks (`schedule_repeat`):
- Given a check whose command a limit denies, added after the check was scheduled, when the check is due, then the command does not start, and the task learns why, once.
- Given a check that goes to the approval card, then the limits are read before it is ever run.

Reuse the reading that `terminal/create` and the permission desk use. Built-in and the user's own limits both count.

Report only: a command of about 17 million characters makes the limit check throw. What does the permission desk do then: refuse, ask or allow? Prove it with a small test that is not committed. If it allows, say so at once.

Rules: CLAUDE.md at the root and per package; Docs in English and pt-PT if a user sees the change; budgets never raised; neutral commit messages, `git commit -F <file>`, real model in Co-Authored-By; test lines and messages written with file tools; report refusals, do not work around them; about 15 GB of disk free: one worktree, no clones. One commit per slice, test first.

Gate without CUBO_HOME: lint, typecheck, coverage (agent variables unset, 100%, clean output), build, perf, test:scripts.

Report: head sha, changes per slice, each criterion met or not with its test, each check's result, the two answers, open questions. Then Anders reviews.
