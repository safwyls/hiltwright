// A display's pictures on the saber's card (docs/display-plan.md): one image file a moment in the card's common folder,
// and the lines in common/config.ini they play by. Presets with pictures of their own have those in a folder each,
// common/hw-something, which their fonts name, with a config.ini of ours beside them: a font may set another speed.
//
// A preset's folder is made even when nothing goes in it, and never taken away: the saber says "font directory not
// found" for one its presets name and the card lacks, and an older preset list may still name it.
//
// common holds the owner's own things too, so it is never cleared. An image already there for a moment we have a
// picture for is copied to this computer and then taken out: ProffieOS would otherwise play one or the other at random.
// A note of what we wrote (common/.hiltwright-display.json, which ProffieOS skips for its dot) tells a later run which
// files are ours, so those we no longer want go, and one the owner has changed since stays.
//
// The new files are written beside the old under hidden names first, and the note, without its mark, before anything is
// moved: a run cut short leaves files the next one knows as ours, and a card that does not pass for finished.

import { createHash } from 'node:crypto';
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { contentHash, displayFiles, displayIni, displayMark, iniValue, isPictureFolder, mergeIni, momentOfImage, presetFiles, type DisplayCard, type DisplayMomentId } from '@hiltwright/core';
import type { DisplayOnCard, DisplayWritten } from '../shared/api';
import { cardFree, isDir, noteCardWritten } from './sd';

export const DISPLAY_NOTE = '.hiltwright-display.json';
/** A new file's name until it is moved in. */
const STAGED = '.hiltwright-new-';

/** What we wrote: the card's mark (null while a run is under way), each file (`on.pbm`, `hw-kylo/font.pbm`) with its hash, and each config.ini line with what it was before. */
interface Note { version: 1; mark: string | null; files: { name: string; sha256: string }[]; ini: Record<string, { set: string; was: string | null }> }

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const plainCode = (err: unknown) => (err as { code?: string }).code ?? (err instanceof Error ? err.message.split(':')[0] : String(err));
/** A name we could have written in common, or in a preset's folder there. */
const couldBeOurs = (name: string): boolean => {
  const [file, folder, ...more] = name.split('/').reverse();
  return !more.length && (folder === undefined || isPictureFolder(folder)) && ((/^[a-z]+\.pbm$/.test(file) && !!momentOfImage(file)) || (folder !== undefined && file === 'config.ini'));
};
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

async function readNote(common: string): Promise<Note | null> {
  try {
    const n = JSON.parse(await readFile(join(common, DISPLAY_NOTE), 'utf8')) as unknown;
    if (!isObj(n) || !Array.isArray(n.files)) return null;
    // Only names we could have written: a note that was tampered with never points outside common.
    const files = n.files.filter((f): f is Note['files'][number] => isObj(f) && typeof f.name === 'string' && couldBeOurs(f.name) && typeof f.sha256 === 'string');
    const ini: Note['ini'] = {};
    if (isObj(n.ini)) for (const [k, v] of Object.entries(n.ini)) if (/^ProffieOS[A-Za-z]{1,60}$/.test(k) && isObj(v) && typeof v.set === 'string' && (v.was === null || (typeof v.was === 'string' && !/[\r\n]/.test(v.was)))) ini[k] = { set: v.set, was: v.was };
    return { version: 1, mark: typeof n.mark === 'string' ? n.mark : null, files, ini };
  } catch { return null; }
}

/** The images in a folder that ProffieOS would play, with the moment each is for: loose, or in a folder named for the moment. */
async function imagesIn(dir: string): Promise<{ rel: string; moment: DisplayMomentId }[]> {
  const out: { rel: string; moment: DisplayMomentId }[] = [];
  let entries: { name: string; folder: boolean }[];
  try { entries = (await readdir(dir, { withFileTypes: true })).map((d) => ({ name: d.name, folder: d.isDirectory() })); } catch { return out; }
  for (const e of entries) {
    if (!e.folder) { const moment = momentOfImage(e.name); if (moment) out.push({ rel: e.name, moment }); continue; }
    // A moment's folder can hold its sounds as well; only the images in it count.
    if (!momentOfImage(`${e.name}/1.bmp`)) continue;
    try { for (const d of await readdir(join(dir, e.name), { withFileTypes: true })) { const moment = d.isFile() && !d.name.startsWith('.') ? momentOfImage(`${e.name}/${d.name}`) : null; if (moment) out.push({ rel: `${e.name}/${d.name}`, moment }); } } catch { /* unreadable: left alone */ }
  }
  return out;
}

