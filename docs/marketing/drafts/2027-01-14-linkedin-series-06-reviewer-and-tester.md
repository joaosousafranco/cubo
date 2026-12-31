---
title: "One thing Cubo does #6: the reviewer and the tester"
channel: LinkedIn
proposed: 2027-01-14 09:00 Europe/Lisbon
status: approved
approved: b8329228e920
approved-by: standing
link: https://github.com/joaosousafranco/cubo
media: docs/marketing/videos/series/series-06-reviewer-and-tester-16x9.mp4
notes: Series post 6 (use case). Facts from FEATURES.md L3 (built-in Code Reviewer and Automation QA; "Before you report" rules on when to ask a colleague for a review or tests), F1 (colleagues_delegate, "new" hires one; own session per sub-task), D4 (hire on auto-hire), F3 (each report goes to the lead), F11 (review and tests are for large or risky changes; a small, clear task is checked by one person), L2 (editing a built-in type makes it yours). From the code - packages/core-api/src/domain/models/BuiltInAgentTypes.ts: the Code Reviewer "Does not edit code" and the Automation QA "Writes and runs the automated tests"; the Product Owner and Tech lead ask for both "at once" and report which checks ran and what they found (also the quality-gate skill in BuiltInSkills.ts); TeamworkService.ts refuses "new" when automatic hiring is off; OfficeSettings.ts has autoHire on by default. The tokens-and-time trade-off is inferred from F1's session per sub-task. Left out because it is not true as stated: "every change" gets a review (only large or risky ones, by the built-in instructions), and that it is enforced (it is the agent following its instructions). Poster for the video: series-06-reviewer-and-tester-poster.png. Link and music credit in the first comment.
---
An agent saying "done" is not the same as the change being right.

In Cubo, the lead on a task asks two colleagues before it reports to you: a code reviewer, who reads the change and does not edit code, and an automation QA, who writes and runs the tests. Both work at once. If nobody of that type works on the floor, the office hires one on the spot. Their reports go to the lead, and you get one summary with what each of them found.

The trade-off: every extra agent is another session, so it costs tokens and time. The built-in instructions keep it for large or risky changes; a small fix is checked by the engineer alone. They are instructions, not a lock, and you can edit them.

Who would you want looking at every change before you do?

Link in the first comment.

<!-- next -->

Cubo on GitHub (free, Apache-2.0): https://github.com/joaosousafranco/cubo

Music in the video: Beauty Flow by Kevin MacLeod (incompetech.com)
Licensed under Creative Commons: By Attribution 4.0
https://creativecommons.org/licenses/by/4.0/
