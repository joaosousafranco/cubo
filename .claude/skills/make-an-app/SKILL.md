---
name: make-an-app
description: "Make an app for the floor: a page with live state, commands that run the project's own shell commands, and a lead for what needs judgment. Write its APP.md and page with your own tools, then put it on the floor with the office tool apps_install."
---

# Make an app

An app lives on the floor's wall. Its commands run the project's own shell commands with no model; what a state command prints is its live state, which its page shows. Work that needs judgment goes to its lead.

## Steps

1. Write it in a folder of its own: `.cubo/apps/<name>/` in your working folder, with your own tools.
2. Its `APP.md` starts with frontmatter between two `---` lines: `name` (lower-case letters, digits and hyphens), `title`, `description` (what it is for, one sentence), `page` (its page file, e.g. `page.html`) and, when work needs judgment, `lead` (an agent type of the office). Then what its lead should know. Then a `## ` section per command: its title, a `Run:` line with a shell command, and `State: yes` when what it prints is the app's live state.
3. Its page is one HTML file with everything inline: it runs sandboxed with no network. It gets the state with a message `{ type: "cubo:state", state, running }` and runs a command with `parent.postMessage({ type: "cubo:run", command: "<command name>" }, "*")`. A command's name is its title in lower case with hyphens.
4. Try each command in the floor's folder first, then call the office tool `apps_install` with the folder. It tells you what is wrong, if anything; fix it and call it again. Calling it again later updates the app.
The user switches on what the app may do in Library › Apps, makes it global or copies it to other floors.

For an app on every floor, the user asks for a global app: write it in the folder the brief names, not in the project, and call `apps_install` with `global: true`.

## Keep it small

- A few commands the user runs often: a report, a check, a refresh.
- A page that reads the state at a glance, with a button per command.
- No network on the page: draw everything from the state.
