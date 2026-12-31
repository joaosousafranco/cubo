Anders Hejlsberg (Backend & API Security Engineer) finished the sub-task "PR #121 security re-check: installs" and reports:

**Verdict: merge.** I reviewed `825323ac`. M3, L1–L3 and L5–L7 are closed, and M4 is recorded as agreed. M2 and L4 are closed as I reported them, but I found one new Low (N1) in the code M2 relies on. N1 is already on `main`, so merging doesn't make it worse, and it must be fixed before part 2 calls `install()`.

Paths are relative to `packages/core-api/src`.

## New finding

**N1. Low (CWE-636, fails open): the apt policy reader skips lines it can't read.**
- **Where:** `adapters/debian-installer/DebianInstaller.ts:63`, `:66` and `:323-337`.
- **Problem:** the patterns only accept non-negative priorities. A source the administrator pinned at `-1` is ignored, not refused. This also corrects my first review, where I said every source offering the approved version must be official.
- **Proof:** I ran the real installer class against a fake program runner. "Goes ahead" means it reached the elevated install step.

| Policy answer | Result |
| --- | --- |
| Unofficial source at 500 | refused |
| Same source at `-1`, on the same version | **goes ahead** |
| Separate entry with the same version, only from that source at `-1` (listed first or last) | **goes ahead** |
| Source line with an unreadable priority | **goes ahead** |

- **Effect:** it needs a repository the administrator added and pinned negative, which then offers the exact approved version string. `apt-get` might then pick that copy and install it as root. Which copy apt picks needs checking on Debian.
- **Already live:** `resolve()` uses the same reader, so a card can already name the official archive in this case.
- **Fix:** accept negative priorities, and refuse any line in the version table that can't be read. Also check the archive named on each `Inst` line: a simulation naming `Evil:1/noble` goes ahead today if the policy looks official.

## Status of each finding

| # | Status | Evidence |
| --- | --- | --- |
| **M2** removals, origins | Closed, except N1 | `InstallPlans.ts:28`, `DebianInstaller.ts:146-163` |
| **M3** dialog after the limit | Closed in code; real `pkexec` unchecked | `NodeProgramRunner.ts:158-165`, `:205-232` |
| **M4** winget alias | Open, Medium, recorded | 0009:74-75 |
| **L1** `brew.env` | Closed (documented) | 0009:61-63 |
| **L2** winget version and publisher | Closed | `WindowsInstaller.ts:74-92` |
| **L3** one package header | Closed | `DebianInstaller.ts:172-176` |
| **L4** polkit sessions, own action | Closed | `DebianInstaller.ts:204-225` |
| **L5** Windows process tree | Closed | `NodeProgramRunner.ts:216-218`, `:234-246` |
| **L6** rebuild the plan | Closed | `DebianInstaller.ts:103`, `MacInstaller.ts:48`, `WindowsInstaller.ts:73` |
| **L7** exact command shown | Closed | `InstallPlans.ts:93`, `DebianInstaller.ts:279` |

## Your five questions

1. **Odd apt output:** the simulation reader refused empty, cut-off, translated, new-format and over-long answers. An indented `Remv` line with a removal count of 0 gets through, but `--no-remove` still stops a real removal. The policy reader is the weak part (N1).
2. **SIGTERM:**
   - **A running apt:** it can't be reached. Once `pkexec` is root, the system refuses the signal, and an office running as root sends none.
   - **A reused pid:** not possible. The time limit is cancelled on exit, and Node drops its process handle then.
   - **Windows and macOS:** elevated runs get no signal.
3. **Stored arguments:** no path runs them unchecked. All three installers compare the stored plan with a rebuilt one before asking or running anything.
4. **PowerShell fallback:** sound.
   - The path is fixed under `SystemRoot`, the arguments are constants, and no profile is loaded.
   - `SystemRoot` comes from the office's own environment, as it already did for `reg`.
   - It runs without extra rights and only adds folders to search.
5. **Decision 0009:** M4, `brew.env`, `pkexec` and the winget alias are stated honestly. Three sentences need correcting:
   - **Line 37-38**, "whose answer cannot be read, means nothing runs": untrue until N1 is fixed.
   - **Line 32**, "only from their own system paths": winget's alias is in the user's own folder, and Homebrew's folder is normally user-writable too. "Fixed paths" would be accurate.
   - **Unchecked systems:** it should also say that the real output of `apt`, `dpkg`, `winget`, `reg` and `taskkill` hasn't been checked.

## What to do when

- **Before the merge:** nothing from my part, once CI is green and Vint agrees.
- **Before part 2 calls `install()`:**
  1. Fix N1, with the three failing cases above as tests.
  2. Correct the three sentences in 0009.
  3. Check `pkexec` and its dialog on a Linux desktop: SIGTERM while it waits, and again once apt runs.
  4. Check on Debian which copy apt picks in the N1 case.
  5. Check M4 on Windows, then fix it or have the user accept it.
  6. Meet the part 2 conditions from my first report, which still apply.

An engineer should take 1 and 2. Items 3–5 need someone with those systems.

## Limits of this review

- **Not run:** the test suite, any real package manager, `pkexec` or Windows. The signal, pid and PowerShell answers come from reading the code and from how those systems are known to work.
- **One refused command:** it would have printed `NodeInstallHost.ts` and the package id patterns. I then opened that file with the Read tool, following your advice to use Read. It is unchanged in these commits. I didn't retry the id patterns.
- **State:** the worktree is unchanged and I posted nothing. My test script is in a scratch folder.
