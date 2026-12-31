# Threat model 09 — Tool installs run by the office (S4a, S4b, S4c, S5)

*Karen Spärck Jones (Security architect), 2026-12-25. Reviewed: `09-design-note.md` (Niklaus Wirth),
`09-scripts-and-tools.md` (ASVS L2), and the code on `main` at `dcd55b82`. I changed no code.*

## 0. Summary

- **The design's main ideas are right.** The office runs a stored argv, never through a shell. There is no approve path
  over MCP. Package files come only from the catalogue, with a pinned signer. Elevation happens only through the OS's
  own consent dialog. Keep all of these.
- **Q-S1: approvals need their own credential, not the office's file token.** I recommend (b), a console-only approval
  key, with (a), agent tools refusing the office's own address, added because it costs nothing. See §2.
- **Managers and elevation helpers run only from fixed system paths,** never from the `PATH` (SC-20, SC-21).
- **S4c can go ahead only in part, and only on the conditions in §6:** `.dmg` and `.msi` yes; `.deb` not in v1. It
  goes after S4b and after Q-S1 is decided.

## 1. Scope, assets, actors, flows

### Assets

| # | Asset | Why it matters |
| --- | --- | --- |
| A1 | **Root / administrator on the machine** | An elevated install runs the package's maintainer or installer scripts as root |
| A2 | The user's account: code, credentials, agent sessions, the browser profile | A user-level install reaches it |
| A3 | **The approval decision** (tool installs, and the existing permissions, rules and scripts) | "Only the user approves" is the guarantee the whole feature rests on |
| A4 | The office's credentials | They unlock the console's commands (§2) |
| A5 | The catalogue (ids, signer pins, keys) shipped inside Cubo | The root of trust for package files |
| A6 | The audit log (task journal, floor activity) | Shows who approved what |
| A7 | The prompts of other tasks (the Tools for scripts block, the declined list) | Text there is read by every new agent on the floor |

### Actors

- **The user**, at the console, the tray app or their own terminal.
- **An honest agent that has been prompt-injected** (the likely attacker). It works through its harness and the
  office's tools, and the permission desk asks about what it does.
- **An upstream publisher or registry that has been compromised:** a homebrew/core formula, a winget manifest, a
  GitHub release.
- **An attacker on the network path**, for package-file downloads.

### Flows and trust boundaries

```
 [Agent process]                                                 [User]
   │ F1 MCP tools_propose (grant token)                            │ F5 click Approve (paired console)
   ▼                                                               ▼
 core-api ──F2 probes (brew/apt-cache/winget, absolute path, argv)──► package manager  (B2: user → manager metadata)
   │      ──F3 download (S4c, HTTPS) ───────────────────────────────► GitHub releases   (B3: internet)
   │      ──F4 store plan
   │      ──F6 install: argv → [pkexec | UAC | Installer.app] ──────► root              (B5: user → root)
   │      ──F7 version probe, result message to the agent (TasksService.send)
   │      ──F8 Tools-for-scripts block in every new task's prompt   (B6: office → other agents)
 Agent ──F9 harness / office terminal / web tools → PermissionDesk → S5 limits         (B7: agent → desk)
```

The boundary between an agent and the console's authority, and **B5** (user → root), carry the threats that matter most.

## 2. Q-S1: approvals need the paired console

### The options

| Rank | Option | Cost to the user |
| --- | --- | --- |
| **1 — recommended** | **(b) A console-only approval key.** Approval-class commands also need a key the server never writes to disk and never sends over a channel the file token unlocks (details below). Add (a) at no extra cost | Medium build: one new auth path, a list of approval-class commands, and a pairing screen. Users re-pair after an office restart or in a new browser, and only when they next approve something (reading and chatting keep working) |
| 2 | **(c) A native OS confirmation:** user authentication from the tray app (Touch ID or password on macOS, Windows Hello, a polkit `auth_self` action on Linux) | High: three platform implementations, and it needs the tray app (users who start the office from the command line have none, so they need a fallback). One more prompt per approval, so it is only bearable for installs, not for permission answers |
| 3 | **(a) The office browser and HTTP tools refuse the office's own origin** (loopback with the office port, and the console's host names) | Almost none: agents can't test their own Cubo through the floor browser. That is rare on this floor, and they can use another port |

### What (b) needs, so it is real and not a second file token