/** What a card's display pictures are: the mark of the set we put on, and the moments each of these fonts brings a picture for itself. */
export async function readDisplayOnCard(root: string, fonts: readonly string[]): Promise<DisplayOnCard> {
  const note = await readNote(join(root, 'common'));
  const theirs: DisplayOnCard['fonts'] = [];
  for (const font of fonts) {
    const moments = [...new Set((await imagesIn(join(root, font))).map((i) => i.moment))];
    if (moments.length) theirs.push({ font, moments });
  }
  return { mark: note?.mark ?? null, ours: !!note && (note.files.length > 0 || Object.keys(note.ini).length > 0), fonts: theirs };
}

export interface WriteDisplayOptions {
  /** Where on this computer what it replaces is copied first. Made only when something is. */
  backupDir: string;
  /** The card's free space, for tests. Read from the card when not given. */
  freeBytes?: number | null;
  /** How a staged file is moved in, for tests that stop the swap part way. */
  moveIn?: (from: string, to: string) => Promise<void>;
}

/** A file for the card, by its place in common: in the folder itself (`dir` ''), or in a preset's. */
interface CardFile { dir: string; name: string; moment: DisplayMomentId | null; bytes: Uint8Array; sha256: string }
/** Every file a card should have. A picture that gives way is left out where the preset's font, on this card, brings its own. */
async function filesFor(root: string, card: DisplayCard): Promise<CardFile[]> {
  const fonts = new Map<string, Promise<DisplayMomentId[]>>();
  const momentsOf = (font: string) => { const k = font.toLowerCase(); if (!fonts.has(k)) fonts.set(k, imagesIn(join(root, font)).then((l) => l.map((i) => i.moment))); return fonts.get(k)!; };
  const out = displayFiles(card).map((f) => ({ ...f, dir: '' as string, moment: f.moment as DisplayMomentId | null }));
  for (const p of card.presets ?? []) {
    const files = presetFiles(card, p, new Set((await Promise.all(p.fonts.map(momentsOf))).flat()));
    out.push(...files.map((f) => ({ ...f, name: `${p.folder}/${f.name}`, dir: p.folder })));
    if (files.length) out.push({ dir: p.folder, name: `${p.folder}/config.ini`, moment: null, bytes: new TextEncoder().encode(mergeIni('', displayIni(card.fps, files.map((f) => f.moment)))) });
  }
  return out.map((f) => ({ ...f, sha256: sha(f.bytes) }));
}
const stagedName = (name: string) => `${STAGED}${name.replace('/', '~')}`;

