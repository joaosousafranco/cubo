---
name: security-review
description: "Review a change or an app for security: map where untrusted input enters and what it can reach, check the common weakness classes, secrets and dependencies, and report findings by severity with a fix."
---

# Security review

Report findings with evidence. When your role only reviews, do not edit the code.

## 1. Map the attack surface

- **Where untrusted data comes in** — request bodies, query strings, headers, uploads, files, environment, messages from other services, model output, data read back from storage.
- **What it can reach** — database queries, shell commands, file paths, HTML, redirects, outgoing requests, logs.
- **Who may do what** — the roles, and which actions and records each may touch.
- **What must stay secret** — keys, tokens, passwords, personal data.

Write this down in a few lines. Look hardest where untrusted data meets a powerful operation.

## 2. Check, in this order

1. **Injection** — queries, commands, templates or paths built by joining strings with input. Expect parameters and allow-lists.
2. **Access control** — every action checks, on the server, that this caller may do it on this record; hiding a button is not a check.
3. **Authentication and sessions** — password storage, token expiry, cookie flags, logout, password reset.
4. **Output** — user content escaped in HTML; no raw HTML from input; redirects only to known places.
5. **Outgoing requests and files** — no fetching URLs or opening paths taken straight from input; no deleting paths built from input without checks.
6. **Secrets** — none in code, logs, error messages or git history (`git log -p -S <pattern>`).
7. **Personal data** — collected only when needed, protected at rest and in transit, removable.
8. **Dependencies** — run the package manager's audit command; check each new package for need, age and upkeep.
9. **Limits and errors** — rate limits on sign-in and costly calls; errors that do not leak internals.

## 3. Prove it

For each finding, show how it would be exploited: the input, the path through the code, the effect. A test that demonstrates it is best. Never attack systems you do not own; ask the user before testing anything live.

## Report

For each finding: severity (critical, high, medium, low), `file:line`, the weakness, how it is exploited, and the fix. Then what you checked and found clean, and what you could not check. Critical or high → tell the person who gave you the task at once.
