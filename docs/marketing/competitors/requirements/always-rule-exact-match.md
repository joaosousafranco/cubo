# "Always" covers more than its card showed

From Anders's recheck, 2026-12-28. He approved fix/answers-name-their-card at 2a7a8941 (NOT Dorothy's merge of main
after it): M1 closed, nothing below blocks publishing.

## M2, Medium: decision m, for the user
RuleMatching.ts allowedBy / requestWords, used by PermissionDesk.ts allowForGood. An "Always" rule keeps and
compares only the title, ignoring case and spacing, so another request with the same title is allowed unasked:
a different command under one tab name, `-d` against `-D`, an edit against a delete, another plan.

Options: 1 (recommended) exact title, full uncut text and kind, never a plan: more questions, existing title-only
rules confirmed again. 2 hide Always on the office's tool cards and plans: leaves case, line break, edit/delete.
3 accept and reword the button. Option 1 includes l(c); l(a) and l(b) stay separate.

## Lows, one small console change after the series and Guido's branch
- L6 answerLabel.ts:12, PermissionCard.tsx:147: label buttons by kind, harness's name as secondary text.
- L7 titles in PermissionCard.tsx and DecideList.tsx: whitespace-pre-wrap, so a line break shows.
- L8 RulesTab.tsx: write hidden characters out for display only.

## fix/cards-say-what-they-do (L6-L8), head 934a0a1e, 2026-12-28
Vint: changes needed, nothing high; no harness id or name changes what Allow or Deny says or does. Eight small points
with Dorothy. Then: merge Guido's last commit in, Vint rechecks the change, push, PR after the dial's PR.

## Do with M2 (from Guido)
Two different requests can share a Needs-you row when their texts look alike once hidden characters are written out.
Fix with M2: group by what the office holds (a digest it sends), not by what is shown.

## Vint approved cards at 4428ec7c; one more point for decision m
PermissionPolicy.ts: when the dial or an "Always" rule answers by itself, it takes the first one-time
allow. A request offering "this file" or "the whole folder" gets whichever comes first. Proposed as part of m: ask
the person when there is more than one one-time allow. Cost: a few more questions.

## Built, 2026-12-28 (Dorothy): `fix/always-exact`, c2af9ca7, gate green, with Anders and Vint
Option A for old rules: all title-only `allow` rules ask until confirmed; newly typed rules are marked and match by title. Exact rules have a new kind that older versions keep and don't match.
Option B ("Keep matching by title" button on old rules): not built, one service method plus a button.
For part 2A: a connection write's review input now includes the connection's address.

## Vint on c2af9ca7: changes needed (2026-12-28). For Dorothy once Anders has reported
Matching is safe; the trouble is that "Always" is offered where it will never match again (`ExactRequests.ts`).
1. **Decision p for the user** (Anders's view asked): carry-over. Claude shell commands hold a description (and timeout) the model rewrites; Codex commands, file work and Playwright tests hold
   the task's own folder. A (recommended): put a placeholder for the task's own folder and leave the description and timeout out for shell commands; the command itself stays exact.
   B: keep it strict and offer "Always" only where it can match again. C: keep it strict and say so on the card.
   File edits (old and new text) and web fetches (the model's prompt) will still rarely repeat: don't offer it there, or say so.
2. `alwaysHint`, Docs `attention.t4` (EN, PT): say that the tool's input and files count too, and point to a typed rule for covering by title.
3. `rules.confirmAgainHow`: use the button's full name ("Always on this floor" / "Sempre neste piso"), put "write the rule again" first, since the next card may not offer the button.
4. `RuleMatching.ts`: prefer the exact match over a typed one, else a command may be asked twice.
5. PT `byTitleHint`: "Abrange qualquer pedido com este título, seja o que for que execute ou altere."
6. `TerminalLimits` end-to-end test waits on a real process with a 4.5 s limit: see if it can be made fast.
Merge order: Vint said Dorothy first in the 2B review, and 2B first here. Anders decides on safety.
