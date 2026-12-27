# 0009: the office runs the installs a person approved

Date: 2026-12-27. Status: accepted.

## Context

Agents propose the tools their scripts miss (`tools_propose`), and a person decides on a card. Something then has to
run the install: the agent's own shell, or the office.

## Decision

**The office runs it**, with the argument list it stored when it made the card.

| | The office installs (chosen) | The agent runs the approved command |
| --- | --- | --- |
| Is what you approved what runs? | Yes, the stored argument list | No: the agent can change it or add to it |
| The same on every ACP harness | Yes | Depends on each harness's terminal and permissions |
| Admin rights | Only through the system's own dialog | A password typed into an agent's terminal, or nothing |
| Version check and log | Done by the office | Taken on the agent's word |

This is not a scripting language or a script runner for agents' work, which the project rules out: the programs are a
fixed list, their arguments are built from checked ids and versions, no agent text reaches them, there is no shell, and
nothing runs without a person's click.

## Rules the code keeps

- **The boundary.** Agents run as the same user as the office. They are held back only by the permission desk and, for
  root, by the system's consent dialog.
- **Who approves.** A paired console with its console key (see
  [0008](0008-console-pairing-for-approvals.md)).
- **Enabled system by system.** *Approve install* is offered, and accepted by the server, only on the systems in
  `APPROVE_INSTALL_SYSTEMS`. Today that is macOS with Homebrew, enabled for its first trial on a real system; it has not
  been tried there yet. Debian, Ubuntu and Windows proposals keep *Copy command*. Another system joins the list after
  someone has tried it there.
- **Only the install.** Homebrew's cleanup after an install and its `autoremove` of unused dependencies are switched off
  (`HOMEBREW_NO_INSTALL_CLEANUP`, `HOMEBREW_NO_AUTOREMOVE`). Upgrades are waiting for the user's decision: today, when
  the approved tool is installed but outdated, the same command upgrades it, and may upgrade outdated packages that
  depend on it.
- **Extra packages.** A package manager may bring dependencies the card does not name. The person accepts that when they
  come from official sources, so the apt check of every package it would unpack stays on.
- **One run at a time** for the whole computer. A run past its time limit that goes on holds the queue until it really
  ends.
- **Checked again when its turn comes.** The approval is under a day old, the package was not declined meanwhile, the
  plan is the approved one and the system is still one where it may run. An approval still waiting when every task that
  asked for it closes expires; a run already begun goes on.
- **The package manager's record is the result.** After a run the office reads the recorded version and shows it beside
  the approved one, and says when the manager ended well and records nothing. A command found on the `PATH` proves
  nothing: it may be anyone's file.
- **What the run prints is hostile.** Each of its two output streams is first cut to its last 4,000 bytes. Control,
  terminal and direction characters, the home folder and the user name are then taken out, secrets are hidden on a
  best-effort basis, and the last 500 characters are kept for the card. None of it goes to a log or a task's record, and
  the office's messages to agents never carry it: an agent gets a fixed message with the checked tool name and version,
  and is told not to do it by hand. It is kept in the floor's `tools.json` and sent in the office snapshot, both of which
  an agent running as the same user can read.
- **Fixed places.** Package managers and system helpers are started only from fixed paths, never from the `PATH`, with
  an environment built from an allowlist.
- **Checked again just before running.** The stored plan must be exactly what the office builds. brew: the formula is
  still that name in `homebrew/core`. apt: the approved version is still offered by the distribution's own archive only,
  and a simulation removes nothing and unpacks only packages from that archive, by both apt's policy answer and the
  archive the simulation names (a label the repository chooses, so the policy answer is the real check); one line of the
  version table that cannot be read refuses the package. winget: the id and source of the approved version are still the
  plan's, and the publisher is both the plan's and the one the catalogue pins. A manager that cannot be asked, or whose
  answer cannot be read, means nothing runs.
- **Elevation only through the system's dialog.** Linux: `/usr/bin/pkexec`, only with a desktop session, only when
  polkit asks for `auth_admin` for `org.freedesktop.policykit.exec` in every kind of session, so no login is kept, and
  only when `apt-get` has no action of its own; its terminal prompt is switched off. Windows: the installer raises UAC
  itself. The office never runs `sudo`, and never asks for, receives or keeps a password. Anything else is for the
  person to run.
- **The run.** stdin is closed, only the end of the output is kept, and it has a time limit. At the limit a run with no
  extra rights is asked to end with everything it started: SIGTERM to its process group, or `taskkill /T /F` on Windows.
  It is reported as timed out only when it ends (on Windows, when `taskkill` exits 0), and as still running otherwise. A
  run still going carries its real end, so whatever queues installs can wait for it.
- **An elevated run at the time limit.** On Linux the office sends one SIGTERM to the `pkexec` process it started, and
  to nothing else: never to the process group, never SIGKILL. The aim is to end a password dialog that nobody answered,
  and the run is then reported as timed out. It is safe for a running apt because the system decides: until the password
  is given the process is still the user's to signal, and once it runs as root the system refuses the signal (EPERM), apt
  carries on untouched and the run is reported as still running; so is one that stays after the signal. An office that
  itself runs as root would not be refused, so it sends nothing. On Windows nothing is sent, because a UAC prompt cannot
  be ended this way: the run goes on and is reported as still running. **The behaviour of the real `pkexec` and its
  dialog has not been checked on a Linux desktop**, and needs to be.
- **No `.deb` files** in this version: no system step checks who made one.
- The built-in limit on agents installing by hand is a nudge, not a guarantee.

## Accepted residuals

- The answers of `apt`, `dpkg`, `winget`, `reg` and `taskkill` are read as their sources and documentation describe them;
  their **real output has not been checked** on a system that has them.
- `HOME` is passed to brew, so it loads `~/.homebrew/brew.env`; it also reads `/etc/homebrew/brew.env` and
  `<prefix>/etc/homebrew/brew.env`. These can override the allowlist (where it downloads from, its signed API,
  auto-update, cleanup). `brew` itself is in a folder the user, and so an agent, can write to. The check just before a
  brew run catches a formula that was renamed or moved, not a hostile program running as the same user.
- Homebrew installs whatever is current, so the version can move between approval and install. The card shows what was
  installed.
- With a package file (later), the person is who reads the signer in the system's dialog.
- The catalogue and the office's stored plans live where the user, and so a same-user agent, can write. Stored plans
  are checked against a keyed digest at approval.
- A polkit rule added by the machine's administrator can change what `pkexec` asks, and the default the office reads
  does not show it.
- An elevated install still running when the office stops loses the pipes it writes to.
- winget's `0x8A150109` (restart required to finish) and `0x8A15010B` (restart initiated) count as installed, with a
  restart pending; the record is not expected before it.
- **The office stopping during a run.** The run is not ended with it: brew runs in its own process group and may finish,
  and a run that loses the pipes it writes to may stop half way, leaving a package partly there. On the next start the
  proposal is `failed` ("the office stopped"), and no agent is told. *Approve install* works again; a manager still
  holding its lock then makes that run fail. An approval that was still waiting is `expired`.
- A run past its time limit that never ends keeps the queue until the office restarts.
- On Windows the end of a run follows `winget` only: an elevated program it started may still be running.
- On Windows `winget` is started through its app execution alias, under the user's own `%LOCALAPPDATA%`. Whether a
  same-user program can replace that alias has **not been checked on Windows**, and needs to be.
- Ending a run may miss part of it: a process that left the group, or a member of it that ignores SIGTERM after the
  program itself ended; on Windows, `taskkill /T` follows parent links, so a process whose parent already ended, or one
  with more rights, stays.
