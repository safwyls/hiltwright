---
title: Card
summary: Fix the saber's SD card without a new install. Borrow the card over the saber's USB, check the card's fonts, and add a font or the voice pack.
section: Live
order: 3
---
Live › Card works on the saber's SD card for a small fix, like one font or the voice pack, and needs no new build and no install. This page was called Fonts & SD before.

For a full set-up we recommend a card reader instead, since the trip on Install › [Card](card.html) copies every font your saber needs in one go and is much faster. Choosing which fonts a saber carries is done on [Install › Fonts](fonts.html).

## Two ways to reach the card

**Card reader.** Put the card in a card reader and Hiltwright finds the card. Copying through a reader is about 30 times faster than over the saber's USB link.

**Borrow the saber's card.** With the saber plugged in, press **Borrow the saber's card**. The saber lends its card to your computer, and Windows shows the card as a drive. The blade goes off and sound stops until you give the card back.

> **Note:** The saber's own USB is slow (USB 1.1 speed). In our test, one font took about 4 seconds through a card reader and about 120 seconds over the saber's USB, and listing the card can take 10 to 30 seconds. Before you start, the page shows how long a typical 40 MB font would take each way. Borrowing is fine for a small fix, but for anything more we recommend a card reader.

### What borrowing looks like

1. "Asking the saber…" The saber lets go of its card once any sound has stopped, which can take several seconds.
2. "Waiting for the drive…" Windows opens the card as a drive, and on a large card this can take a minute or two. Hiltwright keeps looking for up to 3 min and shows the time so far. When we tested on a V3, the drive appeared after 9 s.
3. The card appears with a heading such as "ProffieOS card at E: (label): (saber)'s own card".

**Cancel** stops waiting and gives the card back. If the 3 minutes pass, the card stays borrowed and nothing is given back for you. Press **Look again** if a drive window has opened since, otherwise press **Keep waiting** or **Give the card back**.

While the card is borrowed:

- The saber can't play.
- Preset changes and installs are blocked, and [Live › Presets](live-presets.html) and Build & Flash tell you to give the card back first.
- Copying is slow, so a big font can take minutes.

Press **Give the card back** here when you're done. Careful not to just unplug the saber, since that can leave something half written!

> **Warning:** If Windows won't let go of the drive, giving the card back can be refused. We've seen this happen when File Explorer had the card open, so close any File Explorer windows showing the card, then press **Give the card back** again.

If Hiltwright can't tell which drive is the saber's card, Hiltwright asks you to use Safely Remove in Windows for that drive, then press **Give the card back** again. If the connection drops while the card is borrowed, reconnect the saber to give the card back.

Borrowing is also the slow fallback for a full install if you don't have a card reader. Borrow the card on Install › [Card](card.html), which gets the card ready the same way as a card in a reader.

## The card status line

The line under the heading shows free and total space, the number of fonts and tracks, whether `presets.ini` is present, the card's format and the voice pack. If several cards are seen, a **Card** list lets you choose, and nothing is copied until you do. **Look again** reads the card once more.

Hiltwright writes only to the card it read. A card put in, taken out, or swapped for another in the same reader is noticed within a few seconds, and a drive that's slow to answer (such as a card the saber is still opening) is checked again about a minute later. If a copy or the voice pack is asked for just as a card is swapped, Hiltwright refuses with "The card in E: is not the one Hiltwright read. Look again." and nothing is written to the other card.

Below the status line, Hiltwright says whose card this is. A card the saber lends over USB is remembered as that saber's by the card's serial number, so the same card in a card reader is known too. A card that holds the presets a saber last reported is taken to be that saber's. The saber saves its presets to two files in turn, `presets.ini` and `presets.tmp`, and Hiltwright reads the list the saber would load (the newer good save). If Hiltwright can't tell which list that is, Hiltwright doesn't guess. To be sure, press **This is (saber)'s card**, and **Not (saber)'s card** undoes that. The saber's own card is chosen first when several are in, and Build & Flash checks it there.

Headings tell you what Hiltwright found:

| Heading | Meaning |
| --- | --- |
| ProffieOS card | Fonts or `presets.ini` found. |
| Empty card | Nothing on it. Copy the fonts your presets use to start a saber card. |
| Not a saber card | Other files, no fonts or `presets.ini`. Copying adds a folder and changes nothing else. |
| No ProffieOS card found | Put the card in a reader, or share the saber's. |

### The card format

A saber reads only FAT32 cards. If the card is formatted exFAT or NTFS, a red note says "A saber cannot read this card.", since the saber won't find any fonts or presets on it. Formatting erases everything on the card, so back up what you need first, then format the card as FAT32. Windows' own format only offers FAT32 for cards up to 32 GB, so a larger card needs a FAT32 formatting tool.

