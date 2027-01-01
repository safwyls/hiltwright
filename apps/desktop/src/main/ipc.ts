// IPC surface. Every handler validates its arguments; the renderer is sandboxed and untrusted by design.

import { app, dialog, ipcMain, net, shell, BrowserWindow } from 'electron';
import { arch, release, version as osVersion } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { SABER_SHARE_EXTENSION, SABER_SHARE_MAX_BYTES, STYLE_SHARE_EXTENSION, STYLE_SHARE_MAX_BYTES, placeImportedStyles, readStyleShare, compiledColours, generateConfig, importedModel, isBank, isStyleDoc, isTreeDoc, makeSaberShare, readSaberShare, shareFonts, shareStylesToAdd, validateModel, wiringFingerprint, type PresetBank, type PresetRecord, type SaberConfigModel } from '@hiltwright/core';
import { Library, libraryPath } from './library';
import { planProblems } from './planCheck';
import { LooksStore, cleanLook, looksPath } from './looksStore';
import { BanksStore, banksPath } from './banksStore';
import { VisualizersStore, cleanOwnVisualizer, visualizersPath } from './visualizersStore';
import { readDisplayOnCard, writeDisplay } from './displayCard';
import { DEFAULT_FPS, DISPLAY_TYPES, FRAME_RATES, STARTER_VISUALIZERS, VISUALIZER_SHARE_EXTENSION, VISUALIZER_SHARE_MAX_BYTES, bmpFile, cleanDisplayCard, isPictureFile, makeVisualizerShare, pbmFile, pictureVisualizer, readVisualizerShare, type LookDef } from '@hiltwright/core';
import { Snapshots } from './snapshots';
import { lookUpWanted, portHolders, proffieBoards, proffieSerials } from './usb';
import { activeWant, wantSerial } from './serialGate';
import { readFile, rename, stat as statFile, writeFile } from 'node:fs/promises';
import { checkFontDir, checkSameCard, clearPresetsFiles, copyFont, findConfigFiles, listFonts, listTracks, lookForCards, mountedRoots, readVoicePack, ejectVolume, readFontSounds, hasFolder, removeFont } from './sd';
import { cancelSetup, chooseToolchainRoot, ensureToolchainRoot, installToolchain, plannedToolchainRoot, repairToolchainFolder, setupOnce, toolchainStatus, userBuildRoot } from './toolchain';
import { copyFontToCard, listPacks, packFont, packMeasures, packMesh, userPacksDir } from './packs';
import { inspectVoicePack, installVoicePack } from './voicePackInstall';
import { listChoices, readCatalogue, voicePackFile } from './voicePackCatalogue';
import { FontLibrary, type ImportResult } from './fontLibrary';
import { LIBRARY_PACK_EXT, WRONG_PASSPHRASE, libraryPackNeedsPassphrase } from './fontLibraryPack';
import { ContributorStore, cleanUrl, type CarriedContributor } from './contributors';
import { HiltStore } from './hilts';
import type { HiltInput, LegacyHilts } from '../shared/api';
import { buildFirmware } from './build';
import { customPropsDir, importPropFile, importPropText, readCustomProp } from './customProps';
import { onCard } from './cardQueue';
import { cleanFirmware, hexMap } from './firmwareRecord';
import { putBackCompiledColours } from './firmwareColours';
import { insideFolder } from './paths';
import { legalDir, readLegal } from './legal';
import { sourceUrl } from '../shared/about';
import { installBootloaderDriver } from './driver';
import { importXenoFont, scanXenoCard, type XenoFontInfo } from './importer';
import { writeAllowed, type KeptBuild } from './writeGuard';
import { BackupProofs, SABER_ID } from './backupProof';
import { backAfter, backupFlash, describeBootloader, driverUsable, flashTarget, leaveBootloader, listBackups, newBootloaders, rememberWrite, restoreBackup, usbState, waitFor, writeFirmware, type UsbState } from './flash';
import { logged } from './ipcLog';
import { tourGuarded, tourState } from './tourGuard';
import { JsonStore, storeProblems } from './jsonStore';
import { runLog, runLogs } from './log';
import { cleanSnapshot, composeBundle, writeBundle, type LastBuild } from './supportBundle';
import { listCrashReports, pageCrash } from './crashGuard';
import { draftStore } from './drafts';
import { linesToLog } from './downloadProgress';
import { Updates, WorkCounter, pickAutoUpdater, readBetaUpdates, saveBetaUpdates } from './updates';
import { MacReleases } from './macReleases';
import { captionOverlay, saveTheme } from './appearance';
import { DialogFolders } from './dialogFolders';
import { Assistant, readRequest } from './assistant';
import { ChatGptApi } from './chatgptApi';
import { ChatGptAuth, ChatGptError, OPENAI, endpointsFor } from './chatgptAuth';
import { systemSealer } from './sealer';
import type { AssistantEvent } from '../shared/assistant';
import { WORK_CHANNELS, type BusyFacts, type UpdateState, type WorkKind } from '../shared/updates';
import type { FontLibraryStatus, FontMeasures, JobEvent } from '../shared/api';
import type { FirmwareManifest } from '@hiltwright/core';
import type { SaberIdentity, SaberPatch, SaberRecord } from '../shared/api';
import { rememberSerials } from './redact';

// Every serial number main is told of or finds is handed to the redactor, so the log and the diagnostics file show
// only its last four characters (issue #24).
function seenSaber<T extends SaberRecord | SaberRecord[]>(r: T): T {
  const list: SaberRecord[] = Array.isArray(r) ? r : [r as SaberRecord];
  for (const s of list) rememberSerials(s.identity.usbSerial, s.bootloader?.serial, ...(s.cards ?? []).map((c) => c.serial));
  return r;
}
function seenUsb<T extends UsbState>(u: T): T {
  rememberSerials(...u.runtimeSerials, ...u.bootloaders.map((b) => b.serial));
  return u;
}

function str(v: unknown, max = 200): string {
  if (typeof v !== 'string' || v.length > max) throw new Error('Expected a short string');
  return v;
}

function presets(v: unknown): PresetRecord[] {
  if (!Array.isArray(v) || v.length > 200) throw new Error('Expected a preset list');
  return v.map((p) => {
    const o = p as Partial<PresetRecord>;
    return {
      font: str(o.font ?? '', 500), track: str(o.track ?? '', 500), name: str(o.name ?? '', 500),
      styles: Array.isArray(o.styles) ? o.styles.map((s) => str(s, 2000)) : [],
      variation: Number.isFinite(o.variation) ? Number(o.variation) : 0,
    };
  });
}

function identity(v: unknown): SaberIdentity {
  const o = (v ?? {}) as Partial<SaberIdentity>;
  const s = (x: unknown) => (typeof x === 'string' ? x.slice(0, 200) : null);
  return {
    usbSerial: s(o.usbSerial), configName: s(o.configName), version: s(o.version), prop: s(o.prop),
    buttons: Number.isFinite(o.buttons) ? Number(o.buttons) : null, installed: s(o.installed),
    pixelBlades: Array.isArray(o.pixelBlades) ? o.pixelBlades.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)).slice(0, 16) : [],
    bladeConfig: Number.isFinite(o.bladeConfig) ? Number(o.bladeConfig) : null,
  };
}

// Every handler goes through logged(): a request that fails is written to the run log before the page sees it. And
// through tourGuarded(): while the guided tour runs, only requests that read are let through (tourGuard.ts). A long job
// (shared/updates.ts WORK_CHANNELS) is counted while it runs, so Restart to update can wait for it.
type IpcHandler = Parameters<typeof ipcMain.handle>[1];
const work = new WorkCounter();
function handle(channel: string, fn: IpcHandler, quietDuringTour?: IpcHandler): void {
  fn = work.wrap(WORK_CHANNELS[channel], fn);
  ipcMain.handle(channel, logged(channel, tourGuarded(channel, fn, quietDuringTour)));
}

/** The page's half of what is running, checked again here before a restart to update. */
function busyFacts(v: unknown): BusyFacts {
  const o = (v ?? {}) as { work?: unknown; cardShared?: unknown };
  const kinds: WorkKind[] = ['build', 'install', 'restore', 'copy', 'share', 'setup', 'driver'];
  return { work: Array.isArray(o.work) ? o.work.filter((k): k is WorkKind => kinds.includes(k as WorkKind)) : [], cardShared: o.cardShared === true };
}

