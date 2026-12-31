# Carry-over from the #121 re-check into S4b part 2

From Vint Cerf at 825323ac (all low):
- WindowsToolFinder.ts:82: PowerShell works once, then fails on a later refresh: the garbled `reg` value replaces the good folders. Keep the earlier entries. A letter outside the console code page may come out as `?` and not trigger PowerShell (unchecked on Windows).
- MacInstaller.ts:67: a broken brew can also exit 1 and read as not installed. Require empty stderr too.
- WindowsInstaller.ts:34: 0x8A15002B can mean another version than the approved one is installed. Compare with installedVersion() before reporting success.
- Windows end signal follows winget only: an elevated installer it started may still be running when it resolves.
- Restart pending (0x8A150109, 0x8A15010B) is not carried to part 2: add it to the success result.

From Anders Hejlsberg (#123 re-check at e8350dcf):
- Ubuntu Pro (ESM) offering the approved version is refused under the "own archive only" rule. Allowing it is a product decision for the user.
- Real systems still to check before install() is called: the password dialog on a Linux desktop (ending it while it waits, and again once apt runs), and the winget alias on Windows (M4: fix, or the user accepts it).