Copying to such a card asks first: "Copy (font) to (drive) anyway? The card is (format), so a saber will not see it until the card is formatted as FAT32." Hiltwright has no card formatter yet.

## Fonts on the card

The table lists every font folder on the card, with its type and file count, its size and a verdict.

- **Ready** means the saber should play the font.
- A chip such as "2 issues" means a check found a fault. The chip is red for the serious ones (a missing hum or mixed sound files) and amber for the rest, and the notes underneath name each fault and the font it's in.

Pick a font to see its sounds, grouped by effect, with how many are polyphonic or monophonic. With no font picked, the panel shows the card's tracks.

### Remove fonts from the card

Press **Back up and remove…** under the table, tick the fonts to take off, and press **Back up and remove**. To start from one font, pick that font in the table and press **Take off the card…**. **Tick the ones not in use** picks every font that no preset plays, which is the quick way to clear out a card that came with a ton of fonts.

We don't want anybody to lose a font they paid for, so each one is copied to your [font library](font-library.html) on this computer first, the copy is checked against the card, and only then is the font removed. A font your library already has, file for file, isn't copied twice, and a different font of the same name is kept beside yours with a number after its name. If a font can't be copied (no room on the computer, say, or a file the card can't read), that font stays on the card and the note says why.

- A font that presets play is marked with their numbers, and Hiltwright warns you when you tick one, since those presets have no sound without the font.
- Tracks, the `common` folder and the saved presets are never touched.
- **Stop after this font** ends the work early, and the fonts not reached yet stay on the card.
- To put a font back, copy it from the library on the **Preset fonts** tab, or choose it on [Install › Fonts](fonts.html).

This works on a borrowed card too, but backing up a font takes as long as copying one, so for more than a font or two we recommend a card reader.

## Fonts the presets use

The **Preset fonts** tab lists the font each preset names and where that font is:

- "On the card": nothing to do.
- **Copy from library**: the font is in your [font library](font-library.html), and one click copies it.
- **Copy to card**: the font is one of the six free fonts that come with Hiltwright.
- "Missing": the font isn't on the card, in the library or in any pack. Add it to the library and copy it, or choose another font on [Live › Presets](live-presets.html).
- With no card seen, you'll see "In library", "Ready to copy" or "Card not checked".

**Copy all** copies every font that can be copied. The six free ProffieOS fonts are TeensySF, SmthJedi, SmthGrey, SmthFuzz, RgueCmdr and TthCrstl, and each shows its credit and license (CC BY-SA 4.0). A copy is identical to the original folder.

Progress shows as "Copying (font): 3 of 40 files", and afterwards "Copied (fonts) to the card." If one fails, the note lists what wasn't copied and why.

## Add a font from this computer

On the **Add a font** tab, press **Choose folder**. Hiltwright checks the files and shows the type, file count, size and any issues before anything is copied, and your original is never changed. Then press **Copy to card**.

If a font of that name is already on the card, Hiltwright offers **Replace on card** and asks again: "Really replace (font)?".

## Tracks and the voice pack

Tracks are the music files in the card's tracks folder, and you name one in a preset's **Track** field.

The status line reports the voice pack, for example "voice pack version 2" or "not found". Presets that use the Fett263 prop need voice pack version 2 in the `common` folder. When the card has none, or an older one, a note says so and offers to put one there. With a good pack already on the card, **Change the voice** on the status line opens the same choice.

Choose a voice from the list: the plain voices in several languages, or one of the character voices. These are Brian Conner's (NoSloppy) voice packs, and we include them with his permission. English A comes with Hiltwright, and any other voice is downloaded when you put it on the card, checked, and kept on this computer for next time. **Use a zip you downloaded** takes a pack you downloaded yourself, as the zip it came in, and Hiltwright checks that the zip is version 2 and has its menu sounds before copying. The menu sounds are `.wav` files in an `mnum` folder, or loose `mnum1.wav`, `mnum2.wav`… files. An `mnum` folder with no sounds in it doesn't count, on the card either, since the saber would say "voice pack not found".

The pack replaces only its own files and folders in `common`, so other sounds you keep there stay put. Whatever the pack replaces is copied to this computer first, and the note says where. If the swap stops part way (the card pulled out, say), the old pack is put back whole, either at once or the next time you put a voice pack on, so the card never keeps half of each pack. If something can't go back, the note says which files, and where the copy on this computer is. Hiltwright does not put the rest of the `common` folder on the card. Build & Flash warns if the voice pack is missing, and Presets has the "Also use common sounds" switch. Setting up the voice pack is done here, not in the Build & Flash card step.

Next: [Settings and About](settings.html).