/** Put a display's pictures in common on the card at `root`; with null, take ours out. */
export async function writeDisplay(root: string, card: DisplayCard | null, o: WriteDisplayOptions): Promise<DisplayWritten> {
  const common = join(root, 'common');
  if (!card && !(await isDir(common))) return { mark: null, backup: null, files: 0 };
  const files = card ? await filesFor(root, card) : [], pictures = files.filter((f) => f.moment).length;
  const wantIni = Object.fromEntries(Object.entries(card ? displayIni(card.fps, card.shows.map((s) => s.moment)) : {}).map(([k, v]) => [k, String(v)]));
  const mark = displayMark(card, contentHash);
  const note = await readNote(common);

  const bytes = files.reduce((n, f) => n + f.bytes.length, 0);
  const free = o.freeBytes !== undefined ? o.freeBytes : await cardFree(root);
  if (free != null && bytes + 1e6 > free) throw new Error(`The display’s pictures need ${Math.ceil(bytes / 1e5) / 10} MB and the card has ${Math.floor(free / 1e5) / 10} MB free. Nothing was copied.`);

  noteCardWritten(root);
  // 1. The new files onto the card, under names ProffieOS skips.
  try {
    await mkdir(common, { recursive: true });
    for (const n of await readdir(common)) if (n.startsWith(STAGED)) await rm(join(common, n), { force: true });
    for (const f of files) await writeFile(join(common, stagedName(f.name)), f.bytes);
    // Made now, before the presets that name them can be on the saber.
    for (const p of card?.presets ?? []) await mkdir(join(common, p.folder), { recursive: true });
  } catch (err) {
    await dropStaged(common);
    throw new Error(`The card could not be written to (${plainCode(err)}). Its display pictures were not changed. Check the card is in and not locked, then try again.`);
  }

  // 2. What goes: our own earlier files as we wrote them, and the owner's images for a moment we now have a picture for.
  const ours = new Map((note?.files ?? []).map((f) => [f.name, f.sha256]));
  const out: { rel: string; keep: boolean }[] = [];
  const clear = async (rel: string, wanted: boolean) => {
    const had = ours.get(rel.toLowerCase());
    const untouched = had !== undefined && had === sha(await readFile(join(common, rel)).catch(() => new Uint8Array()));
    if (untouched || wanted) out.push({ rel, keep: !untouched });
  };
  const dirs = new Set(['', ...(card?.presets ?? []).map((p) => p.folder), ...[...ours.keys()].filter((n) => n.includes('/')).map((n) => n.split('/')[0])]);
  for (const dir of dirs) {
    const here = files.filter((f) => f.dir === dir), at = dir ? `${dir}/` : '';
    for (const i of await imagesIn(join(common, dir))) await clear(`${at}${i.rel}`, here.some((f) => f.moment === i.moment));
    // A preset folder's config.ini is ours whole. common's is the owner's, and only our lines in it change.
    if (dir && (await stat(join(common, dir, 'config.ini')).catch(() => null))) await clear(`${at}config.ini`, here.some((f) => !f.moment));
  }
  const iniName = (await readdir(common)).find((n) => n.toLowerCase() === 'config.ini') ?? 'config.ini';
  // Read byte for byte: an owner's comments may be in any encoding.
  const iniWas = await readFile(join(common, iniName), 'latin1').catch((err: NodeJS.ErrnoException) => { if (err.code === 'ENOENT') return null; throw err; });
  const change: Record<string, string | null> = {};
  const iniNote: Note['ini'] = {};
  for (const [k, set] of Object.entries(wantIni)) {
    const now = iniValue(iniWas ?? '', k), before = note?.ini[k];
    // What the line was before us: as noted, unless the owner has changed it since.
    iniNote[k] = { set, was: before && now === before.set ? before.was : now };
    if (now !== set) change[k] = set;
  }
  for (const [k, before] of Object.entries(note?.ini ?? {})) if (!(k in wantIni) && iniValue(iniWas ?? '', k) === before.set) change[k] = before.was;
  const iniNow = Object.keys(change).length ? mergeIni(iniWas ?? '', change) : iniWas;

  // 3. Copies of the owner's own things on this computer, before any of them changes.
  const keep = [...out.filter((x) => x.keep).map((x) => x.rel), ...(iniWas !== null && iniNow !== iniWas ? [iniName] : [])];
  let backup: string | null = null;
  if (keep.length) {
    try {
      for (const rel of keep) { const to = join(o.backupDir, 'common', rel); await mkdir(dirname(to), { recursive: true }); await copyFile(join(common, rel), to); }
      backup = o.backupDir;
    } catch (err) {
      await dropStaged(common);
      throw new Error(`Hiltwright could not keep a copy of the card’s own display files on this computer (${plainCode(err)}), so the card was not changed.`);
    }
  }

  // 4. The note first, with no mark and both the old files and the new, then the swap, then the finished note.
  const writeNote = (n: Note) => writeFile(join(common, DISPLAY_NOTE), `${JSON.stringify(n, null, 1)}\n`);
  const listed = files.map(({ name, sha256 }) => ({ name, sha256 }));
  try {
    await writeNote({ version: 1, mark: null, files: [...(note?.files ?? []).filter((f) => !listed.some((l) => l.name === f.name)), ...listed], ini: { ...note?.ini, ...iniNote } });
    for (const x of out) await rm(join(common, x.rel), { force: true });
    for (const f of files) {
      const to = join(common, f.name);
      await (o.moveIn ?? rename)(join(common, stagedName(f.name)), to);
      if ((await stat(to)).size !== f.bytes.length) throw new Error(`${f.name} did not arrive whole`);
    }
    if (iniNow !== iniWas) { if (iniNow) await writeFile(join(common, iniName), iniNow, 'latin1'); else await rm(join(common, iniName), { force: true }); }
    if (card) await writeNote({ version: 1, mark, files: listed, ini: iniNote }); else await rm(join(common, DISPLAY_NOTE), { force: true });
  } catch (err) {
    console.log(`[display] writing to ${root} stopped: ${String(err)}`);
    await dropStaged(common);
    throw new Error(`The display’s pictures were only partly written (${plainCode(err)}). Check the card is in, then do this again: it carries on from there.${backup ? ` What they replaced is kept in ${backup}.` : ''}`);
  }
  console.log(`[display] ${root}: ${pictures} picture(s), ${bytes} bytes${card?.presets ? `, ${card.presets.length} preset folder(s)` : ''}${backup ? `, ${keep.length} of the owner's kept in ${backup}` : ''}`);
  return { mark, backup, files: pictures };
}

async function dropStaged(common: string): Promise<void> {
  try { for (const n of await readdir(common)) if (n.startsWith(STAGED)) await rm(join(common, n), { force: true }); } catch { /* the card is out: the next run clears them */ }
}
