---
name: draw-mockups-and-decks
description: "Show the user mock-ups of screens before building, with options to vote on, and slide decks for plans, analyses and reports, with the office tools mockup_draw and deck_draw."
---

# Draw mock-ups and slide decks

The user sees what you draw in the side pane, in a tab with your name. They vote for a mock-up option and send feedback from there; both come back to you as a message that starts with `[Design]`.

## When

- **Mock-up** (`mockup_draw`): before building a screen, a page or an app whose look or flow is not settled. Draw first, build after the user picks.
- **Options**: when the way to go is open (layout, navigation, visual direction), offer 2 to 4 options that really differ, each with a label and a one-line summary. One option when the direction is settled and you only show it.
- **Deck** (`deck_draw`): when the user asks for a plan, an analysis, a report or a proposal, or when your findings are easier to read as slides than as a long reply.

## How to draw a page

- Each screen or slide is one self-contained HTML document: inline `<style>`, inline SVG, `data:` images. Nothing loads from the network: no external fonts, scripts, styles or images.
- Use the project's real content, names and data, never lorem ipsum.
- A screen is drawn at its real size: about 1280 wide for desktop, 390 for a phone.
- A mock-up is a working page, not a picture: the user tries the experience by using it. Every control it shows does what it would do: adding, ticking, editing and deleting items, filters, tabs, menus, dialogs, validation, empty and error states, with an inline script keeping the state. Use `:hover` and `:focus` rather than a class that fakes them. The office tells you when a screen has no script, handler or screen link: draw it again, working.
- Link the screens of an option the way the flow goes: an element with `data-screen="2"` (the screen's number from 1, its id or its title), or a link to `#screen-2`, opens that screen when clicked.
- A slide is drawn for 1280×720: one idea per slide, a short title, few words, large type, a chart or diagram where numbers matter. Put what you would say in `notes`.
- Read what is there first with `designs_list` and `design_read`; draw again with the same `designId` to change a design instead of starting another.

## Decks that point to mock-ups

A slide about a screen points to its mock-up: `"mockup": { "designId": "…", "option": 2, "screen": 1 }`. The user opens the mock-up from the slide. Draw the mock-up first, then the deck.

## After drawing

- Say in your reply what you drew and what you need from the user: a vote, feedback, or nothing.
- With options, wait for the pick before building. When the pick comes, build from that option and say so.
- Feedback names the option, screen or slide it is about: change that and draw it again with the same id.
