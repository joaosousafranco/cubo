# PR #134: Anders's re-check of 6d2756f6, 2026-12-28. Verdict: merge after #133

Paths under `packages/core-api/src/`.
Closed: M1, M3 (one gap, N5), L1, L2 for web tokens, L3, Vint's count. M2 partly (N1 and N3). `WebTokenScan`: 0 differences over 3 million texts.

PO: the other points go into #134 now (Dorothy). **N1 waits for the user's choice.**

- **N1 (medium).** With only block rules the model can't say "I can't tell" (`domain/models/RuleReviewing.ts`): the only valid answers are a block or
  "no rule applies". Fix: an "unclear" answer that becomes a failed check, with the unchecked block rules listed.
  Options: **A ask on "unclear" (recommended)**, more questions, mostly for scripts; B ask only when a block rule exists and the model is unsure; C leave it.
- **N3 (medium).** A server name alone, or with a form that has fields, or a lone number such as `{cwd, timeout: 5000}`, counts as complete (`RuleReviewing.ts`).
  Fix: ignore `serverName`, a form-shaped `schema` and timeout numbers when deciding whether anything says what runs. Turn round the two test rows
  in `RuleReviewer.unit.test.ts`.
- **N4 (low).** Two more secret patterns are slow (`domain/models/PayloadSecrets.ts`).
  Fix: match the run once, then check for the digit and the capital in code.
- **N5 (low).** `web_press` doesn't say which element has focus (`WebTools.ts`): add it.
- **N6 (low).** `ACPToolCalls` can keep old text for a reused id (`adapters/acp-tool-calls/ACPToolCalls.ts`): a new `tool_call` inherits the old input and diff when the
  first never ended; a late update brings an ended entry back; no size limit. Fix: a `tool_call` starts a fresh entry, entries are cleared when the turn ends, one over
  60,000 characters is kept only as "too long".

## Part 2 must also include
- The person's card and the limits use the filled-in request too (`ACPAgentRuntime.ts`).
- After the verdict, check the target again (click position, page address); changed means ask again.
- Send the visible text and the link or form address as well as a page's own label (`PageScripts.ts`).

# Anders's check of dfb8bcd6: merge

- N3 to N6 closed.
