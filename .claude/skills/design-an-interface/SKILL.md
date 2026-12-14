---
name: design-an-interface
description: "Design an API or module interface that is hard to misuse and easy to change: contract first, consistent names and errors, validation at the boundary, additive change, and examples a caller can follow."
---

# Design an interface

Every behaviour callers can see becomes something they depend on, documented or not. Design what you expose on purpose.

## 1. Start from the caller

- Who calls it: the browser, another service, a module in the same code base, users' own scripts.
- Write the calls they will make, as examples, before any implementation.
- Expose the least that serves those calls. Everything else stays internal.

## 2. Write the contract first

Write the types, request and response shapes, or schema, and agree them before building:
- inputs — which are required, their formats and limits;
- outputs — for success and for each kind of failure;
- side effects — and whether repeating a call is safe.

## 3. Rules

- **Names** — follow the project's style. One idea has one name everywhere. Collections are plural nouns; actions are verbs.
- **Errors** — one shape for every error: a stable code, a message, the field at fault. Expected failures are part of the return type, not surprises.
- **Validate at the boundary** — check input where it enters; trust it inside.
- **Lists** — paginate from the start; filter and sort only on fields that exist.
- **Retries** — operations that create or charge accept an idempotency key, so a retry does not act twice.
- **Types** — separate input and output types; give distinct IDs distinct types; a set of variants is one tagged union, not many optional fields.

## 4. Plan for change

- Add; do not modify. New optional fields and new endpoints are safe. Renaming, removing or changing meaning breaks callers.
- A breaking change is needed → a new version beside the old one, a deprecation notice with a date, and a migration guide.

## 5. Check it

- Contract tests for every success and failure case.
- Read the examples again as a newcomer: can they call it without reading the code?
- Lasting choices go in a decision record (`record-a-decision`).

## Report

The contract (or its path), the examples, the choices and why, and what breaks for current callers, if anything.
