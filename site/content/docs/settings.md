---
title: Settings and About
summary: Pick the app's theme, favourites first and beta updates, and see the version, the license, the source and updates.
section: Tools
order: 1
---
The **Tools** part of the sidebar has two pages. **Settings** holds your own choices for the app that aren't about any one saber, and **About** is about the app itself. This page covers both.

## Settings

The settings are in tabs by subject: **Appearance**, **Fonts**, **Assistant** and **Updates**. Settings opens on the tab you used last.

### Appearance

**Appearance** has the themes, and choosing one changes how every page looks. The choice is saved, and each theme shows a short description and a row of its colors. The theme used to be on the About page.

> **Note:** While the guided tour runs, nothing is saved, so the themes are shown but can't be chosen. Pick one after the tour.

![The Settings page with its themes](shots/clean-48.png)

### Fonts

- **Show favourite fonts first** puts the fonts you've hearted in the [Font library](font-library.html) at the top wherever you choose a font: a preset's font picker, the library list on Install › Fonts, and the demo room. The switch is off unless you turn it on.

### Assistant

Versions from 0.4.0 on have an **Assistant** tab for the ChatGPT account the [assistant](assistant.html) uses. Signed out, the tab has the **Continue with ChatGPT** button. Signed in, the tab shows the account, with **Manage usage** (which opens the ChatGPT usage page) and **Sign out**. If your computer has no safe place to store the sign-in, a note says that you stay signed in only until Hiltwright closes.

### Update choices

The **Updates** tab has two switches. The updates themselves, with **Check now** and the download, are on the [About page](#updates).

- **Check for updates when Hiltwright starts** is the same switch as the one on About, so changing one changes both.
- **Get beta updates** chooses which updates you're offered. With the switch on, Hiltwright offers the newest version, beta or full release; with it off, full releases only. Betas are early versions with the newest features, and they can have rough edges. Turning betas off never takes you back to an older version: you get the next full release newer than the one you have. Until you choose, a beta copy gets betas and a full-release copy doesn't.

On a Mac, both switches work from 0.4.1 on. Before that, the Mac app didn't check for updates at all.

## About

The **About** page shows the version you're running and the license: GPL-3.0-or-later. The About page has **Show the licence** and **Show the third-party notices** buttons, plus **Open the source**, which opens the source code of this exact build on GitHub. The page also says that Hiltwright's own styles were composed from ProffieOS building blocks, taking ideas only from public style descriptions.

![The About page with the version, license and source link](shots/clean-49.png)

The version is also at the bottom right of the window, in the bar along the bottom, with the update chip beside it.

### Updates

Versions from 0.2.0-beta.3 on have a working **Updates** panel on the About page. 0.2.0-beta.1 has none, and the one in 0.2.0-beta.2 can't check, so if you're on either, install the latest version by hand once, over the old one. A beta copy is offered the newest release, beta or full; from 0.2.0 on, a copy is offered only full releases, unless you turn on **Get beta updates** on the Updates tab of Settings (from 0.3.0).

- **Check for updates when Hiltwright starts** is on unless you turn it off. With the setting on, Hiltwright asks GitHub for its list of releases a little after it starts, and every few hours while it's open. The check sends nothing about you or your sabers (GitHub sees your internet address, as with any web page). A check that fails by itself says nothing, and being offline isn't an error.
- **Check now** checks right away, whether the setting is on or off, and says what it found: "You have the latest version", or "Could not check:" and why.
- When a newer version is out, the panel says "Version ... is available", and a small chip beside the version, in the bar along the bottom of the window, says so too. Nothing is downloaded until you press **Download version ...** on About, or the chip itself, and the panel shows how far the download has got (pressing the chip while it downloads opens About).
- **Restart to update** closes Hiltwright, runs the installer and opens Hiltwright again, and your sabers, styles and fonts are kept. Once the download is done, the chip says **Restart to update** and does the same when pressed. **Restart to update** waits while a build, a firmware install, a **Put back** or a copy to the card is running, and while the saber's card is borrowed, and says what to wait for: on About, or on the chip, which then opens About. Quitting Hiltwright never installs an update by itself.

**On a Mac**, Hiltwright looks for newer versions the same way from 0.4.1 on, but you put each one in place yourself, since macOS only lets signed apps update themselves and Hiltwright isn't signed. When a newer version is out, press **Open the download page** on About, or the chip. The page opens in your browser: the [download page](../download.html) for a full release, or the beta's own page on GitHub, since the download page only has full releases. Download the disk image for your Mac, quit Hiltwright, and drag the new app to Applications over the old one. macOS asks you to allow the new app the first time (the [install guide](install.html#9-on-a-mac) says how), and your sabers, styles and fonts are kept.

Nothing about updates shows or runs during the guided tour.