1. **Launch code.** Each time the office opens the console (at start, from the tray's *Open console*, or from the
   CLI's link), it makes a random **one-time launch code** in memory. The code works once and expires after 120 s. The
   link carries this code, **never** the file token, and the startup line never prints the token.
2. **Approval key.** The console swaps the launch code for an **approval key**:
   - the server keeps only a hash of it, in memory, never on disk;
   - an office restart makes it invalid;
   - it is never sent over the event socket and never shown to agents or put in logs.

   `qs1-design-note.md` §1.4 sets how the key travels.
3. **Approval-class commands need both** the file token and the approval key. This is the starting list, and the tech
   lead confirms it:
   - `tasks.answer`;
   - `rules.add`, `rules.update`, `rules.remove`, `rules.accept`;
   - `tasks.setRunMode`, `floors.setAutonomy`, `floors.setTypeDial`;
   - `scripts.keep`, `scripts.setScope`, `scripts.update`;
   - `harnesses.create`, `harnesses.update`, `harnesses.setEnvironment`;
   - `agentTypes.create`, `agentTypes.update`, `agentTypes.saveManifest`;
   - `apps.grant`, `apps.install`;
   - `skillSources.install`, `connectors.add`, `settings.update`;
   - `terminals.write`;
   - the new `tool-proposals/:id/approve|decline` and `DELETE /api/tools/declines/:tool`.
4. **Without the key, the command is refused.** The console then shows "Open Cubo from the tray or the link to approve"
   and re-pairs with a new launch code.
5. **The log records whether the key was present,** so "the console decided" means something.
6. **The file token keeps working for reading and chatting,** so a restart doesn't break an open console.

Remote access (`CUBO_HOST` not on loopback) needs the same pairing. Sign-in and remote work are parked, so in that mode
the pairing link is the one the startup line shows.

## 3. Threats by severity

The SC-numbered criteria are in §5.

| # | Sev. | Flow | Abuse case | Weakness | Closed by |
| --- | --- | --- | --- | --- | --- |
| **T1** | **High** | F5 | An injected agent approves its own install or answers its own permission | CWE-639, CWE-522 | §2 option (b): SC-1 to SC-5 |
| **T2** | **High** | F2, F6 | An agent puts a fake `pkexec`, `apt-get` or `msiexec` earlier on the `PATH` the office searches | CWE-426 untrusted search path | SC-20, SC-21 |
| **T3** | **High** | *You run it* (S4a/S4b) | The user pastes a `sudo` command into an **office terminal tab**, and an agent then types into the same tab | CWE-668 | SC-24, SC-25 |
| **T4** | **Medium** | F1→F2 | An injected agent proposes a real-looking package that is not on the catalogue: a look-alike name, or a new winget manifest with a self-declared Publisher | CWE-829 | SC-10 to SC-13; Q-N1 |
| **T5** | **Medium** | F1→card | The agent's `why` or `evidence`, or the manager's own metadata (description, homepage), is written to look like Cubo's own badges, hides text with bidirectional or zero-width characters, or carries a phishing link | CWE-451 UI misrepresentation | SC-14, SC-15 |
| **T6** | **Medium** | F4→F5 | Bait-and-switch: a second agent "joins" a pending proposal and changes its ids, or the stored plan changes after the card was drawn. The same approval clicked twice installs twice | CWE-362 | SC-16, SC-17 |
| **T7** | **Medium** | F8, F7 | A non-catalogue `tool` name, or a version string a binary printed, carries instructions into every new task's prompt through the declined list or the "jq X is installed" message | CWE-74 injection | SC-18, SC-19 |
| **T8** | **Medium** | F3 (S4c) | Each proposal makes the office download and parse a large file **before** the user does anything | CWE-400 | SC-34 |
| **T9** | **Low** | F2 | The apt candidate's `Origin` comes from a repo's own Release file, so an added repo can claim "Ubuntu". Adding a repo needs root, so the user already chose it | CWE-345 | SC-22 |
| **T10** | **Low** | F7, card | Installer output (attacker-influenced post-install text) reaches the agent as instructions | CWE-74 | SC-26 |

### What each slice changes

- **S4a (propose, resolve, card).** Adds no install, so no root risk. Carries T4 to T7. **Can ship with SC-10 to SC-19.**
- **S4b (manager installs).** Carries T1, T2, T3 and T10. **Should not ship until Q-S1 is decided** and (b) is built.
- **S4c (package files).** Carries T8 on top of S4b. See §6.

## 4. Recommendations on the other questions

| # | My recommendation | Cost |
| --- | --- | --- |
| **Q-S2** (polkit vs *you run it*) | **Keep polkit when a desktop session exists**, run from absolute system paths (SC-20). *You run it* only without a session. Whichever is chosen, *Copy command* says "run it in your own terminal, not an office terminal tab", and agents can't type into tabs the user opened (SC-24) | Polkit: none extra. Making user-opened tabs off-limits to agents: users lose "ask the agent to type into my tab" |
| **Q-S3** (pip / npm -g in S5) | **Deny only the global forms**, and **don't** deny a plain `pip install`: in a virtual environment it is the intended project-local install | A few more patterns |
| **PF-1** | **A** (catalogue sources only, signer or pinned/signed checksum), as the note says. B and C let the agent or the registry pick the source | Cubo keeps the list current each release; a tool with no signed artefacts gets no fallback |
| **PF-2** (pinned SHA-256 for `.deb`) | **As integrity, yes:** a SHA-256 pinned in the catalogue names the exact bytes a Cubo maintainer approved. Conditions: (1) the maintainer verifies the release's provenance by hand and records it in the PR; (2) a version with no pin gets **no** fallback ("can't install here"), never an unpinned one. **But I recommend dropping `.deb` from v1 anyway.** Few catalogue tools would need it (most are in the Debian/Ubuntu archive) | Pins: one catalogue update per upstream release, and users get older versions. Dropping `.deb`: Debian users with no apt package get "can't install here" |
| **Q-V1** (brew version drift) | **Accept "approved X, installed Y"** (homebrew/core is reviewed; a version bump is not a change of trust). **But re-check the tap and formula name right before the install, and refuse if they changed** (renamed, migrated, moved to a cask or to another tap) | One extra read-only probe |
| **Q-N1** *(new, user)* winget packages not on the catalogue | **Show them as *you run it*** (the user installs them themselves), not one click, because the winget Publisher field is self-declared by whoever wrote the manifest. Catalogue winget packages stay one click, with the publisher pinned in the catalogue and checked against `winget show` | Windows users do one more step for packages not on the list |
| **Q-N2** *(new, user)* S5 denies every `sudo` | Keep it on by default, but say so in the Docs. Make it a separate built-in limit the user can switch off **in the console** (with the approval key, §2) | Agents that use `sudo` for other work (for example docker on Linux) are refused until the user switches the limit off |

## 5. Security requirements to add (Given / When / Then)

These go with the note's AC-S1 to S10 and do not replace them. The **Slice** column is where each one is built and
tested.

### Approval authority (Q-S1 option b): before S4b, also covers today's approvals

| # | Slice | Criterion |
| --- | --- | --- |
| SC-1 | S4b-pre (own PR) | Given a request with the valid file token and **no** approval key, When it calls any approval-class command (§2 list, including `tool-proposals/:id/approve`), Then it is refused with 403, nothing changes, and the refusal is logged with no token value in it |
| SC-2 | S4b-pre | Given a launch code already used once, or older than `LAUNCH_CODE_TTL_MS` (120 s, tested with fake timers at `TTL - 1` and at `TTL`), When it is exchanged, Then it is refused |
| SC-3 | S4b-pre | Given the office starts, Then the startup line, the log and the event stream hold neither the file token nor any approval key, and the launch link carries only the launch code |
| SC-4 | S4b-pre | Given an approval key, When the office restarts, Then the key is refused and the console offers to re-pair; read-only and chat commands keep working with the file token |
| SC-5 | S4b-pre | Given an approval-class command, When it is logged, Then the entry says it was made with the approval key (`by: console-session`) |
| SC-6 | S4b-pre (option a) | Given a task, When `web_open` or `web_go` targets the office's own origin (any loopback host on the office port, or `CUBO_HOST`), Then it is refused with "The office's own console is not open to agents" before the permission desk is asked |
| SC-7 | S4b-pre | Given an approval-class command with the approval key and an `Origin` other than the console's, Then it is refused |

### Proposal and card (S4a)

| # | Slice | Criterion |
| --- | --- | --- |
| SC-10 | S4a-1 | Given `tool` is not on the catalogue, When it is proposed, Then `tool` must match `^[a-z0-9][a-z0-9+._-]{0,39}$` or be refused with a reason (it flows into other tasks' prompts, T7) |
| SC-11 | S4a-1 | Given a non-catalogue name, When the look-alike check runs, Then it compares the tool name **and** each package id with every catalogue name **and** every catalogue package id, after lower-casing and folding `-`, `_` and `.`. Given `ripgrep-cli`, `py-jq` or `jq_` (one fold from catalogue entries), Then *Looks like …* shows |
| SC-12 | S4a-2 | Given a catalogue winget tool, When `winget show` reports a Publisher other than the catalogue's pinned publisher, Then the plan is refused ("publisher changed") |
| SC-13 | S4a-2 / S4a-4 | Given a non-catalogue winget package, Then the card labels the publisher as "declared by the package, not verified", and (if Q-N1 is accepted) the plan's elevation is `you-run-it` |
| SC-14 | S4a-4 | Given `why`, `instead`, `evidence` or any manager metadata (description, homepage, publisher), When the card renders them, Then they are plain text in a visually separate "The agent says" / "The package manager says" box, with no markdown, no live links, and bidirectional-control and zero-width characters removed. Cubo's own badges (*Known to Cubo*, *Looks like*, *Signed by*) are never drawn inside those boxes |
| SC-15 | S4a-4 | Given an agent's `why` containing "✓ Known to Cubo", Then the card's own *Known to Cubo* badge shows only when `known` is true, and its position and style can't appear inside the agent text box (component test) |
| SC-16 | S4a-3/4 | Given a pending proposal, When another task "joins" it with different ids, Then the stored plan does not change; the join is refused if the ids differ |
| SC-17 | S4a-4 | Given the card shows a plan with digest *d*, When *Approve* is clicked, Then the request carries *d*. A plan whose stored digest isn't *d* is refused ("the plan changed, review it again"). A second approve on a proposal that is no longer `pending` is refused, and only one install is queued |
| SC-18 | S4a-3 | Given tool proposal text (`why`, `instead`, `evidence`), Then none of it appears in another task's prompt, in the floor director's prompt, or in the Tools for scripts block. Only the validated `tool` name and the version do |
| SC-19 | S4b | Given a version string from a probe or a manager record, When it is used in a card, the prompt block or a message to the agent, Then it must match `^[0-9A-Za-z.+~:_-]{1,40}$`, else it is shown as "unknown" |

### Running programs and elevation (S2a, S4b)

| # | Slice | Criterion |
| --- | --- | --- |
| SC-20 | S2a / S4b | Given an install or an elevation, Then `pkexec`, `apt-get`, `apt-cache`, `dpkg-query`, `hdiutil`, `codesign`, `spctl`, `pkgutil`, `msiexec`, `reg`, `powershell` and `winget` are run **only** from their fixed system paths (for example `/usr/bin/pkexec`, `%SystemRoot%\System32\msiexec.exe`, the WindowsApps `winget.exe`), never looked up on the `PATH`. Given a fake `pkexec` first on the `PATH`, When an apt install is approved, Then the runner gets `/usr/bin/pkexec` |
| SC-21 | S2a / S4b | Given brew, Then it is accepted only at `/opt/homebrew/bin/brew`, `/usr/local/bin/brew` or `/home/linuxbrew/.linuxbrew/bin/brew`; a `brew` found anywhere else gives "can't install here" |
| SC-22 | S4a-2 | Given an apt candidate, Then its origin check uses the archive's `o=` **and** `l=` and the candidate's site, matched against the distribution's known archive hosts (or the mirror set in the system's sources). A candidate whose fields don't all match is refused (SR-5) |
| SC-24 | S4b (+ terminal tools) | Given a terminal tab the user opened in the console, When an agent calls `terminal_run` or `terminal_send_keys` on it, Then it is refused ("that tab is the user's"). Agents may type only into tabs they opened |
| SC-25 | S4a-4 | Given a `you-run-it` plan, Then the card tells the user, in EN and pt-PT, to run it in their own terminal and not in an office terminal tab, and to check the pasted line matches the one shown before pressing Enter |
| SC-26 | S4b | Given an install that fails, Then the agent's message is a fixed text with the status and the proposal id. The installer's output goes only to the card, capped and scrubbed, never into the agent's turn |
| SC-27 | S4b | Given any program the office runs for this feature, Then its environment is built from an allowlist (`PATH` set to fixed system folders, `HOME`/`USERPROFILE`, `LANG`, the manager's non-interactive switches). `DYLD_*`, `LD_*`, `NODE_OPTIONS`, `BASH_ENV`, `HOMEBREW_*` (other than the fixed ones), proxies and `*_CA_*` are never passed on |

### Package files (S4c): only if S4c goes ahead (§6)

| # | Slice | Criterion |
| --- | --- | --- |
| SC-30 | S4c | Given an elevated package-file install, Then the program that reads the file as root must check its identity **itself**, inside the consent step: macOS = the system Installer app opened on a `.pkg` (it checks and shows the signer); Windows = `msiexec` under UAC (UAC shows the verified publisher). The office never runs `installer -pkg` or `msiexec` itself with an elevated token it got another way |
| SC-31 | S4c | Given a package-file plan, Then the card shows the exact signer the OS dialog must display, and says, in EN and pt-PT: "If the system dialog shows any other publisher, or none, cancel" |
| SC-32 | S4c | Given a downloaded file, When it is verified, Then the bytes that are checked and the bytes that are handed on come from the **same** file, opened once and never written again by the office. It is re-hashed just before hand-off. A changed hash → `failed`, the file is deleted, nothing runs (the note's test, kept) |
| SC-33 | S4c (only if `.deb` is kept) | Given a `.deb`, When it installs, Then the root step itself copies the file into a root-owned folder and verifies the pinned SHA-256 there before `apt-get` reads it. Otherwise `.deb` has no fallback |
| SC-34 | S4c | Given package-file proposals, Then at most one download runs at a time on the machine, there are at most 3 pre-approval downloads per floor per day, and the total size of `CUBO_HOME/installs` is capped (`MAX_INSTALLS_BYTES`). Beyond that the plan waits for a click on *Check package* |
| SC-35 | S4c | Given a release version from the API, Then it must match `^[0-9A-Za-z.+-]{1,64}$` before it goes into an asset name or URL. Given `../x`, Then it is refused |
| SC-36 | S4c | Given a redirect, Then every hop is HTTPS and its host is on that source's allowlist (`github.com`, `api.github.com`, and the release-asset hosts named in the catalogue). Given a hop to any other host, or to `http:`, Then the download stops and nothing is kept |
| SC-37 | S4c | Given a `.dmg`, Then it is attached read-only, not browsed and not auto-opened, and detached on every path, including a timeout and an exception. An `.app` copied to `~/Applications` keeps the quarantine attribute, so the OS still checks it at first launch |

### S5: the limit

| # | Slice | Criterion |
| --- | --- | --- |
| SC-41 | S5 | Given `npm install` (no `-g`), `pip install -r requirements.txt` or `.venv/bin/pip install x`, Then none is denied (Q-S3 B) |
| SC-43 | S5 | Given a request to switch S5's limits off, When it comes without the approval key (§2), Then it is refused (follows from SC-1) |

## 6. Can S4c go ahead?

**Yes, in part, after S4b and after Q-S1 is decided, on these conditions:**

| Kind | Verdict | Conditions |
| --- | --- | --- |
| macOS `.dmg` holding an `.app` (user scope, no admin) | **Go** | PF-1 A; Team ID pinned; `codesign --verify --deep --strict` and `spctl --assess` pass; copied from the read-only mount; quarantine attribute kept (SC-37); SC-34 to SC-36 |
| macOS `.dmg` holding a `.pkg` (admin) | **Go with conditions** | SC-30 (the system Installer only, never `installer` from the office) and SC-31 (the card names the signer to expect) |
| Windows `.msi` | **Blocked until Q-W1 is answered**, then go with conditions | Per-user MSI preferred; machine scope only under UAC (SC-30, SC-31); Authenticode subject pinned |
| Debian `.deb` | **No-go in v1** | If the user wants it anyway: PF-2 pins plus SC-33 (verify inside the root step), and *you run it* only |

Things the whole of S4c depends on:

- S4b is shipped, with SC-20 and SC-27.
- **Q-S1 option (b) is in place.**
- The catalogue's signer pins and keys are reviewed by a second maintainer in each PR that changes them.
- I sign off on the S4c PR itself.

## 7. Decision to record (S4b-0, decision 0008: draft points for the tech lead)

- **The control chosen for approval authority:** Q-S1 option ___ (the user decides; I recommend b+a).
- Elevation only through the OS consent dialog; system programs only from fixed paths; `.deb` out of v1.
