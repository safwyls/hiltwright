# Hiltwright 0.3.0

Hiltwright is in early access. It's ready for early adopters, and we'd encourage you to use it on your own sabers, with the firmware backup before every install as your safety net. It may still have bugs, and some corners still need polish, so if something breaks or feels off, please tell us (see the end of these notes), since that's how it gets fixed.

## New since 0.2.0

### Favourite fonts

- **Heart a font in the Font library** to make it a favourite. The heart sits on each row and beside the font's name in the panel on the right, and a red, filled heart means the font is a favourite. Favourites are kept with the library's own details, so they're still there after a restart, and they travel with a library you export.
- **The Favourites filter**, first in the row with Polyphonic, SmoothSwing and Has tracks, narrows the list to the fonts you've hearted.
- **Favourite all** hearts several fonts at once. Select them with Ctrl+click, Shift+click or Ctrl+A, and the panel on the right has **Favourite all** (or **Unfavourite**, once they all are) and says how many of the selected fonts are favourites.
- **Show favourite fonts first**, a new switch on the Settings page, puts your hearted fonts at the top wherever you choose a font: a preset's font picker, the library list on Install › Fonts, and the demo room. It's off unless you turn it on.

### The demo room

- **Previous font and Next font buttons** sit either side of the font list on the Sound tab, so you can step through your fonts with one click each. They wrap round at the ends of the list.
- **Switching fonts quickly could leave the room saying "Decoding…"** over a font that had already finished loading. Only the font you picked last now updates the progress.
- **Without WebGL, the room shows one clear message** instead of a room full of controls that do nothing. It says what the room needs, the usual reasons WebGL is missing, and that the Styles page still shows each main colour.

### Blade previews

- **The blade previews now ask for WebGL only.** On a machine without WebGL they used to fall back to a renderer that can't draw the blade, and threw on every frame. Now they say the live preview needs WebGL, and the rest of the page works as normal.

### Updates

- **Get beta updates**, a new switch on the Settings page, chooses which updates you're offered. With the switch on, Hiltwright offers the newest version, beta or full release; with it off, full releases only. Turning betas off never takes you back to an older version: you get the next full release newer than the one you have. Until you choose, a beta copy gets betas and a full-release copy doesn't, as before.

### macOS

- **The Mac build is made from the same locked package versions as Windows**, and its job checks the third-party notices the same way.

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

The macOS build doesn't update itself yet: download a newer disk image by hand (`Hiltwright-0.3.0-mac-arm64.dmg` for Macs with Apple silicon, `Hiltwright-0.3.0-mac-x64.dmg` for Intel Macs) and drag it to Applications over the old one. Hiltwright backs up the saber's firmware before every install, on a Mac as on Windows.

## Free sound fonts

The six free ProffieOS fonts are included and can be copied to a card from Install › Card or Live › Card.

## Install

If you're on 0.2.0, or on 0.2.0-beta.3 or later, open About, press Check now, then Download, then Restart to update.

If you're coming from 0.2.0-beta.1 or 0.2.0-beta.2, or installing for the first time, download the installer and run it. The installer goes over an old version and keeps your sabers, styles, fonts and backups.

The installer is unsigned, so Windows will warn you before it runs. If Smart App Control is on, Windows blocks both the installer and the app, and Smart App Control has to stay off while you use Hiltwright: check that first (install guide, section 3). The install guide covers each Windows barrier to unsigned software.

Install guide: https://github.com/safwyls/hiltwright/blob/v0.3.0/docs/install-guide.md

## License and source

Hiltwright is licensed under GPL-3.0-or-later. The source for this build is at https://github.com/safwyls/hiltwright/tree/v0.3.0

## Report a problem

Open an issue at https://github.com/safwyls/hiltwright/issues. Each report is answered: it's fixed, planned for a later release, or closed with a reason.

When you report a problem, press "Save diagnostics" in the app and attach the file it saves.
