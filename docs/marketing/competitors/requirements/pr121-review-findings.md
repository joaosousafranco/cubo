Vint Cerf (Code Reviewer) finished the sub-task "PR #121 review: runner and installers" and reports:

**Review of PR #121 at `8a922882`: fix first.** The fixes are small. I found nothing critical or high. Nothing calls `install()` yet, so none of this can bite a user today.

Paths are relative to `packages/core-api/src`.

## Fix before merge

**1. Medium: apt can report a removed or broken package as installed.** `adapters/debian-installer/DebianInstaller.ts:116`
- `dpkg-query -W -f=${Version}` exits 0 with a version for a package that was removed but not purged. It does the same for one left unpacked or half-configured by a failed install.
- If part 2 trusts this, it says "Installed jq 1.7.1" when `jq` isn't there.
- Fix: query `-f=${db:Status-Status} ${Version}`, return a version only when the status is `installed`, and add the removed-but-not-purged test.

**2. Medium: the approved `apt-get install --yes` may remove other packages.** `domain/models/InstallPlans.ts:68`
- To satisfy dependencies, `--yes` can remove non-essential packages without asking.
- The person approved "install X", and nothing tells them something else will be removed.
- Fix: add `--no-remove` to the plan's arguments, so the card shows what runs. Do it now, because this changes the stored argument list. Check how plans already stored from S4a are then accepted.

**3. Low: a failed kill is reported as "never ran".** `adapters/node-program-runner/NodeProgramRunner.ts:145-146`
- `child.kill()` emits `error` synchronously when it fails, for example `EPERM`.
- The `error` listener then settles `could-not-start` before `failed('timeout')` runs, although the program ran and may still be running.
- Fix: call `failed(...)` first, then `this.end(...)`.

## Fix in part 1 or part 2

**4. Low: `pkexec` drops `DEBIAN_FRONTEND=noninteractive`.** `domain/models/ProgramEnvironment.ts:28`, `DebianInstaller.ts:109`
- `pkexec` resets the environment, so the switch SC-27 expects never reaches `apt-get`. The runner test only proves that `pkexec` receives it.
- stdin is closed, so it won't hang. A configuration-file prompt would hit end of input and leave dpkg half-configured.
- Fix: pass `-o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold` in the plan, or record this in 0009. I wouldn't wrap the command in `/usr/bin/env`, because the password dialog would then name `env`.

**5. Low: brew's "newest last" isn't guaranteed.** `adapters/mac-installer/MacInstaller.ts:67`
- Versions come in name order, so with 1.9 and 1.10 both kept it reports 1.9.
- Fix: prefer `plan.version` when it is listed, otherwise compare numerically.

**6. Low: some winget successes read as `exited`.** `domain/services/package-installs/PackageInstalls.ts:37-38`
- "Already installed, no newer version" and "restart needed to finish" return non-zero codes.
- Fix: map those codes, or have part 2 check `installedVersion()` against the plan's version before saying it failed.

**7. Low: non-ASCII Windows paths may be lost.** `adapters/path-tool-finder/WindowsToolFinder.ts:46-51`
- `reg.exe` writes in the console code page and the output is read as UTF-8. A folder under `a user folder with a non-ASCII name` would not be found after install. I haven't checked this on Windows.
- A failed `reg` call also replaces the entries read earlier with nothing.

**8. Nits**
- `WindowsInstaller.unit.test.ts:93` uses the constant it is testing, so a wrong cancel code would pass. Assert `0x8a15010c`.
- `WindowsInstaller.ts:46` checks the publisher of the latest version, while it installs `plan.version`. Add `--version` to that `show`.
- `docs/decisions/0009…:42` says a stopped run is "killed with everything it started". On Windows only `winget` is killed, so say so.

## Interfaces for part 2
Passing the stored plan straight to `install()` works, because it extends `ResolvedInstall`. Part 2 has to handle these:
- **Check the stored plan first.** `install()` trusts `plan.argv` and `elevation` as given, so the keyed digest check must come before it. Rebuilding the arguments inside each installer and refusing a mismatch would make it harder to misuse.
- **`still-running` needs an end signal.** There is no proposal state for it, and the queue would start the next install while apt still holds its lock. A promise for the end, carried on the failure, would solve both. It can also mean the password dialog is just unanswered, and the install runs later.
- **`installedVersion()` returning nothing is ambiguous.** It means either "not installed" or "couldn't ask", so don't turn it into "failed" on its own.
- **Call `ToolFinder.refresh()` after a run.** The installers don't.

