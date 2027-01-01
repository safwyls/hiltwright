# Displays: the plan

Started 2026-12-31. A saber with a small screen gets its own section: say which display it has and which way up it sits, then pick what it shows. The pictures come from a library of visualizers in the Workshop, and an editor there builds new ones out of parts.

## What the first display can do

The first target is the 128 x 32 OLED on I2C (SSD1306), which Proffieboards have run for years. Three facts about ProffieOS 8.10 shape everything below (`display/ssd1306.h`):

1. **Which display, and which way up, is compiled in** (`ENABLE_SSD1306`, `OLED_FLIP_180`, `OLED_MIRRORED`). Changing either needs a build and a flash.
2. **What it shows is image files on the SD card**, one per moment (`on.pbm`, `clsh.pbm`, `idle.pbm`...). Changing those needs only the card.
3. **The files are played back as they are.** Nothing in them can follow the sound, a swing or the battery. That needs display code of our own in the firmware, which is the second step below.

## The pieces

**Elements** are the base unit: a waveform, bars, a starfield, text, a battery. Each has a box on the screen, settings, and a span of time. Boxes are in percent of the screen and every element draws in shades of light, so the same one works on a screen of any size. A mono screen turns the shades into dots (an ordered dither).

**A visualizer** is a stack of elements with a length, that either loops or plays once. Ours are written in exactly the form the editor saves, so any of them can be opened, changed and saved as your own. Any element can be turned about the middle of its box. Elements can also share a group letter, which the editor uses to move them together and the picture never depends on.

**Display** (Install, between Presets and Card) holds the saber's display, its orientation, and a visualizer for each moment. A moment left alone does what ProffieOS does by itself. Display is Install's step 4. Most sabers have no screen, so nothing waits for this step, and the Armory never offers it as the next one.

**Visualizers** and **Visualizer editor** (Workshop) sit beside Styles and Font library. The website's workshop has both too, with no saber: what is made there lasts the visit and comes to the app as a `.hwviz` file.

**The card** gets its files from Install, Card, in the same trip as the fonts and the voice pack.

**Files to pass on.** Any visualizer exports as a `.hwviz` file, which holds the stack of elements, or as finished frames: a PBM as it goes on the card, or one tall BMP. ProffieOS plays both images. It takes a 0 for a lit pixel in a BMP and never reads the colors, so our BMPs make 0 white, and an image viewer shows what the screen does.

All three import again. A BMP or a PBM, ours or anyone's, comes in as a visualizer with one Picture element that holds the file's frames. A 1-bit file is read as ProffieOS reads it, 0 for lit. The colored BMPs image editors save, which ProffieOS can't play, go by brightness. The editor has no empty Picture to add, since the element is nothing without its file.

## What goes on the card

Files go in `common`, where every preset finds them. A font folder's own image for a moment still wins over ours, as ProffieOS looks in the font's folder first.

**Pictures for one preset** go in a folder of ours that the preset's font names first: `common/hw-kylo;Kylo;common`. ProffieOS takes each effect from the first folder that has it, so that folder wins over the font's own image, and every sound still comes from the font.

- Two things use it: a picture picked for one preset's Preset change, and a visualizer that shows the preset's name, which is drawn once for each preset. The second is picked for every preset, so it gives way to a font's own image: the file is left out of that preset's folder.
- The font path is compiled in, so the folders take one flash. The first time any preset needs one, every preset is given one. After that only the card changes.
- A font path that names a folder the card lacks makes the saber say "font directory not found". So the folders are made even when empty, and never removed.
- A `config.ini` of ours goes in beside the pictures, because a font's own may set another frame rate. ProffieOS reads the first folder's last, so ours counts.
- ProffieOS keeps a font path in 128 bytes. A preset with no room left is told so and keeps its font as it is.
- `hw-…` is no effect name, so ProffieOS does not look into those folders while it scans `common`.

- One `.pbm` per moment. A looping visualizer is one tall image, a play-once one is a run of single images.
- `common/config.ini` gets `ProffieOSAnimationFrameRate`, which both kinds of file follow. When Blade on has a visualizer, it also gets `ProffieOSOnImageDuration`, as ProffieOS would otherwise start the loop over every five seconds. Every other line of that file stays.
- `common/.hiltwright-display.json` lists what we wrote, so a later trip knows what is ours. ProffieOS skips names that start with a dot.

Anything of the owner's that we replace is copied to this computer first. `common` is never cleared.

One ProffieOS quirk to warn about: with an image for Preset change but none for Blade off or Igniting, the Blade on animation does not start at ignition.

## Order

1. **128 x 32 OLED, files on the card.** Elements, our own visualizers, Display, the library and the editor.
2. **Prove it on a saber.** The owner's own check, on a real screen: orientation, speed, and how the dither reads.
3. **Live elements.** Our own display controller, built into the firmware through `CONFIG_BOTTOM`, for elements that follow the sound, the swing, the battery and the preset's name. They join the same library and the same editor, marked as needing a flash.
4. **Colour displays on 4-wire SPI** (`ENABLE_SPIDISPLAY`). Elements gain a colour. ProffieOS's own layer files for these already know the battery, volume and sound level, so some live elements come cheaply there.
