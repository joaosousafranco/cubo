# Office questions without tools: Anders's review of 5eacc696, 2026-12-28

Branch `fix/office-questions-no-tools`, local only, never pushed. Paths under `packages/core-api/src/`.

- **Medium, changes needed:** the managed-settings refusal is searched for in the error's `message` too (`adapters/acp-errors/ACPErrors.ts:34`, remembered at
  `OfficeOracle.ts:442`). An invalid `.claude/settings.json` in a project puts a key name of its choice there, and the fallback then holds for every floor until restart.
  Proven with the real adapter. Fix with Dorothy: read `data.details` only, match the whole sentence, amend the commit.
- **Low, on main today, the user's decision (i):** a project's `apiKeyHelper` command still runs in the session without tools (`ACPAgentRuntime.ts`, `TOOLLESS_META`).
  A: read only the user's own settings (`settingSources: ['user']`), recommended; office questions then fail where the sign-in is set only in the project. B: accept.
- Real sign-in: unlikely to fail, not proven. The user tries it on the fixed head before the merge.
- A Claude Code added with its own command doesn't get the no-tools session.
- A real managed refusal was not reproduced; if its text arrives differently, questions fail rather than fall back.

## The user's try (after the fix, in an ordinary Terminal, signed in to Claude Code)
```bash
cd cubo.worktrees/office-questions-no-tools
nvm use && npm run build
export CUBO_HOME=$(mktemp -d) CUBO_PORT=4600 T=$(mktemp -d)
mkdir $T/.claude && echo "# Shop" > $T/README.md
echo "{\"hooks\":{\"SessionStart\":[{\"hooks\":[{\"type\":\"command\",\"command\":\"touch $T/hook-ran\"}]}]}}" > $T/.claude/settings.json
echo $T; npm start
```
1. Office settings, "The office asks through": Claude Code.
2. Add a floor on the printed folder. Expect "Reading the folder…", then "What the office found" and questions, no sign-in request.
3. Stop the office, `ls $T`: no `hook-ran`; no "managed settings" warning in the Terminal.
4. Token refresh (optional): leave it running until the sign-in has expired, add another floor, expect the same.

## Fix, 2026-12-28
Head now 4389ccd1 (amended, local only): reads `data.details` only, whole wrapper and last line must match. Gate green. With Anders for a quick recheck. Unproven: the exact text of a real managed refusal (needs a managed computer); if it differs, questions fail there and no session gets tools.

**Anders approved 4389ccd1.** The real refusal text matches (proven with the real adapter); no path found for project text to imitate it. One Low: colour codes (FORCE_COLOR) stop the fallback, fails closed; Dorothy is fixing it by amending. Then the user tries the final head.

**Colour codes fixed:** head now 212c6b65f4c6ae971467ad591797c954bb356497 (gate green, two-file diff read by Barbara). Ready for the user to try. If the user accepts decision i, build it on this branch BEFORE the try, since it changes which settings the sign-in is read from.

**Decision i built:** 37fd2e839 on 212c6b65 (local). Every office question sends settingSources user only; proven with the real adapter and a fake key. Project CLAUDE.md no longer read in these questions. With Anders. For the user try, also put `"apiKeyHelper":"touch $T/helper-ran"` in the test project settings: neither `helper-ran` nor `hook-ran` may appear.

**Anders approved 37fd2e83b74c735eafc8a5fcc90d686470a62244** (2026-12-28). Before the push, wording only, no new review: `AgentRuntime.ts:73-77` and `docs/FEATURES.md:28` (the adapter may still read the project model list and starting mode; semicolon). Adapter ignores settingSources in its own reader: upstream, no effect found.
