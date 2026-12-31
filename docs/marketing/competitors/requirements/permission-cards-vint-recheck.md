# Vint's recheck of 8637b9a9 (2026-12-28): changes needed, nothing high

For Dorothy, on `fix/answers-name-their-card`, as commits 3 to 5 after Anders's points. Earlier findings are all fixed.

## Must fix before publishing
1. **"Always allow" on a cut card saves a rule that never matches.** `PermissionDesk.ts:581-599`, `DecideList.tsx` (`always()`), `RuleMatching.ts:179-181`. The console builds the rule from the card's cut title. Proven in the browser with a 327-character `npm run …`: the saved rule ends in the cut marker and the same command asks again. Same for titles with characters that are written out.
   - Given a card with a cut or written-out title, when the person presses "Always", then the office makes the rule from the request it holds, by card id, and the same command is not asked about again.
   - Given an "always" for a card that is gone, then no rule is saved.
   - Every place with an "Always" button works this way. How a rule matches stays as it is (decision l is still open).
2. **`packages/console/test/recordedNeedsYouRail.ts` is not a true recording any more** (harness ids where the office now sends UUIDs). Re-record with `CUBO_RECORD_RAIL=<file>` (`NeedsYouRail.e2e`) and replace the data. Do it last.
3. **Docs** (`DocsEn.ts:249`, `DocsPt.ts:251`): "A command you have just allowed starts without a second question, once." and the same in pt-PT.

## Small, same work
4. Full queue: tools of the office say "The user did not allow it" (`TerminalTools.ts:241`, `WebTools.ts:614`, `ConnectorsService.ts:220`) though the queue was full. Give them the real reason.
5. A held Enter sends a second answer and shows "That question was already answered.": ignore `event.repeat`.
6. Tests that fail when these are removed: the `execute` check in `noteListed` (`PermissionDesk.ts:331`), and the clearing of passes and listings in `turnStarted` (`:423-424`).

Two terminal cards whose variable names differ only after 64 characters group together: Anders's L3 (whole names) settles it; add that case to its test.

## Status 2026-12-28, after Dorothy's report

Head 2a7a8941: M1, L1-L3 and Vint's six points done, gate green. Barbara read ef3bd6ee and checked the recording for
personal data (none). Anders rechecks 50b71faf..2a7a8941. Dorothy merges main in (conflict with #127 in DecideList.tsx).
Then: push, one neutral PR for the series, CI, merge, watch.

Left for later: hidden characters in answer button names, workshop question cards and the Rules list; a title too long
for a rule cannot be saved as "Always" (error shown, still allowed once); "Acting as you" text past 4,000 characters
is cut at the end; the recorder should scrub machine details itself (asked of Dorothy if small).
Guido's branch then merges this one in: conflicts in DecideList.tsx, PermissionDesk.ts and its test.

## #139 opened 2026-12-28, head 39982603
Vint: fine to merge. Merge job bxud4apcw waits for CI and #130's release.
