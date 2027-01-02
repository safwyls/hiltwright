---
title: Visualizers
summary: Browse the moving pictures a saber's small display can show, and build your own out of elements in the Visualizer editor.
section: The workshop
order: 3.5
---
A visualizer is a moving picture for the small display in a hilt. The Visualizers page in the Workshop keeps them all in one place, ours and your own, and the Visualizer editor is where you build new ones. You don't need a saber with a display for either.

To set the display up and pick what it shows when, see [Display](display.html).

![The Visualizers page: a grid of visualizers, each one playing, and the picked one larger on the right](shots/clean-45.png)

## The Visualizers page

Hiltwright comes with 37 visualizers, and yours show up beside them. We built every one of ours from the same elements the editor has, so opening one is a good way to see how a picture is put together. Narrow the list with the search, with **Yours** and **Hiltwright's**, or by the moment a visualizer was made for.

Press one to see it large. From there you can:

- put it on a moment of the saber you're working on, with **Use it**, if that saber has a display;
- open one of yours with **Edit**, or one of ours with **Edit a copy**, which leaves ours as it was;
- save it as a file, with **Export**;
- remove one of yours. A saber that shows it keeps a copy, so nothing disappears from a saber.

**Build a visualizer** opens the editor with an empty screen.

### Export and import

**Export** works on any visualizer, ours or yours, and asks which kind of file you want:

| File | What's in it | Use it to |
| --- | --- | --- |
| Hiltwright file (`.hwviz`) | Every layer and setting | Pass a visualizer on, or keep a copy you can still edit |
| Stacked BMP | Every frame in one tall image, the first on top | Work on the frames in an image editor |
| PBM | The file Hiltwright puts on the card | Put the picture on a card yourself |

All three can be imported again, but only the `.hwviz` file brings the layers back. The two images hold finished frames, so each comes in as one picture.

Both images are drawn for the 128 × 32 display, at the frame rate set for the saber you're working on, or 15 frames a second if that saber has no display. Hiltwright tells you which rate it used.

ProffieOS plays either one from a card's `common` folder once the file has the name of a moment, like `on.bmp` or `clsh.pbm`. The [Card](card.html) step sets the speed for you. If you never use that step for the display, add a line like `ProffieOSAnimationFrameRate=15` to `config.ini` in `common`, since without one ProffieOS squeezes a whole loop into one second. A BMP always plays as a loop, so use the PBM for a visualizer that plays once.

**Export yours** saves all of your own in one `.hwviz` file, which is handy as a backup. If you plan to share one, put your name in **By** first, in the editor under **The whole picture**.

**Import** takes a `.hwviz` file, a BMP or a PBM. Visualizers you already have are skipped. One that shares a name with a different visualizer gets "(2)" after its name, so an import never replaces anything of yours. One made with a newer Hiltwright may use an element yours doesn't have, and gets left out until you update.

### Import a BMP or a PBM

Pictures made for a saber's display, like the `font.bmp` many sound fonts come with, can be imported too. The picture has to be 128 pixels wide and 32 tall, or taller with its frames stacked one below another, the first on top. A 1-bit BMP is what ProffieOS plays. Hiltwright also reads 16-color, 256-color and full-color ones, as long as they aren't compressed, since that's what most image editors save.

Each file becomes one visualizer, with the frames in a **Picture** layer that fills the screen. You can't change what's drawn in the frames, but you can put text and other elements over them, move the layer, or make its box smaller. Neither kind of file says how fast it should play, so the picture gets the frame rate of the saber you're working on, or 15 frames a second. To play it faster or slower, change **Length** under **The whole picture** in the editor. A visualizer lasts 12 seconds at most, and a picture with more frames than fit in that time skips some.

