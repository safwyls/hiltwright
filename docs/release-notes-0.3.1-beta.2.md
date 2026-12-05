# Hiltwright 0.3.1-beta.2

A beta: an early look at what's coming in the next full release. Betas can have rough edges, so keep the firmware backup before every install as your safety net, and if something breaks or feels off, please tell us (see the end of these notes).

## New in this beta

### A preset for each new font

- **Install › Presets has "Add a preset for each new font"**, under **Add** and **Duplicate**. Choose a batch of fonts on Install › Fonts, then one press makes a preset at the end of the list for every chosen font that no preset is on yet, in the order you chose them. Each new preset is named after its font, with the `common` folder and the default style, ready for you to give it a style and a track. The count on the button says how many it will add, its tooltip lists the fonts, and the button goes away once every chosen font has a preset.

## Also new since 0.3.0 (from 0.3.1-beta.1)

### Borrowing the saber's card

- **"Share the saber's card" is now "Borrow the saber's card"**, on Live › Card and Install › Card. "Share" also names the Armory's **Share**, which sends a saber's setup to someone else, so handing the card to your computer over USB read as if something was leaving it. Borrowing pairs with **Give the card back**, and says the saber is without its card meanwhile.
- **The rest follows**: the chip on Live › Presets says **Card borrowed**, the notes say the card is borrowed by this computer, and the guided tour and the help pages say the same.

### Wiring

- **Built from says which choice is addressable.** **Pixel strip** is for addressable LEDs, such as a NeoPixel strip (WS2812B or SK6812), set one by one from a data pin. **Single LED** is for one single-colour LED that isn't addressable, on one power pin, and a lone NeoPixel is still a Pixel strip. **Star LED** isn't addressable either. Each button has the same as a tooltip.

## Who gets this beta

- **On 0.3.1-beta.1**, Hiltwright offers this beta by itself.
- **On 0.3.0**, turn on **Get beta updates** on the Settings page, then open About and press **Check now**. With the switch off, you stay on full releases.
- **On a 0.2.0 beta** (0.2.0-beta.3 or later), Hiltwright offers this beta by itself.
- **On 0.2.0**, update to 0.3.0 first (About, **Check now**), then turn on **Get beta updates**. Or install this beta by hand.

## What Hiltwright is

Hiltwright is a desktop app that gives lightsaber owners coming from Crystal Focus X, Xenopixel and LGT boards everything ProffieOS can do. You don't need Arduino, C++, drivers or the style language.

## Who Hiltwright is for

Early adopters with a Proffieboard V2.2 or V3 saber, on Windows 10 or 11, or macOS 13 or later. It helps to know how your saber is wired.

## What is not in Hiltwright yet

- Card formatting.
- Code signing.
- Updates on a Mac: the Mac app doesn't update itself yet.
- Linux.

## The macOS build

The disk images are attached: `Hiltwright-0.3.1-beta.2-mac-arm64.dmg` for Macs with Apple silicon, and `Hiltwright-0.3.1-beta.2-mac-x64.dmg` for Intel Macs. The Mac app doesn't update itself yet, so drag the new one to Applications over the old one. It isn't signed with an Apple certificate, so the first time macOS asks before it opens the app: open System Settings, Privacy & Security, and press **Open Anyway**. If macOS says the app is damaged, `xattr -dr com.apple.quarantine /Applications/Hiltwright.app` in Terminal removes the mark macOS puts on downloads.

## Install

The installer goes over an old version and keeps your sabers, styles, fonts and backups. It's unsigned, so Windows will warn you before it runs, and Smart App Control has to stay off while you use Hiltwright. The install guide covers each Windows barrier to unsigned software: https://github.com/safwyls/hiltwright/blob/v0.3.1-beta.2/docs/install-guide.md

## License and source

Hiltwright is licensed under GPL-3.0-or-later. The source for this build is at https://github.com/safwyls/hiltwright/tree/v0.3.1-beta.2

## Report a problem

Open an issue at https://github.com/safwyls/hiltwright/issues. Each report is answered: it's fixed, planned for a later release, or closed with a reason.

When you report a problem, press "Save diagnostics" in the app and attach the file it saves.
