---
title: Fonts
summary: Choose the sound fonts a saber will carry, and the voice its Fett263 menus speak in, before you choose its presets. No saber or card needed.
section: Install
order: 2
---
Step 2 is Fonts, where you choose which sound fonts the saber will carry, picking them from your [font library](font-library.html). You don't need the saber or its card for this. Nothing is copied yet, since the fonts get copied to the card later, on [Card](card.html).

## Choose the fonts

![Install › Fonts: the fonts chosen for the saber, the font library, and the voice pack](shots/clean-14.png)

The page has two lists. On the left is **Fonts for (saber)**, the fonts this saber will carry. On the right is your **Font library**, with an **Add** button beside each font.

Each chosen font shows where it stands:

- **On the card**: the saber's card already has the font. This only shows once the card has been read.
- **Copied at install**: the font is in your library, and Hiltwright will copy it to the card.
- **Missing**: the card was read and doesn't have the font.
- **Not in the library**: Hiltwright has no copy to put on the card, so add the font to the library.

The six free fonts that come with Hiltwright are in the library from the start.

## Add a font from this computer

Press **Add .zip** for a font package just as you downloaded it, or **Add folder** for a font folder or a folder that holds several fonts. A font you add is chosen right away, and your original is never changed.

To listen to a font or fix its details, use the [Font library](font-library.html) in the Workshop.

## Fonts the presets use

Every font a preset names counts as chosen. Press the X beside a font to take the font off the list. If a preset plays that font, Hiltwright says which presets go with the font and asks first: take off the font and its presets, choose another font for them on [Presets](presets.html), or keep the font. A preset that only takes a few sounds from the font stays, without those sounds.

This changes the list for the next install. Nothing on the saber or its card changes until then.

Choosing a font doesn't make a preset for it. After choosing a batch, **Add a preset for each new font** on [Presets](presets.html) makes one preset per font in one go.

If you name a font on Presets that isn't in the list, the font gets added.

## Fonts already on the card

Once the saber's card has been read, **Also on the card** lists the fonts that are on the card but not on your list, such as the ones a saber shipped with. **Add** puts one on the list, and the fonts you leave stay on the card and do no harm (they only take up space).

With the card in a card reader, **Back up and remove…** takes fonts off the card. Each font is copied to your font library on this computer and checked before it's removed, so you can always put it back. See [Remove fonts from the card](fonts-and-sd.html#remove-fonts-from-the-card).

To set a saber up from nothing, take every font off the list, choose the ones you want, and add a preset for each on [Presets](presets.html). Removing the old fonts from the card is optional, and handy when the card is nearly full.

## The voice pack

With the Fett263 controls, the saber speaks its menus from a voice pack in the card's `common` folder. Below the fonts, the **Voice pack** panel shows the voice this saber will have and the state of the pack on its card:

- **Version 2 on the card**: the card's pack works.
- **Missing**, or an older version: the saber speaks an error on every preset change until the card has a version 2 pack.
- **Mixed with an old pack**: an older pack's files sit beside the new one's, and the saber says "error in font directory" on every preset change.
- **Card not read**: plug the saber in, or put its card in a card reader, and press **Look again**.

Choose another voice from the list to change the voice. Like the fonts, the pack goes on the card in the trip on [Card](card.html), and that trip also fixes a pack that's missing, too old or mixed (the note's **Fix it on the card** button takes you there). With no voice chosen, the one that comes with Hiltwright is put on only when the card has no working pack.

## What happens next

Press **Presets** on the **Next** card, in the bottom right corner. The button stays off until at least one font is chosen.

> **Note:** This page chooses, and copies nothing to the card. To put a font on the card of a saber that's already installed, without a new install, use [Live › Card](fonts-and-sd.html).

Next: [Presets](presets.html).
