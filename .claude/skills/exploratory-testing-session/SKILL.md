---
name: exploratory-testing-session
description: "Run a time-boxed exploratory test session on a running app: write a charter, explore like real users with varied data and paths, take notes as you go, and report the bugs, questions and risks found."
---

# Exploratory testing session

Scripted cases check what someone thought of. Exploration finds what nobody did. Give it a goal and a time box.

## 1. Write a charter

One line: **Explore** <area> **with** <data, resources or technique> **to discover** <kind of information>.

> Explore project settings with very long and non-Latin names to discover how saving and display break.

Add a time box (30 to 90 minutes) and the build or commit under test.

## 2. Set up

Start the app the way the project does, and open it in a browser (`test-web-app`). Prepare data, and accounts with different roles. Keep a notes file open.

## 3. Explore

Vary one thing at a time and watch what happens. Ideas:
- **Users** — a newcomer, a hurried expert, someone without permission, someone on a phone or using only a keyboard.
- **Data** — empty, huge, duplicates, special characters, other languages, dates around midnight and across time zones.
- **Paths** — back and forward, reload mid-task, two tabs at once, double clicks, cancel halfway, leave and come back.
- **Conditions** — slow or no network, a small window, zoom, the dark theme, another language.
- **Interruptions** — the session expires, the server restarts, an action fails.
- **Consistency** — does it match the rest of the app, the docs and the acceptance criteria?

Follow anything odd. When it leads away from the charter, write it down as a new charter instead.

## 4. Take notes as you go

Time-stamped: what you tried, what you saw, what you expected. Keep console and network errors, and screenshots of anything wrong.

## 5. Close the session

- Each bug → a bug report (`write-a-bug-report`).
- Each question → the person who owns the requirements.
- Areas that need more → new charters.

## Report

The charter, the time spent, what you covered and what you did not, the bugs (with links or IDs), the questions, the risks you see, and the next charters you suggest.