export function registerIpc(): void {
  const userData = app.getPath('userData');
  // File dialogs open where their kind of dialog last was (dialogFolders.ts says why the app keeps this itself).
  const dialogFolders = new DialogFolders(join(userData, 'dialog-folders.json'));
  const openDialog = async (kind: string, options: Electron.OpenDialogOptions): Promise<Electron.OpenDialogReturnValue> => {
    const r = await dialog.showOpenDialog({ ...options, defaultPath: dialogFolders.start(kind) ?? options.defaultPath });
    if (!r.canceled && r.filePaths[0]) await dialogFolders.remember(kind, r.filePaths[0]);
    return r;
  };
  const library =new Library(libraryPath(userData));
  const snapshots = new Snapshots(userData);
  void library.list().then(seenSaber, () => undefined);
  // 0.3.1-beta.6 saved firmware records without the colours their build compiled in: Hiltwright then showed each look's
  // placeholder colours, and the next build would have compiled none. Put them back from the installed build's config.
  void putBackCompiledColours(library, userBuildRoot(), (line) => console.log(line))
    .catch((err) => console.log(`[library] putting back compiled colours failed: ${String(err)}`));

  handle('library:list', () => library.list().then(seenSaber));
  handle('library:upsert', (_e, input: unknown) => {
    const o = (input ?? {}) as Record<string, unknown>;
    const ex = (o.expect ?? null) as { id?: unknown; configName?: unknown } | null;
    rememberSerials(typeof (o.identity as { usbSerial?: unknown } | undefined)?.usbSerial === 'string' ? (o.identity as { usbSerial: string }).usbSerial : null);
    return library.upsert({
      identity: identity(o.identity), presets: presets(o.presets ?? []),
      fonts: Array.isArray(o.fonts) ? o.fonts.map((f) => str(f, 200)) : [],
      tracks: Array.isArray(o.tracks) ? o.tracks.map((t) => str(t, 500)) : [],
      ...(typeof o.name === 'string' ? { name: str(o.name) } : {}),
      ...(o.cardMissing === true ? { cardMissing: true } : {}),
    }, ex && typeof ex === 'object' ? { id: str(ex.id, 40), configName: str(ex.configName, 200) } : null);
  });
  handle('library:rename', (_e, id: unknown, name: unknown) => library.rename(str(id, 40), str(name, 80)));
  handle('library:plan', (_e, name: unknown, model: unknown) => { const errors = planProblems(model as SaberConfigModel); if (errors.length) throw new Error(errors[0]); return library.plan(str(name, 80), model as SaberConfigModel); });
  handle('library:adopt', (_e, plannedId: unknown, targetId: unknown) => library.adopt(str(plannedId, 40), str(targetId, 40)));
  handle('library:noteBootloader', (_e, id: unknown, seen: unknown) => {
    const o = (seen ?? {}) as { serial?: unknown; flashBytes?: unknown };
    rememberSerials(typeof o.serial === 'string' ? o.serial : null);
    return library.noteBootloader(str(id, 40), { serial: typeof o.serial === 'string' ? o.serial : null, flashBytes: Number(o.flashBytes) });
  });
  handle('library:remove', (_e, id: unknown) => library.remove(str(id, 40)));
  handle('library:linkCard', (_e, id: unknown, card: unknown) => {
    const c = (card ?? {}) as { serial?: unknown; label?: unknown };
    rememberSerials(typeof c.serial === 'string' ? c.serial : null);
    return library.linkCard(str(id, 40), { serial: str(c.serial, 16), label: typeof c.label === 'string' ? c.label : null });
  });
  handle('library:unlinkCard', (_e, id: unknown, serial: unknown) => library.unlinkCard(str(id, 40), str(serial, 16)));
  handle('library:update', (_e, id: unknown, patch: unknown) => {
    const p = (patch ?? {}) as Record<string, unknown>;
    const out: SaberPatch = {};
    if ('model' in p) out.model = p.model === null ? null : model(p.model);
    if ('firmware' in p) {
      if (p.firmware === null) out.firmware = null;
      else out.firmware = cleanFirmware(p.firmware);
    }
    if ('presets' in p) out.presets = presets(p.presets);
    return library.update(str(id, 40), out);
  });

  const looksStore = new LooksStore(looksPath(userData));
  // One shape check for a style, the same one the store applies when it reads its file back.
  const look = (v: unknown): LookDef => { const l = cleanLook(v); if (!l) throw new Error('Expected a style'); return l; };
  // Preset banks: checked for shape, then kept as given (names and font paths are the owner's own text).
  const banksStore = new BanksStore(banksPath(userData));
  const bank = (v: unknown): PresetBank => { if (!isBank(v) || !/^bank_[a-z0-9]{1,40}$/.test(v.id)) throw new Error('Expected a preset bank'); return { id: v.id, name: str(v.name, 120), updated: str(v.updated ?? new Date().toISOString(), 40), presets: v.presets.slice(0, 200).map((p) => ({ name: str(p.name, 120), font: str(p.font, 200), track: str(p.track, 300), looks: Object.fromEntries(Object.entries(p.looks).filter(([r, id]) => ['main', 'crystal', 'accent', 'side', 'motor'].includes(r) && typeof id === 'string').map(([r, id]) => [r, str(id as string, 80)])), ...(p.lookArgs ? { lookArgs: Object.fromEntries(Object.entries(p.lookArgs).filter(([r, a]) => ['main', 'crystal', 'accent', 'side', 'motor'].includes(r) && typeof a === 'string').map(([r, a]) => [r, str(a as string, 2000)])) } : {}) })) }; };
  handle('banks:list', () => banksStore.list());
  handle('banks:save', (_e, b: unknown) => banksStore.save(bank(b)));
  handle('banks:remove', (_e, id: unknown) => banksStore.remove(str(id, 80)));
  // The owner's own display visualizers: checked and rebuilt before they are kept.
  const visualizersStore = new VisualizersStore(visualizersPath(userData));
  handle('visualizers:list', () => visualizersStore.list());
  handle('visualizers:save', (_e, v: unknown) => { const clean = cleanOwnVisualizer(v); if (!clean) throw new Error('Expected a display visualizer'); return visualizersStore.save(clean); });
  handle('visualizers:remove', (_e, id: unknown) => visualizersStore.remove(str(id, 80)));
  // To a file, by id: ours or the owner's. A Hiltwright file (core's display/share.ts) holds any number, with all that
  // the editor needs. A BMP or a PBM is one visualizer's finished frames.
  handle('visualizers:exportFile', async (_e, ids: unknown, as: unknown, fps: unknown) => {
    if (!Array.isArray(ids) || !ids.length || ids.length > 1000) throw new Error('Expected the visualizers to export');
    if (as !== VISUALIZER_SHARE_EXTENSION && as !== 'bmp' && as !== 'pbm') throw new Error('Expected a kind of file');
    const all = new Map([...STARTER_VISUALIZERS, ...(await visualizersStore.list())].map((v) => [v.id, v]));
    const chosen = [...new Set(ids)].map((id) => { const v = all.get(str(id, 80)); if (!v) throw new Error('That visualizer is not here any more.'); return v; });
    if (as !== VISUALIZER_SHARE_EXTENSION && chosen.length !== 1) throw new Error('An image file holds one visualizer.');
    const rate = FRAME_RATES.find((r) => r === fps) ?? DEFAULT_FPS;
    const d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const stem = chosen.length === 1 ? chosen[0].name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').trim() || 'Visualizer' : `Hiltwright visualizers ${day}`;
    const kind = { hwviz: 'Hiltwright visualizers', bmp: 'BMP image', pbm: 'PBM image' }[as];
    const r = process.env.HILTWRIGHT_DIALOG_FILE ? { canceled: false, filePath: process.env.HILTWRIGHT_DIALOG_FILE } : await dialog.showSaveDialog({ title: chosen.length === 1 ? `Export ${chosen[0].name}` : 'Export your visualizers', defaultPath: join(dialogFolders.start('visualizerShare') ?? app.getPath('documents'), `${stem}.${as}`), filters: [{ name: kind, extensions: [as] }] });
    if (r.canceled || !r.filePath) return null;
    if (!process.env.HILTWRIGHT_DIALOG_FILE) await dialogFolders.remember('visualizerShare', r.filePath);
    const data = as === 'bmp' ? bmpFile(chosen[0], DISPLAY_TYPES[0], rate) : as === 'pbm' ? pbmFile(chosen[0], DISPLAY_TYPES[0], rate) : JSON.stringify(makeVisualizerShare(chosen, app.getVersion()), null, 2);
    await writeFile(`${r.filePath}.part`, data);
    await rename(`${r.filePath}.part`, r.filePath);
    console.log(`[visualizers] exported ${chosen.length} to ${basename(r.filePath)}`);
    return { file: r.filePath, count: chosen.length, fps: rate };
  });
  handle('visualizers:importFile', async (_e, fps: unknown) => {
    const pictures = ['bmp', 'pbm'];
    const r = process.env.HILTWRIGHT_DIALOG_FILE ? { canceled: false, filePaths: [process.env.HILTWRIGHT_DIALOG_FILE] } : await openDialog('visualizerShare', { title: 'Import visualizers', properties: ['openFile'], filters: [{ name: 'Visualizers and pictures', extensions: [VISUALIZER_SHARE_EXTENSION, ...pictures] }, { name: 'Hiltwright visualizers', extensions: [VISUALIZER_SHARE_EXTENSION] }, { name: 'BMP and PBM pictures', extensions: pictures }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const file = r.filePaths[0];
    if ((await statFile(file)).size > VISUALIZER_SHARE_MAX_BYTES) throw new Error(`${basename(file)} is far bigger than a visualizers file should be.`);
    const bytes = await readFile(file);
    // By what is in it, not its name: a BMP or a PBM becomes a visualizer that plays the file's frames (core's picture.ts).
    if (isPictureFile(bytes)) {
      const rate = FRAME_RATES.find((x) => x === fps) ?? DEFAULT_FPS;
      let made: ReturnType<typeof pictureVisualizer>;
      try { made = pictureVisualizer(bytes, file, DISPLAY_TYPES[0], rate); } catch (err) { throw new Error(`${basename(file)} ${err instanceof Error ? err.message : String(err)}`); }
      const done = await visualizersStore.import([made.visualizer]);
      console.log(`[visualizers] imported ${basename(file)}: ${made.frames} frames, ${done.added.length ? 'added' : 'already here'}`);
      return { ...done, refused: 0, picture: { frames: made.frames, shown: made.shown, fps: rate } };
    }
    let raw: unknown;
    try { raw = JSON.parse(bytes.toString('utf8')); } catch { throw new Error(`${basename(file)} is not a visualizers file from Hiltwright, a BMP or a PBM.`); }
    const share = readVisualizerShare(raw), done = await visualizersStore.import(share.visualizers);
    console.log(`[visualizers] imported ${basename(file)} (from ${share.from}): ${done.added.length} added, ${done.same} already here, ${share.refused} refused`);
    return { ...done, refused: share.refused };
  });
  handle('looks:list', () => looksStore.list());
  handle('looks:add', (_e, l: unknown) => looksStore.add(look(l)));
  handle('looks:remove', (_e, id: unknown) => looksStore.remove(str(id, 80)));
  // Saving a style again also refreshes every saber plan's copy of it, so their next build compiles this version.
  handle('looks:update', async (_e, id: unknown, l: unknown) => {
    const v = look(l);
    if (v.id !== str(id, 80)) throw new Error('Style id mismatch');
    const looks = await looksStore.add(v);
    const sabersUpdated = await library.replaceLook(v);
    if (sabersUpdated) console.log(`[styles] ${v.id} saved; ${sabersUpdated} saber plan(s) now have this version`);
    return { looks, sabersUpdated };
  });
  // Styles saved from the workshop on the website, or from another copy (styleShare.ts). Each is checked as a saved
  // style is; one that fails is left out and counted.
  handle('looks:importFile', async () => {
    const r = process.env.HILTWRIGHT_DIALOG_FILE ? { canceled: false, filePaths: [process.env.HILTWRIGHT_DIALOG_FILE] } : await openDialog('styleShare', { title: 'Import styles', properties: ['openFile'], filters: [{ name: 'Hiltwright styles', extensions: [STYLE_SHARE_EXTENSION] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const file = r.filePaths[0];
    if ((await statFile(file)).size > STYLE_SHARE_MAX_BYTES) throw new Error(`${basename(file)} is far bigger than a styles file should be.`);
    let raw: unknown;
    try { raw = JSON.parse(await readFile(file, 'utf8')); } catch { throw new Error(`${basename(file)} is not a styles file from Hiltwright.`); }
    const share = readStyleShare(raw);
    const checked = share.styles.map((l) => cleanLook(l)).filter((l): l is LookDef => !!l);
    const { add, same } = placeImportedStyles(checked, await looksStore.list(), (l, n) => `${l.id.slice(0, 55)}_${n}`);
    let looks = await looksStore.list();
    for (const l of add) looks = await looksStore.add(l);
    console.log(`[styles] imported ${basename(file)} (from ${share.from}): ${add.length} added, ${same} already here, ${share.styles.length - checked.length} refused`);
    return { looks, added: add.map((l) => l.id), same, refused: share.styles.length - checked.length };
  });

  handle('snapshots:list', (_e, id: unknown) => snapshots.list(str(id, 40)));
  handle('snapshots:save', (_e, id: unknown, label: unknown, list: unknown) => snapshots.save(str(id, 40), str(label, 120), presets(list)));
  handle('snapshots:read', (_e, id: unknown, file: unknown) => snapshots.read(str(id, 40), str(file, 200)));

  handle('usb:proffieSerials', () => proffieSerials().then((l) => { rememberSerials(...l); return l; }));
  // Each board plugged in with its COM port, for the Armory: which sabers can be picked to connect to, and where.
  handle('usb:proffieBoards', () => proffieBoards().then((l) => { rememberSerials(...l.map((b) => b.serial)); return l; }));
  handle('usb:portHolders', () => portHolders());
  // Reach only this board next (the saber an install is bringing back); null lets every Proffieboard through again.
  handle('usb:wantSerial', async (_e, serial: unknown) => {
    const s = typeof serial === 'string' && /^[A-Za-z0-9]{1,40}$/.test(serial) ? serial : null;
    rememberSerials(s);
    wantSerial(s);
    if (s) await lookUpWanted();
    const found = s ? activeWant()?.ids.size ?? 0 : 0;
    console.log(`[usb] want ${s ?? 'any board'}${s ? `: ${found} interface(s) found` : ''}`);
    return found;
  });

  // SD card via a card reader. Roots must come from locate() so the renderer cannot point us at arbitrary folders.
  // Each is kept with the volume the look found in it (issue #9): a drive letter alone does not say which card it is.
  let knownRoots = new Map<string, string | null>();
  const root = (v: unknown) => { const r = str(v, 500); if (!knownRoots.has(r)) throw new Error('Unknown card'); return r; };
  // The volume a page says it read (CardInfo.volumeId), when it says: else the last look's.
  const volumeArg = (v: unknown): string | null => (typeof v === 'string' && /^[0-9A-Fa-f]{8,16}$/.test(v) ? v.toUpperCase() : null);
  // A write to a card waits its turn (cardQueue.ts, issue #6), then checks, right before writing, that the drive still
  // holds the card that was read: a card swapped in the same reader meanwhile is refused, not written (issue #9).
  const onSameCard = <T>(at: string, want: unknown, work: () => Promise<T>) => onCard(at, async () => {
    await checkSameCard(at, volumeArg(want) ?? knownRoots.get(at) ?? null);
    return work();
  });
  // `{ detailed: true }` returns the whole look (DriveLook), saying when Windows did not answer; without it, the cards
  // as before, an empty list included when it did not. A look Windows did not answer leaves the known cards as they were.
  handle('sd:locate', async (_e, opts: unknown) => {
    const look = await lookForCards();
    if (look.answered) rememberSerials(...look.cards.flatMap((c) => [c.volumeSerial, c.saberSerial]));
    console.log(`[sd] drive look: ${look.answered ? `${look.cards.length} card(s)` : 'no answer'} in ${look.ms} ms`);
    if (look.answered) knownRoots = new Map(look.cards.map((c) => [c.root, c.volumeId]));
    const detailed = !!opts && typeof opts === 'object' && (opts as { detailed?: unknown }).detailed === true;
    return detailed ? look : look.answered ? look.cards : [];
  });
  handle('sd:mounted', () => mountedRoots());
  handle('sd:listFonts', async (_e, r: unknown) => {
    const at = root(r);
    const t0 = Date.now();
    const fonts = await listFonts(at);
    console.log(`[sd] listed ${fonts.length} fonts on ${at} in ${Date.now() - t0} ms`);
    return fonts;
  });
  // Every request that changes a card waits its turn on that card (cardQueue.ts, issue #6).
  handle('sd:eject', (_e, r: unknown) => { const at = root(r); return onCard(at, () => ejectVolume(at)); });
  handle('sd:hasFolder', (_e, r: unknown, name: unknown) => hasFolder(root(r), str(name, 200)));
  // The font library: fonts the owner added, in a folder of their choosing (default userData/fonts). Where it is lives
  // in fontlibrary.json, kept by the safe store; every font library request waits until that has been read.
  interface LibSettings { root?: string; legacyDismissed?: boolean }
  const cleanLibSettings = (raw: unknown): { value: LibSettings; dropped: number } | null => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const o = raw as Record<string, unknown>;
    return { value: { ...(typeof o.root === 'string' ? { root: o.root } : {}), ...(o.legacyDismissed === true ? { legacyDismissed: true } : {}) }, dropped: 0 };
  };
  const libSettingsStore = new JsonStore<LibSettings>(join(userData, 'fontlibrary.json'), { name: 'font library location', place: 'data', empty: () => ({}), clean: cleanLibSettings });
  let libSettings: LibSettings = {};
  const defaultLibRoot = join(userData, 'fonts');
  const fontLib = new FontLibrary(defaultLibRoot, (p) => shell.trashItem(p), defaultLibRoot);
  const libReady = (async () => {
    libSettings = { ...(await libSettingsStore.read()) };
    fontLib.setRoot(process.env.HILTWRIGHT_FONT_LIBRARY || libSettings.root || defaultLibRoot);
  })();
  const saveLibSettings = (patch: Partial<LibSettings>) => libSettingsStore.update((s) => {
    for (const [k, v] of Object.entries(patch) as [keyof LibSettings, LibSettings[keyof LibSettings]][]) { if (v === undefined) delete s[k]; else (s as Record<string, unknown>)[k] = v; }
    libSettings = { ...s };
  });
  const fontHandle = (channel: string, fn: Parameters<typeof ipcMain.handle>[1]) => handle(channel, async (...args) => { await libReady; return fn(...args); });
  // Before the library there was the "font bank", a folder the owner pointed at. Offered once as something to import.
  let legacyBank: string | null = null;
  try { legacyBank = (JSON.parse(readFileSync(join(userData, 'fontbank.json'), 'utf8')) as { root?: string }).root ?? null; } catch { /* never chosen */ }
  const libStatus = async (): Promise<FontLibraryStatus> => ({ root: fontLib.root, isDefault: resolve(fontLib.root) === resolve(defaultLibRoot), missing: await fontLib.missing(), legacyBank: libSettings.legacyDismissed || !legacyBank || !existsSync(legacyBank) ? null : legacyBank });
  const folder = (v: unknown) => str(v, 120);
  const libEmit = (line: string) => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('fontlib:progress', line); };
  fontHandle('fontlib:status', () => libStatus());
  fontHandle('fontlib:list', () => fontLib.list());
  fontHandle('fontlib:detail', (_e, f: unknown) => fontLib.detail(folder(f)));
  fontHandle('fontlib:measures', async (): Promise<FontMeasures> => ({ library: await fontLib.measures(), packs: await packMeasures() }));
  fontHandle('fontlib:setMeta', (_e, f: unknown, patch: unknown) => {
    const p = (patch ?? {}) as Record<string, unknown>;
    const out: { name?: string; maker?: string; notes?: string; bundle?: string; favourite?: boolean } = {};
    if (typeof p.name === 'string') out.name = str(p.name, 120).trim() || folder(f);
    if (typeof p.maker === 'string') out.maker = str(p.maker, 120).trim();
    if (typeof p.notes === 'string') out.notes = str(p.notes, 4000);
    if (typeof p.bundle === 'string') out.bundle = str(p.bundle, 120).trim();
    if (typeof p.favourite === 'boolean') out.favourite = p.favourite;
    return fontLib.setMeta(folder(f), out);
  });
  // Contributors: font makers and look authors, with a logo and a link each. Logos the font library kept for its
  // makers before this list existed are brought over once, at start.
  const contributors = new ContributorStore(userData);
  const hilts = new HiltStore(userData);
  const contributorsReady = (async () => {
    try { await libReady; for (const l of await fontLib.legacyLogos()) if (!(await contributors.has(l.name)) && existsSync(l.file)) await contributors.setLogo(l.name, l.file); } catch (err) { console.log(`[contributors] bringing over font makers' logos: ${String(err)}`); }
  })();
  handle('contributors:list', async () => { await contributorsReady; return contributors.list(); });
  // A logo comes only from a file the owner picked in the dialog.
  handle('contributors:setLogo', async (_e, who: unknown) => {
    const name = str(who, 120);
    const r = await openDialog('logo', { title: `Choose a logo for ${name}`, properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    await contributorsReady;
    return contributors.setLogo(name, r.filePaths[0]);
  });
  // Every change waits for the start-up handover of the font library's old logos, as listing does.
  handle('contributors:clearLogo', async (_e, who: unknown) => { await contributorsReady; return contributors.clearLogo(str(who, 120)); });
  handle('contributors:setUrl', async (_e, who: unknown, url: unknown) => { await contributorsReady; return contributors.setUrl(str(who, 120), str(url, 500)); });
  // A renamed author can be given the old name's logo and link (a copy; the old name keeps its own).
  handle('contributors:copy', async (_e, from: unknown, to: unknown) => { await contributorsReady; return contributors.copyTo(str(from, 120), str(to, 120)); });
  // Opens only the link saved for that person, and only if it is still a web address, in the system browser.
  handle('contributors:open', async (_e, who: unknown) => {
    await contributorsReady;
    const stored = await contributors.urlOf(str(who, 120));
    let url: string | null = null;
    try { url = stored ? cleanUrl(stored) : null; } catch { url = null; }
    if (url && /^https?:\/\//i.test(url)) await shell.openExternal(url);
    else if (stored) console.warn(`[contributors] not opening a stored link that is not a web address: ${stored}`);
  });
  fontHandle('fontlib:remove', (_e, f: unknown) => fontLib.remove(folder(f)));
  fontHandle('fontlib:readSound', (_e, f: unknown, rel: unknown) => fontLib.readSound(folder(f), str(rel, 400)));
  fontHandle('fontlib:readFont', (e, f: unknown) => fontLib.readFont(folder(f), (file, done, total) => e.sender.send('sd:readFont:progress', { file, done, total })));
  fontHandle('fontlib:copyToCard', (e, f: unknown, r: unknown, replace: unknown, vol: unknown) => { const name = basename(folder(f)); const at = root(r); return onSameCard(at, vol, () => fontLib.copyToCard(folder(f), at, { replace: replace === true, onProgress: (done, total) => e.sender.send('sd:copy:progress', { name, done, total }) })); });
  fontHandle('fontlib:open', async (_e, f: unknown) => { await shell.openPath(f == null ? fontLib.root : join(fontLib.root, basename(folder(f)))); });
  // Adding: the owner picks .zip packages or folders; only paths the dialog returned are ever read.
  const importPicked = async (paths: string[]): Promise<ImportResult> => {
    const all: ImportResult = { added: [], skipped: [] };
    for (const p of paths) {
      try { const r = await fontLib.importFrom(p, libEmit); all.added.push(...r.added); all.skipped.push(...r.skipped); } catch (err) { all.skipped.push({ name: basename(p), why: String(err).replace(/^Error: /, '') }); }
    }
    return all;
  };
  fontHandle('fontlib:addZip', async () => {
    const r = await openDialog('fontPackages', { title: 'Add sound font packages', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Font packages', extensions: ['zip'] }] });
    return r.canceled ? null : importPicked(r.filePaths);
  });
  fontHandle('fontlib:addFolder', async () => {
    const r = await openDialog('fontFolder', { title: 'Add a font folder (or a folder of fonts)', properties: ['openDirectory', 'multiSelections'] });
    return r.canceled ? null : importPicked(r.filePaths);
  });
  // The whole library as one compressed, encrypted file, and back in on another computer (fontLibraryPack.ts).
  // Dev aid: HILTWRIGHT_DIALOG_FILE answers both dialogs, as it does for hilts.
  // `opts.folders`: only those fonts. `opts.passphrase`: lock the file with it; it is used here and kept nowhere.
  const passphraseOf = (v: unknown) => (typeof v === 'string' && v ? str(v, 1000) : undefined);
  // The locked file the owner picked, waiting for its passphrase: the page never names a path itself.
  let lockedImport: string | null = null;
  // Makers' logos and links in an export: only what is missing here is added (contributors.ts).
  const adoptMakers = async (carried: CarriedContributor[]) => { await contributorsReady; return contributors.adopt(carried); };
  fontHandle('fontlib:exportPack', async (_e, o: unknown) => {
    const opts = (o ?? {}) as { folders?: unknown; passphrase?: unknown };
    const folders = Array.isArray(opts.folders) ? opts.folders.slice(0, 5000).map((f) => folder(f)) : undefined;
    const passphrase = passphraseOf(opts.passphrase);
    const d = new Date();
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const r = process.env.HILTWRIGHT_DIALOG_FILE ? { canceled: false, filePath: process.env.HILTWRIGHT_DIALOG_FILE } : await dialog.showSaveDialog({ title: 'Export the font library', defaultPath: join(dialogFolders.start('fontExport') ?? app.getPath('documents'), `Hiltwright fonts ${folders ? `(${folders.length}) ` : ''}${day}.${LIBRARY_PACK_EXT}`), filters: [{ name: 'Hiltwright font library', extensions: [LIBRARY_PACK_EXT] }] });
    if (r.canceled || !r.filePath) return null;
    if (!process.env.HILTWRIGHT_DIALOG_FILE) await dialogFolders.remember('fontExport', r.filePath);
    return { file: r.filePath, locked: !!passphrase, ...(await fontLib.exportTo(r.filePath, libEmit, { folders, passphrase, makersFor: async (names) => { await contributorsReady; return contributors.carry(names); } })) };
  });
  // With no passphrase: ask for a file. One locked with a passphrase is kept as `lockedImport` and the page is told to
  // ask for it; called again with a passphrase, that same file is opened. A wrong passphrase asks again.
  fontHandle('fontlib:importPack', async (_e, p: unknown) => {
    const passphrase = passphraseOf(p);
    let file = passphrase ? lockedImport : null;
    if (!file) {
      lockedImport = null;
      const r = process.env.HILTWRIGHT_DIALOG_FILE ? { canceled: false, filePaths: [process.env.HILTWRIGHT_DIALOG_FILE] } : await openDialog('fontExport', { title: 'Import a font library', properties: ['openFile'], filters: [{ name: 'Hiltwright font library', extensions: [LIBRARY_PACK_EXT] }] });
      if (r.canceled || !r.filePaths[0]) return null;
      file = r.filePaths[0];
      if (await libraryPackNeedsPassphrase(file)) { lockedImport = file; return { needsPassphrase: true, name: basename(file), wrong: false }; }
      return fontLib.importPack(file, libEmit, undefined, adoptMakers);
    }
    try {
      const done = await fontLib.importPack(file, libEmit, passphrase, adoptMakers);
      lockedImport = null;
      return done;
    } catch (err) {
      if (err instanceof Error && err.message === WRONG_PASSPHRASE) return { needsPassphrase: true, name: basename(file), wrong: true };
      lockedImport = null;
      throw err;
    }
  });
  fontHandle('fontlib:importLegacy', async () => { if (!legacyBank) return null; const r = await importPicked([legacyBank]); await saveLibSettings({ legacyDismissed: true }); return r; });
  fontHandle('fontlib:dismissLegacy', async () => { await saveLibSettings({ legacyDismissed: true }); return libStatus(); });
  // Choosing a folder: refused into itself or its surroundings, clashes listed before anything moves, nothing renamed.
  // With the library folder missing there is nothing to move: the chosen folder is simply where it is now.
  fontHandle('fontlib:chooseRoot', async () => {
    const r = await openDialog('fontLibrary', { title: 'Where should the font library live?', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0] || resolve(r.filePaths[0]) === resolve(fontLib.root)) return libStatus();
    const next = r.filePaths[0];
    const missing = await fontLib.missing();
    const have = missing ? 0 : (await fontLib.list()).length;
    let move = false;
    let keepBack: string[] = [];
    if (have) {
      const plan = await fontLib.planMove(next);
      if (plan.refused) throw new Error(plan.refused);
      const ask = await dialog.showMessageBox({ type: 'question', title: 'Font library', message: `Move your ${have} font${have === 1 ? '' : 's'} to ${next}?`, detail: 'Or leave them where they are and use whatever fonts the new folder already holds.', buttons: ['Move them', 'Use the new folder as it is', 'Cancel'], defaultId: 0, cancelId: 2 });
      if (ask.response === 2) return libStatus();
      move = ask.response === 0;
      if (move && plan.clashes.length) {
        const shown = plan.clashes.slice(0, 12).join(', ') + (plan.clashes.length > 12 ? ` and ${plan.clashes.length - 12} more` : '');
        const clash = await dialog.showMessageBox({
          type: 'warning', title: 'Font library', noLink: true,
          message: `${plan.clashes.length} of your fonts have the same folder name as a font already in ${next}.`,
          detail: `${shown}.\n\nPresets find fonts by their folder name, so nothing is renamed. You can keep the ones already there and move the rest (yours stay untouched in ${fontLib.root}), or cancel.`,
          buttons: ['Keep the ones already there and move the rest', 'Cancel'], defaultId: 1, cancelId: 1,
        });
        if (clash.response !== 0) return libStatus();
        keepBack = plan.clashes;
      }
    }
    await fontLib.moveTo(next, move, libEmit, { keepBack });
    await saveLibSettings({ root: resolve(next) === resolve(defaultLibRoot) ? undefined : next });
    return libStatus();
  });
  fontHandle('fontlib:resetRoot', async () => {
    if (resolve(fontLib.root) === resolve(defaultLibRoot)) return libStatus();
    await fontLib.moveTo(defaultLibRoot, false);
    await saveLibSettings({ root: undefined });
    return libStatus();
  });
  // A font's sounds, for playing in the app, from a known card.
  handle('sd:readFont', async (e, r: unknown, fontName: unknown) => {
    const name = String(fontName);
    // A plain folder name on the card: `.` and `..` would read the card root or the folder above it.
    if (!/^[^\\/:*?"<>|]+$/.test(name) || name === '.' || name === '..') throw new Error('Bad font name');
    return readFontSounds(join(root(r), name), (file, done, total) => e.sender.send('sd:readFont:progress', { file, done, total }));
  });
  // The demo room's hilts, pack fit adjustments and scene settings, in the data folder so every build shares them.
  handle('hilts:list', () => hilts.list());
  handle('hilts:model', (_e, id: unknown) => hilts.model(str(id, 20)));
  handle('hilts:add', (_e, input: unknown, mode: unknown) => hilts.add(input as HiltInput, mode === 'keepBoth' ? 'keepBoth' : mode && typeof mode === 'object' ? { replace: str((mode as { replace?: unknown }).replace, 20) } : 'new'));
  handle('hilts:setFit', (_e, id: unknown, fit: unknown) => hilts.setFit(str(id, 20), fit));
  handle('hilts:setCreator', (_e, id: unknown, creator: unknown) => hilts.setCreator(str(id, 20), creator));
  handle('hilts:remove', (_e, id: unknown) => hilts.remove(str(id, 20)));
  handle('hilts:packFits', () => hilts.packFits());
  handle('hilts:setPackFit', (_e, packId: unknown, fit: unknown) => hilts.setPackFit(str(packId, 200), fit));
  handle('hilts:resetPackFit', (_e, packId: unknown) => hilts.resetPackFit(str(packId, 200)));
  handle('hilts:room', () => hilts.room());
  // The demo room remembers its scene by itself as it opens; during the tour that is answered without writing anything.
  handle('hilts:setRoom', (_e, patch: unknown) => hilts.setRoom((patch && typeof patch === 'object' ? patch : {}) as { scene?: unknown; chosen?: unknown }), () => hilts.room());
  // Bringing old hilts over also runs by itself as the demo room opens: during the tour it waits, adding nothing.
  handle('hilts:adopt', (_e, legacy: unknown) => hilts.adopt(legacy as LegacyHilts), () => ({ added: 0, fits: 0, skipped: 0 }));
  handle('hilts:export', async () => {
    const d = new Date();
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    // Dev aid: HILTWRIGHT_DIALOG_FILE answers this dialog (and Import's), so an offscreen run can export and import.
    const r = process.env.HILTWRIGHT_DIALOG_FILE ? { canceled: false, filePath: process.env.HILTWRIGHT_DIALOG_FILE } : await dialog.showSaveDialog({ title: 'Export hilts', defaultPath: join(dialogFolders.start('hilts') ?? app.getPath('documents'), `Hiltwright hilts ${day}.zip`), filters: [{ name: 'Zip file', extensions: ['zip'] }] });
    if (r.canceled || !r.filePath) return null;
    if (!process.env.HILTWRIGHT_DIALOG_FILE) await dialogFolders.remember('hilts', r.filePath);
    return { file: r.filePath, ...(await hilts.exportTo(r.filePath)) };
  });
  handle('hilts:import', async () => {
    const r = process.env.HILTWRIGHT_DIALOG_FILE ? { canceled: false, filePaths: [process.env.HILTWRIGHT_DIALOG_FILE] } : await openDialog('hilts', { title: 'Import hilts', properties: ['openFile'], filters: [{ name: 'Hiltwright hilt export', extensions: ['zip'] }] });
    return r.canceled || !r.filePaths[0] ? null : hilts.importFrom(r.filePaths[0]);
  });
  // A saber's setup as a file for another owner (saberShare.ts): exported from the Armory, imported as a planned saber.
  handle('library:exportShare', async (_e, name: unknown, m: unknown) => {
    const saberName = str(name, 80);
    const model = m as SaberConfigModel;
    const fileStem = saberName.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim() || 'Saber';
    const r = process.env.HILTWRIGHT_DIALOG_FILE ? { canceled: false, filePath: process.env.HILTWRIGHT_DIALOG_FILE } : await dialog.showSaveDialog({ title: `Share ${saberName}`, defaultPath: join(dialogFolders.start('saberShare') ?? app.getPath('documents'), `${fileStem}.${SABER_SHARE_EXTENSION}`), filters: [{ name: 'Hiltwright saber', extensions: [SABER_SHARE_EXTENSION] }] });
    if (r.canceled || !r.filePath) return null;
    if (!process.env.HILTWRIGHT_DIALOG_FILE) await dialogFolders.remember('saberShare', r.filePath);
    const propText = model?.prop === 'custom' && model.customProp ? await readCustomProp(customPropsDir(userData), model.customProp) : undefined;
    const share = makeSaberShare(saberName, model, app.getVersion(), propText);
    readSaberShare(JSON.parse(JSON.stringify(share))); // the same check an import makes: a damaged plan is never written
    await writeFile(`${r.filePath}.part`, JSON.stringify(share, null, 2), 'utf8');
    await rename(`${r.filePath}.part`, r.filePath);
    console.log(`[share] exported ${saberName}: ${share.model.presets.length} presets, ${share.model.looks?.length ?? 0} styles${propText ? ', a custom prop' : ''}`);
    return { file: r.filePath, presets: share.model.presets.length, styles: share.model.looks?.length ?? 0, fonts: shareFonts(share.model), customProp: share.model.customProp?.file ?? null };
  });
  handle('library:importShare', async () => {
    const r = process.env.HILTWRIGHT_DIALOG_FILE ? { canceled: false, filePaths: [process.env.HILTWRIGHT_DIALOG_FILE] } : await openDialog('saberShare', { title: 'Import a saber', properties: ['openFile'], filters: [{ name: 'Hiltwright saber', extensions: [SABER_SHARE_EXTENSION] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const file = r.filePaths[0];
    if ((await statFile(file)).size > SABER_SHARE_MAX_BYTES) throw new Error(`${basename(file)} is far bigger than a shared saber should be.`);
    let raw: unknown;
    try { raw = JSON.parse(await readFile(file, 'utf8')); } catch { throw new Error(`${basename(file)} is not a saber shared from Hiltwright.`); }
    const share = readSaberShare(raw);
    const sabers = await library.list();
    const taken = sabers.flatMap((s) => [s.model?.name, s.identity.configName]).filter((n): n is string => typeof n === 'string');
    let model = importedModel(share, taken, basename(file));
    // Each style is checked as a saved one is; one that fails is left out, and its presets get the blade's starter.
    model = { ...model, looks: (model.looks ?? []).map((l) => cleanLook(l)).filter((l): l is LookDef => !!l) };
    let propMissing = false;
    if (model.customProp) {
      if (share.customPropText !== undefined) model = { ...model, customProp: await importPropText(model.customProp.file, share.customPropText, customPropsDir(userData)) };
      else propMissing = true;
    }
    const errors = planProblems(model);
    if (errors.length) throw new Error(`${basename(file)} could not be imported: ${errors[0]}`);
    const added = shareStylesToAdd(model, await looksStore.list());
    for (const l of added) await looksStore.add(l);
    const names = new Set(sabers.map((s) => s.name.toLowerCase()));
    let name = share.name;
    for (let n = 2; names.has(name.toLowerCase()); n++) name = `${share.name} (${n})`;
    const saber = await library.plan(name, model);
    console.log(`[share] imported ${share.name} as ${name}: ${model.presets.length} presets, ${added.length} styles added${model.customProp ? `, prop ${model.customProp.file}` : ''}`);
    return { saber, from: share.name, app: share.app, stylesAdded: added.length, fonts: shareFonts(model), customProp: model.customProp?.file ?? null, propMissing };
  });
  // Packs: encrypted hilts and fonts. Payloads are decrypted here and handed over in memory, never as files.
  handle('packs:list', () => listPacks());
  handle('packs:dir', () => userPacksDir());
  handle('packs:mesh', (_e, id: unknown) => packMesh(str(id, 200)));
  handle('packs:font', (_e, id: unknown) => packFont(str(id, 200)));
  handle('packs:copyFontToCard', async (e, packId: unknown, r: unknown, opts: unknown) => {
    const id = str(packId, 200);
    const cardRoot = root(r);
    const name = (await listPacks()).find((p) => p.id === id)?.name ?? id;
    // Progress goes to the page as each file lands, as for sd:copyFont.
    const o = (opts ?? {}) as { replace?: unknown; volumeId?: unknown };
    return onSameCard(cardRoot, o.volumeId, () => copyFontToCard(id, cardRoot, { replace: o.replace === true, onProgress: (done, total) => e.sender.send('sd:copy:progress', { name, done, total }) }));
  });
  handle('sd:listTracks', (_e, r: unknown) => listTracks(root(r)));
  handle('sd:voicePack', (_e, r: unknown) => readVoicePack(root(r)));
  // A font is named, never a path: a folder at the top of the card.
  handle('sd:displayOnCard', (_e, r: unknown, fonts: unknown) => readDisplayOnCard(root(r), (Array.isArray(fonts) ? fonts : []).slice(0, 200).filter((f): f is string => typeof f === 'string' && !!f && f.length <= 255 && !/[\\/:]|^\.+$/.test(f))));
  // The page sends which visualizers go where; the files are drawn here, from definitions checked again.
  handle('sd:writeDisplay', (_e, r: unknown, c: unknown, vol: unknown) => {
    const at = root(r);
    const card = c === null ? null : cleanDisplayCard(c);
    if (c !== null && !card) throw new Error('Expected a display’s pictures');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    return onSameCard(at, vol, () => writeDisplay(at, card, { backupDir: join(userData, 'display-backups', stamp) }));
  });
  // The card's own presets are kept before they go (issue #7): its files unchanged in the saber's data folder, and the
  // list ProffieOS would load as a snapshot under Live › Presets › History. If either cannot be kept, nothing is removed.
  handle('sd:clearPresets', (_e, r: unknown, id: unknown, vol: unknown) => {
    const at = root(r);
    const saberId = str(id, 40);
    if (!/^[0-9a-z]+$/i.test(saberId)) throw new Error('Unknown saber');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    return onSameCard(at, vol, () => clearPresetsFiles(at, {
      dir: join(userData, 'sabers', saberId, 'card-presets', stamp),
      snapshot: (list) => snapshots.save(saberId, 'Card presets, before the card was prepared', list),
    }));
  });
  handle('sd:configFiles', (_e, r: unknown) => findConfigFiles(root(r)));
  // A config file from this computer, read so its wiring can be compared and imported; nothing is kept but what the page saves.
  handle('config:pick', async () => {
    const r = process.env.HILTWRIGHT_DIALOG_FILE ? { canceled: false, filePaths: [process.env.HILTWRIGHT_DIALOG_FILE] } : await openDialog('configFile', { title: 'Choose a ProffieOS config file', properties: ['openFile'], filters: [{ name: 'Config file', extensions: ['h'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const file = r.filePaths[0];
    if ((await statFile(file)).size > 512 * 1024) throw new Error(`${basename(file)} is far bigger than a config file should be.`);
    return { name: basename(file), text: readFileSync(file, 'utf8') };
  });
  // The Fett263 voice pack: one from the catalogue (bundled in resources/voicepack, or downloaded into the data
  // folder when picked), or a zip the owner picked here.
  const voicePackDir = app.isPackaged ? join(process.resourcesPath, 'voicepack') : join(app.getAppPath(), 'resources', 'voicepack');
  const voicePackCache = join(userData, 'voice-packs');
  const pickedVoicePacks = new Set<string>();
  handle('voicePack:list', async () => {
    const cat = await readCatalogue(voicePackDir);
    if (!cat) return { packs: [], support: null, source: null, credit: null };
    return { packs: await listChoices(cat, voicePackDir, voicePackCache), support: cat.support || null, source: cat.source || null, credit: cat.credit || null };
  });
  // The author's support page or the thread the packs come from: addresses from the catalogue, never from the page.
  handle('voicePack:openLink', async (_e, which: unknown) => {
    const cat = await readCatalogue(voicePackDir);
    const url = which === 'support' ? cat?.support : which === 'source' ? cat?.source : null;
    if (!url || !/^https:\/\//.test(url)) throw new Error('No such link');
    await shell.openExternal(url);
  });
  handle('voicePack:pick', async () => {
    const res = await openDialog('voicePack', { title: 'Choose a voice pack zip', properties: ['openFile'], filters: [{ name: 'Voice pack', extensions: ['zip'] }] });
    if (res.canceled || !res.filePaths[0]) return null;
    const { prefix: _prefix, ...info } = await inspectVoicePack(res.filePaths[0]);
    pickedVoicePacks.add(info.file);
    return info;
  });
  handle('voicePack:install', async (e, r: unknown, source: unknown, vol: unknown) => {
    const cardRoot = root(r);
    const s = (source ?? {}) as { pack?: unknown; file?: unknown };
    let file: string;
    let name: string;
    if (typeof s.pack === 'string') {
      const cat = await readCatalogue(voicePackDir);
      if (!cat) throw new Error('This copy of Hiltwright has no voice pack list. Choose a voice pack zip instead.');
      const id = str(s.pack, 100);
      const packName = cat.packs.find((p) => p.id === id)?.name ?? id;
      name = `the ${packName} voice pack`;
      file = (await voicePackFile(cat, id, { resDir: voicePackDir, cacheDir: voicePackCache, onBytes: (got, total) => e.sender.send('voicePack:download:progress', { name: packName, got, total }) })).file;
    } else {
      file = str(s.file, 1000);
      if (!pickedVoicePacks.has(file)) throw new Error('Choose the voice pack zip first');
      name = basename(file);
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    return onSameCard(cardRoot, vol, () => installVoicePack(file, cardRoot, { backupDir: join(userData, 'voice-pack-backups', stamp), onProgress: (done, total) => e.sender.send('sd:copy:progress', { name, done, total }) }));
  });
  let pickedFonts = new Set<string>();
  handle('sd:pickFont', async () => {
    const res = await openDialog('fontFolder', { title: 'Choose a sound font folder', properties: ['openDirectory'] });
    if (res.canceled || !res.filePaths[0]) return null;
    const entry = await checkFontDir(res.filePaths[0]);
    pickedFonts.add(entry.path);
    return entry;
  });
  handle('sd:copyFont', (e, src: unknown, r: unknown, replace: unknown, vol: unknown) => {
    const s = str(src, 1000);
    if (!pickedFonts.has(s)) throw new Error('Pick the font folder first');
    // Progress goes to the page as each file lands (card-safety D5).
    const name = basename(s);
    const at = root(r);
    return onSameCard(at, vol, () => copyFont(s, at, { replace: replace === true, onProgress: (done, total) => e.sender.send('sd:copy:progress', { name, done, total }) }));
  });
  // A font off the card, only once the font library on this computer has the whole of it. One font a request, so the
  // page can stop between two and each either went or did not.
  fontHandle('sd:removeFont', (e, r: unknown, fontName: unknown, vol: unknown) => {
    const at = root(r);
    const name = str(fontName, 255);
    return onSameCard(at, vol, () => removeFont(at, name, (dir) => fontLib.keepFromCard(dir, { from: 'SD card', onProgress: (done, total) => e.sender.send('sd:copy:progress', { name, done, total }) })));
  });

  // Import from a Xenopixel card. The owner picks the folder; only fonts found by that scan can be imported.
  let xenoFonts = new Map<string, XenoFontInfo>();
  handle('import:pickXeno', async () => {
    const res = await openDialog('xenoCard', { title: 'Choose the Xenopixel SD card (or a copy of it)', properties: ['openDirectory'] });
    if (res.canceled || !res.filePaths[0]) return null;
    const fonts = await scanXenoCard(res.filePaths[0]);
    xenoFonts = new Map(fonts.map((f) => [f.path, f]));
    return { root: res.filePaths[0], fonts };
  });
  handle('import:xenoFont', (_e, src: unknown, r: unknown, folder: unknown, replace: unknown, vol: unknown) => {
    const f = xenoFonts.get(str(src, 1000));
    if (!f) throw new Error('Choose the Xenopixel card first');
    const at = root(r);
    return onSameCard(at, vol, () => importXenoFont(f.path, at, str(folder, 60), replace === true));
  });

  // ---- Tier 2: toolchain, build, flash ----
  // The toolchain wants a short path on Windows: GCC opens its headers 213 characters below the root and
  // CreateProcess fails past 260. The folder is chosen now but created only when the owner starts the setup.
  let toolchainRoot = process.env.HILTWRIGHT_TOOLCHAIN_DIR || plannedToolchainRoot(userData);
  // A shared folder that already holds a toolchain is used only once its owner and permissions check out (#20).
  const rootChosen = process.env.HILTWRIGHT_TOOLCHAIN_DIR ? Promise.resolve() : chooseToolchainRoot(userData).then((r) => { toolchainRoot = r; }, () => undefined);
  const emit = (job: JobEvent['job'], line: string, log = true) => {
    const ev: JobEvent = { job, line, at: Date.now() };
    for (const w of BrowserWindow.getAllWindows()) w.webContents.send('job:event', ev);
    if (log) console.log(`[${job}] ${line}`);
  };
  const model = (v: unknown): SaberConfigModel => {
    const m = v as SaberConfigModel;
    if (!m || typeof m !== 'object' || typeof m.name !== 'string' || !Array.isArray(m.blades) || !Array.isArray(m.presets)) throw new Error('Expected a saber model');
    return m;
  };
  handle('toolchain:status', async () => { await rootChosen; return toolchainStatus(toolchainRoot); });
  // One setup at a time: pressing Install again joins the running one. Cancel stops it between or during steps.
  handle('toolchain:install', () => setupOnce(async (signal) => {
    // The page sees every progress line, the log only some of them.
    const toLog = linesToLog();
    const onLine = (l: string) => emit('toolchain', l, toLog(l));
    await rootChosen;
    if (!process.env.HILTWRIGHT_TOOLCHAIN_DIR) toolchainRoot = await ensureToolchainRoot(toolchainRoot, userData, onLine);
    return installToolchain(toolchainRoot, onLine, undefined, signal);
  }));
  handle('toolchain:cancel', () => cancelSetup());
  // Lock a toolchain folder another account owns or can change, and set its owner (#20); asks Windows for approval
  // when the folder belongs to administrators or another account.
  handle('toolchain:repair', async () => {
    await rootChosen;
    const r = await repairToolchainFolder(toolchainRoot);
    emit('toolchain', r.ok ? `locked ${toolchainRoot}` : `could not lock ${toolchainRoot}: ${r.text}`);
    return { ...r, status: await toolchainStatus(toolchainRoot) };
  });
  // A custom prop file: checked, and kept in the data folder under its hash; the model records its name and hash.
  handle('props:pick', async () => {
    const r = process.env.HILTWRIGHT_DIALOG_FILE ? { canceled: false, filePaths: [process.env.HILTWRIGHT_DIALOG_FILE] } : await openDialog('propFile', { title: 'Choose a ProffieOS prop file', properties: ['openFile'], filters: [{ name: 'Prop file', extensions: ['h'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    return importPropFile(r.filePaths[0], customPropsDir(userData));
  });
  /**
   * The model as it is built for this saber: each preset slot's colours as the saber runs them now are compiled in as
   * its defaults (compiledColours), from the saber's record. Unknown saber: the model as it is.
   */
  const withSaberColours = async (mm: SaberConfigModel, saberId: string | null): Promise<SaberConfigModel> => {
    if (!saberId) return mm;
    const rec = (await library.list()).find((s) => s.id === saberId);
    return rec ? compiledColours(mm, rec) : mm;
  };
  const coloursIn = (mm: SaberConfigModel) => mm.presets.reduce((n, p) => n + (p.lookArgs ?? []).concat(p.compiledArgs ?? []).filter(Boolean).length, 0);
  handle('build:preview', async (_e, m: unknown, saberId: unknown) => {
    const mm = await withSaberColours(model(m), typeof saberId === 'string' ? str(saberId, 40) : null);
    const errors = validateModel(mm);
    const g = generateConfig(mm);
    return { text: g.text, hash: g.hash, warnings: g.warnings, errors };
  });
  // The last build of this run, for the diagnostics file (the page forgets it when it changes page).
  let lastBuild: LastBuild | null = null;
  // Each saber's last successful build this run: the only firmware `flash:write` accepts for it (FW10).
  const lastBuildBySaber = new Map<string, KeptBuild>();
  handle('build:run', async (_e, saberId: unknown, m: unknown, force: unknown) => {
    const id = str(saberId, 40);
    const at = new Date().toISOString();
    try {
      const mm = await withSaberColours(model(m), id);
      console.log(`[build] colours compiled in for ${coloursIn(mm)} preset slot(s)`);
      const r = await buildFirmware({ toolchainRoot, saberId: id, model: mm, force: force === true, customPropsDir: customPropsDir(userData), onLine: (l) => emit('build', l) });
      if (r.ok && r.dfuPath) lastBuildBySaber.set(id, { dfuPath: r.dfuPath, board: r.board, layout: wiringFingerprint(mm.board, mm.blades) });
      lastBuild = { at, saberId: id, ok: r.ok, cached: r.cached, ms: r.ms, textBytes: r.textBytes, flashBytes: r.flashBytes, flashPct: r.flashPct, warnings: r.warnings, problems: r.problems };
      console.log(`[build] result ok=${r.ok} cached=${r.cached} ms=${r.ms} flash=${r.flashPct ?? '?'}% warnings=${r.warnings.length} problems=${r.problems.length}${r.problems[0] ? `: ${r.problems[0]}` : ''}`);
      return r;
    } catch (err) {
      lastBuild = { at, saberId: id, ok: false, cached: false, ms: Date.now() - Date.parse(at), textBytes: null, flashBytes: 0, flashPct: null, warnings: [], problems: [err instanceof Error ? err.message : String(err)] };
      throw err;
    }
  });
  // Install steps report failure in their result rather than by throwing, so each result is logged here.
  const result = (step: string) => <T>(r: T): T => { console.log(`[flash] ${step} result: ${JSON.stringify(r)}`); return r; };
  handle('flash:usb', () => usbState().then(seenUsb));
  // A USB serial from the page: short plain text, or null for "the only board".
  const serialArg = (v: unknown): string | null => {
    const s = typeof v === 'string' && /^[A-Za-z0-9]{1,40}$/.test(v) ? v : null;
    rememberSerials(s);
    return s;
  };
  const serialsArg = (v: unknown): (string | null)[] | null => (Array.isArray(v) ? v.slice(0, 16).map(serialArg) : null);
  handle('flash:waitForBootloader', async (_e, timeoutMs: unknown, before: unknown) => result('waitForBootloader')(await (async () => {
    // With `before` (the bootloaders present before a reboot), only a bootloader that was not there counts.
    const was = serialsArg(before);
    const fresh = (u: UsbState) => (was ? newBootloaders(u, was) : u.bootloaders);
    const s = await waitFor((u) => fresh(u).length > 0, Math.min(Number(timeoutMs) || 15000, 60000), (l) => emit('flash', l));
    if (!s) return { ok: false, text: 'The board did not switch to bootloader mode. Hold BOOT, tap RESET, release BOOT, then try again.', serials: [] };
    // Give Windows a moment to bind the driver before judging it.
    const bound = (await waitFor((u) => fresh(u).length > 0 && fresh(u).every((b) => driverUsable(b.driver)), 5000)) ?? s;
    const found = fresh(seenUsb(bound));
    return { ...describeBootloader({ ...bound, bootloaderDriver: found[0]?.driver ?? null, bootloaderProblem: found[0]?.problem ?? null }), serials: found.map((b) => b.serial) };
  })()));
  handle('flash:target', (_e, serial: unknown) => flashTarget(toolchainRoot, serialArg(serial)).then(result('target')));
  handle('flash:leave', (_e, serial: unknown) => leaveBootloader(toolchainRoot, serialArg(serial), (l) => emit('flash', l)).then(result('leave')));
  // A saber's backups folder, for a saber id as the library makes them (12 hex characters) and one it holds: never a
  // folder built from whatever the page sends (issue #29).
  const knownSaber = async (v: unknown): Promise<string | null> => {
    const id = str(v, 40);
    return SABER_ID.test(id) && (await library.list()).some((s) => s.id === id) ? id : null;
  };
  const saberArg = async (v: unknown): Promise<string> => { const id = await knownSaber(v); if (!id) throw new Error('Unknown saber'); return id; };
  const backupsDir = (id: string) => join(userData, 'sabers', id, 'backups');
  // Every read of a board main makes for a saber, for the write or restore that must follow it (backupProof.ts, issue #29).
  const proofs = new BackupProofs();
  handle('flash:backup', async (_e, saberId: unknown, label: unknown, configName: unknown, serial: unknown) => {
    const id = await saberArg(saberId);
    const s = serialArg(serial);
    const before = await flashTarget(toolchainRoot, s);
    const r = await backupFlash(toolchainRoot, backupsDir(id), str(label, 60), (l) => emit('flash', l), typeof configName === 'string' ? str(configName, 200) : null, s);
    // A read that dfu-util ran is recorded whatever it found; one refused before reading (ms 0) proves nothing.
    if (r.kind || r.ms > 0) proofs.record({ saberId: id, serial: s, board: before.board, kind: r.kind ?? 'failed' });
    return result('backup')(r);
  });
  handle('flash:write', async (_e, saberId: unknown, dfuPath: unknown, serial: unknown, opts: unknown) => {
    const id = await saberArg(saberId);
    const p = str(dfuPath, 1000);
    const s = serialArg(serial);
    const noBackup = !!opts && typeof opts === 'object' && (opts as { noBackup?: unknown }).noBackup === true;
    // Paths arrive with whatever slashes the builder used; compare them resolved and case-folded (Windows).
    const norm = (x: string) => resolve(x).replace(/[\\/]+/g, '/').toLowerCase();
    if (!norm(p).startsWith(norm(userBuildRoot()) + '/')) throw new Error('Only firmware built by Hiltwright can be written');
    const refuse = (text: string) => result('write')({ ok: false, ms: 0, detail: text, refused: true });
    // Main's own gate, whatever the page asks for: this saber's last build, from wiring the owner confirmed (FW10), for
    // the board in bootloader mode now, which main read just before (issue #29).
    const now = await flashTarget(toolchainRoot, s);
    if (!now.found) return refuse('The saber is not in bootloader mode, or more than one board is. Nothing was written.');
    const saved = (await library.list()).find((x) => x.id === id)?.model;
    const allowed = writeAllowed(lastBuildBySaber.get(id), saved, p, now);
    if (!allowed.ok) return refuse(allowed.text);
    const proof = proofs.forWrite(id, s, now.board, noBackup);
    if (!proof.ok) return refuse(proof.text);
    // A write that did not finish is remembered, so the next read of the board is kept as a partial read (issue #12).
    return writeFirmware(toolchainRoot, p, (l) => emit('flash', l), s).then((r) => rememberWrite(backupsDir(id), r)).then(result('write'));
  });
  // An id that is not a saber's has no backups.
  handle('flash:listBackups', async (_e, saberId: unknown) => { const id = await knownSaber(saberId); return id ? listBackups(backupsDir(id)) : []; });
  handle('flash:restore', async (_e, saberId: unknown, file: unknown, serial: unknown) => {
    const id = await saberArg(saberId);
    const s = serialArg(serial);
    const name = str(file, 200);
    // Only a plain file name from this saber's own backups folder; never a path.
    if (!/^[A-Za-z0-9._-]+\.bin$/.test(name)) throw new Error('Not a backup file name');
    // The board's own flash size, looked up here, decides whether the backup fits: whatever the page believes.
    const target = await flashTarget(toolchainRoot, s);
    if (!target.found) return result('restore')({ ok: false, ms: 0, detail: 'The saber is not in bootloader mode, or more than one board is. Nothing was written.' });
    // What the board held is read first, as for an install, whatever that read finds (issue #29, issue #12).
    const proof = proofs.forRestore(id, s);
    if (!proof.ok) return result('restore')({ ok: false, ms: 0, detail: proof.text, refused: true });
    return restoreBackup(toolchainRoot, join(backupsDir(id), name), (l) => emit('flash', l), s, target.flashBytes).then((r) => rememberWrite(backupsDir(id), r)).then(result('restore'));
  });
  // The installer is kept in the owner's own data folder, not the shared toolchain folder: it runs elevated.
  handle('flash:installDriver', () => installBootloaderDriver(join(userData, 'drivers'), (l) => emit('flash', l)).then(result('installDriver')));
  // With a serial, wait for that saber: running again, and its bootloader gone. Another board may stay in its bootloader.
  handle('flash:waitForRuntime', async (_e, timeoutMs: unknown, serial: unknown) => {
    const s = serialArg(serial);
    const noSerialBefore = (await usbState()).runtimeNoSerial;
    return result('waitForRuntime')(!!(await waitFor((u: UsbState) => backAfter(u, s, noSerialBefore), Math.min(Number(timeoutMs) || 20000, 60000), (l) => emit('flash', l))));
  });

  // Save diagnostics: compose the file from what main knows and the page's snapshot, write it, show it. Never sent.
  handle('support:save', async (_e, snapshot: unknown) => {
    const connection = cleanSnapshot(snapshot);
    const fail = (err: unknown) => ({ error: err instanceof Error ? err.message : String(err) });
    const [toolchain, usb, sabers] = await Promise.all([toolchainStatus(toolchainRoot).catch(fail), usbState().then(seenUsb).catch(fail), Promise.resolve(library.list()).then(seenSaber).catch(() => [])]);
    const saber = connection.saberId ? sabers.find((x) => x.id === connection.saberId) ?? null : null;
    console.log(`[support] saving diagnostics (status ${connection.status}, saber ${saber?.name ?? 'none'})`);
    const logDir = join(userData, 'logs');
    const current = runLog() ? basename(runLog()!.file) : null;
    const previous = runLogs(logDir).filter((n) => n !== current).at(-1) ?? null;
    const read = (name: string | null) => { if (!name) return null; try { return { name, text: readFileSync(join(logDir, name), 'utf8') }; } catch { return null; } };
    const now = new Date();
    const text = composeBundle({
      now, connection, saber, lastBuild, toolchain, usb, currentLog: read(current), previousLog: read(previous), crashReports: listCrashReports(app.getPath('crashDumps')),
      about: { app: app.getVersion(), packaged: app.isPackaged, os: `${osVersion()} ${release()}`, arch: arch(), electron: process.versions.electron, chrome: process.versions.chrome },
    });
    const file = writeBundle(join(userData, 'support'), text, now);
    shell.showItemInFolder(file);
    console.log(`[support] saved ${basename(file)}`);
    return { file: basename(file) };
  });

  // Unsaved work kept on disk against a crash (drafts.ts). During the tour nothing is kept or cleared, quietly.
  const drafts = draftStore(join(userData, 'drafts'));
  handle('drafts:put', (_e, key: unknown, value: unknown) => { drafts.put(String(key), value); }, () => undefined);
  handle('drafts:get', (_e, key: unknown) => drafts.get(String(key)));
  handle('drafts:clear', (_e, key: unknown) => { drafts.clear(String(key)); }, () => undefined);
  // When this run's page stopped on its own and was reloaded (index.ts), for the reloaded page to say so.
  handle('app:pageCrash', () => pageCrash());

  // Stores set aside at start (jsonStore.ts). Reading them first makes sure the library and sets have been loaded.
  handle('app:storeProblems', async () => { await Promise.all([library.list(), banksStore.list(), looksStore.list(), visualizersStore.list(), contributorsReady.then(() => contributors.list()), hilts.list(), libReady.then(() => fontLib.list())]); return storeProblems(); });
  handle('app:userDataPath', () => userData);
  // The guided tour starts and ends here. The page also says "off" as it loads, so a reload never leaves it on.
  handle('tour:set', (_e, on: unknown) => { tourState.active = on === true; console.log(`[tour] ${tourState.active ? 'started: requests that change anything are refused' : 'ended'}`); return tourState.active; });
  // False in a development run started with HILTWRIGHT_NO_BOARD (packaged builds never have it).
  handle('app:boardAccess', () => !process.env.HILTWRIGHT_NO_BOARD);
  handle('app:openHelp', async (_e, url: unknown) => {
    let u: URL;
    try { u = new URL(str(url, 500)); } catch { throw new Error('Only ProffieOS help pages can be opened'); }
    if (u.protocol !== 'https:' || !['pod.hubbe.net', 'fredrik.hubbe.net'].includes(u.hostname)) throw new Error('Only ProffieOS help pages can be opened');
    await shell.openExternal(u.toString());
  });
  // The About screen: the licence and notices that ship with the app, and the tagged source of this build. The link is
  // built here from the app's own version, never taken from the page, so this opens one fixed address and nothing else.
  handle('app:legal', () => readLegal(legalDir(app.isPackaged, process.resourcesPath, app.getAppPath())));
  handle('app:openSource', async () => {
    const url = sourceUrl(app.getVersion());
    if (!url) throw new Error(`No source link for version ${app.getVersion()}`);
    await shell.openExternal(url);
  });
  handle('app:openPath', async (_e, p: unknown) => {
    const target = str(p, 1000);
    if (!insideFolder(userData, target)) throw new Error('Only app data paths can be opened');
    await shell.openPath(target);
  });

  // In-app updates (updates.ts). Nothing is checked in a development run; HILTWRIGHT_UPDATE_STATE pretends a state
  // there, for screenshots. During the tour a check is answered with the state as it is, and nothing else runs.
  const sendUpdate = (s: UpdateState) => { for (const w of BrowserWindow.getAllWindows()) w.webContents.send('updates:changed', s); };
  const mac = process.platform === 'darwin';
  const updates = new Updates({
    // Releases carry files for Windows and the Mac, so only those check. A Mac copy is not signed and so cannot update
    // itself: it looks for a newer version its own way and opens the download page.
    packaged: app.isPackaged && (process.platform === 'win32' || mac), version: app.getVersion(), byHand: mac,
    load: async () => (mac ? new MacReleases({ version: app.getVersion(), arch: process.arch, fetch: (url, init) => net.fetch(url, init) }) : pickAutoUpdater(await import('electron-updater'))),
    open: (url) => shell.openExternal(url),
    emit: sendUpdate, workInMain: () => work.now(), log: (l) => console.log(l), now: () => new Date(),
    pretend: !app.isPackaged ? process.env.HILTWRIGHT_UPDATE_STATE : undefined,
    beta: readBetaUpdates(userData, app.getVersion()), saveBeta: (on) => saveBetaUpdates(userData, on),
  });
  // Themes (appearance.ts). Picking one saves it and recolours the parts of the window the page cannot reach.
  handle('theme:set', async (_e, id: unknown) => {
    const theme = await saveTheme(userData, id);
    for (const w of BrowserWindow.getAllWindows()) {
      w.setBackgroundColor(theme.window.back);
      w.setTitleBarOverlay(captionOverlay(theme));
    }
    return theme.id;
  });

  // The assistant (assistant.ts), on the owner's own ChatGPT plan (chatgptAuth.ts). Nothing goes to OpenAI until the
  // owner signs in, and then only what they send. HILTWRIGHT_FAKE_OPENAI names a stand-in on this computer for a
  // development run, whose sign-in page answers by itself, so no browser opens.
  const openaiAt = endpointsFor(process.env.HILTWRIGHT_FAKE_OPENAI);
  const userAgent = `Hiltwright/${app.getVersion()}`;
  const chatgpt = new ChatGptAuth({
    file: join(userData, 'chatgpt-account.json'), sealer: systemSealer, endpoints: openaiAt, userAgent,
    openBrowser: async (url) => { if (openaiAt === OPENAI) await shell.openExternal(url); else void fetch(url).catch(() => undefined); },
  });
  const assistant = new Assistant(chatgpt, new ChatGptApi(chatgpt, { userAgent }));
  // Told to every window, so Settings and the chat agree on who is signed in.
  const tellSignIn = async () => { const status = await chatgpt.status(); for (const w of BrowserWindow.getAllWindows()) w.webContents.send('ai:event', { type: 'status', status } satisfies AssistantEvent); return status; };
  handle('ai:status', () => chatgpt.status());
  handle('ai:signIn', async (_e, other: unknown) => {
    const before = (await chatgpt.status()).account?.email;
    try {
      const done = chatgpt.signIn(other === true);
      done.catch(() => undefined); // told below
      await tellSignIn();
      const status = await done;
      if (status.account?.email !== before) assistant.accountChanged();
      return { status, problem: null };
    } catch (err) {
      if (!(err instanceof ChatGptError)) throw err;
      return { status: await chatgpt.status(), problem: err.message };
    } finally { await tellSignIn(); }
  });
  handle('ai:cancelSignIn', () => chatgpt.cancelSignIn());
  handle('ai:signOut', async () => { assistant.accountChanged(); const r = await chatgpt.signOut(); await tellSignIn(); return r; });
  handle('ai:welcomed', async () => { await chatgpt.welcomed(); return tellSignIn(); });
  handle('ai:models', () => assistant.models());
  handle('ai:setModel', async (_e, id: unknown) => {
    const model = str(id);
    if (!(await assistant.models()).models.some((m) => m.id === model)) throw new Error('That model is not on offer for this account.');
    await chatgpt.setModel(model);
  });
  handle('ai:send', async (e, request: unknown) => {
    const outcome = await assistant.send(readRequest(request), (event) => { if (!e.sender.isDestroyed()) e.sender.send('ai:event', event); });
    if (!outcome.ok && outcome.kind === 'signed-out') await tellSignIn();
    return outcome;
  });
  handle('ai:toolResult', (_e, id: unknown, result: unknown) => assistant.toolResult(str(id), result));
  handle('ai:stop', () => assistant.stop());
  handle('ai:reset', () => assistant.reset());
  handle('ai:openUsage', () => shell.openExternal('https://chatgpt.com/settings/usage'));

  handle('updates:state', () => updates.state());
  handle('updates:check', (_e, asked: unknown) => updates.check(asked === true), () => updates.state());
  handle('updates:download', () => updates.download());
  handle('updates:openPage', () => updates.openPage());
  handle('updates:install', (_e, facts: unknown) => updates.install(busyFacts(facts)));
  handle('updates:beta', () => updates.beta());
  handle('updates:setBeta', (_e, on: unknown) => { if (typeof on !== 'boolean') throw new Error('Betas are on or off'); return updates.setBeta(on); });
}
