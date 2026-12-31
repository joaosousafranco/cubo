# PR #127 (Approve install card): Anders's security re-check, 2026-12-27

Head reviewed: 90c47369f35c12056e87747c1d00f58227d40ac4. Verdict: may merge; the user may try yq from this head.
Read from code, tests and small redaction checks; the approve route wasn't tried on a live office.

## To fix (low, each with a test)

- **N1. Part of a private key can still show** (`packages/core-api/src/domain/models/PayloadSecrets.ts`). An END with no BEGIN is caught only before
  the first BEGIN. The two streams are joined before hiding, so a whole key in the first and a cut key in the second gets through.
  Fix: after each hidden block, treat an END that comes before the next BEGIN as cut too, and hide back to the previous block; or hide per stream.
- **N2. Some passwords in URLs still show** (`packages/core-api/src/domain/models/InstallerOutput.ts`). Digits followed by `/` are read as a port.
  Fix: hide whenever an `@` follows in the same word; it may hide part of a harmless address.

## Confirmed

Section B of `pr124-security-findings.md` is closed apart from N1 and N2. New contract fields are safe. The command shown is the one that runs.
Skip and Decline open no path to a run. The review page uses the same key and origin checks.

## Upgrades (section D)

Not needed for the yq trial: yq isn't installed and has no runtime dependencies. Settle it before anyone approves a tool already installed.

## For the trial

The card must read exactly `brew install --formula homebrew/core/yq`, from `homebrew/core`, with the "known" badge, and ask for no password.
After a failure or timeout, check `brew list --versions yq` before approving again.
