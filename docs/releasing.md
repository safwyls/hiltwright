# Releasing

How Hiltwright releases are made, full or beta, and how an installed copy then finds them. Every release is a GitHub release on `safwyls/hiltwright`, tagged `v<version>` (`v0.3.0`, `v0.3.1-beta.3`), and GitHub Actions makes all of them: nobody builds or uploads anything by hand.

## Cutting a release

- **A beta: merge into `main`.** Every push to `main` (a merged pull request, or a commit pushed straight to it) makes the next beta and publishes it as a pre-release. The checks run on the pull request before the merge ([below](#checks-before-a-merge)), so after it the app is only packaged and published, in about 5 minutes. Betas number on from the newest full release: after `v0.3.0` they are `0.3.1-beta.1`, `0.3.1-beta.2` and so on, until `v0.3.1` is tagged, after which they are `0.3.2-beta.N`. A push that changes only the website, the docs or Markdown files (`site/`, `docs/`, `design/`, `*.md`) makes no beta.
- **A full release: push a `vX.Y.Z` tag** on a commit that is on `main`:

  ```
  git tag -a v0.3.1 -m "Presets for a whole batch of fonts at once."
  git push origin v0.3.1
  ```

  Tag the newest beta's commit when you can (wait for its run to finish): its checks have passed, so the release takes about 5 minutes. A commit nothing has checked is checked as part of its release, which then takes about 15 minutes. The tag's message (with `-a`) opens the release notes, above the list of changes; a plain `git tag v0.3.1` works too, without that opening. The release is published as **Latest**, and the website is rebuilt so its Download page offers it. A tag that isn't newer than the newest full release, or isn't on `main`, is refused, and nothing is published.
- **To aim the betas at a bigger version** (0.4.0 rather than 0.3.2), set the root `package.json`'s version to it in a commit on `main`. Betas are then `0.4.0-beta.N` until `v0.4.0` is tagged. Otherwise `package.json`'s version is left alone: no release changes it on `main`.

Then check from an installed copy: About, **Check now** (a beta copy, or a full one with **Get beta updates** on, for a beta). GitHub's release feed can lag a few minutes behind a new release.

**Full releases and betas.** A full release (no pre-release part in its version) is published as the repository's **Latest** release and is not a pre-release. A beta (`-beta.N`) is published as a pre-release and is never marked Latest. This matters to the updater: a copy on a full release asks GitHub for the Latest release and so is offered only full releases, unless **Get beta updates** is on, while a beta copy reads the release feed and is offered the newest of either (main/updates.ts). Marking a beta Latest would offer it to every full-release copy.

**0.2.0-beta.1 has no updater, and the one in 0.2.0-beta.2 cannot check** (it failed to load electron-updater; that release was withdrawn). Anyone on either must install a newer version by hand once: download the installer from the release page and run it (it installs over the old one and keeps their data). Every copy from 0.2.0-beta.3 on finds later releases itself.

## What the workflow does

`.github/workflows/release.yml` ("Release") runs on every push to `main` and every pushed `vX.Y.Z` tag, one run at a time in order (a newer push replaces a run still waiting, and its beta carries both changes):

1. **Plan** (`scripts/release/plan.mjs`): works out the version from the tags and writes the release notes from the commit messages. For a beta: the changes since the release before it, then what the earlier betas since the last full release brought. For a full release: the tag's message, then every change since the last full release. The wording around the lists is `docs/release-notes-template.md`. Commits whose subject starts with `CI:`, `Site:` or `Docs:` are left out of the lists, so a commit's subject is what users read: write it for them. A commit that is already a release (a run started again) makes nothing. The rules are tested in `scripts/release/lib.test.mjs` (`node --test "scripts/release/*.test.mjs"`), and the plan job runs those tests first.
2. **Check** (`.github/workflows/checks.yml`, below), only when nothing shows that exactly these files have passed already. The plan looks for the record a pull request's checks leave, and for a full release also for a beta tag on the same commit, since a beta is published only after its checks. So a merged pull request isn't checked twice, while these are checked here: a commit pushed straight to `main`, a merge after `main` had moved on (the two were never tested together), a merge made before the checks were done, and a pull request from a fork (which runs the fork's own copy of the workflow).
3. **Build** (`.github/workflows/builds.yml`, below), on Windows and on a Mac, with the version set in the three package files and the lockfile for the build only. Nothing is committed back. It runs beside the checks when there are any. A beta's own files can't be published as the full release: the version is inside the app, so the copy would still call itself a beta and be offered the full release over and over.
4. **Publish**, only when the checks passed, here or before the merge: makes sure all five files are there and that `latest.yml` names this version, creates the release as a **draft** with the files (a draft is invisible to installed copies), then publishes it: a beta as a pre-release, a full release as Latest. If the release already exists (made by hand on GitHub, or left by a run that stopped part way), its files are replaced and its notes kept.
5. **Website**, full releases only: starts `pages.yml` on `main`. The site reads the newest full release from the tags (`site/build.mjs`), so a beta never reaches its Download page.

The five files on every release, with the names electron-builder gives them:

| File | What it is for |
|---|---|
| `Hiltwright-<version>-setup.exe` | The Windows installer, for people who install by hand and for the updater, which downloads it. |
| `latest.yml` | What an installed copy reads: the version, the installer's file name, its size and SHA-512. Without it the release is not seen as an update. |
| `Hiltwright-<version>-setup.exe.blockmap` | Lets the copy after this one download only the parts of its installer that changed. |
| `Hiltwright-<version>-mac-arm64.dmg`, `Hiltwright-<version>-mac-x64.dmg` | The Mac disk images, Apple silicon and Intel. A Mac copy looks for these names on a release, and offers a version only if its own is there (main/macReleases.ts). |

There is no `beta.yml`: electron-builder writes only `latest.yml` for a GitHub build, whatever the version, and that is the file an installed beta falls back to.

**If a run fails**, nothing is published, and no version number is used up: fix the cause on `main` (the next push makes the beta), or for a full release, start the failed run again from the Actions tab. **To try a change to the release process** without publishing, run Release by hand from the Actions tab on a branch: it plans, checks if it has to, and builds, shows the notes in the run's summary, and attaches the builds and notes to the run.

**Font packs.** The six `.hwpack` files in `apps/desktop/resources/packs/` are in git, so every build has them. Only if a font changes, rebuild them (see [font-packs.md](font-packs.md)):

```
npm run fontpacks --workspace @hiltwright/desktop -- "<folder of the default SD card>"
```

**Before 0.3.1-beta.3**, releases were built on the owner's PC and uploaded by hand, with a release commit on a branch off `main`, and hand-written notes in `docs/release-notes-<version>.md`. The website still uses such a file for a version that has one (0.3.0).

## Checks before a merge

`.github/workflows/checks.yml` ("Checks") runs on every pull request to `main`, and again on each push to it, except when only the website, the docs or Markdown files change (those make no beta either). It has a Windows job and a macOS job. Each runs the type checks and the tests, builds the app without packaging it, does the real first-time toolchain setup, and compiles real firmware with it. GitHub runs it on the pull request merged with `main` as it was then.

When both jobs pass, a last one leaves an artifact named `checked-<git tree>`. A git tree stands for the exact files, whatever the commit, so the squashed commit on `main` has the same tree as the pull request that was tested, unless `main` moved on in between. That is what the Release workflow looks for. GitHub keeps it for 90 days.

Nothing stops a merge while the checks are running or after they failed. To have GitHub do that, add a ruleset for `main` in the repository's settings that requires the **Windows** and **macOS** checks. A pull request that changes only the website or the docs never starts them, though, so it would wait for them forever: a ruleset like that needs the `paths-ignore` list taken out of `checks.yml`. Either way nothing unchecked is published, because the release checks it.

The Windows job runs the tests with coverage (`npm run coverage`) and puts a table of it, by workspace and folder, on the run's summary page (`scripts/coverage-summary.mjs`). Locally, `npm run coverage` writes `coverage/index.html` in each workspace.

## Builds on GitHub

`.github/workflows/builds.yml` ("Builds") has a Windows job and a macOS job. Each packages the app with the six free font packs (from the repository) and the bundled voice pack (downloaded from its release), and runs no checks. The Release workflow calls it with the release's version. Run by hand from the Actions tab, it makes test builds and attaches them to the run (`hiltwright-windows`, `hiltwright-macos`); nothing is published.

Neither build is signed with a certificate. The macOS one is signed ad hoc, so macOS asks before it opens it. To build on a PC instead (`npm ci`, `npm test`, `npm run typecheck`, `npm run dist`, which writes into `apps/desktop/release/` and never publishes), see the checks below; it's for trying a build, not for releasing.

Node.js: the build tools, the tests, the site and every workflow use Node.js 24 (`.nvmrc`, and `engines` in the root and site `package.json`). The app itself runs on the Node.js that its Electron version carries (Electron 45 carries Node.js 24 and Chromium 156), which changes only with an Electron upgrade; `@types/node` and the build targets in `apps/desktop/electron.vite.config.ts` follow that one. An Electron upgrade can also raise the oldest system the app runs on (Electron 45 needs macOS 13; Windows 10 and 11, 64-bit): check the download page and the FAQ.

## How an installed copy finds it

The build writes the update source into the installed app (`resources/app-update.yml`: GitHub, owner `safwyls`, repo `hiltwright`), from the `publish` block in `apps/desktop/package.json`. In the app, electron-updater (main/updates.ts) then:

1. Reads `https://github.com/safwyls/hiltwright/releases.atom`, GitHub's public feed of releases, pre-releases included, drafts not. A beta copy takes the newest entry whose tag is a valid version on the beta line or a full release (an `alpha` tag is skipped). A full-release copy instead asks `https://github.com/safwyls/hiltwright/releases/latest` for the release marked Latest, and takes that one.
2. A beta copy asks for `beta.yml` in that release, gets nothing (electron-builder writes only `latest.yml` for a GitHub build), and falls back to `latest.yml`. A full-release copy reads `latest.yml` directly.
3. Offers the version in `latest.yml` if it is newer than its own by semver. Nothing is downloaded until the owner presses Download.
4. On Download, fetches the installer named in `latest.yml` from the same release and checks its SHA-512. On Restart to update, runs it (not silently: the installer shows its progress window and opens Hiltwright again).

So the repository must stay public, the tag must be `v<version>`, and the installer's name on the release must be exactly the one in `latest.yml`. GitHub's feed can lag a few minutes behind a new release.

**On a Mac**, electron-updater is not used: macOS lets only a signed app replace itself, and a release carries no `latest-mac.yml`. main/macReleases.ts asks GitHub's API instead, `releases/latest` with betas off and the list of releases with them on, and offers the newest version that is newer than its own and carries the disk image for that kind of Mac. The owner's button opens a page in the browser: the website's Download page for a full release, or the release's own page on GitHub for a beta, which the website never lists. The website is rebuilt after a full release is published, so for a few minutes a Mac copy can be sent to a Download page that still shows the version before.

Checks happen in an installed copy only, a little after it starts and every four hours, unless the owner turns **Check for updates when Hiltwright starts** off on the About page. A check sends no saber or owner data; electron-updater's own per-install ID header is replaced by one value that every copy sends.

## Signing

The app is unsigned and stays unsigned. `win.verifyUpdateCodeSignature` is `false`, so `app-update.yml` carries no `publisherName` and the updater does not ask the downloaded installer for a signature. Smart App Control must be off on a tester's PC for the app to run at all. The browser warning and the **Unblock** step apply only to an installer downloaded in a browser: the updater's download is written by the app without the "downloaded from the internet" mark and started directly, so SmartScreen's "Windows protected your PC" prompt is not expected. That last point is from reading electron-updater's code, not from a test on a PC; check it with the first real update.

## Electron fuses and the packaged page

Packaging sets Electron's fuses in `Hiltwright.exe` (issue #30): switches compiled into the binary that no launch environment can turn back on. `apps/desktop/build/afterPack.mjs` runs as electron-builder's `afterPack` hook, after the app is packed and before anything is signed, and sets:

| Fuse | Set to | So that |
|---|---|---|
| RunAsNode | off | `ELECTRON_RUN_AS_NODE` cannot turn the app into a plain Node.js. |
| EnableNodeOptionsEnvironmentVariable | off | `NODE_OPTIONS` cannot load code into it. |
| EnableNodeCliInspectArguments | off | `--inspect` and the other inspector switches are refused. |
| OnlyLoadAppFromAsar | on | The app's code loads only from `resources/app.asar`. |
| EnableEmbeddedAsarIntegrityValidation | on | `app.asar` must match the hash electron-builder embeds in the executable, or the app does not start. |

The hook reads the fuses back and fails the build if one did not take, and it refuses to package an app that is not in `app.asar`: never set `"asar": false` in the build config, or the last two fuses would stop the app starting. It uses `@electron/fuses`, pinned in `apps/desktop/package.json`; do not also set electron-builder's own `electronFuses`. The build log shows a line "Electron fuses set in ...". To check a build, run `npx electron-fuses read --app release\win-unpacked\Hiltwright.exe` in `apps/desktop` (or point `--app` at an installed copy's `Hiltwright.exe`).

After a change to the build config or an Electron upgrade, install the new build and start it once before publishing: a wrong asar hash shows as the app closing straight away. The unit tests run the hook against stand-ins only.

A packaged build also ignores `ELECTRON_RENDERER_URL` (it always loads its own page), and its page's Content-Security-Policy allows no WebSocket. The development page allows `ws://localhost:*` for live reload; the build removes it (`apps/desktop/build/csp.ts`) and stops if the policy no longer reads as expected.

## Testing an update locally

Dev runs never check. To look at each state on screen, a development run takes `HILTWRIGHT_UPDATE_STATE=available | available:mac | downloading:42 | ready | failed | latest | offline` (ignored by an installed copy). The shots script photographs them:

```
npm run shots --workspace @hiltwright/desktop -- <folder> update-available update-mac update-downloading update-ready update-refused update-failed update-latest
```
