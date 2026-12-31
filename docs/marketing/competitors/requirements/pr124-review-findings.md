# PR #124 (approve service): Vint's review, 2026-12-27

Head reviewed: fce859633c1d9f18b7ae5beca15e3a9c3110a4d8. Verdict: merge once CI is green and the security review passes.
Everything below is fixed in the **card PR** (`feat/tools-approve-card`), before anyone can click Approve.

Paths are under `packages/core-api/src`; `Service` means `domain/services/tool-proposals-service/ToolProposalsService.ts`.

## Findings

1. **Medium. A `failed`, `cancelled` or `expired` proposal can't be dismissed** (`domain/models/ToolProposalStates.ts:8-13`).
   Their only move is to `approved`. Fix: allow `skipped` and `declined` from all three, with tests.
2. **Medium. Approve is offered again after a newer proposal installed the tool** (`Service:262-271`).
   The "newer proposal" check looks for `pending`, `approved`, `installing`, not `installed`.
   Fix: also refuse when a later proposal of the same tool on the floor is `installed`.
3. **Low to medium. A throw during a run leaves the proposal `installing` until restart**
   (`Service:276-288`, `domain/services/tool-installs/ToolInstalls.ts:47`). Read in the code, not reproduced.
   Fix: catch around `installs.run`, finish as `failed`, still tell the tasks.
4. **Low. An unreadable record after exit 0 is reported as fact** (`ToolInstalls.ts:407-418`).
   Fix: keep `installed`, add `unconfirmed: true`, and have the agent's message say to check the tool runs first.

## Contract gaps for the card

- `unconfirmed` (finding 4).
- No sign that a run is past its limit and blocking others: it just stays `installing`.
- No reason when `approveOffered` is absent.
- No approval time, so the card can't say when it expires.

## Closed tasks

Keep the behaviour. The card should say when no task is waiting any more.

## Breaks the tests did not catch (8 of 12 tried)

| Break | Where |
|---|---|
| Closing any task expires approvals whose tasks had already closed | `Service:350` |
| A removed task counts as still open | `Service:348` |
| A proposal on another floor blocks approving again | `Service:265` |
| An `approved` or `installing` newer proposal no longer blocks | `Service:267` |
| An unreadable approval time is treated as valid | `Service:312` |
| The office snapshot never sends `approveOffered`, so the card never shows the button (test first) | `domain/services/office-queries/OfficeQueries.ts:196` |
| A damaged install record drops the whole proposal, including a decline (test first) | `domain/models/StoredToolProposals.ts:66` |
| The agent is no longer told a restart is pending | `Service:337` |

Nit: `doneCodes` (`domain/services/package-installs/PackageInstalls.ts:27,55`) is used only by its own test; remove it.

Not checked: full gate, any real install, Windows or Linux runs, security (Anders).
