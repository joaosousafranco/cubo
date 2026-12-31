Dorothy Vaughan (Software Engineer) finished the sub-task "PR 121 tools install review fixes" and reports:

**Pushed: `74152c21` on `feat/tools-install`.** PR #121 is open, mergeable and not merged, and its body is updated. I didn't wait for or check CI.

The commit went through using your message file (`1b753430`). Then `origin/main` (#122) was merged in, and the remaining fixes are on top.

Paths are under `packages/core-api/src` unless shown otherwise. "Already" means it was in the staged work.

| # | Status | Where | Test |
|---|---|---|---|
| Vint 1 removed package reads as installed | already | `adapters/debian-installer/DebianInstaller.ts:133` | `DebianInstaller.unit.test.ts:513` |
| Vint 2 `--no-remove` | already | `domain/models/InstallPlans.ts:28`; an old stored plan is refused | same test file `:287`, `:490` |
| Vint 3 failed kill reads as never ran | already, another way: errors are ignored while stopping, and the run reads `still-running` | `adapters/node-program-runner/NodeProgramRunner.ts:176`, `:213` | `NodeProgramRunner.unit.test.ts:465`, `:480` |
| Vint 4 `DEBIAN_FRONTEND` dropped | already (`Dpkg::Options`) | `InstallPlans.ts:30` | `DebianInstaller.unit.test.ts`, `APT_ARGS` |
| Vint 5 brew version order | fixed | `adapters/mac-installer/MacInstaller.ts:70` | `MacInstaller.unit.test.ts`, "reads from brew's record" |
| Vint 6 winget codes | fixed, **one differs from your list** (below) | `adapters/windows-installer/WindowsInstaller.ts:33`, `:40` | `WindowsInstaller.unit.test.ts:105`, `:120` |
| Vint 7 `reg` non-ASCII and failed call | fixed | `adapters/path-tool-finder/WindowsToolFinder.ts:47`, `:62` | `PathToolFinder.unit.test.ts:371`, `:396`, `:414` |
| Vint 8 literal cancel code | fixed | the codes are written out as numbers | `WindowsInstaller.unit.test.ts:105` |
| Vint 8 / L2 `--version` on `show` | fixed; publisher from the catalogue was already there | `WindowsInstaller.ts:74` | same file `:120`, `:180` |
| Vint 8 0009 on what is killed | already | `docs/decisions/0009…:46` | n/a |
| Vint 8 child dies too | fixed (test only) | n/a | `NodeProgramRunner.unit.test.ts:709`; it fails if only the parent is signalled |
| Vint interfaces: `still-running` end | fixed | `NodeProgramRunner.ts:139`, `domain/services/package-installs/PackageInstalls.ts:39` | `NodeProgramRunner.unit.test.ts:598`, `PackageInstalls.unit.test.ts:56` |
| M1 Linux dialog shows only the program | out of this PR (card warning) | | |
| M2 removals and unofficial origins | already | `DebianInstaller.ts:146` | `DebianInstaller.unit.test.ts:243`–`:364` |
| M3 dialog answerable after the limit | **partly**: the end promise is added, but no signal is sent to an elevated run | as for the interfaces row | as for the interfaces row |
| M4 user-writable winget alias | **not fixed in code**; recorded as a residual | `0009…:65` | n/a |
| L1 `brew.env` | fixed (doc) | `0009…:54` | n/a |
| L3 one `<id>:` header | fixed: two identical headers used to collapse into one | `DebianInstaller.ts:175`, `:191` | `DebianInstaller.unit.test.ts:380`, `:1008` |
| L4 polkit, every session kind and own action | already | `DebianInstaller.ts:204` | `DebianInstaller.unit.test.ts:349`–`:364` |
| L5 Windows process tree | already | `NodeProgramRunner.ts:221` | `NodeProgramRunner.unit.test.ts:504`, `:529` |
| L6 rebuild the plan in `install()` | apt already; brew and winget fixed | `MacInstaller.ts:48`, `WindowsInstaller.ts:73`, `DebianInstaller.ts:103` | `MacInstaller.unit.test.ts:127`, `WindowsInstaller.unit.test.ts:139`, `DebianInstaller.unit.test.ts:496` |
| L7 show the exact command | already | `InstallPlans.ts:93`, `DebianInstaller.ts:279` | `DebianInstaller` planning tests |

**Gate on the merged tree:**

| Check | Result |
|---|---|
| lint, typecheck, build | pass |
| coverage | 100% in all four packages, no test noise |
| perf | every number within the lowered budgets |
| test:scripts | 17 pass, 0 fail |

**For Vint and Anders to re-check**
- **winget `0x8A15010A`:** Microsoft's return-code table says "Installation failed. Restart your PC then try again", so it reads as a new failure, `restart-needed`, not as installed. `0x8A150109` and `0x8A15010B` read as installed, so part 2 isn't told a restart is pending.
- **M3:** Anders proposed sending SIGTERM to `pkexec` at the limit to close a waiting dialog. I left elevated runs unsignalled, as 0009 says. If your SIGTERM reading didn't cover this, it's still open.
- **PowerShell fallback:** it runs only when `reg`'s output can't be read as UTF-8. It has not been run on Windows, like the rest of the Windows code.

**Also**
- One of my commands was refused: a shell patch whose text probably matched an install limit. I didn't retry it and made those edits with Edit instead.
- Local `main` is 3 commits behind `origin/main` (none of its own). I didn't touch it.

---

Dorothy Vaughan (Software Engineer) finished the sub-task "Close M3 elevated run on timeout" and reports:

M3 is written and the gate passes, but **it isn't committed or pushed**. The permission prompt refused my `git commit` twice, the second time as a plain command on its own, so I stopped rather than try another way. `feat/tools-install` is still at `74152c21`, matching its remote, and the five changed files are uncommitted in `cubo.worktrees/tools-s4b`.

**To finish** (you, or whoever has permission to commit): commit those five files, then run a plain `git push`. A suggested message is `fix(tools): end a waiting password dialog at the time limit`. Vint and Anders can't re-check a pushed head until then.

**What changed** (all under `packages/core-api/src` except the decision record)
- **The fix** (`adapters/node-program-runner/NodeProgramRunner.ts:160-164`, `:201-226`): at the time limit, an elevated run on Linux gets one SIGTERM, sent only to the `pkexec` process.
  - If the process ends, the run is `timed-out`.
  - If the signal is refused or the process stays, it is `still-running` and keeps its end promise.
  - Windows and macOS behave as before.
- **One addition you didn't ask for:** an office running as root sends nothing. The system wouldn't refuse its signal, so apt would receive it.
- **Tests** (`NodeProgramRunner.unit.test.ts`, about lines 583-700), using the fake child and fake timers:
  - one SIGTERM and no group signal, ending as timed out;
  - a refused signal;
  - a process that stays;
  - nothing sent on Windows, on macOS or as root.
  - The older "may not stop" tests are updated to match.
- **Comments:** `domain/ports/ProgramRunner.ts:19-22` and `:51`, and `adapters/debian-installer/DebianInstaller.ts:95`.
- **Decision 0009** (`docs/decisions/0009-office-runs-approved-installs.md`, about lines 47-53 and 72-73): says what is signalled, why that is safe for a running apt, and that real `pkexec` and its dialog are still unchecked on a Linux desktop.
- **Restart pending:** recorded in 0009, not built. A `restartPending` flag would change the success type across the installer port, all three installers, the fakes and their tests.

**Gate**, run on the uncommitted tree on top of `74152c21`
- `origin/main` hadn't moved, so there was nothing to merge and no conflicts.
- Lint and typecheck pass. Lint printed one warning and one info note, both in files this change doesn't touch.
- Coverage is 100% on every metric in all four packages (24, 404, 202 and 6 test files), with no stray output or `act(` warnings.
- Build, perf (all within budget) and `test:scripts` (17 of 17) pass.

No real `pkexec` or install was started. Two earlier calls were also refused: a script that edited the test file, and a combined commit, lint and typecheck. I made the edits with the Edit tool and ran lint and typecheck separately.
