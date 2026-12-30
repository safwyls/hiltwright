---
title: Assistant
summary: Ask about any page in your own words, or have presets, fonts and styles set up for you, on your own ChatGPT plan.
section: Getting started
order: 5
---
In versions after 0.3.0, the **Assistant** button in the top bar opens a chat beside the page you're on. You can ask what something means, or say what you want done and have the assistant do it. The assistant is ChatGPT working through Hiltwright on your own ChatGPT plan, and Hiltwright charges nothing for it. Everything the assistant does can also be done by hand on the pages, so you never need an account to use Hiltwright.

## Open the assistant and sign in

1. Press **Assistant** in the top bar. In a smaller window the sidebar shrinks to its icons to make room for the chat.
2. Press **Continue with ChatGPT** and sign in with your browser. OpenAI asks whether Hiltwright may use your ChatGPT plan, and the assistant can't answer without that. OpenAI decides which plans and workspaces can be used this way, and the chat says so if yours can't.
3. Press one of the suggestions, or type a message and press Enter (Shift and Enter starts a new line).

The chat stays with you as you move from page to page, and the suggestions change to fit the page. Closing the chat keeps the conversation for when you open it again. **New chat** starts over, and closing Hiltwright ends the conversation. The assistant is put away while the guided tour runs.

## Ask about the page you're on

The assistant knows which page is open and how far your saber's setup has got, so "what does this warning mean?" or "what should I do next?" is enough. Answers about Hiltwright come from these docs, in the version that shipped with your copy, and the assistant can read the words on the page to answer about something you're looking at.

## Ask to be shown something

Say "show me" or "find me" and the assistant takes you there instead of only naming it. For example:

- "Find me a style like Kylo Ren's" scrolls to the style on the Styles page, selects it and puts a ring around it.
- "Show me a style that answers a swing" in the [Demo room](demo-room.html) turns the panel to **Blade**, picks the style and ignites the saber. A style that answers to swinging, tilting or twisting is then moved for you, so you see what it does. Press on the saber at any time to take over.
- "Show me a style like Obi-Wan's" puts a blue blade on the saber in the Demo room, with the slight flicker the blades have in the films. The well-known film sabers are found by whose they are, in their own color. Ask for a steady one if you'd rather not have the flicker.
- "Let me hear my Starlight font" plays the font in the Demo room, and so does "pick a deep and aggressive font", which goes by how your fonts sound.
- "Which preset uses Starlight?", "where are the themes?" and "show me the clash layer" work the same way on their pages, and so does asking for any button, tab or setting by name.

The assistant stays on the page you have open when that page can show what you asked for, and says so when another page had to be opened.

### Find a font by its sound

Hiltwright measures the hum, the clashes and the ignition of every font in your library, and of the fonts that come with the app. That gives the assistant something to go by for words like deep, bright, smooth, crackling, calm or aggressive. The measuring happens on your computer and takes a second or two the first time.

A measurement isn't a pair of ears, so listen to the font before you choose it. When none of your fonts is really what you asked for, the assistant plays the nearest one and says what it lacks. A name, a maker or a word from your own notes still finds a font too.

### Colors on a lit blade

A blade glows, so a color looks brighter and paler on a lit saber than on a screen. The assistant picks a color for how it should look lit, and Hiltwright works out the LED values that come closest. The color fields show the lit color too, so what you see there is what the blade does. The one difference is a dark color, where the assistant keeps the blade brighter than you asked so it doesn't end up too dim. Pick a dark color yourself and you get exactly that. The assistant leaves a color you set yourself as it is, unless you ask for a change.

### What showing leaves alone

The ring goes when you click, or by itself after a while. Showing something never changes your setup. On [Live › Presets](live-presets.html) the assistant only points at a preset, since picking one there would switch the saber, and it only points at a saber or a theme too.

## Have the assistant do something

Say what you want in your own words. For example:

- "Make a preset for each of my fonts", or rename, reorder, copy and remove presets.
- "Give each preset a style that suits its font", or "make every clash gold".
- "Add my Starlight font to this saber and use the Butler voice pack."
- "Is there anything I should fix before I build?"
- "Turn the volume down a little" on the saber that's plugged in.
- "Set up a saber called Kestis", for one that hasn't arrived yet.
- "Make me a deep green blade with gold clashes." See [Describe a style](style-editor.html#describe-a-style).

A change to a saber's setup is made at once, and the chat says what changed with an **Undo** beside it. If you've changed the setup again since, Undo says so and leaves your later change alone. **Stop** ends what the assistant is doing, and anything already done stays done.

## What the assistant asks about first

Two kinds of change wait for your yes in the chat:

- Anything sent to a saber that's plugged in, such as a preset, a style, the volume or igniting the blade.
- Saving over a style you've saved before.

The chat says exactly what will change, and **Not now** leaves everything as it was. Hiltwright keeps a copy of the saber's presets before changing them, so you can go back with History on [Live › Presets](live-presets.html).

## What stays yours

The assistant can't do any of these:

- confirm your wiring, or choose the board and pins;
- build, install or put back firmware, or install the driver;
- copy to a card, or delete from one;
- remove a saber, a style or a font.

A mistake in one of those can damage hardware or lose files, and confirming the wiring only means something when a person has checked it against the installer's notes. If you ask for one of them, the assistant opens the right page and puts a ring around the button to press.

> **Note:** The assistant can make mistakes, so read what it changed before you build. Hiltwright checks the setup itself before every build, whoever made the changes.

## Usage and limits

Each message counts towards your ChatGPT usage, and one that needs several steps counts for more. **Manage usage** under the chat opens the ChatGPT page that shows how much you've used and lets you set a limit for Hiltwright. If you reach a limit, the chat says so. If your account has more than one model, choose which one answers under the message box.

You can sign out on the [Settings](settings.html#assistant) page.

## What is sent to OpenAI

Nothing is sent before you sign in, and after that only when you send a message. Each message gives OpenAI:

- what you typed;
- the page you're on, and any error the connection shows;
- your saber's name, its board, ProffieOS version, battery and blades, the preset it's on, and how far each Install step has got;
- the name of another saber, if a different one is plugged in;
- the name, layer names and code of the style in the style editor, if one is open;
- a random session number, new each time Hiltwright starts, so OpenAI can find what it already read and count less of it towards your usage.

If an answer needs more, the assistant looks it up and sends that too: the words on the page, the names of your sabers, your presets with their fonts, tracks and styles, your font library with each font's maker, your notes and how the font measured (such as "deep hum, hard clashes"), your styles and their code, and pictures and measurements of a style on the simulated blade.

Serial numbers, folder names, your email address and the sound files themselves are never sent by Hiltwright. The messages go straight from your computer to OpenAI, so we never see any of it. OpenAI's own terms and your ChatGPT settings decide what happens to the messages there.
