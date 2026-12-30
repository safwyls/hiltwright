// Taking fonts off a saber's card, from Install › Fonts and both Card pages. The owner may have put a font there and
// have it nowhere else, so the main process first makes sure the font library on this computer has the whole font
// (sd:removeFont); one that cannot be kept stays on the card. The owner ticks the fonts here, sees which ones presets
// use, and reads afterwards where each one is kept. One font at a time, so stopping leaves every other font whole.

import { useEffect, useRef, useState } from 'react';
import type { CardInfo, FontEntry } from '../../shared/api';
import { aboutTime, copySeconds, type CopyRoute } from './copyRate';
import { errorText } from './errorText';
import { mb } from './FontLibrary';
import { Icon } from './Icon';
import { Loader } from './Loader';
import { isCardFont, presetsUsing } from './saberFonts';
import { fontLibraryList } from './sharedLists';
import { duringWork } from './work';

const api = () => window.hiltwright;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const listed = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);
const fontsText = (n: number) => `${n} font${n === 1 ? '' : 's'}`;

export interface RemoveFontsAsk {
  card: CardInfo;
  /** The fonts on the card, as read. */
  fonts: FontEntry[];
  /** Ticked from the start. */
  first?: string[];
}

export function RemoveFonts({ ask, saberName, presets, carried, route, onClose, onChanged }: {
  ask: RemoveFontsAsk;
  /** Whose card it is, when known. */
  saberName: string | null;
  /** The presets on that saber now: the ones that lose their sound with their font. */
  presets: { font: string }[];
  /** The fonts chosen on Install › Fonts, which the Card step would copy back. */
  carried: string[];
  route: CopyRoute;
  onClose: () => void;
  /** Something on the card may have changed: read it again. */
  onChanged: () => void;
}) {
  const { card } = ask;
  // As they were when this opened: the page behind reads the card again when the work is done.
  const [fonts] = useState(() => ask.fonts.filter((f) => isCardFont(f.name)));
  const [ticked, setTicked] = useState<string[]>(() => (ask.first ?? []).filter((n) => fonts.some((f) => f.name === n)));
  const [now, setNow] = useState<{ name: string; at: number; of: number; done: number; total: number } | null>(null);
  const [stopping, setStopping] = useState(false);
  const stopRef = useRef(false);
  const [result, setResult] = useState<{ removed: { name: string; folder: string; had: boolean }[]; left: string[]; error: string | null } | null>(null);
  useEffect(() => api().sd.onCopyProgress((p) => setNow((n) => (n && n.name === p.name ? { ...n, done: p.done, total: p.total } : n))), []);

  const usedBy = (name: string) => presetsUsing({ presets } as Parameters<typeof presetsUsing>[0], name).map((i) => i + 1);
  const isCarried = (name: string) => carried.some((c) => same(c, name));
  const free = fonts.filter((f) => !usedBy(f.name).length && !isCarried(f.name)).map((f) => f.name);
  const sel = fonts.filter((f) => ticked.includes(f.name));
  const bytes = sel.reduce((n, f) => n + f.report.bytes, 0);
  const silent = sel.filter((f) => usedBy(f.name).length).map((f) => f.name);
  const back = sel.filter((f) => isCarried(f.name)).map((f) => f.name);
  const where = `${card.root}${card.label ? ` (${card.label})` : ''}`;
  const close = () => { if (!now) onClose(); };

  const run = async () => {
    const removed: { name: string; folder: string; had: boolean }[] = [];
    let error: string | null = null;
    stopRef.current = false;
    await duringWork('copy', async () => {
      for (const [i, f] of sel.entries()) {
        if (stopRef.current) break;
        setNow({ name: f.name, at: i + 1, of: sel.length, done: 0, total: f.report.files });
        try { removed.push({ name: f.name, ...(await api().sd.removeFont(card.root, f.name, card.volumeId)) }); } catch (err) { error = errorText(err); break; }
      }
      await fontLibraryList.refresh().catch(() => undefined);
    });
    setNow(null); setStopping(false);
    setResult({ removed, left: sel.map((f) => f.name).filter((n) => !removed.some((r) => r.name === n)), error });
    onChanged();
  };

  return (
    <div className="dialog-back" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }} onKeyDown={(e) => { if (e.key === 'Escape') close(); }}>
      <section className="panel dialog" role="dialog" aria-modal="true" aria-labelledby="removefonts-title" aria-describedby="removefonts-text" style={{ width: 'min(620px, 92vw)' }}>
        <div className="ph"><h2 id="removefonts-title">Remove fonts from the card</h2></div>
        {result ? (
          <div className="pb col" style={{ gap: 14, overflow: 'auto' }} role="status">
            {result.error && <div className="note red"><Icon name="warn" /><span style={{ overflowWrap: 'anywhere' }}>{result.error}</span></div>}
            {!result.error && result.left.length > 0 && <div className="note"><Icon name="info" /><span>Stopped. {listed(result.left)} {result.left.length === 1 ? 'is' : 'are'} still on the card.</span></div>}
            {result.removed.length > 0 && <>
              <div className="note green"><Icon name="check" /><span>{fontsText(result.removed.length)} removed from the card. Your font library has {result.removed.length === 1 ? 'a copy' : 'a copy of each'}.</span></div>
              <ul className="dim" style={{ fontSize: 13.5, paddingLeft: 18, overflowWrap: 'anywhere' }}>{result.removed.map((r) => <li key={r.name}><b style={{ fontWeight: 600 }}>{r.name}</b>: {r.had ? 'already in your font library' : 'added to your font library'}{same(r.folder, r.name) ? '' : ` as ${r.folder}, beside a different ${r.name}`}</li>)}</ul>
            </>}
            {result.error && result.left.length > 1 && <p className="dim" style={{ fontSize: 13.5 }}>The other {result.left.length === 2 ? 'font was' : `${result.left.length - 1} fonts were`} not touched: {listed(result.left.slice(1))}.</p>}
            <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}><button type="button" className="btn sm pri" autoFocus onClick={onClose}><span className="b"><span className="i">Done</span></span></button></div>
          </div>
        ) : now ? (
          <div className="pb col" style={{ gap: 14 }}>
            <div className="note" style={{ alignItems: 'center' }} role="status"><Loader progress={now.total ? now.done / now.total : null} label={`Backing up ${now.name}`} /><span className="col" style={{ gap: 2 }}>
              <span>{now.total && now.done >= now.total ? `Removing ${now.name} from the card…` : `Backing up ${now.name}: ${now.done} of ${now.total} files`}</span>
              <span className="hint">Font {now.at} of {now.of}. Leave the card in until this is done.</span></span></div>
            <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}><button type="button" className="btn sm" autoFocus disabled={stopping || now.at === now.of} onClick={() => { stopRef.current = true; setStopping(true); }}><span className="b"><span className="i">{stopping ? 'Stopping after this font…' : 'Stop after this font'}</span></span></button></div>
          </div>
        ) : (
          <>
            <div id="removefonts-text" className="col" style={{ gap: 6, padding: '12px 18px', borderBottom: '1px solid var(--line)' }}>
              <span>Each font you tick is copied to your font library on this computer and checked, then removed from {where}. You can put it back on a card from the library at any time.</span>
              <span className="hint">A font your library already has, file for file, is not copied twice. Tracks, saved presets and the common folder stay on the card.</span>
            </div>
            <div className="row between" style={{ padding: '8px 18px', gap: 12, borderBottom: '1px solid var(--line)' }}>
              <span className="hint">{fontsText(fonts.length)} on the card</span>
              <span className="row" style={{ gap: 14 }}>
                {free.length > 0 && <button type="button" className="holo" onClick={() => setTicked(free)}>{free.length === fonts.length ? 'Tick all' : `Tick the ${free.length} not in use`}</button>}
                {free.length < fonts.length && <button type="button" className="holo" onClick={() => setTicked(fonts.map((f) => f.name))}>Tick all</button>}
                <button type="button" className="holo" disabled={!ticked.length} onClick={() => setTicked([])}>Untick all</button>
              </span>
            </div>
            <div className="list" style={{ overflow: 'auto', minHeight: 0 }}>
              {fonts.length === 0 && <div className="li hint" style={{ minHeight: 48 }}>There are no fonts on this card.</div>}
              {fonts.map((f) => {
                const on = ticked.includes(f.name);
                const users = usedBy(f.name);
                return (
                  <label key={f.name} className="li" style={{ minHeight: 48, cursor: 'pointer' }}>
                    <input type="checkbox" checked={on} onChange={() => setTicked((t) => (on ? t.filter((x) => x !== f.name) : [...t, f.name]))} aria-label={f.name} />
                    <span className="col grow" style={{ gap: 0, minWidth: 0 }}><b className="ellip" style={{ fontWeight: 600 }}>{f.name}</b><span className="hint ellip">{f.report.files} files · {mb(f.report.bytes)}</span></span>
                    {users.length > 0 ? <span className="chip warn">Preset {users.slice(0, 4).join(', ')}{users.length > 4 ? '…' : ''}</span> : isCarried(f.name) ? <span className="chip">Chosen on Fonts</span> : null}
                  </label>
                );
              })}
            </div>
            <div className="col" style={{ gap: 10, padding: '12px 18px', borderTop: '1px solid var(--line)' }}>
              {silent.length > 0 && <div className="note amber" style={{ padding: '8px 10px' }}><Icon name="warn" /><span>{saberName ? `${saberName}’s presets` : 'Presets on the saber'} use {listed(silent)}. Without {silent.length === 1 ? 'that font' : 'those fonts'} on the card, {silent.length === 1 ? 'its presets have' : 'their presets have'} no sound.</span></div>}
              {back.length > 0 && <div className="note" style={{ padding: '8px 10px' }}><Icon name="info" /><span>{listed(back)} {back.length === 1 ? 'is' : 'are'} on the list in Install › Fonts, so the Card step copies {back.length === 1 ? 'it' : 'them'} back. To keep {back.length === 1 ? 'the font' : 'the fonts'} off the card, take {back.length === 1 ? 'it' : 'them'} off that list too.</span></div>}
              <div className="row between" style={{ gap: 12 }}>
                <span className="hint">{sel.length ? `${fontsText(sel.length)}, ${mb(bytes)}: ${aboutTime(copySeconds(bytes, route))}${route === 'saber' ? ' over the saber’s USB' : ''}` : 'Tick the fonts to remove.'}</span>
                <span className="row" style={{ gap: 8 }}>
                  <button type="button" className="btn sm ghost" autoFocus onClick={onClose}><span className="b"><span className="i">Cancel</span></span></button>
                  <button type="button" className="btn sm danger" disabled={!sel.length} onClick={() => void run()}><span className="b"><span className="i"><Icon name="trash" />Back up and remove{sel.length ? ` ${fontsText(sel.length)}` : ''}</span></span></button>
                </span>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