## What holds up
- **Runner:** I found no double settlement or zombie process, and output is bounded.
- **Planning:** the `pkaction` question only runs with `pkexec` and a desktop session, and it falls to *you run it* when polkit can't be asked.
- **Homebrew prompts:** with no terminal, ask mode skips its confirmation, according to the local Homebrew source.
- **Tests:** by reading them, the installer, `PackageInstalls` and PATH tests would catch a broken implementation. Each refusal case asserts nothing ran. The gaps are the ones above, plus no test that a child of the killed process dies too.
- **Docs:** I found no console text that the planning change makes wrong.

## Not checked
- **Real systems:** `dpkg`, `pkexec`, winget and `reg` behaviour above comes from my knowledge of those tools, not from a run.
- **winget detection:** in the manual Windows check, confirm the office finds `winget.exe` at all. `stat` on a WindowsApps alias can fail in Node, and that code predates this PR.
- **CI:** still in progress when I finished.

I ran only read-only `git` and `gh` commands and read the source. I ran no tests or installs and edited nothing.

**Left to do:** an engineer makes fixes 1–3. The backend security engineer should also look at fix 2 and at dependencies pulled from third-party repositories, since only the named package's source is checked.Anders Hejlsberg (Backend & API Security Engineer) finished the sub-task "PR #121 tools install security review" and reports:

**Verdict: fix first, but the fixes are small.** I found no critical or high issue, and no way for an agent to get root without the system's own dialog. Nothing calls `install()` yet, so nothing is exploitable through it today. Fix M2 and correct decision 0009 before merging; the rest must be in before part 2 calls `install()`.

**How far this is proven:** only L1 was proven by running something. I wrote tests for M2–M4 and L2–L4 in a temporary copy, but the command was refused and I didn't retry. The rest is read from code, plus documented behaviour of the package managers and polkit where I say so.

## Medium

**M1. The Linux dialog probably doesn't show what the person approved (CWE-451).**
- **Where:** `DebianInstaller.ts:107-112`, decision 0009 lines 37-40.
- **Problem:** as I know it, `pkexec`'s default message names only the program ("…to run `/usr/bin/apt-get`…"), and GNOME shows no arguments. The threat model's Q-S2 assumes the arguments are shown.
- **Exploit:** an agent waits for the approval, then starts its own `pkexec /usr/bin/apt-get …` for another package. The dialog looks the same. It can probably also end the office's `pkexec` while the dialog waits, because that process still has the user's real uid.
- **Proof:** read from code and from knowledge of polkit. Check on GNOME and KDE.
- **The user should choose:**

| Option | Cost | What it leaves open |
| --- | --- | --- |
| **Keep `pkexec` and warn on the card (recommended)** | Some card text | A well-timed swap can still work |
| Always *you run it* on Linux | No one-click install | Clipboard swaps and cached `sudo` (T4) |
| Cubo's own polkit action with a clear message | A one-time setup as root | An agent can still open its own dialog |
| Accept as it is | None | All of the above |

With the first option, the card says the dialog names only `apt-get`, to expect exactly one, and to cancel any other. If `pkexec` ends by a signal, warn the person.

**M2. An approved apt install can remove other packages (CWE-863).**
- **Where:** `InstallPlans.ts:68`, run by `DebianInstaller.ts:109`.
- **Exploit:** an agent proposes an official package that conflicts with one already installed. `--yes` accepts the removal of any non-essential package, and the card doesn't mention it. The `sudo` command people can already copy has the same problem.
- **Related gap:** only the named package's origin is checked. Dependencies can come from any repository the administrator added, so "the distribution's own archive only" is too strong.
- **Proof:** read from code; `--yes` behaviour is documented by apt.
- **Fix:** add `--no-remove`. Before running, do an unprivileged `--simulate`, and refuse removals and unofficial origins.

**M3. After the time limit, the consent dialog can still be answered (CWE-613).**
- **Where:** `NodeProgramRunner.ts:143-147`, `PackageInstalls.ts:44`.
- **Exploit:** the 15 minutes include the wait for the password. The office reports `still-running`, but answering the dialog hours later still installs. The final result is thrown away, so part 2 can't tell when it is safe to start the next install.
- **Proof:** read from code.
- **Fix:** at the limit, send `SIGTERM` to `pkexec`. It should end a waiting dialog and be refused once the process is root (test this). Also expose the final exit to the caller.

