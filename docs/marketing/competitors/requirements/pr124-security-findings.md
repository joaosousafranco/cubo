# PR #124 (approve service): Anders's security review, 2026-12-27

Head reviewed: fce859633c1d9f18b7ae5beca15e3a9c3110a4d8. Verdict: fix M1 and the 0009 statements, then merge.

Paths are under `packages/core-api/src` unless they start with `docs/` or `packages/`.

## A. On #124's branch, before the merge

**M1 (medium). One approved install can clean up all of Homebrew and remove other packages (CWE-250).**
`domain/models/ProgramEnvironment.ts` switches off only auto-update. After an install, `brew` runs a full cleanup
when the last one is over 30 days old: old versions, cached downloads, and `autoremove` of dependencies it thinks unused.
Seen in Homebrew 7.0.22's source: `cmd/install.rb:404`, `install/formula_installers.rb:81`, `cleanup.rb:445`, `cleanup.rb:472`.
Fix: set `HOMEBREW_NO_INSTALL_CLEANUP=1` and `HOMEBREW_NO_AUTOREMOVE=1`; test both.

**Decision 0009:**
- Lines 31-32: "tried for real: today macOS" isn't true yet. Say macOS is enabled for its first trial. Same in `TestedInstalls.ts:6-7`.
- Add: cleanup and `autoremove` are switched off. Upgrades: waiting for the user's decision (section D).

## B. In the card PR, before the user's Mac test

- **L1.** `NodeProgramRunner.ts`, `PackageInstalls.ts`: each stream is cut to 4,000 bytes before secrets are hidden, so a secret
  split by the cut can partly show, and so can a private key that lost its BEGIN line.
  Fix: when a stream was cut, drop its first partial line; hide an END with no BEGIN.
- **L2.** `InstallerOutput.ts`, `PayloadSecrets.ts`: `github_pat_…` tokens and some passwords in URLs show in an installer's output.
  Fix: add the token shape; hide up to the last `@` before the host ends.
- **L4.** `ToolInstalls.ts`, `ToolDecisionMessages.ts`: a failed or timed-out run always says "was not installed", but `brew` can exit
  with an error after the package is in place. Fix: read the record on failure too, or say "the install did not finish".
- **L6.** `ToolInstalls.ts`: same as Vint's finding 3. Settle a throw as `failed`.
- The card says dependencies may be installed or updated, shows approved and installed versions, and cleans the output again when drawing it.
- Texts that say the office doesn't install yet: `packages/console/src/ui/i18n/en.ts:1201` and `:1230`, the Portuguese ones, the in-app Docs.
- Mac test steps: a small tool that isn't installed yet.

## C. Can follow

- Linux and Windows checks on real systems, behind the gate.

## D. For the user to decide: upgrades

If the approved tool is installed but outdated, `brew install` upgrades it, plus outdated packages that depend on it.
Recommended: `HOMEBREW_NO_INSTALL_UPGRADE=1` (an approval never updates a tool already there; dependencies may still be updated, not traced).
Alternatives: allow it and say so on the card; accept it silently. Do not build either until the user answers.

## Confirmed sound

Only a paired console can approve; no agent route can. An approval runs once and never by itself after a restart. The plan is re-checked just
before the run. The systems gate is on the server. Not run: the suite, any install, any elevation.
