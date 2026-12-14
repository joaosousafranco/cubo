---
name: write-release-notes
description: "Write release notes and changelog entries from the changes in a release: group them by what users notice, describe benefits in plain words, call out breaking changes and actions needed, and keep the changelog format."
---

# Write release notes

Users read release notes to learn what changed for them and what they must do. Write for them, not for the code.

## 1. Gather the changes

- The range: from the last release tag to now (`git tag`, `git log <last-tag>..HEAD --oneline`), or the merged pull requests and closed work items you were given.
- For each change, read its title, description and work item. Unclear what it does for users → read the diff, try it in the app, or ask its author.
- Leave out internal changes (refactors, tests, build tweaks) unless users feel them.

## 2. Group and order

1. **Breaking changes and actions needed** — always first.
2. **New** — what users can now do.
3. **Improved** — faster, easier, clearer.
4. **Fixed** — bugs users could see.
5. **Security** — fixes users must know about, without exploit details.
6. **Deprecated or removed** — with the date and the replacement.

Within each group, the most important first.

## 3. Write each entry

- Lead with what the user can now do, in their words: "Rename projects from the project list", not "Add PATCH endpoint for projects".
- One or two sentences. Say where to find it. Link to the guide when there is one.
- Breaking changes: what changed, who is affected, exactly what to do, and by when.
- No internal names, no blame, no hype. Work item numbers only as links.
- The product ships in several languages → write each version properly, not word for word.

## 4. The changelog

Keep the project's `CHANGELOG.md` format. None → newest release on top, a heading with the version and date, then the groups above. Choose the version number by the project's rules; with semantic versions: a breaking change → major, a new feature → minor, only fixes → patch.

## 5. Check

Every listed change is in the release, and every change users can see is listed. Try each new feature once, as a user would.

## Report

The notes and the changelog entry (paths or text), the version, the breaking changes, and the entries you were unsure about.
