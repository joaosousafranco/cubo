# 0009: the office runs the installs a person approved

Date: 2026-12-27. Status: accepted. The runner and the installers are built; nothing calls them until the approval
command does.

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
- **Fixed places.** Package managers and system helpers are started only from their own system paths, never from the
  `PATH`, with an environment built from an allowlist.
- **Checked again just before running.** brew: the formula is still that name in `homebrew/core`. apt: the stored plan
  is one the office builds, the approved version is still offered by the distribution's own archive only, and a
  simulation removes nothing and unpacks only packages from that archive. winget: the id and source are still the
  plan's, and the publisher is both the plan's and the one the catalogue pins. A manager that cannot be asked, or whose
  answer cannot be read, means nothing runs.
- **Elevation only through the system's dialog.** Linux: `/usr/bin/pkexec`, only with a desktop session, only when
  polkit asks for `auth_admin` for `org.freedesktop.policykit.exec` in every kind of session, so no login is kept, and
  only when `apt-get` has no action of its own; its terminal prompt is switched off. Windows: the installer raises UAC
  itself. The office never runs `sudo`, and never asks for, receives or keeps a password. Anything else is for the
  person to run.
- **The run.** stdin is closed, only the end of the output is kept, and it has a time limit. At the limit an elevated
  run cannot be ended by the office and goes on. One with no extra rights is asked to end with everything it started:
  SIGTERM to its process group, or `taskkill /T /F` on Windows. It is reported as timed out only when it ends (on
  Windows, when `taskkill` exits 0), and as still running otherwise.
- **No `.deb` files** in this version: no system step checks who made one.
- The built-in limit on agents installing by hand is a nudge, not a guarantee.

## Accepted residuals

- Homebrew installs whatever is current, so the version can move between approval and install. The card shows what was
  installed.
- With a package file (later), the person is who reads the signer in the system's dialog.
- The catalogue and the office's stored plans live where the user, and so a same-user agent, can write. Stored plans
  are checked against a keyed digest at approval.
- A polkit rule added by the machine's administrator can change what `pkexec` asks, and the default the office reads
  does not show it.
- An elevated install still running when the office stops loses the pipes it writes to.
- On Windows `winget` is started through its app execution alias, under the user's own `%LOCALAPPDATA%`. Whether a
  same-user program can replace that alias has **not been checked on Windows**, and needs to be.
- Ending a run may miss part of it: a process that left the group, or a member of it that ignores SIGTERM after the
  program itself ended; on Windows, `taskkill /T` follows parent links, so a process whose parent already ended, or one
  with more rights, stays.
