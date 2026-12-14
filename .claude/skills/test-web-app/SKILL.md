---
name: test-web-app
description: "Test a web page or web app the way a user does: drive it in a real browser with Playwright or the office browser, and report what passed, what failed and why."
---

# Test a web app in a browser

## Serve it

- **A project with a dev server** → start it as its README or package.json says, and wait until it answers.
- **A single HTML file** → serve its folder (`npx --yes http-server -p 0 -s` or `python3 -m http.server`) instead of
  opening `file://`, so storage and modules behave as on a site.

## Drive it

- **The office browser** (`web_open`, `web_snapshot`, `web_click`, `web_type`), when your agent type has it → open the
  page, then click, type and read it step by step. The user watches it live in the floor's browser.
- **Playwright**, for tests that stay in the project → add `@playwright/test` as a dev dependency when it is
  missing, run `npx playwright install chromium` once, then `npx playwright test`. Write the specs under the
  project's test folder.

## What to cover

- The acceptance criteria from the brief, one test each.
- The main path end to end, as a user does it: load, act, see the result.
- Keyboard and pointer input, reload (state meant to persist comes back), small and large windows.
- Errors: the console stays clean; a failed request shows something to the user.

## Good browser tests

- Find elements by role, label or text, as a user does. Use ids only when nothing else is stable.
- Wait for what the user waits for (text, a state). Never use fixed sleeps.
- Keep each test independent: a fresh page, no order between tests.
- A game or animation → expose or reach its state (score, game over) instead of timing pixels.

## Report

Give the command and its output, a screenshot or the steps for each failure, the console errors you saw, and what
you could not test.
