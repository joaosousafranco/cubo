# PR #94: follow-ups after Annie Easley's probe

Send these to Betty Holberton after she reports on her current pass. She owns `events-1` alone, so don't send them while she is still working.

## Decided by me, because they carry out requirements already agreed
1. **Secret before the pre-auth limit.** The agreed rule is that the secret is checked before the rate limit, and the code does the opposite (`EventIngress.ts:108`). Fix: check the secret first, count only failed checks against the 300/min bucket, and send a correct secret straight to its own per-source 60/min limit. Test: 300 wrong secrets, then a correct one is accepted.
2. **Node-fetch rule, made exact.** Refuse if `Origin`, `Sec-Fetch-Site`, `Sec-Fetch-Dest` or `Sec-Fetch-User` is present, or if `Sec-Fetch-Mode` is anything other than `cors`. Add a test with undici's real header set.
3. **History hides secrets in the sender's `id` and `type`.** Run `PayloadSecrets` on them before they go into the history.
4. **Hide before cutting.** In `EventBlock`, hide secrets first and cut to 1000 characters after, so a PEM key is matched as a whole. Also:
   - match whitespace escaped by JSON (`\t`, `\n`) after `Bearer`
   - match `Authorization: Basic …` and `Cookie: …`
   - add `authorization`, `cookie`, `credential`, `pwd` and `auth` to the named-key pattern
5. **Slow headers, office-wide.** Lower `headersTimeout` to about 10 s. Make sure the `408` is written before the socket is destroyed.
6. **Pipelining.** Once a request is refused, no queued request on the same connection is processed.
7. **Unrelated bug, separate small PR later.** Adding an `openapi` connector with sign-in `none` gives the wrong error message.

## Waiting on the user
- **How far careful mode goes after an event round:** sticky until the user starts the task fresh, covering the tasks and automations it starts, versus ending with the round. Also whether agents may stop an event automation themselves.

## To investigate (a separate task)
- **The harness's own "allow always".** If the console offers the harness's own "allow always" option, the harness may stop asking the office for that tool, which would get around both the dial and the pin. Check how the office answers ACP permission options.
