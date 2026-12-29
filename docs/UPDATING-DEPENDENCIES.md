# Updating dependencies

How to move Cubo to the latest Node, npm and dependencies, and prove nothing broke. Run every step from the repository
root. Each step names what to do when it fails; fix the cause, then run that step again before moving on.

## 1. Start from the latest main

```bash
git checkout main
git pull --ff-only origin main
git checkout -b chore/update-deps-<yyyy-mm>
```

## 2. Update the dependencies and reinstall

```bash
nvm use
npm run update:deps
npm run setup:clean
```

- `update:deps` runs npm-check-updates (`ncu -u --workspaces`) on the root and every workspace. It keeps versions pinned
  exactly.
- `setup:clean` deletes `node_modules` and `package-lock.json` and installs again, so the lockfile is regenerated.

**Overrides.** The root `package.json` lists `overrides` for packages whose parent has not released a version with the
fixed one. `update:deps` does not touch them. For each entry, look at what the parent now asks for
(`npm view <parent> dependencies`), and remove the entry once that is the fixed version or newer. Each key names the
range it replaces, so other versions of the same package in the tree stay as they are. After a change, `npm ls <pkg> --all`
must show no `invalid` or missing entry: an audit that finds nothing does not prove that the package is installed.

## 3. Move to the latest Node and npm

Find the newest stable Node (ignore alpha, beta, rc and nightly releases):

```bash
nvm ls-remote | grep -vE 'alpha|beta|rc|nightly' | tail -3
nvm install <version>
nvm alias default <version>
nvm use <version>
node -v && npm -v
```

**The npm version is not ours to choose.** `@jsfsi-core/ts-nestjs` publishes exact `engines` (`node` and `npm`), and
the repo is `engine-strict` (`.npmrc`), so the install fails with `EBADENGINE` on any other npm. Read what it requires
and use that, usually the npm bundled with the Node version:

```bash
node -p "require('./node_modules/@jsfsi-core/ts-nestjs/package.json').engines"
npm install -g npm@<version it names>
```

Then pin the same versions everywhere, the way nexusvet and jsfsi-core-typescript do:

| Where | What |
| --- | --- |
| `.nvmrc` | the exact Node version, e.g. `26.15.1` (the release workflow reads it with `node-version-file`) |
| root `package.json` `engines` | exact `node` and `npm` |
| `README.md` ("Running it from source"), `docs/ONBOARDING.md` (prerequisites), `CLAUDE.md` | the two versions |

## 4. Reinstall on the new Node, and update again

```bash
npm run setup:clean
npm run update:deps
```

If `update:deps` changed anything, run `npm run setup:clean` again.

Things that have failed here before:

- **Install scripts blocked.** npm blocks dependency install scripts that `allowScripts` in the root `package.json`
  does not list, and ends the install with a list of the ones it skipped. Review each new one with
  `npm install-scripts ls`. Approve it (`npm install-scripts approve <pkg> --no-allow-scripts-pin`) only when Cubo needs
  it at run time on some OS, for example `node-pty`, which has no Linux prebuild and builds from source. Otherwise deny
  it (`npm install-scripts deny <pkg>`). The command should end with "No packages with unreviewed install scripts".
- **`EBADENGINE`.** A dependency's `engines` doesn't match the Node or npm you're on: see step 3.
- **Biome schema warning.** After a Biome update, run `npx biome migrate --write` so `biome.json` names the new schema.

## 5. Run the gates

```bash
npm run lint
npm run typecheck
npm run build
npm run test:coverage
```

All four must pass, coverage at 100% on every metric in every package. `build` runs `biome check --write`, so a new
Biome release can reformat source files: check that the diff is formatting only and commit it on its own.

## 6. Smoke test the office in a browser

Start the built office against a throwaway home, so your real office in `~/.cubo` is not touched, and never with your
own agent credentials:

```bash
CUBO_HOME=/tmp/cubo-smoke-home node packages/core-api/dist/src/main.js --port 4620 --no-open
```

Open the link it prints (it holds a one-time code; press Enter in that terminal for a new one). Check that:

- the office loads, with no console errors and no failed requests;
- the search palette opens and runs a command (e.g. open the library);
- the light theme and Portuguese both work.

## 7. Package the desktop app and launch it

CI's packaging can pass while the app it builds cannot start, so package the app for this machine and start its server
the way the tray app does:

```bash
cd packages/desktop
rm -rf release
CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --publish never --dir   # add --mac --arm64 etc. if needed
APP=release/mac-arm64/Cubo.app   # the folder electron-builder printed
CUBO_HOME=/tmp/cubo-pkg-home CUBO_PORT=4630 ELECTRON_RUN_AS_NODE=1 \
  "$APP/Contents/MacOS/Cubo" "$APP/Contents/Resources/app/node_modules/@cubo/core-api/dist/src/main.js" --no-open
```

