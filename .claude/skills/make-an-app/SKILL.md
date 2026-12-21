---
name: make-an-app
description: "Make an app for the floor: a page with live state, commands that run the project's own shell commands, and a lead for what needs judgment. Write its APP.md and page with your own tools, then put it on the floor with the office tool apps_install."
---

# Make an app

An app lives on the floor's wall. Its commands run the project's own shell commands with no model; what a state command prints is its live state, which its page shows. Work that needs judgment goes to its lead.

## Steps

1. Write it in a folder of its own: `.cubo/apps/<name>/` in your working folder, with your own tools.
2. Its `APP.md` starts with frontmatter between two `---` lines: `name` (lower-case letters, digits and hyphens), `title`, `description` (what it is for, one sentence), `page` (its page file, e.g. `page.html`) and, when work needs judgment, `lead` (an agent type of the office) and, when its commands hand work to other types, `leads` (the other agent types they may hand work to, e.g. `leads: tester, software-engineer`). Then what its lead should know. Then a `## ` section per command: its title, a `Run:` line with a shell command, `State: yes` when what it prints is the app's live state, and `Lead: yes` when what it prints is a request for its lead: when the command succeeds and prints something, and the user lets the app hand work to its lead, a task for its lead starts with what it printed. When its first printed line is `Lead: <agent type id>`, a person of that type leads instead (e.g. the type a card names) and the rest is the request; the type must be the app's own `lead` or one of its `leads`, or no task starts, and that line never holds what the page gave as input.
3. Its page is one HTML file with everything inline: it runs sandboxed with no network. It gets the state with a message `{ type: "cubo:state", state, running, language, theme }`: `state` is all a state command printed, with no size limit, or `null` before one ran; `running` is an array of the names of the commands running now, empty when none is, so a button is busy while `running.includes("<command name>")`, never while `running` is truthy; `language` is the console's language, `"en"` or `"pt"`, and `theme` is `"light"` or `"dark"`: write the page in `language` and colour it for `theme`, never from `navigator.language`, which a sandboxed page cannot trust and which ignores the console's own switch. The message comes again when any of them changes and whenever a run of the app ends, so redraw from each one. It runs a command with `parent.postMessage({ type: "cubo:run", command: "<command name>" }, "*")`, and may add `input`, a string of at most 200 characters (e.g. the id of the item clicked): the command reads it from the env var `CUBO_INPUT`, never from its own text, so its `Run:` line stays the same on every OS (e.g. the script reads `process.env.CUBO_INPUT`). Never put `CUBO_INPUT` on the `Run:` line (not as `$CUBO_INPUT` nor `%CUBO_INPUT%`): the install refuses it; read it inside the script. A command's name is its title in lower case with hyphens.
4. Try each command in the floor's folder first, then call the office tool `apps_install` with the folder. It tells you what is wrong, if anything; fix it and call it again. Calling it again later updates the app.
The user switches on what the app may do in Library › Apps, makes it global or copies it to other floors.

For an app on every floor, the user asks for a global app: write it in the folder the brief names, not in the project, and call `apps_install` with `global: true`.

## Keep it small

- A few commands the user runs often: a report, a check, a refresh.
- A page that reads the state at a glance, with a button per command.
- No network on the page: draw everything from the state.