**Which dots light up** isn't what an image viewer shows you. ProffieOS ignores the colors in a 1-bit BMP and lights the dots stored as 0, which are usually the black ones, so most of these files look like black drawings on white and come out lit on dark. Hiltwright reads them the same way, so the preview matches the saber. In a 16-color, 256-color or full-color BMP the light colors are the lit ones. If a picture comes out the wrong way round, select its layer and turn on **Swap lit and dark**.

## The Visualizer editor

A visualizer is a stack of elements: a waveform, a starfield, a few words, a frame around the edge. You pick the elements, place them, and say when each one shows.

![The Visualizer editor: the elements on the left, the screen and its layers in the middle, and the picked element's settings on the right](shots/viz-editor-set.png)

1. **Pick an element** from the library on the left. There are 22 of them in four groups: Signals, Scenes, Shapes, and Words and signs.
2. **Place it on the screen.** Drag the element to move it, drag its corners or edges to size it, and drag the round handle above it to turn it. The box catches on the edges and the middle of the screen. Hold Alt to place it freely.
3. **Set it up on the right.** Each element has settings of its own, such as the words, the speed or how thick the line is. The place and size can be typed there too, in dots, and the buttons underneath center the element or snap it to an edge of the screen. They place the element's box, and a Text box starts as wide as the screen, so use **Side** to put the words left or right inside it, or make the box narrower first.
4. **Say when it shows.** Each layer has a bar for the length of the visualizer. Drag the bar's ends to have an element appear late or leave early.
5. **Name it and press Save.**

The screen in the editor plays the same frames the saber will, so what you see is what you get. The display has only 128 × 32 dots and each is either lit or dark, so shades are made of dots too. Big simple shapes read best.

### Words and alphabets

The **Text** element writes in plain capitals or in one of the alphabets below. Type your words in ordinary letters and pick an alphabet under **Letters**, and we'll do the swapping. Where an alphabet has no sign for a number or a symbol, ours stands in.

| Letters | Height at Small | Good to know |
| --- | --- | --- |
| **Plain** | 7 dots | Ordinary capitals, numbers and symbols. |
| **Aurebesh** | 7 dots | A sign for each letter and number, and most punctuation. |
| **Aurebesh, SH and TH as one** | 7 dots | Also uses the alphabet's single signs for CH, AE, EO, KH, NG, OO, SH and TH, which some people like and others leave out. |
| **Aurebesh Pixel** | 5 dots | Smaller and narrower, so more of it fits. We recommend this one for long words. |
| **S-Foil** | 7 dots | The blocky letters from an X-wing's console. |
| **Outer Rim** | 9 dots | Loose brush strokes. Reads best at Medium and up. |
| **Umbaran** | 9 dots | Every sign sits in a ring, which makes this the widest one. |
| **Boonta** | 7 dots | Has only ten signs, one for each number. The letters share them (A, K and U look the same), so treat this one as decoration. |
| **Yautja** | 14 dots | The Predator's slashes, a few strokes to a letter. |
| **Tengwar** | 11 dots | Tolkien's Elvish letters, spelled the way we explain below. |

**Size** goes from Small up to Huge, which takes nearly the whole screen in plain letters. Taller alphabets run out of screen sooner, so Yautja and Tengwar have room up to Large, and Outer Rim and Umbaran up to Extra large. **As big as fits** picks the largest size that has room in the element's box. **Weight** makes the strokes thinner or thicker. Small and Medium letters already have strokes one dot wide, so Light looks the same as Regular at those two sizes.

About 20 letters fit across the screen at the smallest size, and closer to 14 in Umbaran and Yautja. For anything longer, we recommend setting **Movement** to **Runs left** so the words scroll past.

Turn on **Two lines when they fit better** to let the words break onto a second line when that makes the letters larger. The words need a space to break at.

**Movement** has three ways for words to arrive, besides running past and blinking. **Unscrambles** tumbles every letter through strange signs until they come right, **Turns from Aurebesh** starts in Aurebesh and sweeps to the letters you picked, and **Comes closer** grows the words from the middle. They arrive once, so they suit a visualizer that plays once.

### The preset's name

Set **Shows** to **The preset's name** and the element writes the name of whichever preset the saber is on. Hiltwright makes one picture for each preset when the [Card](card.html) step runs. In the editor you see **Name to try here** in its place, so try a long name as well as a short one. [Display](display.html) explains where these pictures go and why the first one needs a flash.

Leave **Size** on **As big as fits** for a name, since you can't know how long the next one will be.

### How Tengwar spells

Tengwar doesn't swap one letter for one sign, so your words come out shorter than you typed them. We follow the common way of writing English by its spelling:

- **Vowels are marks over the next consonant.** With no consonant after them, they stand on a short stem. A doubled vowel, like the one in "moon", stands on a long stem.
- **Pairs like TH, SH, CH and NG are one sign.** The TH in "the" and the TH in "three" have different signs.
- **A doubled consonant is written once** with a bar below.
- **A silent E at the end is a dot** below the last consonant.

People who know Tengwar write English in several ways, so have someone check a word before you engrave it on anything. Numbers stay in our own digits.

### Turning an element

Any element can be turned. Drag the round handle above its box, or set **Rotate** on the right, in steps of 5°. The angle stays put while the picture plays.

The box turns along with what's in it and keeps its size, and anything past the edge of the screen is cut off. The display is only 32 dots tall, so a wide element won't fit standing on end until you make its box narrower. **Width** and **Height** are the sides of the element itself, while **Left** and **Top** say where the turned element starts on the screen.

Quarter turns keep every dot as it was. At other angles the edges come out stepped, so slanted words read best at Medium or larger.

### Shapes

The **Shape** element draws a box, a circle, a diamond, a triangle or a right-angle triangle. **Flip side to side** and **Flip top to bottom** mirror the shape as you see it, rotation included. The right-angle triangle stretches to fill its box, so a wide, low box gives you a ramp.

### A little saber

The **Saber** element is a small lightsaber lying along the screen. **The blade** says what it does: light up, burn or go out. **Hilt** picks the hilt: Classic, Thin neck, Heavy, Curved, Crossguard or Ribbed. Ribbed is a plain striped block, which also makes a good coil or clamp in a picture that isn't about sabers. The Crossguard has small side blades that come out after the long one, so give its box most of the screen's height.

- **Hilt side** puts the hilt on the left or the right, or hides it and leaves only the blade.
- **Blade edge** is steady, or crackles like an unstable blade. **Variation** changes the pattern of the crackle.
- **Glow** adds a ring of dots around the blade. While the blade burns, the glow breathes in and out twice a loop.

The hilt and the blade grow with the box. The hilt takes up a third of the length at most, so for a bigger saber make the box taller and wider.

### A kyber crystal

The **Kyber crystal** element is a quartz crystal with a point at each end, lying along the screen. We made ten of them by hand, and **Crystal** picks the one you want: Classic, Needle, Stubby, Tapered, Flat, Shard, Cracked, Sceptre, Twin or Cluster.

Under **Movement** the crystal can sit still or turn about its length, either way round. With **Filled** on, the sides catch the light as they come round. With **Filled** off you get only the edges, and **Outline** sets how thick they are.

- **Turns** is how many times the crystal goes round in a loop. For a slow turn, keep this at 1 and make the visualizer longer.
- **Facing** picks the side you see, or the side a turning crystal starts from.
- **Tilt** leans the crystal over, and 90° stands it on its point.
- **Length** and **Thickness** trim the crystal one way at a time. At 100% for both, the crystal is as large as fits the element's box. To make the whole crystal bigger or smaller, drag the corners of the box instead.

### Two scanners at once

A **Scanner** sweeps there and back, and **Phase** sets where in that trip the bar starts. At 0° the bar starts at one end, and at 180° at the other. To make two bars cross in the middle, add a Scanner, duplicate its layer and set the copy's Phase to 180°. Keep **Sweeps** the same on both, or they'll drift in and out of step.

### Layers

The top layer is drawn over the ones below it. **Over what is under it** says how:

| Choice | What it does |
| --- | --- |
| **Adds light** | Lights its dots on top of everything else. |
| **Cuts out** | Turns its dots dark, so you can cut words out of a bright shape. |
| **Inverts** | Swaps lit and dark underneath, so words stay readable over anything. |

The eye hides a layer without removing it. A hidden layer is left out of the picture on the saber too. The buttons at the end of each row move the layer up or down, duplicate it and remove it.

### Moving several layers as one

Hold Ctrl and click layers to choose more than one, in the list or on the screen. Then drag any of them on the screen and the rest come along, each staying exactly as far from the others as before. The arrow keys move them together too, and the **Centre** and **Snap** buttons place them as a group.

The same goes for time and for the order of the layers. Drag the middle of a chosen layer's bar and the other chosen bars move with it, and the up and down buttons on a chosen row move all of the chosen ones. A bar that fills the whole length has nowhere to go and stays put.

The round handle above a few chosen layers turns them together, like one picture. The buttons under **Turn them together** do the same in fixed steps.

Ctrl+click a chosen layer to take it out again. To change a layer's settings or size, click that layer on its own.

### Groups

Layers that belong together can be made a group, and a group always moves as one. Choose the layers and press **Group**, or Ctrl+G. Each layer in the group gets the group's letter in the list. **Ungroup**, or Ctrl+Shift+G, takes the group apart.

- Click any part of a group on the screen and you have the whole group. Double-click to get just the one layer.
- In the list, a layer's name chooses that layer alone, and the letter beside the name chooses the group.
- With one layer of a group chosen you can change its settings, size and angle. Moving that layer still moves the whole group.

A layer can only be in one group. The layers don't have to be next to each other in the list, and grouping doesn't change which one is on top.

### The whole picture

The second tab on the right has what goes for the whole visualizer: how long it is, whether it loops or plays once, and which moments it's made for. Use **Over and over** for moments that last, such as Blade on, and **Once** for moments that pass, such as a clash.

When something won't look right in a loop, such as a progress bar that would jump back to empty, the editor says so under the screen.

### Keys

| Key | What it does |
| --- | --- |
| Space | Play or pause |
| Ctrl+click | Choose one more layer, or take one out |
| Double-click | Choose one layer out of a group |
| Ctrl+G, Ctrl+Shift+G | Group, ungroup |
| Arrow keys | Move the chosen elements one dot, or eight with Shift |
| Delete | Remove the chosen elements |
| Ctrl+D | Duplicate the chosen elements |
| Ctrl+Z, Ctrl+Y | Undo, redo |
| Ctrl+S | Save |
| Esc | Choose nothing |

Hiltwright asks before you leave with unsaved changes. If the app ever closes on you in the middle of something, the editor offers the work back the next time you open it.

### After a change

Saving a visualizer that a saber already shows doesn't change the saber by itself. The [Card](card.html) step notices that the picture is newer than the one on the card, and puts the new one on.

## In the browser

The [Visualizers page](../workshop/index.html#visualizers) and the [Visualizer editor](../workshop/index.html#visualizer-editor) also run in the workshop on this website, with nothing to install. They're the app's own pages, with all 37 visualizers and every element, and a few things work differently:

- **Your visualizers last for the visit.** They're gone once the browser tab is closed, so save the ones you want to keep.
- **Save for the app** downloads the picked visualizer as a `.hwviz` file. In the app, open Visualizers, press **Import** and pick the file. If you made a few, **Export yours** puts them all in one file.
- **Import** reads the file in the browser and sends it nowhere.
- **No saber.** There is no **Use it**, and BMP and PBM files are made at 15 frames a second. The app is what puts a picture on a saber's display.
