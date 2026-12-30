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
- **Preon (before it lights)** and **Postoff (after it goes out)** put a light on the dark blade, such as a glow building at the hilt or embers dying away. Both start on **Nothing**. See [Before and after the blade](#before-and-after-the-blade).

Every color in a Simple style is a live setting once the style is on a saber, so you can change each one on [Presets](presets.html) without a rebuild. The sliders are fixed into the style when it's built. If two colors share one live setting, an amber note names them.

> **Note:** Ignition and retraction times are live settings on the saber (300 and 500 ms unless you change them on Presets), so they are not set in the editor.

In versions after 0.3.0, **Unstable** is a solid blade in one color with dark cracks racing from the hilt to the tip, because the older pattern's hot color turned a red blade orange. A style you saved with the older pattern keeps it, listed as **Unstable (older)**, and choosing **Unstable** on the **Blade** card switches the style to the new one.

## Before and after the blade

Some sound fonts have a sound that plays before the blade lights (a [preon](glossary.html#preon)) and another for after the blade is out (a [postoff](glossary.html#postoff)). A style can put a light to each of them, because those moments are where a saber feels most like a machine powering up or cooling down.

- **Before the blade lights:** Charge up, Hilt glow, Drawn in, Sputter, Crackle or Three pulses.
- **After the blade goes out:** Cooling hilt, Dying embers, Gun smoke or Last gasp.

In Simple they're the last two cards. In Full they're parts under **On & off**.

A postoff light starts when the font's retraction sound ends, which is often a second or more after you switch the saber off. In Simple, choosing one also makes the blade go out for as long as that sound, so the light follows straight on. In Full the retraction time is yours to set, so if the blade would be dark for a while first, the light's card says so and **Match the sound** closes the gap.

You can also make a light of your own in Full by setting a layer to show **On an effect** and picking Preon or Postoff. We time the layer by the font's sound when you do, and its times are then shares of that sound. A pasted style can have a light with a set time instead, and the light's card offers **Match the sound** for that too.

> **Note:** Our lights last exactly as long as the font's sound, so a font without that sound shows no light at all. That's how ProffieOS treats the sounds themselves: no preon sound means the blade lights at once, and no postoff sound means nothing happens after the retraction. Gestures that turn the saber on skip the preon as well, unless you choose [Play the preon first](wiring.html). The [Demo room](demo-room.html) and [Presets](presets.html) say so when your style has a light and the font has no sound for it. The preview here has no font, so it gives each sound one second.

## Full: every layer

![The Style editor in Full mode, with the layer list on the left and one layer's card open](shots/clean-40.png)

On the left is the list of layers, with **Add** at the top and the reminder "Top paints over the ones below." The bottom layer is the blade itself, and that one and the ignition and retraction layer are pinned underneath the others. Those two can't be moved, hidden or removed.

Lights for before ignition or after retraction are listed apart, under **Shows on a dark blade**. They go over the ignition, because the ignition paints the blade black while it's off and would hide them. If you paste a style that has one in the wrong place, its card says so and **Move it up** fixes the order.

**Add** opens our library of ready-made parts. There are 99 of them, so they're sorted by when they show, and the buttons along the top switch between the groups: **Moving**, **One place**, **Swing**, **Tilt & twist**, **Hits**, **Lockups**, **Base blade** and **On & off**. Each part is tested and built to stack with the others. A part goes on top as a new layer, in colors that no other layer is using, so you can change one without changing the rest. A new base or ignition takes the place of the old one, and the panel says so before you pick.

Search in your own words. "Campfire", "police lights" and "melting through a door" all find something, even though no layer has those names. A search looks through every group at once. Two layers under **Hits** work for any effect you pick, and **ProffieOS templates** holds the layers that come with ProffieOS, so nothing the program can do is out of reach.

> **Tip:** The styles people love most are deep ones, often 8 to 14 layers. Layers that show at different moments never get in each other's way, so stack those freely. We'd keep it to one or two that move all the time, since more than that turns to mush.

### What, Where and When

Pick a layer and its card says in a sentence what the layer does. Most cards are split into three parts:

- **What** is the color or pattern the layer paints. You can use a plain color or choose a pattern. A switch, **Changeable on Presets without a rebuild**, makes the color a live setting, and a list lets you pick which one (base color, clash color, lockup color and so on).
- **Where** is the part of the blade the layer covers: **Whole blade**, **A spot**, **From the hilt** or **From the tip**. A spot has a **Position** (0% is the hilt, 100% the tip) and a **Width**. From the hilt and from the tip have a reach and a **Soft edge**, and Whole blade has a **Strength** (100% is solid).
- **When** is when the layer shows: **Always**, **On an effect** or **During a lockup**. Choose which effect or lockup, and how the layer **Comes in** and **Goes out**. Those times are in milliseconds, except in a light for before ignition or after retraction, where each time is a percentage of the font's sound.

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

In versions after 0.3.0, the color you pick is the color the blade shows. A lit LED looks a lot brighter than the same number does on a screen, so Hiltwright works out the LED values that look like your color and puts those in the style. Pick the orange `#ff7800` and the style code says `Rgb<255,48,0>`, because an LED at `Rgb<255,120,0>` is really gold.

The swatches work the same way round. A swatch shows how the color looks lit, so a style from an older version, or one you pasted, can show a different color in its swatch than before. The style itself hasn't changed, and neither has the blade. In **Full**, hold the mouse over a swatch to see the LED values.

A few things are still worth knowing:

- **A darker color is a dimmer blade.** An LED has no other way to be dark. For a deep red that's still bright, keep the red near the top and leave green and blue at zero, rather than picking a dark red.
- **The color is in the glow.** The middle of a bright blade goes nearly white, on a real saber as in the preview.
- **Effects fade into the blade at their edges.** A clash, blast or lockup is your color in the middle of the hit and mixes with the blade around it. Stab and Drag are your color at the tip, and **Reach** sets how far down the blade they spread.
- **Two-color patterns mix.** The blobs in Lava lamp give about half the light at any moment, so a red blade with orange blobs looks orange overall. Pulsing and Energy flow mix their colors too.

The ProffieOS stab and drag never quite reach their color at the tip (a stab gets about 57% on a level blade), so our styles use their own sizes. A style you saved in Simple before this keeps the old stab and drag until you open it in the editor and save it again.

## Describe a style

In versions after 0.3.0, you can describe a style in your own words and have ChatGPT build it for you. Press **Describe a style** at the top of the **On the blade** panel to open the [assistant](assistant.html) beside the editor, then say what you want, such as "a deep green that glows with the hum, and gold clashes". You can also ask for a change to the style you have open, or what a part of the style does. If you haven't used the assistant before, sign in with **Continue with ChatGPT** first.

The assistant builds from the same parts you find under **Add**: ChatGPT picks the parts and their colors and decides how to stack them, and Hiltwright writes the code. When no part does what you asked for, ChatGPT writes that layer itself. The assistant tries the style on a simulated blade and puts the result in the Full editor. The try-out matches what you asked about, so a swing effect is tried from a slow swing up to a hard one, and a clash is tried close up. If a word could mean two things ("unstable" is a good example), the assistant makes the likelier one and tells you how it took the word, so say so if you meant the other.

You can ask for a change to one layer too, such as "make the dark streak run faster as I raise the blade" or "slow the sparkles down". Anything that moves can speed up as you raise, lower or swing the blade. The assistant finds the layer by its name, its color and what it does, so a style with named layers is easier to talk about. Before a change goes in, Hiltwright compares the style with the one you have open and tells the assistant which layers are different.

A change goes into the style you have open as an unsaved change, and one **Undo** takes the whole of it back. A new style opens in an editor of its own, and if the one you have open isn't saved yet, you're asked about that first. Nothing is saved until you press Save or ask the assistant to. If you change the style yourself while the assistant is working, yours stays, and you can choose the assistant's version from the chat.

A style the assistant had a hand in says so in the credit when you save, such as "Yours, made with ChatGPT".

> **Note:** The assistant can make mistakes. Hiltwright checks each style it makes for the problems listed below, but only a build can say for certain that the compiler accepts the style, and colors look different on a real blade.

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
