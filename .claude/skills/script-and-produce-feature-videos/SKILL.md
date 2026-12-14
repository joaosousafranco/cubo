---
name: script-and-produce-feature-videos
description: "Plan and produce short feature videos: group features, write a tight script and storyboard for each, then render them with the tools at hand or hand over a ready-to-record script when they cannot."
---

# Script and produce feature videos

A good feature video is short (under two minutes), about one group of features, and shows a real task from start to
finish.

## 1. Group and plan

- List the features and group them so each video answers one "how do I ...". One video per group.
- For each video write the goal in one line: who it is for and what they will be able to do after watching.

## 2. Write the script and storyboard

- **Script** -- what is said, in short spoken sentences, timed roughly to the actions. Lead with the task, not the
  interface.
- **Storyboard** -- a numbered list of shots: what is on screen, the action, and the words that go with it. Use the
  app's real screens, names and data, never placeholders.
- Keep both in the repository (for example `docs/videos/<name>.md`) so they can be reviewed and re-recorded.

## 3. Produce with the tools you have

Use what your tools can actually do; never claim a capability you do not have.

- **A browser you can drive** (an office browser or a test browser) -> walk the storyboard in the running app step by
  step, so the user watches it live, and capture it if your tools can record the screen or save the frames.
- **Slides to video** -> build the storyboard as slides (`draw-mockups-and-decks`) and render them to a video with a
  command-line tool the project has or that you add (for example joining frames or slides, with a narration track from
  a text-to-speech command). Run the command and check the output file plays.
- **No way to capture or render here** -> deliver the finished script and storyboard with the exact commands to record
  them, and ask the user to record, or to approve adding a render tool. Say plainly what is missing.

## Report

List each video: its goal, the path to its script and storyboard, and the rendered file or the reason there is none.
Then whether the videos are to be embedded in the shipped docs (`write-and-structure-shipped-docs`).
