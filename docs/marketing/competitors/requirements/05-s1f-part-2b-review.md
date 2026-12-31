# Rule reviewer part 2B

`fix/rule-reviewer-input`, 54471d084eed9d256a266b6e2509fde35ae2b3c1, Fei-Fei, 2026-12-28. Gate and test:chrome green. With Anders and Vint.
Items 1-4 of the brief were already on main; 5-11 done.

## Vint on 54471d08: changes needed, all small
PO: all of these, on this branch, after merging Dorothy's released change in (order: Dorothy, then this; Guido any time).
- S1 `ACPToolCalls.ts`: keep and fill in the kind when the request has none, the request's own kind wins; test that a path limit stops an edit asked by id alone.
  The dial must take the stricter reading (Fei-Fei's point c).
- S3 `ACPTranslation.ts`: indent again (`null, 2`) within 64 levels and under 20,000 compact characters, else one line. PO agrees: one line is hard to read.
Conflicts with Dorothy's branch: `Attention.ts` (take the digest `askKey`, drop `detailCut`/`id` logic, keep passing `detailCut`, update the grouping test); `Task.ts` (keep all three omitted fields).
Items 1-4 confirmed on main.

## Anders on 54471d08: changes needed, nothing critical (paths under packages/core-api/src/). Releases with Dorothy's branch, never before it
1. Medium, new: the filled-in title can loosen the dial (`ACPTranslation.ts`). A bare `rules_add` or `schedule_repeat` asks on main; with the reported title it becomes "run". Fix: the dial reads the
   request as asked and as filled in, and takes the stricter.
2. Medium: with `scroll-behavior: smooth` the click position is read before the scroll ends (`PageScripts.ts`). Fix: `behavior: 'instant'`; nothing at the point = unread.
3. The page script ran among the page's own scripts (`ChromeBrowserEngines.ts`). Fix: run page commands in an isolated world.
4. Medium: the click isn't judged when it lands (`WebTools.ts`). Fix: after the answer, read the target again and compare it before the press; changed = nothing is pressed.
5. Medium: missing tool kind. Fix: limits and abilities use the reported kind when the request has none; the dial takes the stricter.
6. Medium: input over 60,000 characters reported earlier. Fix: always ask and say that part wasn't read.

PO split: **2B-1** (this branch, with Dorothy's release): 1, 2, 5, 6, Vint's S1 and S3. **2B-2** (new branch on top, before connecting): 3, 4 and the page-reading points.
Anders rechecks 2B-1 before the merge and 2B-2 before the reviewer is connected.

## 2026-12-28: step 1 done, 3158573ea5bffc0401c98ca0d9fbc79c350e5853 (gate and test:chrome green)
Fields for the desk: `asAsked`, `toolKind` (own kind only), `reportedKind`, `partlyUnread`, `detailCut`. Fei-Fei is merging `fix/always-exact` 3a9bdb27 in and wiring them up. Then Anders and Vint recheck the combined commit once.

## 2026-12-28: page reading built, `fix/page-reading`, b4598c46d4d3a25723d4e11e4a42a92518c2eb03 (Fei-Fei, gate and 17 Chrome tests green), with Anders and Vint
The debugging protocol names the element at a point and the focused one, about 1 ms per action; follow the assigned slot; use page
coordinates (screen plus scroll); don't read the whole document (93 ms at 10,000 rows).