**M4. The winget "fixed place" can be written by the user (CWE-426).**
- **Where:** `SystemPrograms.ts:71-73`.
- **Exploit:** an agent replaces `%LOCALAPPDATA%\Microsoft\WindowsApps\winget.exe`. The fake returns the pinned publisher, then raises its own UAC prompt just when the person expects one.
- **What still protects:** UAC shows the real program's signer.
- **Proof:** read from code; not tested on Windows.
- **Fix:** resolve the alias, require its target to be the App Installer package under `Program Files\WindowsApps`, and start that target. If that isn't possible, record it as a residual.

## Low

| # | Where | Problem | Fix |
| --- | --- | --- | --- |
| **L1** | `ProgramEnvironment.ts:9`, 0009:32-33 | `HOME` lets brew load `~/.homebrew/brew.env`, which overrides the allowlist. **Proven** with read-only `brew config` in a temporary home: a planted file set the bottle domain, turned off the signed API and removed `HOMEBREW_NO_AUTO_UPDATE`. No root gained | Correct 0009. The brew re-check catches renames, not a hostile same-user agent |
| **L2** | `WindowsInstaller.ts:46-55, 84-94` | The check asks about the newest version, but the pinned one is installed. A changed publisher on that version goes unseen | Pass `--version` to `show`; take the publisher from the catalogue, not the stored plan |
| **L3** | `DebianInstaller.ts:97-104, 153-164` | The answer's package name is never compared with the id. apt can treat `.` or `+` as a pattern when no exact name exists, so `lib.q` could match other packages (needs a check on Debian) | Require exactly one `<id>:` header |
| **L4** | `DebianInstaller.ts:133` | Only `implicit active` is read, not `any` or `inactive`. A polkit action annotated for `/usr/bin/apt-get` would replace the generic one. Only an administrator or a package can add that | Require `auth_admin` on all three; refuse if such an action exists |
| **L5** | `NodeProgramRunner.ts:121, 179-182` | On Windows only winget is killed, not the installer it started. The office still says `timed-out`, and 0009:40-41 says everything is killed | End the process tree, or report `still-running` |
| **L6** | All three `install()` methods | They check `packageId` but run `argv` without comparing them. `ProposedPlans.builtBy` already closes this for plans read from disk, so this is hardening | Rebuild the plan in `install()` and refuse a mismatch |
| **L7** | `DebianInstaller.ts:109, 186` | The card omits `--disable-internal-agent` and the full `apt-get` path. `pkexec` also drops `DEBIAN_FRONTEND`; with stdin closed, a prompt should fail, not hang | Show the exact command |

## Checked and sound
- **Starting programs:** no shell, stdin closed, and no `PATH` lookup. `LD_*`, `DYLD_*`, `APT_CONFIG`, proxy and D-Bus variables are not passed on.
- **Linux paths and apt settings:** the fixed Linux system paths, apt sources and apt pins need root to change. `pkexec` resets the environment and working directory.
- **Arguments:** ids and versions can't look like options, and apt's trailing `+`/`-` trick is blocked.
- **apt source check:** every source offering the approved version must be official. Changing that between check and run needs root.
- **`pkaction`:** a user-level agent can't fake its answer. Administrator rules stay invisible, as 0009 already accepts.

## What part 2 must do
1. Call `install()` only from an `approved` proposal, re-checking the digest and expiry just before the run.
2. Run one install at a time for the whole machine. Keep the queue held after `still-running` until the process really ends.
3. Treat `InstallFailure.output` (up to about 8,000 characters) as hostile. Remove control, ANSI and bidirectional characters, scrub secrets, the home path and the user name, **then** cut to 500.
4. Show that output as plain text on the card only. Never put it in logs, the journal or an agent's message.
5. Send agents fixed text, plus the checked tool name and version.
6. Trust the manager's record of what was installed. The command found on the `PATH` may be an agent's file.
7. Show "approved X, installed Y", and say when the approved package is missing after exit 0.
8. Decide what happens when the office stops mid-install. brew runs in its own process group and may continue; apt can lose its output pipe and leave packages half configured.

## Left undone
- **Refused commands, not retried:** downloading the polkit, GNOME Shell and apt sources; running my tests; and a last search of the built-in limits and docs.
- **By hand, for the engineer:** the dialog text on GNOME and KDE, the polkit defaults on supported releases (T14), L3 on Debian, and M4 and the cancel code on Windows.
- **winget:** I didn't check whether its downloaded installer can be swapped in the user's temp folder before it runs.
- **State:** I changed no code, ran no install or `pkexec`, and posted nothing.
