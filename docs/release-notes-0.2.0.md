# Hiltwright 0.2.0

## Early access

0.2.0 is Hiltwright's first release out of beta, and Hiltwright is now in early access. It's ready for early adopters, and we'd encourage you to use it on your own sabers, with the firmware backup before every install as your safety net. It may still have bugs, and some corners still need polish, so if something breaks or feels off, please tell us (see the end of these notes), since that's how it gets fixed.

## New since 0.2.0-beta.17

### Colours on the blade

- **Every colour in the Simple style editor has an On the blade chip** beside the swatch, showing how the colour looks lit. A lit LED is brighter and paler than the same colour on a screen (`#ff7800` is orange in the picker and close to yellow on a blade), so the chip is what you'll actually see.
- **On an effect, the chip shows the effect at its strongest spot with the blade under it**, and how much of the effect colour that spot gets: **full**, or a percentage. A stab at the ProffieOS standard size only gets about 57% of its colour even at the tip, so an orange stab over a blue blade comes out a pale pink rather than orange. The chip now says so before you build.
- **Stab and Drag have a Reach slider**, as a share of the blade from the tip. The lowest setting, 2%, is the ProffieOS standard, and turning it up lets the glow reach further down the blade so the tip fills with the full colour (from about 15% for a stab on a level blade, and about 4% for a drag with the hilt flat).
- **Two-colour patterns get a line under the Blade card** saying how much of the blade each colour makes up, and what the whole blade averages out to. Unstable lays its hot colour over about half the blade, which is why a red blade with an orange hot colour looks orange overall.
- **Why the blade looks different from the colour swatches**, under the preview, explains all of this in the app, and the [Style editor](https://www.hiltwright.com/docs/style-editor.html) page has the longer version.
- **The preview's drag and stab now move like the saber's**: the drag glow follows the hilt's twist and the stab glow follows the blade angle, as ProffieOS does.

### Crash recovery

- **Unsaved work in the Style editor is kept on disk** a moment after each change. If Hiltwright closes unexpectedly, the next start offers it back: **Restore the style** or **Discard the changes**. Saving, or choosing to leave without saving, clears it.
- **If the app's page crashes, Hiltwright reloads it** instead of leaving a blank window, and offers the unsaved style back the same way. A page that keeps crashing is left alone after three reloads in a minute, so it doesn't loop.
- **Crash reports stay on your PC.** When Hiltwright crashes it now writes a crash report into its own folder and sends nothing. **Save diagnostics** lists them, so an issue you file can say what went wrong.
- We've heard of one crash while changing a stab colour and haven't been able to reproduce it yet. If Hiltwright closes on you, open it again, then **Save diagnostics** and attach the file to an issue: the file includes the previous run's log.

### Updates

- **From 0.2.0 on, Hiltwright is offered only full releases**, never a beta. A copy still on a beta is offered the newest release, beta or full, so every beta from 0.2.0-beta.3 on updates to 0.2.0 by itself.

### The workshop on the website

- **Full screen** is in the workshop's sidebar and in the website's top bar, where a tablet can reach it.

### macOS

- **The Mac build is no longer a test build.** A couple of early adopters have tested it on their sabers, and it's listed beside Windows on the download page: `Hiltwright-0.2.0-mac-arm64.dmg` for Macs with Apple silicon, and `Hiltwright-0.2.0-mac-x64.dmg` for Intel Macs.
- **The Mac build now includes the six free sound fonts and the bundled voice pack**, as the Windows installer does. (The Mac disk images first attached to this release were missing them, and were replaced the same day.)

## What Hiltwright is

Hiltwright is a desktop app that gives lightsaber owners coming from Crystal Focus X, Xenopixel and LGT boards everything ProffieOS can do. You don't need Arduino, C++, drivers or the style language.

## Who Hiltwright is for

Early adopters with a Proffieboard V2.2 or V3 saber, on Windows 10 or 11, or macOS 13 or later. It helps to know how your saber is wired.

## What Hiltwright promises

> "Plan your saber, choose styles and fonts, build custom styles, demo any premade or created style and font in the demo room, then build and install it, with live preset editing, all without touching Arduino or any code."

## What is hidden

Blade ID and the Xenopixel import are hidden behind one switch. The code stays in the app.

## What is not in Hiltwright yet

- Card formatting.
- Code signing.
- Updates on a Mac: the Mac app doesn't update itself yet.
- Linux.

## The macOS build

The macOS build isn't signed with an Apple certificate, so macOS asks before it opens the app:

1. Open the disk image and drag Hiltwright to Applications.
2. Open Hiltwright once. macOS refuses, because the app isn't from an identified developer.
3. Open System Settings, Privacy & Security, scroll down, and press **Open Anyway**.

If macOS says the app is damaged, the app is intact. macOS shows that message for the mark it puts on downloads. In Terminal, `xattr -dr com.apple.quarantine /Applications/Hiltwright.app` removes it.

The macOS build doesn't update itself yet: download a newer disk image by hand. Hiltwright backs up the saber's firmware before every install, on a Mac as on Windows.

## Free sound fonts

The six free ProffieOS fonts are included and can be copied to a card from Install › Card or Live › Card.

## Install

If you're on 0.2.0-beta.3 or later, open About, press Check now, then Download, then Restart to update.

If you're coming from 0.2.0-beta.1 or 0.2.0-beta.2, or installing for the first time, download the installer and run it. The installer goes over an old version and keeps your sabers, styles, fonts and backups.

The installer is unsigned, so Windows will warn you before it runs. If Smart App Control is on, Windows blocks both the installer and the app, and Smart App Control has to stay off while you use Hiltwright: check that first (install guide, section 3). The install guide covers each Windows barrier to unsigned software.

Install guide: https://github.com/safwyls/hiltwright/blob/v0.2.0/docs/install-guide.md

## License and source

Hiltwright is licensed under GPL-3.0-or-later. The source for this build is at https://github.com/safwyls/hiltwright/tree/v0.2.0

## Report a problem

Open an issue at https://github.com/safwyls/hiltwright/issues. Each report is answered: it's fixed, planned for a later release, or closed with a reason.

When you report a problem, press "Save diagnostics" in the app and attach the file it saves.
