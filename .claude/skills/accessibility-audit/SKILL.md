---
name: accessibility-audit
description: "Audit a web page or app for accessibility against the web accessibility guidelines at level AA: an automated scan, keyboard-only and screen-reader passes, contrast and zoom checks, and a report of issues with criterion, place and fix."
---

# Accessibility audit

Automated checkers find only part of the problems. Always add the manual passes.

## 1. Scope

List the pages, states and flows to audit: the main tasks users do, forms, dialogs, menus, error messages, empty and loading states. Start the app the way the project does, and open it in a browser (`test-web-app`).

## 2. Automated scan

Run the accessibility checker the project already has, or one available through the browser's tools or an MCP server. None available → ask the user. Save the raw results. Treat each result as a lead to confirm, not a final finding.

## 3. Keyboard only

Without a mouse, complete each flow:
- every control is reachable with Tab and works with Enter, Space and the arrow keys;
- the focus is always visible and moves in a logical order;
- dialogs keep the focus inside, close with Escape, and return the focus when closed;
- no keyboard traps; long pages have a "skip to content" link.

## 4. Structure and names

Read the accessibility tree, or a screen reader's output:
- one main heading, headings in order, landmarks (header, navigation, main);
- every image has a text alternative, or is marked as decorative;
- every control has a name that says what it does; inputs have labels; errors are tied to their field and announced;
- the page language is set, in every language the app offers; content that changes without a reload is announced.

## 5. Seeing

- Text contrast at least 4.5:1; 3:1 for large text, control borders and icons.
- Nothing relies on colour alone.
- At 200% zoom and in a 320 px wide window: no lost content, no sideways scrolling.
- Motion respects the reduced-motion setting. Check the light and dark themes.

## Report

For each issue: severity (blocks a task, makes it hard, minor), the page and element, the guideline it breaks, the steps to see it, and the fix. Then what passed, and what you could not check (for example, a real screen reader on each platform).
