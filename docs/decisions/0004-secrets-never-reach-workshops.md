# 0004 — Secrets never reach a workshop

Status: accepted · 2026-12-20

## Context

Every library entry can now be written and changed with an agent in a workshop: a session of the office's harness in
a scratch folder (`global/workshops/<id>`), writing one draft file that the office reads after each turn and saves to
the library. Connections and harnesses joined agent types, skills, guard rails and playbooks as workshop kinds
(`CONNECTION.md`, `HARNESS.md`).

Both carry secrets. A connection signs in with a token, a key or a password (`connector-secrets.json`, apart from the
connection itself). A harness can have environment values (`harnesses.json`). Everything a workshop's agent sees can
end up in places that are kept or shown: the scratch folder, the draft, the transcript, the workshop view sent to the
console and the snapshot. The harness's own provider may also keep what the agent reads.

## Options

| | A. The draft names the secrets; the user types them at save | B. Save without secrets; sign in on the card afterwards | C. Placeholders swapped in at call time |
| --- | --- | --- | --- |
| What it is | The draft holds only the non-secret shape. The workshop view lists the fields to ask for; `workshops.save` takes a `secrets` map that goes straight to the secret store | `workshops.save` is unchanged; the user then uses `connectors.signIn` or `harnesses.setEnvironment` | `${secret:NAME}` in agent-visible text, resolved by the office on every call |
| Steps for the user | One: a connection that works, with its operations listed, at once | Two; the first describe fails without a sign-in, so a fresh connection shows a problem | One |
| What the agent sees | No secret | No secret | Names, but secrets sit beside agent-visible text in every call path |
| Change | `secrets` on `workshops.save`, `secretFields` on the workshop view | None | New machinery in every call path |

## Decision

**A.** The agent drafts only the shape: a connection's `sign-in` (`none`, `bearer`, `header <Header-Name>` or
`env <VARIABLE>`) and a harness's `## Environment` names. The user types the values in the workshop dialog when they
save; the dialog sends only the values typed and forgets them after every save. The office passes them to the library
and to nothing else: not to events, notices, transcripts, the workshop list or the snapshot.

Because the agent may still be told a secret by the user, the office checks as well:

- The format the agent reads ends with "Never write a token, key, password or variable value. Name it; the user types
  it when they save."
- `SecretSigns` spots a secret in an address (URL user-info, a query parameter named like a token, key, secret,
  password or auth) and in command-line words (`--token=…`, `--api-key …`). A connection draft with one is refused
  ("Write the address without the secret; type it when you save."), and so is a harness draft whose command line has
  one. A `NAME=value` line under `## Environment` is refused.
- A key in `secrets` the draft did not ask for is refused, so nothing can be smuggled into a harness's environment. A
  sign-in for a connection that signs in with nothing is refused too.
- A kept secret never moves somewhere new: a connection whose kind, address or sign-in changes has its secret
  forgotten as the change is saved, whether it is changed with an agent or by hand in the Connections tab (the rule
  lives in `ConnectorsService.update`, so both ways sign it out), and a harness whose command or arguments change keeps no environment value.
  The dialog then asks for them again (`kept: false`). A harness that already has a secret on its command line cannot
  be changed with an agent, because its draft would show it.
- Every harness environment value is typed at save, even a harmless one, so the rule has no exceptions to explain.

## Consequences

- End-to-end tests with the fake ACP agent prove the typed values are only in the secret store: not in the scratch
  folder, the draft, the transcript or the snapshot's workshops.
- `HarnessView` still shows a harness's environment values in the snapshot, as it did before this decision, for the
  harness dialog. Workshops do not add to that; whether the snapshot should hide them is a separate question.
- The user cannot ask the agent to "use" a secret during the workshop. A connection's operations are listed after
  save, once it has signed in.
- To let some harness values be written by the agent later (for example, a log level), add a list of names that are not
  secret; the save path already takes the full environment.
