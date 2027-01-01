---
title: Wiring
summary: Tell Hiltwright which board, buttons, prop file and blades your saber has, and confirm the pins before anything is installed.
section: Install
order: 1
---
Step 1 is Wiring, where you describe the hardware once: the board, the buttons, the prop file and every blade, with the pins each one uses. Old firmware can't tell Hiltwright the wiring, so you enter the wiring here and then check it against what your installer wrote down.

Changes save by themselves a moment after you make them.

![The Wiring page with the buttons and gestures, the blades and their pins, the confirm switch and the pads on the board](shots/clean-11.png)

## Board, buttons and prop

Start here with every saber.

- **Proffieboard.** Choose V2 or V3 at the top right of the panel (the label on the board says V2.2 or V3.x). Until you choose, a warning says "Which Proffieboard is this?" and nothing is built.
- **Buttons.** Choose 1, 2 or 3.
- **Prop file (how the buttons behave).** The prop file is the part of ProffieOS that decides what each button press does, such as ignite, change preset or edit mode. Four come with ProffieOS, the Shadowfoil one comes with Hiltwright, and you can load your own:

| Label | Notes |
| --- | --- |
| Fett263 · edit mode, gestures | The default for a saber planned in the Armory. Needs a voice pack on the card, see [Live › Card](fonts-and-sd.html). |
| SA22C | Has [gestures](#gestures) too. |
| BC | Has [gestures](#gestures) too, except the stab. |
| Shadowfoil SF24 | Shadowfoil's own version of SA22C, with the same [gestures](#gestures). A triple click while the blade is on plays a quote from the font. |
| ProffieOS default | No gestures. |
| Custom prop file… | A prop file (`.h`) from your computer: a newer or changed version of one of these, or another prop altogether. |

### Gestures

A gesture turns the blade on or off by moving the saber instead of pressing a button. All of them start off, so a saber only gets the ones you choose. Switch on the ones you want under **Gestures**, next to the buttons. Force push and the two choices below the table are behind **Force push and more**, which also says what each movement is:

| Gesture | What you do |
| --- | --- |
| Swing | Swing the hilt. **How hard to swing** decides how much of a swing counts. |
| Twist | Twist the hilt one way and back. Can turn the blade on, off or both. |
| Stab | Jab forward until the tip taps something. |
| Thrust | Push the hilt straight forward, fast. |
| Force push | Hold the lit blade upright and push the whole saber away from you, for the font's push sound. **How long to push** decides how long the shove has to last before the sound plays. |

Two more choices show up once a gesture turns the blade on:

- **Play the preon first** (Fett263 only) plays the font's preon sound before the blade lights. Without this, the blade lights at once.
- **Start Battle Mode too** puts the saber in Battle Mode as the blade lights, where a clash you hold becomes a lockup without pressing a button.

With the Fett263 prop, force push always works in Battle Mode, and the switch makes force push work any time the blade is on. With SA22C and Shadowfoil SF24, force push only works in Battle Mode.

We recommend starting with one gesture and trying the saber for a day before adding more, since every extra gesture is another way to light the blade by accident. If the blade comes on too easily, set **How hard to swing** to Medium or Hard, and if the push sound goes off when you didn't mean to push, set **How long to push** to Long. A saber with the Fett263 prop can also put its turn-on gestures to sleep, and the line under the gestures says which buttons to hold.

Gestures are part of the firmware, so a change here reaches the saber with the next build and install, not right away.

If a gesture does nothing on the saber, or the wrong movement sets one off, the board is probably mounted a different way around in the hilt than ProffieOS expects. The installer's config file has a setting for that (`ORIENTATION`), and the next section shows how to bring that setting over.

### The installer's config file

The saber's firmware doesn't say which pins its blades use, since the pins are compiled into the firmware. The installer's config file does, and installers often leave that file on the card. With the saber's card in a card reader, Wiring looks for a config file at the top of the card or in a `config` folder, and shows what the config describes: the board, the buttons, and each blade's pixels, data pin and power pins. **Compare with a config file…** at the top of the panel reads one from your computer instead (in a small window the button only says **Compare…**).

If the wiring here matches the config, Wiring says so. If the wiring differs, each difference is listed, and a different pin or number of blades is shown in red since a wrong pin can damage the board. **Use its wiring** fills in the blades, the buttons and the board from the config (a board read from the saber itself stays). **Check builds against it** keeps the config as the reference, so Build & Flash warns before installing whenever the wiring here differs from the config. Hiltwright reads the common blade forms (`WS281XBladePtr`, `WS2811BladePtr`, `SubBlade`, `SimpleBladePtr`), and a blade written another way is named as not readable so you can check that one by hand. A config with several blade configurations (Blade ID) is read from its first.

A `SimpleBladePtr` pairs each LED with the pin in the same place, so Hiltwright keeps every pin in its place, even when the installer left a place between two LEDs empty (`-1`). Such a blade shows only the pins it really uses.

An installer can limit a blade's brightness with `DimBlade`, often to spare the battery or keep the LEDs cool, and Hiltwright keeps that limit: the blade card says "Brightness limited to 20%", and builds keep the limit too. A different limit, or none, is listed as a difference, and a `DimBlade` whose limit isn't a plain percentage is named as not readable.

#### The config's board settings

A config also has settings of its own (its `#define` lines). Hiltwright writes its own settings for every build, but a few of the installer's settings describe how the hilt is built, and builds take those over along with the config's wiring:

| Setting | What it is |
| --- | --- |
| `ORIENTATION`, `ORIENTATION_ROTATION`, `INVERT_ORIENTATION` | How the board is mounted. Without this setting, gestures, twist, stab and blade angle use the wrong axes. |
| `BLADE_DETECT_PIN` | A switch that tells when a blade is plugged in. |
| `ENABLE_SSD1306`, `INCLUDE_SSD1306`, `OLED_FLIP_180`, `OLED_MIRRORED` | A small OLED display. You see and change this one on [Display](display.html). |
| `ENABLE_SERIAL` | A Bluetooth or serial module. |
| `VOLUME`, `BOOT_VOLUME`, `CLASH_THRESHOLD_G` | The installer's volume and clash sensitivity, in place of Hiltwright's 1800 and 3.5. |

Gestures the installer turned on (such as `FETT263_SWING_ON`) come over too, as the switches under [Gestures](#gestures), so you can change them there.

Wiring lists which of the config's settings builds take over and which they leave out. **Use its wiring** takes the settings with the wiring, and when the wiring already matches, **Use its board settings** takes only the settings, and the wiring confirmation stays. The settings taken are listed on Wiring, and **Leave them out** drops them again. Build & Flash names every setting of the installer's config that a build still leaves out.

### A custom prop file

Choose **Custom prop file…** and pick the file. Hiltwright checks that the file is a ProffieOS prop file (it has a `#define PROP_TYPE`) and keeps its own copy. The build puts the copy next to the props that come with ProffieOS, so the file can include them, and gives the copy a name of its own so none of them is replaced. **Choose another file…** swaps the file, and choosing a stock prop and then Custom again goes back to the same file.

Hiltwright reads which prop the file is from its `PROP_TYPE`. A version of a prop in the table above, such as a newer Fett263 prop, gets that prop's options and checks (for Fett263, the edit mode and the voice pack check). Any other prop gets none, so the options that prop needs go in the file itself and the compiler checks the rest.

Hiltwright builds with the copy it kept. After you edit your file, choose the file again so the next build uses the new version.

If a saber is plugged in and the board isn't known, you can press **Check the board**. The saber restarts into bootloader mode for a few seconds, its flash size is read, and the saber comes straight back, with nothing written. If the board was read from the saber at its last install, that choice is fixed and the other one is grayed out.

![The buttons, the prop file and the gestures, with the board choice above them](shots/tour-10.png)

## Blades

A blade is anything the saber lights or runs on its own: the main blade, a crystal chamber, an accent LED, a motor. Set how many there are with the minus and plus buttons (1 to 8). Adding a blade gives the new blade the next role (main, then crystal, then accent) on the first free pins, and lowering the count removes blades from the end.

Each blade shows as a row with a tick, or a warning if the blade has a problem. Open one to edit it.

**What is it.** Five roles are offered:

| Role | Hint shown |
| --- | --- |
| Main blade | The blade in the emitter |
| Crystal chamber | Pixels or an LED around the crystal |
| Accent | A lit switch, ring or window |
| Side blade | A quillon or second emitter |
| Motor | Spins a crystal chamber component |

**Built from.** For every role except Motor, choose "Pixel strip", "Single LED" or "Star LED". A pixel strip is addressable LEDs, such as a NeoPixel strip (WS2812B or SK6812), on a data pin, which sets every LED on its own; choose Pixel strip even for a single NeoPixel. A single LED is one single-colour LED that isn't addressable, on one power pin. A star LED is a tri-color LED that isn't addressable either, on three power pins (red, green and blue, in that order).

For a pixel strip you also set:

- **Pixels**, the count.
- **Colour order**, one of GRB, RGB, GRBW, RGBW, BGR or BRG. If colors come out wrong, check your strip's datasheet.
- **Strips on this wire.** Strips soldered to the same data wire show the same thing and can't be controlled separately, so they count as one blade.

**Wiring.** A pixel strip is either "Own data line" (its own wire and power pins) or "Continues another blade's wire" (the same strip, after another blade, sharing its power), and a chained blade can also "Run the other way (reversed)". Blades on one strip take the strip's pixels in blade order: the first blade, then each blade that continues it, so the strip is as long as all of them together. If you make a strip that another blade continues into a continuation itself, that other blade moves onto the same strip after it. A blade that continues a strip must come before any other shared strip starts, since ProffieOS adds each continuation to the shared strip started most recently in blade order, not to the one you picked. So with Blade 1 and Blade 2 each shared, a blade continuing Blade 1 has to come before Blade 2, and the page says which blade to move if it doesn't. Single LEDs, star LEDs and motors only need power pins.

> **Note:** One blade must be the main blade. If none is, the list of blade pins says "One blade must be the main blade."

![The blade rows and one open blade card](shots/tour-11.png)

## Blade pins

The list next to the blades shows every data pin and power pin in use, what is on each one, and any clash. The pins nothing is on are named together under the list. A button is only listed here when it sits on one of these pins, since most are on button pads of their own.

- A green "No conflicts" chip means the wiring is valid.
- An amber "Shared power" chip means two blades use the same power pin. That's allowed, since ProffieOS has a setting for shared power and Hiltwright adds that setting for you at build time.
- A red chip such as "1 problem" lists what is wrong, in words like "Blade 2 needs a pixel count." or "(pin) has 2 separate strips on it. Chain them, or use different data pins."

Hiltwright won't build while a problem is listed. The pins on a Proffieboard V3 include extra "Free" pins, and a small indicator LED can use one as PWM instead of a power pin. These low-current pins can't drive a pixel strip, a star LED or a motor.

![The list of blade pins with its status chip](shots/tour-12.png)

## The pads on your board

Under "Next" on the right, **Pads on the board** draws your Proffieboard with its solder pads where they really are, and names what your saber has on each one. The drawing changes as you change the wiring, and opening a blade's card makes that blade's pads stand out. A pad with two things on it gets a cross. V2 and V3 boards have their pads in different places, so nothing is drawn until you choose the board.

The drawing shows the side with the USB connector. If you're looking at the side with the SD card, left and right swap.

### Mark the soldered pads

If you can see the board, press **Mark the soldered pads…** and click every pad with solder on it. If the SD card side is the one you can see, switch the drawing over first. Installers often bridge two LED pads with one wire (LED 2 and LED 3, or LED 4 and LED 5), so mark both of those. Battery, ground and speaker pads can be marked too, but they say nothing about the blades.

The marks are saved with the saber, and Hiltwright compares them with the wiring:

- A pad with solder that nothing in the wiring uses is named under "Check it", with what a pad like that usually is. That's often an accent or a button nobody entered.
- A pad the wiring uses that has no solder marked is named there too, since that blade or button probably sits on another pad.

Both kinds get a question mark ("?") on their pad in the drawing. Nothing is blocked by this. A board that was used in another hilt before can have leftover solder, so take the mark off a pad like that.

![The accent is entered on LED 5 but the solder is on LED 6, so both pads get a question mark and a line in the warning](shots/wiring-marks.png)

### Let Hiltwright guess the wiring

Without the installer's notes, the marks are also enough for a guess. When the pads don't fit the wiring you entered, the same window shows a wiring that would, marked **Guess**. A line under the board says whether the guess accounts for every pad you marked, and which pads the wiring you entered leaves out. LED 2 and LED 3, or LED 4 and LED 5, are taken as the main blade's power, and LED 1 and LED 6 as accents.

Pads can't show everything. Several strips can be chained on one data wire, and an LED pad can run a pixel accent, a two-wire LED, a motor or more power for the main blade. Hiltwright asks about each of those under the guess, so check every answer and change the ones that are wrong. The pads don't show how many pixels a strip has or its color order either, so set those on the blade cards afterwards. The "Free", RX, TX, SDA and SCL pads can be used for several things, so those are never guessed.

**Use this guess** fills the wiring in, and **Keep my wiring** leaves the wiring alone. Either way the marks stay.

![The marked pads on the left, and on the right a guess that fits them, with the questions to check](shots/wiring-guess.png)

> **Note:** A wrong pin can damage the board, so check every pin with your installer if you can. Using a guess never turns on **I checked the wiring**. That stays your step, and the page keeps calling the wiring a guess until you do.

## Check it, then confirm

Check every data pin and power pin against what the installer wrote down, then turn on **I checked the wiring**.

We added this switch because a wrong power pin can damage hardware, and nothing is installed until the switch is on. Until then the **Fonts** button under "Next" is grayed out, and the Build & Flash page shows "Confirm the wiring to unlock the install."

The confirmation belongs to the layout you checked. If you change the board or any blade, the confirmation turns off again, and if you change them back, the confirmation comes back. A saber that was set up before this check existed asks you once: "Hiltwright now records which wiring you checked. Check it once more to go on."

If the saber reports pixel blades when you plug it in, Hiltwright shows them as a starting point only, so check each blade yourself.

![The confirm switch and the Next step button](shots/tour-13.png)

## What needs a rebuild

Wiring is compiled into the saber's firmware, so after you change the wiring, Build & Flash says "The setup changed after this build. Build again to install it." Build again, then install. See [Build & Flash](build-and-install.html).

## If the wiring was changed elsewhere

If the wiring changes while this page is open (for example when you adopt a plan in the Armory), the page shows the new version. If you had an unsaved change, the page says "This saber's wiring was changed elsewhere; your last change was not applied."

## On to the next step

The **Next** card in the bottom right corner goes on to Fonts. The button stays off until the wiring is checked. Every Install page before Build & Flash has the same card in the same corner, so you can work through the whole install from there.

Next: [Fonts](fonts.html).
