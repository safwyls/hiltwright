---
title: FAQ
summary: Short answers to the questions people ask most, from what early access means to what Hiltwright sends over the internet.
section: Help
order: 3
---
## What does early access mean?

Hiltwright is out of beta and in early access. It's ready for early adopters, and we'd encourage you to use it on your own sabers, with the firmware backup before every install as your safety net. It may still have bugs, and some corners still need polish, so if something breaks or feels off, please tell us (see the last question), since that's how it gets fixed.

## Which boards and systems does it support?

The Proffieboard V2.2 and V3, running ProffieOS 8.x. Hiltwright runs on Windows 10 or 11, 64-bit (Windows in S mode isn't supported), and on macOS 13 or later, on both Apple silicon and Intel Macs.

## Is it free? Is it open source?

Yes to both. Hiltwright is licensed under GPL-3.0-or-later, so you can use, change and share it under those terms. The source of each build is on GitHub, and the [About page](settings.html#about) links to the source of the exact build you're running.

## Do I need Arduino or to write code?

No. Hiltwright writes the settings file for you, builds the firmware and installs it over USB, so you never need to read C++. If you're curious, the Config tab on Build & Flash shows what Hiltwright wrote.

The first build needs a one-time download of about 360 MB of compiler tools, and after that a build takes about a minute.

## Will it overwrite my saber? Can I undo it?

An install replaces the firmware on the board, so before installing, Hiltwright reads the saber's whole firmware into a backup file. To undo an install, use **Put back** on the Backups tab, which writes the old firmware back exactly as it was.

An install or a put back doesn't touch the presets and fonts on the SD card. When a new list of presets replaces the saber's, Hiltwright keeps a copy of the saber's own presets first, so you can put them back. See [Build & Flash](build-and-install.html).

## Does it send my data anywhere?

Hiltwright reaches the internet for three things. The first-run setup downloads the compiler tools and the ProffieOS source from GitHub and from the ProffieOS author's package index. The first install downloads a small bootloader driver from the ProffieOS author, and Windows asks you once to approve it.

Versions from 0.2.0-beta.3 on also look for a newer Hiltwright: a little after they start, and every few hours, they ask GitHub for Hiltwright's list of releases. The check sends nothing about you or your sabers (GitHub sees your internet address, as with any web page). From 0.2.0, a copy is offered only the next full release, never a beta, unless you turn on **Get beta updates** on the [Settings page](settings.html#settings) (from 0.3.0). A new version is only downloaded when you press **Download**, and only installed when you press **Restart to update**. The Mac app looks from 0.4.1 on, and never downloads a new version itself: it opens the download page for you. To stop the checks, turn **Check for updates when Hiltwright starts** off on the [About page](settings.html#about); **Check now** still works.

Versions from 0.4.0 on also have an [assistant](assistant.html), which uses ChatGPT and is off until you sign in with your own account. From then on, each message you send gives OpenAI what you typed, the page you're on, how your saber's setup stands, and the style in the style editor if one is open. If an answer needs more, the assistant looks it up and sends that too, such as the words on the page, or your sabers, presets, fonts and styles by name. The assistant's page has the [whole list](assistant.html#what-is-sent-to-openai). Serial numbers, folder names, your email address and sound files are never sent by Hiltwright, and we never see any of it, since the messages go straight from your computer to OpenAI. OpenAI's own terms and your ChatGPT settings decide what happens to the messages there. The sign-in is stored encrypted on your computer, and **Sign out** on the Settings page removes it (Hiltwright keeps the account's name and email address, also encrypted, so signing in to the same account again is quicker).

**Save diagnostics** writes a file on your computer and sends nothing, and you attach the file to a report yourself. Style code, fonts, hilt models and backups are never put in the file, your user name and computer name are replaced, and serial numbers show only their last four characters.

## Does it work on Mac or Linux?

Yes to Mac, no to Linux. Each release carries a disk image for Apple silicon and one for Intel, on macOS 13 or later, and the Mac app does everything the Windows one does, from the toolchain setup to installing firmware to a saber, with the six free sound fonts included. The one difference is updates: from 0.4.1 on, the Mac app tells you when a newer version is out and opens the download page, but you [put the new version in place yourself](settings.html#updates). The Mac app isn't signed either, so macOS refuses to open the app the first time (the [install guide](install.html#9-on-a-mac) says how to allow it).

## Windows warns me about the installer. Is that normal?

Yes. Hiltwright isn't signed yet, so Windows shows warnings such as "Windows protected your PC". Choose **More info**, then **Run anyway**. If Smart App Control is **On**, Windows blocks both the installer and the app, with no way to allow just one app, so Smart App Control has to stay off for as long as you use Hiltwright. See [Install](install.html) and [Troubleshooting](troubleshooting.html).

## Can I redo a saber completely, fonts and all?

Yes. The six Install steps cover the whole saber: the wiring, buttons and [gestures](wiring.html#gestures), the fonts, the presets with their styles, the [display](display.html) if the saber has one, the card and the firmware. Fonts that are already on the card stay there unless you say otherwise. To clear them out, use **Back up and remove…** on [Install › Fonts](fonts.html#fonts-already-on-the-card) or on either Card page, which keeps a copy of each font on your computer first.

## Where do sound fonts come from?

You bring them. Fonts you buy or download go into the [Font library](font-library.html) as a `.zip` package or a folder, and six free ProffieOS fonts come with Hiltwright: TeensySF, SmthJedi, SmthGrey, SmthFuzz, RgueCmdr and TthCrstl. You choose the fonts a saber carries on [Install › Fonts](fonts.html), and they're copied to the card on Build & Flash, or one at a time on [Live › Card](fonts-and-sd.html).

Hiltwright doesn't build fonts from raw sounds.

## Can I use Fett263 styles?

Yes. On the [Styles](styles.html) page, press **Paste style code** and paste the whole block from the Fett263 style library, comments included. Say who made the style, and the credit stays with it (Hiltwright never redistributes the library itself). You can also paste a style into the Full style editor to edit it.

For some parts of a pasted style the preview may only be approximate, and a note tells you which parts.

## Can I build my own styles?

Yes. The [Style editor](style-editor.html) has a Simple mode with plain blocks and a Full mode that shows every ProffieOS layer, and a live blade shows each change. The [Demo room](demo-room.html) lets you swing the style with a sound font before you install anything.

## Do I need a saber to start?

No. **New saber** in the Armory sets one up ahead of time: wiring, presets and styles, ready to install. When you plug the real saber in, Hiltwright asks whether it's the one you planned. The tour in the app uses an example saber, so you can see every page.

## What is the difference between Install and Live?

**Install** sets a saber up: you choose its wiring, fonts and presets, build firmware, get the card ready and install, and nothing reaches the saber until the install. **Live** adjusts a saber that's plugged in and already installed, and a change on Live › Presets is written to the saber right away, with no build. See [Live › Presets](live-presets.html).

## Why use a card reader?

The saber's own USB is slow, since it runs at USB 1.1 speed. When we tested it, one font took about 4 seconds in a card reader and about 120 seconds over the saber's USB, about 30 times slower. That's why Install › [Card](card.html) asks you to take the card out and put it in a reader for the copy. Borrowing the card over the saber's USB still works on [Live › Card](fonts-and-sd.html), and is handy for a small fix.

## What is not in Hiltwright yet?

Card formatting, code signing and Linux aren't in Hiltwright yet. A couple of features are switched off for now and aren't covered in these pages. We track known gaps in the project's later list on GitHub.

## How do I report a problem or give feedback?

Press **Save diagnostics** on the [Controls](diagnostics.html) page, then open an issue at [github.com/safwyls/hiltwright/issues](https://github.com/safwyls/hiltwright/issues). Say what happened and which step you were on, and attach the file. We answer every report: it's fixed, planned for a later release, or closed with a reason.
