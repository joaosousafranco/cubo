# Follow-up points on cards and limits: reviews of cb025f3d

Branch `fix/cards-and-limits-points`, Dorothy. Send to Dorothy together with Anders's findings.

## Vint, 2026-12-28: APPROVED. PO: fix 1, 2, 4 and the nits before the release, 3 if small; 5 stays as it is (exact rules only just released)
1. Medium: the done-as-you list says "would do ... always asked about" for something already done (`ActingTab.tsx`, `en.ts`, `pt.ts`). Own text: "Part of this request was not read, so this is not all it did."
2. Medium: path limits miss `//work/app/x` under `/work/app`, and `c:\` against `C:\` (`RuleMatching.ts`). Collapse a leading `//` except on Windows; on Windows compare drive and root without case.
3. Low: a refused workshop write tells the person nothing (`Workshops.ts`): post a notice. A Codex change over 60,000 characters is now refused there.
4. Low: Docs wording (`DocsEn.ts:370`, `DocsPt.ts:372`): "in the usual file fields of its input".
5. Low: exact rules on requests that now list more paths ask once more.
Nits: the EN note should name the button in full; the date test's `/26/` also matches 2026 (`RulesSection.test.tsx`).
Ordinary writes from Claude Code, Codex and Gemini CLI still pass in workshops (read, not run).

## Anders, 2026-12-28: APPROVED cb025f3d (120,000 generated requests)
1. Medium: path limits compare a sub-task's paths with the floor's folder, not its parent's copy (`RulesService.ts`; check `TaskTerminalAccess.ts`). Use `taskLifecycle.folderOf(task, parent)`.
2. Medium: a workshop allows a write whose other path is outside its folder (`ACPTranslation.ts`, `WorkshopRules.ts`). Closed by decision v below.
3. Low: path spellings (`RuleMatching.ts`): root case on Windows and macOS, NFC, `s` flag.
4. Low: Docs wording. 5. Low: keep only `locations` in the "Always" digest, since the input is already in it. 6. Low: build each pattern once per rule.

**Decision s (user), paths nested in an edit's input:** A read them (recommended; rare false refusals when data has a `path` field); B leave, say so in Docs. Built as its own last commit so it can be left out.

## Dorothy, 2026-12-28: all points done, head a69bc3a400c0669b2a32ffcc0263479408fd0c04 (gate green, main 3dd8d415 merged in)
Nested paths (decision s) = the head commit alone. New since the approvals: ff81d4bd, 58a52be0, 8b83685a. With Anders and Vint for recheck.
Change to tell the user: a sub-task's terminal and browser tests open in its parent's copy.

## Vint, 2026-12-28: APPROVED a69bc3a4 (nothing blocks; all earlier findings closed; revert of the head commit is clean)
Low: on a copy floor a sub-task's absolute path is also matched whole against the floor folder, so `**/files/**`, `**/tasks/**`, `**/.cubo/**` refuse all its edits (`RuleMatching.ts`, `RulesService.ts`). Fix: a path inside the task's own folder isn't matched in absolute form for the floor folder.
Nit: the workshop notice doesn't say when size was the reason (`Workshops.ts`).
PO: both go to Dorothy with Anders's findings if there are any to fix, else as the first follow-up.

## Anders, 2026-12-28: a69bc3a4, ONE CHANGE NEEDED (workshops); "Always" safe, nested commit sound
Medium: a workshop agent can write other files in its folder besides its draft.
**Decision v (user):** A a workshop writes only its draft file, moves refused (recommended; cost: helper files refused, though the agent is already told to write none); B keep other files inside the folder but refuse a list of known risky names; C accept.
A = its own commit.
Also with Dorothy: a path is read against ONE folder (closes Vint's false refusal), `to`/`target` from the earlier report, size in the notice.

## Dorothy, 2026-12-28: fixed, head 3c48968a9f3e0d2d94101eac2afdb921623f6274 (gate green)
df327526 = release; 0c7af278 = decision v alone; a69bc3a4 = decision s alone; 3c48968a = one test. v and s revert cleanly in any order. With Anders for the last recheck.
`instructions.max.chars` is at 14,404 of 14,435: the next change to agents' instructions must make room, never raise the budget.
Release plan: Anders approves -> without the user's yes, revert 0c7af278 and a69bc3a4 -> push -> PR -> CI -> merge.

## Anders, 2026-12-28: APPROVED 3c48968a, with or without 0c7af278 (v) and a69bc3a4 (s)
Low, from df327526: a sub-task in its parent's copy misses `**/secret.txt` at the top folder. PO: option 1, a leading `**/` also matches no folder; some people's own `**/x` limits start to hold at the top folder, for every task. With Dorothy; no further review if it is Anders's exact line.

## 2026-12-28: PR #146 = branch `fix/limits-and-cards`, head 416a8df2ea26183d1e0993a003975c50332fc24a, WITHOUT s and v
Its tree equals 51265c06 with a69bc3a4 (s) and 0c7af278 (v) reverted. When the user accepts: new branch off main, cherry-pick a69bc3a4 and/or 0c7af278, gate, PR (Anders and Vint already approved both).
`globPattern` serves path limits only.
#146 merged as d222b359e51674940e318265a1cd4e2f9c61056e. Both decisions are on main since then.
