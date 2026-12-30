# Hiltwright install guide

Hiltwright isn't signed yet, so Windows will warn you along the way. This guide takes you from the download to your first firmware install.

On a Mac? Start at [section 9](#9-on-a-mac), which covers the macOS warning.

## Before you start

You need:

- Windows 10 or 11, 64-bit. Windows in S mode isn't supported, since S mode can only run Microsoft Store apps. Microsoft says you can leave S mode for free, but you can't go back.
- A Proffieboard V2.2 or V3.
- A USB data cable (some cables only charge).
- About 2.5 GB of free disk space. The first-run setup downloads about 360 MB and uses about 1.9 GB.
- The installer is about 255 MB.

## 1 Download

1. Open https://github.com/safwyls/hiltwright/releases/latest for the newest full release. Betas are on https://github.com/safwyls/hiltwright/releases, marked **Pre-release**.
2. Download `Hiltwright-<version>-setup.exe`, such as `Hiltwright-0.4.0-setup.exe`.

## 2 Windows warnings when you run the installer

The installer installs for your account only, and doesn't ask for administrator approval.

**Browser.** Edge and Chrome flag the download and ask whether to keep the file, so choose to keep it. The exact words differ between browsers and versions; look for **Keep**, sometimes under a **…** or arrow menu beside the download.

**Unblock.** Windows marks downloaded files, and you can clear the mark like this:

1. Right-click the installer and choose **Properties**.
2. On the **General** tab, tick **Unblock**.
3. Choose **OK**.

If you don't see **Unblock**, the file isn't marked and you can go on.

**SmartScreen.** Double-click the installer, and you may see "Windows protected your PC".

1. Choose **More info**.
2. Choose **Run anyway**.

If there's no **Run anyway** button, read the next section.

## 3 Smart App Control

Check this before you download. Smart App Control is on some Windows 11 PCs, and when Smart App Control is **On**, it blocks both the Hiltwright installer and the installed app, since Hiltwright isn't signed. There's no **Run anyway** choice, and Microsoft says there's no way to allow one app.

To check:

1. Open **Windows Security**.
2. Choose **App & browser control**.
3. Choose **Smart App Control settings**.
4. The setting reads **On**, **Evaluation** or **Off**.

- **Off:** nothing to do. Carry on.
- **Evaluation:** Smart App Control is only watching, and may switch itself to **On** or **Off** later.
- **On:** the installer is blocked, and so is the app itself. Windows says: "We blocked … because we could not verify its publisher to confirm it was safe to run. This app has been blocked to help protect your device and data."

If yours is **On**, you have two choices:

- Use another PC for Hiltwright.
- Turn Smart App Control off: on the same screen, choose **Off**. This lowers the protection of your PC for every app. On current Windows 11 you can choose **On** again later, but on older versions you can't turn Smart App Control back on without resetting Windows, so check that **On** can still be chosen on your PC and read Microsoft's page first: https://support.microsoft.com/topic/what-is-smart-app-control-285ea03d-fa88-4d56-882e-6698afdb7003

![Smart App Control settings in Windows Security, with On, Evaluation and Off](images/smart-app-control.png)

Turning Smart App Control off only for the install isn't enough. The installed app is unsigned too, and with Smart App Control turned back on, Windows blocks Hiltwright when you open it (we tested this on our own PC), so Smart App Control has to stay off for as long as you use Hiltwright.

All of this comes from Hiltwright being unsigned. A signed build wouldn't be blocked, and there isn't one yet.

## 4 First run: the one-time setup download

1. Open Hiltwright.
2. Go to the **Build** page and find **Compiler**. The Compiler step says "one-time download".
3. Choose **Download and install**.
4. Wait while setup downloads about 360 MB, checking each file before using it.
5. When the Compiler step says ProffieOS is ready, setup is done.

Setup gets arduino-cli and the ProffieOS source from GitHub, and the Proffieboard board support (with the compiler and dfu-util) from the ProffieOS author's package index.

Setup installs to `C:\ProgramData\Hiltwright`. If that folder isn't available, setup uses a short folder in your own profile instead. Only administrators and your account can change the folder.

If setup says there isn't enough space, free some up and choose **Try again**.

On a fast connection, setup takes about a minute.

## 5 The one Windows approval to expect

Your first install needs a one-time bootloader driver, so Windows asks for administrator approval once.

1. Plug in your saber with the USB data cable.
2. Put the board in bootloader mode if Hiltwright asks: hold BOOT, tap RESET, then release BOOT.
3. During the install, the **Build** page stops at "Windows needs a driver". Choose **Install the driver**.
4. Hiltwright downloads a 3 MB installer from the ProffieOS author, checks it, and starts it.
5. Choose **Yes** when Windows asks for approval.
6. Leave the saber plugged in, and the install carries on by itself.

If you choose **No**, the driver isn't installed and you won't be able to flash.

## 6 If antivirus flags something

Unsigned files are sometimes flagged by mistake. If Defender or another antivirus blocks or removes a file:

1. Don't turn your antivirus off.
2. Note the file name and the warning.
3. Tell us (section 8).
4. You can also submit the file to Microsoft at https://www.microsoft.com/wdsi/filesubmission. Say the file is a false positive.

## 7 Newer versions

0.2.0-beta.1 and 0.2.0-beta.2 can't update themselves. If you're on either, install the latest version by hand, once: download the installer and run it, as in sections 1 and 2. The new version installs over the old one, and your sabers, styles, fonts and backups are kept.

A beta is offered the newest release, beta or full, and from 0.2.0 on, Hiltwright is offered only full releases. From 0.3.0, the **Get beta updates** switch on the **Updates** tab of Settings chooses: with the switch on, Hiltwright is offered betas too, and with it off, full releases only.

From 0.2.0-beta.3 on, Hiltwright looks for newer versions by itself:

- A little after Hiltwright starts, and every few hours while it's open, it asks GitHub for Hiltwright's list of releases. The check sends nothing about you or your sabers (GitHub sees your internet address, as with any web page).
- When a newer version is out, a small chip under the version in the sidebar says "Version ... is available". Nothing is downloaded yet.
- On the **About** page, press **Download version ...**. You can keep working while the update downloads.
- Press **Restart to update**. Hiltwright closes, the installer runs, and Hiltwright opens again. Hiltwright won't restart while a build, a firmware install, a **Put back** or a copy to the card is running, or while the saber's card is borrowed, and says what to wait for.
- To stop the checks, turn off **Check for updates when Hiltwright starts** on the About page. **Check now** still works.

That's how it goes on Windows. On a Mac, Hiltwright tells you about a newer version from 0.4.1 on, and you put the new one in place yourself (section 9).

The browser warning and the **Unblock** step in section 2 are only for installers you download in a browser, since an update Hiltwright downloads itself doesn't carry the mark. Smart App Control still has to stay off, though (section 3).

## 8 Where to report a problem

1. In Hiltwright, press **Save diagnostics**. Hiltwright saves a file on your PC and sends nothing.
2. Open https://github.com/safwyls/hiltwright/issues
3. Describe what happened and which step you were on.
4. Attach the diagnostics file.

## 9 On a Mac

The Mac app isn't signed with an Apple certificate, so macOS refuses to open the app the first time. The download is fine, and you only have to allow the app once.

You need macOS 13 or later, on a Mac with Apple silicon or an Intel chip.

**Download.** The disk images are on the same release as the Windows installer, and on the [download page](https://www.hiltwright.com/download.html): `Hiltwright-<version>-mac-arm64.dmg` for Apple silicon, and `Hiltwright-<version>-mac-x64.dmg` for Intel. Not sure which? Apple menu, About This Mac: a "Chip" line means Apple silicon, a "Processor" line means Intel.

**Open Hiltwright the first time.**

1. Open the disk image and drag Hiltwright to Applications.
2. Open Hiltwright from Applications. macOS shows a warning and won't open the app. Choose **Done**, not **Move to Trash**.
3. Open **System Settings**, choose **Privacy & Security**, and scroll down to the line about Hiltwright being blocked.
4. Press **Open Anyway**, and confirm when macOS asks.

After that, Hiltwright opens like any other app.

**If macOS says the app is damaged, or there's no Open Anyway button.** The app is intact, macOS shows that message for the mark it puts on downloads. Open Terminal (in Applications, Utilities), run this, then open Hiltwright again:

```
xattr -dr com.apple.quarantine /Applications/Hiltwright.app
```

**The rest of this guide.** The one-time setup download (section 4) is the same on a Mac. A Mac needs no bootloader driver, so skip section 5.

**Newer versions.** From 0.4.1 on, Hiltwright looks for newer versions on a Mac too, and says so with the same small chip and on the **About** page. macOS only lets signed apps update themselves, so you put the new version in place by hand:

1. Press **Open the download page** on About, or the chip. The page opens in your browser. For a beta, that's the beta's own page on GitHub, with the disk images under **Assets**.
2. Download the disk image for your Mac, and quit Hiltwright.
3. Open the disk image and drag Hiltwright to Applications, over the old one.
4. Allow the new one as above, the first time you open it.

Your sabers, styles, fonts and backups are kept. 0.4.1-beta.1 and older don't look for newer versions on a Mac, so if you're on one of those, get the latest from the [download page](https://www.hiltwright.com/download.html) once.

If Hiltwright still won't open, tell us (section 8), and say which disk image you downloaded and your macOS version.

The source for each version is linked from its release notes, at the end.
