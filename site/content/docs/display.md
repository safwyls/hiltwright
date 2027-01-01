---
title: Display
summary: Set up a small screen in the hilt, choose which way up it sits, and pick what it shows when the saber waits, lights or takes a hit.
section: Install
order: 3.5
---
Some hilts have a small screen on the electronics. Step 4 is Display, where you tell Hiltwright about the screen and pick what it shows. Most sabers don't have a screen. If yours doesn't, skip this step and go from [Presets](presets.html) to [Card](card.html).

This page works on the saber picked in the [Armory](armory.html), plugged in or not.

![Install › Display with a screen set up: how it sits at the top, the moments on the left, and the visualizers to pick from on the right](shots/display-set.png)

## Which displays work

For now that's one: the small OLED of 128 × 32 dots with an SSD1306 chip, which is the one most sabers with a screen have. The display connects with four wires:

| On the display | On the board |
| --- | --- |
| SDA | SDA |
| SCL | SCL |
| VCC (or VDD) | 3.3V |
| GND | GND |

Color displays on four SPI wires are planned next.

## Add the display

1. On Install › Display, press **Add this display**. The saber gets a set of our pictures to start from, one for each moment where a picture makes sense.
2. Under **How it sits**, choose **Right way up** or **Upside down**. There's no way to tell from here which one your hilt needs, so go with your best guess, and change it if the picture comes out the wrong way.
3. Turn on **Mirror image** only if you see the display in a mirror or through its back.
4. Under **Goes dark**, choose how long after the blade goes off the display should go dark. **Never** leaves the Blade off picture on for as long as the saber has power, which uses some battery. Lights that show while the blade is off, such as a crystal, go dark at the same time, since ProffieOS has one setting for both.

These four settings are built into the firmware, so changing any of them means a new [Build & Flash](build-and-install.html).

To take the display out of the saber's setup again, choose **No display** under **Kind**. The next build leaves it out.

## Pick what it shows

The list on the left has every moment a picture can go with. Press a moment, then press a visualizer on the right to put it there, and **Take off** to clear the moment again. The previews play the same frames the saber will, dot for dot.

| Moment | When | With nothing picked |
| --- | --- | --- |
| Start-up | The saber is switched on | The ProffieOS name and version |
| Preset change | Another preset is chosen | The preset's name |
| Blade off | The saber is on and the blade is not | The battery level for a few seconds, then dark |
| Igniting | The blade lights | Goes straight to Blade on |
| Blade on | The blade is lit | The battery level |
| Clash, Blaster block, Lockup, Force | The effect plays | No change |
| Retracting | The blade goes out | Goes straight to Blade off |
| Low battery | The battery is nearly empty | The words "low battery" |

Four moments that sabers seldom use are folded away at the end of the list.

We left Preset change empty in the starting set on purpose, because the preset's name is usually what you want to see there. To get the name with some show around it, see below.

Blade off, Blade on and Lockup can last a long time, so pick visualizers that loop for them. The page marks the ones that play once as too short.

**Frames a second** is how fast the pictures play. 15 is a good middle. More is smoother and keeps the saber busier, so if the sound ever stutters, try fewer.

### Show the preset's name

Eight of our visualizers end on the name of the preset you just chose. In **Shuffled name** the name tumbles out of strange signs, in **Out of lightspeed** it comes out of the stars, and in **Incoming name** it starts in Aurebesh and turns into plain letters. They're listed first when you press Preset change.

Pick one once and every preset gets its own picture, with its own name in it. Rename a preset later and the Card step makes that picture again. Long names go on two lines when that makes the letters larger, and names of more than 40 letters are cut short.

The name isn't tied to Preset change. Any of these can go on another moment too, such as Blade put in.

### Give one preset its own picture

Press **Preset change** and the presets are listed under it. Press a preset, then pick a visualizer, and only that preset shows the picture. The others stay on **Same as the rest**. **Take off** puts the preset back with the rest.

A picture you pick for one preset also takes the place of one its sound font brings. That's the way to replace a font's own picture without touching the font.

### Why the first one needs a flash

ProffieOS finds a preset's pictures through the preset's font, so each preset needs a small folder of its own there. The first time you pick a picture for one preset, or one that shows the name, Hiltwright adds those folders to your preset list, and the list goes on with the next [Build & Flash](build-and-install.html). After that flash, you can change these pictures as often as you like with only the card.

If you add a preset on the saber itself later, that preset has no folder yet. The Display page says so and offers to add one with the next flash.

## Get the pictures onto the saber

The pictures are files on the SD card, so they go on with the fonts on the [Card](card.html) step. Put the saber's card in a card reader and press **Prepare the card**, or open the **Display** tab on that page and press **Copy to the card** for the pictures alone. Changing a picture later needs only the card, not a new build.

The files go in the card's `common` folder, where every preset can find them. Pictures for a single preset are in folders inside `common` whose names start with `hw-`. Leave those folders on the card, even an empty one, because the saber says "font directory not found" when a folder in a preset's font is missing.

Three things can keep a picture from showing:

- **No flash since the first picture with a preset's name.** The same goes for the first one you picked for a single preset. The card has the pictures, but the saber keeps showing the preset's plain name until you flash it once. The **Display** tab on the Card step marks these pictures "After the flash".
- **A preset whose font leaves `common` out.** The page tells you when a preset does. On [Presets](presets.html), end the preset's font with `;common`.
- **A sound font with pictures of its own.** ProffieOS shows a font's own picture in place of one you picked for every preset. The Card step names the fonts that bring one. For Preset change, pick a picture for that preset alone to replace the font's.

## What these pictures can't do yet

ProffieOS plays the files as they are, so a picture can't follow the sound, a swing or the battery. The Waveform moves like a hum, but it isn't your hum. Pictures that react need display code of our own inside the firmware, and we plan to add that once the basics have been proven on real sabers.

Next: [Card](card.html). To build a picture of your own, see [Visualizers](visualizers.html).
