---
title: Style editor
summary: Build your own style from plain blocks, or edit every ProffieOS layer, and watch it on a live blade before you save it.
section: The workshop
order: 2
---
The Style editor is where you make a style of your own. The editor has two ways to work, **Simple** and **Full**, with a live blade beside them so you can see each change as you make it. You reach the editor from **Build a style** on the [Styles](styles.html) page, or from **Edit the layers** on a style you built.

![The Style editor in Simple mode, with the block stack on the left and the live blade on the right](shots/clean-38.png)

## Simple or Full

Use the **Simple** and **Full** tabs at the top, beside the style's name.

- **Simple** builds a style from a few plain blocks, covering a color, a handful of effects and the ignition.
- **Full** shows every ProffieOS layer, nested however you like, and reaches everything the official ProffieOS style editor does.

You can open a Simple style in Full at any time by pressing **open this style in the full editor**, and the copy in Full starts from what the Simple style makes. The two halves are kept separately, so changes in one aren't copied back to the other.

## Simple: blocks

A Simple style is a stack, read from the bottom up.

- **Blade** is what the blade does by itself, underneath everything. Choose Steady, Pulsing, Humming, Unstable, Fire, Energy flow, Two-tone, Rainbow, Lava lamp or Horizon, and each one has its own colors and sliders.
- **Effects** sit on top, and the top one paints over the ones below (like layers in an image editor). Press **Add an effect** to choose from Blaster deflect, Clash, Lockup, Drag, Lightning block, Stab, Swing flare, Emitter flare, Stardust, Core pulse and Hot tip. The arrows move an effect up or down the stack and the bin removes it.
- **Ignition** is how the blade comes on: Wipe, Spark tip, From the middle, Fade or Instant. **Retraction** is how the blade goes out, with the same choices.

Every color in a Simple style is a live setting once the style is on a saber, so you can change each one on [Presets](presets.html) without a rebuild. The sliders are fixed into the style when it's built. If two colors share one live setting, an amber note names them.

> **Note:** Ignition and retraction times are live settings on the saber (300 and 500 ms unless you change them on Presets), so they are not set in the editor.

## Full: every layer

