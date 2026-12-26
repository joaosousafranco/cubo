# Onboarding: from a clone to a running office

This guide takes you from cloning the repository to an office where an agent has finished its first task. It takes
about fifteen minutes. Each step ends with **You should see**, so you know it worked before you go on.

The words in **bold** the first time you meet them are explained in the [glossary](#glossary) at the end.

## 1. What you need

| You need | Why | Check it |
| --- | --- | --- |
| Node.js 26.15.1 with npm 11.21.3 (`nvm use`, see `.nvmrc`) | Cubo's server and build | `node -v` and `npm -v` |
| git | To clone the repository; a floor that is a git repository gives each task a worktree of its own | `git --version` |
| Windows, macOS or Linux | All three are supported | |
| An ACP agent you can sign in to | The agents that do the work. Claude Code is bundled and Codex starts with `npx`; Gemini CLI, OpenCode and Goose are built in once you have installed them | See [step 5](#5-connect-a-harness) |
| A browser | The office is a web page | |
| Optional: Chrome, Chromium or Edge | The floor's browser, test browsers and exporting slides or PDFs | |

On Linux, if `npm install` has to build `node-pty` from source (no prebuilt binary for your system), you also need
Python 3, `make` and a C++ compiler (for example `sudo apt install build-essential python3`).

## 2. Clone and install

```bash
git clone <repository-url> cubo
cd cubo
npm install
```

`npm install` also runs a small post-install step that, on macOS, gives the terminal helper back its execute
permission.

**You should see** npm finish with `added … packages` and no `ERR!` lines. Warnings about deprecated packages, or
about install scripts not yet covered by `allowScripts`, are fine, and so is npm's audit summary of vulnerabilities.

## 3. Build

```bash
npm run build
```

The build checks the code first (Biome and the TypeScript type check), then builds the web app into `dist/web` and the
server into `dist/server`.

**You should see** two Vite builds end with `✓ built in …`, and a file `dist/server/main.js`.

If the build stops at the check step, it prints the file and line that fail. On a clean clone of `main` this should not
happen; if it does, report it. If you changed the code, `npm run lint` fixes what Biome can fix by itself, and
`npm run typecheck` shows the type errors on their own.

## 4. Start the office

```bash
npm start
```

This starts the Fastify server, which also serves the built web app (the SPA) from the same address.

**You should see** `Cubo is running at http://127.0.0.1:4517/#pair=…`, and your browser opens at it. The page
shows *An office for your AI agents* with the button **Open a folder as your first floor**.

- The link holds a one-time code that works for two minutes. The page swaps it for access to your office and keeps
  that for its tab only. If you open the bare address, or an old link, the page says *Pair this browser*: press Enter
  in the terminal where `npm start` runs for a new link.
- `npm start -- --no-open` starts without opening the browser; `npm start -- --port 4600` uses another port. See
  the [README](../README.md#running-it) for every flag.
- Your office's data lives in `~/.cubo`. Set `CUBO_HOME` to keep it elsewhere, for example a scratch office to try
  things in: `CUBO_HOME=/tmp/cubo-try npm start`.
- Stop the office with Ctrl+C. Tasks survive restarts.

### While you change Cubo itself

To work on Cubo's code, run the server and the web app separately, with reloading:

```bash
npm run dev
```

This starts the server on port 4517 and the Vite dev server on 4518. Open the link the server prints, but change the
port to **4518**. Vite passes `/api` and the event WebSocket on to the server.

## 5. Connect a harness

A **harness** is the program that runs an agent and speaks the Agent Client Protocol (ACP). Every person you hire is
run by one.

1. In the top bar, open **More** (⋯) › **Harnesses**.
2. On the card of the harness you want, choose **Probe**. The office starts the agent once and reports its name,
   version, modes and models.
3. If the card says **Needs sign-in**, choose its **Sign in: …** button (one per sign-in method the agent offers) and
   follow it. A sign-in window or a terminal prompt may open on your computer.

**You should see** the card say **Ready**, with the agent, its modes and its models listed.

| Harness | What it needs |
| --- | --- |
| Claude Code | Nothing to install: it is bundled. Sign in with your Claude account, or give it a gateway (see the [README](../README.md#using-an-llm-gateway)). |
| Gemini CLI | `gemini` on your `PATH` |
| Codex | Nothing to install: it starts with `npx` |
| OpenCode | `opencode` on your `PATH` |
| Goose | `goose` on your `PATH` |

### Another ACP agent

Any command that speaks ACP over stdio can be a harness. Choose **New harness**, give it a **Name**, the **Command**
and its **Arguments** (one per line) and, if it needs them, **Environment** values (`NAME=value`, one per line).
Under **Run modes**, write the agent's mode id next to *Careful*, *Plan first*, *Balanced* and *Autopilot*, or leave
them empty to keep the agent's default. Choose **Create**, then **Probe** the new card.

### Make the office use your harness

A new office runs everything on Claude Code. If you use another harness, switch the office to it **before you give a
task**:

- **Settings** (the gear in the top bar; widen the window if you do not see it) › **The office asks through**: the harness the office asks to pick the agent type for a task, name
  tasks and seat new hires. It only answers; it never changes anything. It is also the harness of every agent type on
  **Any harness**, which the built-in types are, so their people run on it from their next task.
- **Library** › **Agent types**: a type you tied to a harness of its own keeps it. Its card shows that **Harness**; to
  move it, choose **Edit agent type**, pick another harness or *Any harness* and **Save**.

## 6. Create your first floor

A **floor** is a folder where a team works: a software project, but as well a marketing plan, a support inbox's
exports, a set of documents or a research folder.

1. Choose **Open a folder as your first floor** (later floors: **Add floor** under **Floors**, the elevator beside the
   page).
2. In *Add a floor*, move through the folders (**Parent folder** goes up), or type the path in the **Folder** box.
   Choose **Open this folder**. **Floor name** defaults to the folder's name.
3. The **onboarding interview** starts: the office reads the folder and asks two or three questions. Choose
   **Skip, start empty** to set the floor up yourself, as the next steps do. (Or choose **Propose a team**, then
   **Set up the floor**, and the office hires a starter team for you.)

**You should see** the floor under **Floors**, and on it *This floor has no departments yet. Add one to start
hiring.* A git folder is marked `git · <branch>`; each task there works in a worktree of its own.

Try it on a small folder of your own, or a fresh `git init` folder, before you point it at real work.

## 7. Add a department

A **department** is a zone of desks on the floor where the people you hire sit.

1. Choose **Add department**.
2. Give it a **Name** (for example *Engineering*), a **Colour**, and optionally **Hires by default**: the agent type
   its free desks hire.
3. Choose **Create**.

**You should see** a carpet with a free desk in the **Office** view, or an *Engineering* column in the **Board** view.

## 8. Hire your first staff member

A **staff member** (a person) is an agent hired as an **agent type**.

1. On the free desk, choose the **+** marked **Hire** (in the **Board** view: the person-plus button beside the department's name).
2. In *Hire into <department>*, pick the **Agent type**, for example *Software Engineer* (its skills are listed
   below), give a **Name** (left empty, you get a random one) and, if you like, a **Model**.
3. Choose **Hire**.

**You should see** the person at a desk in the department, with *No task*. Someone you hire by hand stays until you
fire them, whatever their tasks; someone the office hires for a task leaves the floor once their last task closes. The bell in the top bar has a notification under *Updates* that they joined.

You do not have to hire by hand: a task given to an agent type hires someone of that type when nobody is free.

## 9. Give your first task

A **task** is a piece of work you give to a person.

1. Choose **New task** (top bar, or on the **Tasks** page).
2. Under **What should be done?**, describe the work as you would to a colleague. Start small, for example: *Read
   the README and tell me in three lines what this project does.*
3. Under **Send to**, choose **A specific person** and the person you hired. (**Let the office decide** picks the agent
   type for you and may hire someone new.)
4. Set **Run mode** to **Careful** (it starts on the agent type's default): the agent reads on its own and asks you before everything else, so you see how an
   approval reaches you.
5. Leave the rest as it is. **Playbook** lets the office choose, and **Finish on its own** ships the work without
   asking you once its checks pass and nothing waits on you; switch it off if you want to review the result yourself.
6. Choose **Give to <name>**.

**You should see** the task under *Starting* for a moment, then the person at a desk, *working*, with a bubble over it
that says what they are doing. Click the person to follow them in the side pane's **People** tab: their task, its
latest entries and anything it waits on. Open the task (or **Tasks** in the top bar) for the whole conversation, the
plan, the tool calls and the files it changed. **Tasks** opens on the open tasks; a task that has already ended is
under **Closed**.

When the agent needs your OK, the person shows *needs you* and the bell in the top bar counts it; answer from the task
or from the bell. When the work ends, a task that changed files arrives in **Review** (unless it finished on its own):
on a git floor you merge it, open a pull request or keep the branch; on a folder without git you accept it, request
changes or drop it.

You now have a running office. [USING-THE-OFFICE.md](USING-THE-OFFICE.md) describes everything else the office does.

## When something goes wrong

| What you see | What to do |
| --- | --- |
| `npm install` fails building `node-pty` | Install the build tools of [step 1](#1-what-you-need) and run `npm install` again. |
| The page says *Pair this browser* | Press Enter in the terminal where `npm start` runs, and open the new link it prints. |
| `Cubo could not listen on 127.0.0.1:4517: … EADDRINUSE` | Another program (or another Cubo) uses the port. Stop it, or start with `npm start -- --port 4600`. |
| A harness stays *Needs sign-in* | Choose its **Sign in: …** button again and finish the sign-in in the window or terminal it opens; then **Probe**. |
| An agent you did not expect starts on Claude Code | *The office asks through*, or an agent type tied to it, still uses it. Switch them as in [step 5](#make-the-office-use-your-harness). |
| A task fails at once naming a model | The harness no longer offers that model. Pick another model for the person, or probe the harness again. |
| A task waits under *In the queue* | Everyone allowed to work at once is working. Raise the limit in the profile menu, or wait. |
| Terminals fail with `posix_spawnp failed` on macOS | Run `npm install` again: its post-install step fixes the helper's permission. |

## Glossary

| Term | Meaning |
| --- | --- |
| **Floor** | A project folder opened in the office. It holds departments and their people. On a git repository, each task works in a worktree of its own. |
| **Department** | A group of desks on a floor, such as *Engineering* or *Product*. People are hired into a department, which can hire a default agent type. |
| **Staff member (person)** | An agent hired into a department as one agent type. It takes tasks and shows what it is doing. People leave the floor once their last task closes. |
| **Agent type** | A role you can hire: instructions, the harness that runs it, the skills it reads and how freely it may act. Cubo comes with fifteen, from Unit Director to Documentation Producer. |
| **Task** | A piece of work given to a person, with its own conversation, files and review. A person can give part of a task to a colleague as a sub-task. |
| **Harness** | The program that runs an agent and speaks the Agent Client Protocol, such as Claude Code. The office starts it and talks to it over stdio. |
| **ACP (Agent Client Protocol)** | The open protocol Cubo speaks to its agents, so any agent that speaks it can work in the office. |
| **Run mode** | How much an agent may do without asking you: *Careful*, *Plan first*, *Balanced* or *Autopilot*. |
| **Onboarding interview** | What a new floor starts with: the office reads the folder, asks a few questions and can propose a starter team. |
