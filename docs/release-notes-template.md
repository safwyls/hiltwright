# Hiltwright {{version}}

<!-- beta -->
A beta: an early look at what's coming in the next full release. Each change merged into Hiltwright becomes a beta on its own, so betas come often and can have rough edges. Keep the firmware backup before every install as your safety net, and if something breaks or feels off, please tell us (see the end of these notes).
<!-- /beta -->
<!-- full -->
A full release: what the betas since the last full release brought, checked and ready for everyone.
<!-- /full -->

{{changes}}

<!-- beta -->
## Who gets this beta

- **On a beta**, Hiltwright offers this one by itself.
- **On a full release**, turn on **Get beta updates** on the Settings page, then open About and press **Check now**. With the switch off, you stay on full releases.
- **On 0.2.0**, update to the newest full release first (About, **Check now**), then turn on **Get beta updates**. Or install this beta by hand.
<!-- /beta -->
<!-- full -->
## Who gets this release

Hiltwright 0.2.0 and later offers it by itself: open About and press **Check now**, or wait for the chip under the version in the sidebar.
<!-- /full -->

## What Hiltwright is

Hiltwright is a desktop app that gives lightsaber owners coming from Crystal Focus X, Xenopixel and LGT boards everything ProffieOS can do. You don't need Arduino, C++, drivers or the style language.

## Who Hiltwright is for

Early adopters with a Proffieboard V2.2 or V3 saber, on Windows 10 or 11, or macOS 13 or later. It helps to know how your saber is wired.

## What is not in Hiltwright yet

- Card formatting.
- Code signing.
- Automatic updates on a Mac: from 0.4.1, the Mac app tells you when a newer version is out, and you put the new one in place yourself.
- Linux.

## The macOS build

The disk images are attached: `Hiltwright-{{version}}-mac-arm64.dmg` for Macs with Apple silicon, and `Hiltwright-{{version}}-mac-x64.dmg` for Intel Macs. To update, drag the new one to Applications over the old one: your sabers, styles and fonts are kept. The Mac app isn't signed with an Apple certificate, so macOS refuses to open the app the first time, and may say the app is damaged. The app is fine: the install guide says how to allow it, in section 9: https://github.com/safwyls/hiltwright/blob/v{{version}}/docs/install-guide.md#9-on-a-mac

## Install

The installer goes over an old version and keeps your sabers, styles, fonts and backups. It's unsigned, so Windows will warn you before it runs, and Smart App Control has to stay off while you use Hiltwright. The install guide covers each Windows barrier to unsigned software: https://github.com/safwyls/hiltwright/blob/v{{version}}/docs/install-guide.md

## License and source

Hiltwright is licensed under GPL-3.0-or-later. The source for this build is at https://github.com/safwyls/hiltwright/tree/v{{version}}

## Report a problem

Open an issue at https://github.com/safwyls/hiltwright/issues. Each report is answered: it's fixed, planned for a later release, or closed with a reason.

When you report a problem, press "Save diagnostics" in the app and attach the file it saves.