It must print "Cubo is running at …", and that page must load. A `MODULE_NOT_FOUND` means a module needed at run time
is only a devDependency somewhere, so electron-builder left it out. If it is core-api's own import, move it to
`dependencies` in `packages/core-api/package.json`. If a library imports it, fix that library. For example,
`@jsfsi-core/ts-nestjs` up to 2.0.11 loaded `@nestjs/testing` without declaring it, and 2.0.12 fixed that. In
jsfsi-core-typescript, a push to `main` publishes every package whose files changed; then run `npm run update:deps`
here again.

## 8. Commit, open the pull request and merge

Commit the version bumps (with the lockfile), any reformatting, and any fixes as separate commits. Open a pull request
against `main` with the gates' and smoke tests' results. `main` requires an approving review; merging without one
needs `gh pr merge --admin`, and only the repository owner decides that.

## 9. Watch the Release workflow

Every push to `main` runs `.github/workflows/release.yml`. It packages the desktop app on macOS (arm64 and x64),
Windows and Linux, then publishes the GitHub release and updates the Homebrew tap. Watch it to the end:

```bash
gh run list --branch main --limit 3
gh run watch <run id>
gh api repos/joaosousafranco/cubo/actions/jobs/<job id>/logs | grep -E '##\[error\]|⨯'
```

A failure in one Package job stops the release for every OS: fix it, push, and watch the next run.

Each Package job then checks its packages' sizes against `scripts/perf/budgets.json` (`desktop.*`). That step never
blocks the release: a package over its budget shows as a warning on the run's summary, naming the package, its size and
its budget. A dependency update often grows the packages; when one does, say so in the pull request, and record the
budgets again from that run's packages: `gh run download <run id> --dir <folder>`, then `node
scripts/perf/check-budgets.mjs --only desktop --desktop <folder>/packages-<name> --record` for each package job
(`macos-arm64`, `macos-x64`, `windows-x64`, `linux-x64`).

Both Mac jobs run on Intel machines (`macos-15-intel`), as GitHub's Apple-silicon pool is short of machines and a free
account gets no priority. The arm64 job installs arm64 dependencies before packaging, and its "Check the Mac app" step
fails when a native file is for another CPU or a part is missing: a dependency update that adds or moves native files
may need `scripts/lib/check-mac-app.mjs` changed. The x64 job's same step excuses only onnxruntime-node's missing Intel
files. If GitHub gives up ("The job was not acquired by Runner of type hosted even after multiple attempts"), the job
shows as cancelled, and the cause is not in the code. Run it again with `gh run rerun <run id> --failed`.

## The weekly check

`.github/workflows/dependency-audit.yml` runs every Monday morning, and by hand from the Actions tab ("Dependency
audit", then "Run workflow"). It runs `npm audit` on `package-lock.json` and fails when a locked version has a known
problem. It installs nothing, opens no issue and changes no file. It never runs on a pull request, so it cannot block a
merge.

GitHub notifies whoever last changed the schedule in that file, as their notification settings for Actions say. In a
public repository, GitHub turns a schedule off after 60 days without activity: turn it on again from the Actions tab.

The run's summary lists each package with its severity, its advisory, and where it is:

- **Ships with the app**: a runtime dependency, or Electron. Deal with these first.
- **Build tool only**: used to build, test or package Cubo.

See the same list here with `node scripts/lib/dependency-audit.mjs`.

**It found a problem.** Read the advisory, and check whether Cubo uses the part it describes.

1. See what brings the package in: `npm ls <pkg> --all`.
2. A fixed version of it, or of its parent, is out: update as above, from step 1.
3. The fix is out but the parent does not take it yet: add an entry to `overrides`, as in step 2.
4. No fix yet, and Cubo can live with it for a while: accept it until a date, in a pull request, with an entry in
   `scripts/lib/accepted-advisories.json`:

   ```json
   [{ "id": "GHSA-xxxx-xxxx-xxxx", "reason": "Only the tests load it.", "until": "2027-03-31" }]
   ```

   The check passes over that advisory up to and including that date (UTC), then fails again. The file and the run's
   summary are public: do not describe how Cubo could be attacked. Remove the entry when the summary says it is no
   longer found.

**"The audit could not run".** Nothing was checked, so this is not a clean result. The summary gives the reason. When
the registry did not answer, run the workflow again later. When it names `accepted-advisories.json`, fix that entry.