![The Style editor in Full mode, with the layer list on the left and one layer's card open](shots/clean-40.png)

On the left is the list of layers, with **Add** at the top and the reminder "Top paints over the ones below." The bottom layer is the blade itself, and the ignition and retraction layer stays pinned at the top. Those two can't be moved, hidden or removed.

**Add** opens a search box, "Search every ProffieOS template", with ready-made recipes and every layer the program knows about, each with a short description.

### What, Where and When

Pick a layer and its card says in a sentence what the layer does. Most cards are split into three parts:

- **What** is the color or pattern the layer paints. You can use a plain color or choose a pattern. A switch, **Changeable on Presets without a rebuild**, makes the color a live setting, and a list lets you pick which one (base color, clash color, lockup color and so on).
- **Where** is the part of the blade the layer covers: **Whole blade**, **A spot**, **From the hilt** or **From the tip**. A spot has a **Position** (0% is the hilt, 100% the tip) and a **Width**. From the hilt and from the tip have a reach and a **Soft edge**, and Whole blade has a **Strength** (100% is solid).
- **When** is when the layer shows: **Always**, **On an effect** or **During a lockup**. Choose which effect or lockup, and how the layer **Comes in** and **Goes out**.

Layers built from other templates show their own parts under **What**, **Where**, **When** or **Settings**. A layer Hiltwright has no card for is shown as a tree and kept exactly as written.

Each card has a name box, so you can label a layer in your own words. Buttons let you move the layer, duplicate it, remove it, or hide it in the preview. Hiding only affects the preview, and the layer is still saved and built. **Show this layer's code** reveals the layer's ProffieOS code, and **Edit as a tree** shows its inner parts.

### Pasting a style

**Paste a style** accepts code from the official editor or a style library and opens the code in Full. Say who made the style, or tick **Author unknown**, then press **Open it in the editor**. The comment header and the author stay with the style when you save, and the style is saved as theirs, edited by you.

The editor opens styles written as `StylePtr<...>()`. The shortcut forms such as `StyleNormalPtr<...>()` or `StyleFirePtr<...>()`, which build a whole style from a few settings, can't be opened in the editor, and the editor tells you so. Parts the editor doesn't know are kept as written, including an empty `<>` after a name.

## The preview and cues

The panel on the right, **On the blade**, shows the style on a blade with a hilt. The panel uses the same simulator as the Styles page, with the same buttons for Ignite, Clash, Blast, lockups and the Swing, Tilt and Twist controls.

In Full, a layer with a trigger shows a **Trigger** button, or **Hold it** for a lockup. The button sets that effect off on the preview so you can see the layer without hunting for the right button, and dragging a **Where** control poses the blade so the effect lands where you're pointing.

If the preview can show part of a style only roughly, a note under the preview says so: "The preview is only approximate for ..." A note in amber, starting "The preview cannot show ...", lists parts that are left out of the preview but kept in the style. Either way, that part may differ on the saber.

## Colors on the blade

The blade rarely looks exactly like the color swatches, and the preview isn't wrong about that, a real saber does the same. There are three reasons, and **Why the blade looks different from the color swatches** under the preview gives the short version in the app.

- **A lit LED is brighter and paler than the color on a screen.** ProffieOS sends a color to the LEDs as power, with no correction, so a channel at 30% looks a lot brighter than 30% does on a monitor, and the diffuser washes bright colors paler. Orange `#ff7800` is close to yellow once lit, and a little green in a red goes a long way.
- **Effects are painted over the blade, not in place of the blade.** Each effect has a strength that changes along the blade. A clash, blast or lockup is the full color only in the middle of the hit and fades into the blade around it. A stab at the ProffieOS standard size never gets the whole way, even at the tip (about 57% on a level blade, less pointing down), and a drag gets about 85% with the hilt flat, so a blue blade under an orange stab gives a pale pinkish tip rather than orange.
- **Two-color patterns mix the same way.** Unstable lays the hot color over about half the blade at any moment, with dark sparks over the rest, so a red blade with an orange hot color looks orange overall. Fire, Lava lamp and Energy flow mix their colors too.

In Simple, every color has an **On the blade** chip beside the swatch showing the color lit. On an effect, the chip shows the effect's strongest spot with the blade under it, plus how much of the effect's color that spot gets (**full**, or a percentage when it only gets part), and under the **Blade** card a line gives how much of the blade each color makes up and what the whole blade averages out to. We measure these by running the same simulator as the preview, on a level blade, so they follow your settings.

If you want the full color at the tip, Stab and Drag have a **Reach** slider, the share of the blade from the tip down to where the glow is at half strength. The lowest setting, 2%, is the ProffieOS standard, and turning Reach up moves the glow further down the blade so the tip fills in (from about 15% for a stab on a level blade, or about 23% pointing down, and from about 4% for a drag with the hilt flat, or about 17% turned a quarter). We'd suggest changing the effect color only after you've set Reach, since the mix with the blade is what you'll actually see.

## Checks before saving

When you save a Full style, Hiltwright checks the style first, looking for names it doesn't know (and offering a close match, such as "Did you mean ...?"), parts of the wrong kind in a slot, and templates with too many or too few values. If Hiltwright finds problems, nothing is saved. A red note says "Not saved: this style has a problem" (or a number of problems), lists each by layer, and adds "The build would probably stop on it."

Fix them and save again. If you know better, **save it as it is** saves anyway, though only a build can say for certain that the compiler accepts the whole style.

## Save as a style

**Save as a style** adds your work to your Styles, ready for any preset. After the first save the button reads **Save changes**, and the status beside the tabs reads **Not saved yet**, **Unsaved changes** or **Saved**.

After a save, a green note says the style is in your Styles now. If sabers already have the old version in their plan, the note says how many, and that a build is needed to reach the saber. There's also a link to swing the style in the [Demo room](demo-room.html).

- Save writes the half you changed, Simple or Full. If you changed both, an amber note says which one is kept and that the other's changes are not.
- **Undo** and **Redo** buttons work for both. Ctrl+Z undoes, and Ctrl+Y or Ctrl+Shift+Z redoes.
- **Show the code** shows the ProffieOS code your style compiles to, with a **Copy the style** button.
- Leaving with unsaved work asks "Save your style first?" with **Stay**, **Leave without saving** and **Save and leave**. Undo can't bring changes back once you leave the page.
- A style needs a name before it can be saved.
