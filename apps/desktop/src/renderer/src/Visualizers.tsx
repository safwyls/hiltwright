// Workshop › Visualizers: the pictures a saber's small display can show, ours and the owner's own, beside Styles and the
// Font library. Any of them can go on any moment of a saber that has a display, and any can be opened in the editor.

import { useMemo, useState, type ReactNode } from 'react';
import { DISPLAY_MOMENTS, MAX_SECONDS, STARTER_VISUALIZERS, displayMoment, displayOf, frameCount, withShow, type DisplayMomentId, type Visualizer } from '@hiltwright/core';
import type { VisualizerFileKind } from '../../shared/api';
import type { Board } from './board';
import type { Workspace } from './workspace';
import { DisplayScreen } from './DisplayScreen';
import { Icon } from './Icon';
import { LoadingSpace } from './Loader';
import { Select } from './Select';
import { errorText } from './errorText';
import { FOLDERS_STAGED, withDisplaySetup } from './displaySetup';
import { list } from './padGuess';
import { useSharedList, visualizerList } from './sharedLists';
import { VizCard, isOwn, momentsOf, playWords, sabersUsing } from './visualizerWords';

const NONE: Visualizer[] = [];
const FILE_KINDS: readonly { as: VisualizerFileKind; name: string; about: string }[] = [
  { as: 'hwviz', name: 'Hiltwright file', about: 'Keeps every layer and setting, so the visualizer can be imported and edited again.' },
  { as: 'bmp', name: 'Stacked BMP', about: 'One tall image with every frame, the first on top. Opens in any image editor.' },
  { as: 'pbm', name: 'PBM', about: 'The file Hiltwright puts on a saber’s card. ProffieOS plays it as it is.' },
];

/**
 * In the workshop on the website there is no saber: `handOff` takes the place of "Show it on", and says how a
 * visualizer gets to the app. `save` exports the picked one as a Hiltwright file. `start` is the one to open on, so
 * what was just made in the editor is there to save.
 */
export interface VisualizersInBrowser { handOff: (sel: Visualizer, save: () => void) => ReactNode; start?: string }

export function Visualizers({ ws, board, onEdit, onNew, onDisplay, browser }: { ws: Workspace; board: Board; onEdit: (v: Visualizer) => void; onNew: () => void; /** Install › Display. */ onDisplay: () => void; browser?: VisualizersInBrowser }) {
  const { saber, model } = ws;
  const { value: library, read, failed } = useSharedList(visualizerList, NONE);
  const all = useMemo(() => [...library, ...STARTER_VISUALIZERS], [library]);
  const [selected, setSelected] = useState(browser?.start ?? STARTER_VISUALIZERS[0].id);
  const [q, setQ] = useState('');
  const [whose, setWhose] = useState<'all' | 'own' | 'ours'>('all');
  const [forMoment, setForMoment] = useState<DisplayMomentId | ''>('');
  const [target, setTarget] = useState<DisplayMomentId | null>(null);
  const [note, setNote] = useState<{ tone: 'green' | 'red'; text: string } | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  /** The visualizer whose kinds of file are on offer. */
  const [exporting, setExporting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const words = q.trim().toLowerCase();
  const visible = all.filter((v) => (whose === 'all' || isOwn(v) === (whose === 'own')) && (!forMoment || v.for.includes(forMoment)) && (!words || `${v.name} ${v.about} ${v.by} ${v.for.map((m) => displayMoment(m).name).join(' ')}`.toLowerCase().includes(words)));
  const sel = visible.find((v) => v.id === selected) ?? visible[0] ?? all.find((v) => v.id === selected) ?? all[0];
  const display = model ? displayOf(model) : null;
  const to = target ?? sel.for[0] ?? 'on';
  const on = momentsOf(model, sel.id);

  const use = async () => {
    if (!model || !saber || !display) return;
    try {
      const { model: next, staged } = withDisplaySetup(model, ws.info, withShow(display, to, sel.id, library), library);
      await ws.saveModel(next);
      setNote({ tone: 'green', text: `${saber.name} shows ${sel.name} for ${displayMoment(to).name}. The picture goes on the card on the Card step.${staged ? ` ${FOLDERS_STAGED}` : ''}` });
    } catch (err) { setNote({ tone: 'red', text: `Not saved: ${errorText(err)}` }); }
  };
  const remove = async (v: Visualizer) => {
    try { await window.hiltwright.visualizers.remove(v.id); await visualizerList.refresh(); setAsking(null); setNote({ tone: 'green', text: `${v.name} is removed.` }); }
    catch (err) { setNote({ tone: 'red', text: `Not removed: ${errorText(err)}` }); }
  };
  /** One visualizer as a file of this kind, or all of the owner's in one Hiltwright file. */
  const exportAs = async (v: Visualizer | 'yours', as: VisualizerFileKind) => {
    setNote(null); setBusy(true);
    try {
      const r = await window.hiltwright.visualizers.exportFile(v === 'yours' ? library.map((x) => x.id) : [v.id], as, display?.fps);
      if (!r) return;
      setExporting(null);
      const file = r.file.split(/[\\/]/).pop();
      setNote({ tone: 'green', text: v === 'yours' ? `Your ${r.count === 1 ? 'visualizer is' : `${r.count} visualizers are`} saved in ${file}. Anyone with Hiltwright can import the file here.`
        : as === 'hwviz' ? `${v.name} is saved as ${file}. Anyone with Hiltwright can import the file here and change the visualizer.${isOwn(v) && !v.by ? ' No name is filled in under By, so the visualizer will show as made by whoever imports the file. Add your name in the editor, under The whole picture.' : ''}`
        : `${v.name} is saved as ${file}: ${frameCount(v, r.fps)} frames${as === 'bmp' ? ' stacked in one tall image' : ', as they go on a card'}, for ${r.fps} frames a second.` });
    } catch (err) { setNote({ tone: 'red', text: `Not exported: ${errorText(err)}` }); } finally { setBusy(false); }
  };
  const importFile = async () => {
    setNote(null); setBusy(true);
    try {
      const r = await window.hiltwright.visualizers.importFile(display?.fps);
      if (!r) return;
      await visualizerList.refresh();
      // Whatever narrowed the list would hide what just came in.
      if (r.added[0]) { setSelected(r.added[0]); setQ(''); setWhose('all'); setForMoment(''); setTarget(null); setAsking(null); setExporting(null); }
      if (r.picture) {
        const { frames, shown, fps } = r.picture;
        setNote({ tone: 'green', text: !r.added.length ? 'That picture is already here.' : [
          `Picture added, ${frames === 1 ? 'a still one' : `with ${frames} frames at ${fps} frames a second`}.`,
          shown < frames ? `At that speed the frames run past the ${MAX_SECONDS} seconds a visualizer can last, so the picture plays faster and skips some.` : '',
          'If light and dark are the wrong way round, open the picture with Edit, select its layer and turn on Swap lit and dark.',
        ].filter(Boolean).join(' ') });
        return;
      }
      const parts = [r.added.length ? `${r.added.length} ${r.added.length === 1 ? 'visualizer' : 'visualizers'} added` : 'No new visualizers', r.same ? `${r.same} already here` : '', r.refused ? `${r.refused} left out, either damaged or made with a newer Hiltwright` : ''].filter(Boolean);
      setNote({ tone: r.refused && !r.added.length ? 'red' : 'green', text: `${parts.join('; ')}.` });
    } catch (err) { setNote({ tone: 'red', text: `Not imported: ${errorText(err)}` }); } finally { setBusy(false); }
  };

  return (
    <div className="work" style={{ gridTemplateColumns: 'minmax(0,1fr) 420px' }}>
      <div className="col" style={{ gap: 12, minHeight: 0 }}>
        <div className="toolbar">
          <label className="input sans" style={{ width: 200, height: 32 }}><Icon name="search" /><input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search visualizers" aria-label="Search visualizers" style={{ position: 'static' }} /></label>
          {([['own', `Yours ${library.length}`], ['ours', 'Hiltwright’s']] as const).map(([id, name]) => <button key={id} type="button" className={`chip ${whose === id ? 'sel' : ''}`} aria-pressed={whose === id} onClick={() => setWhose(whose === id ? 'all' : id)}>{name}</button>)}
          <label className="input sans" style={{ width: 190, height: 32 }}><span className="ellip">{forMoment ? `For ${displayMoment(forMoment).name}` : 'For any moment'}</span><span className="caret"><Icon name="down" /></span>
            <Select value={forMoment} aria-label="Made for" onChange={(e) => setForMoment(e.target.value as DisplayMomentId | '')}><option value="">For any moment</option>{DISPLAY_MOMENTS.filter((m) => all.some((v) => v.for.includes(m.id))).map((m) => <option key={m.id} value={m.id}>For {m.name}</option>)}</Select></label>
          <span className="row" style={{ marginLeft: 'auto', gap: 8 }}>
            <button type="button" className="btn sm" disabled={busy} title="Add the visualizers from a .hwviz file, or the frames in a BMP or PBM made for a saber's display" onClick={() => void importFile()}><span className="b"><span className="i"><Icon name="import" />Import</span></span></button>
            {library.length > 0 && <button type="button" className="btn sm" disabled={busy} title="Save all of your own visualizers in one .hwviz file" onClick={() => void exportAs('yours', 'hwviz')}><span className="b"><span className="i"><Icon name="export" />Export yours</span></span></button>}
            <button type="button" className="btn sm pri" onClick={onNew}><span className="b"><span className="i"><Icon name="plus" />Build a visualizer</span></span></button>
          </span>
        </div>
        {failed && <div className="note red"><Icon name="warn" /><span>Your own visualizers could not be read: {failed}</span></div>}
        <div className="scroll" style={{ paddingRight: 4 }} data-tour="viz-grid">
          {!read ? <LoadingSpace text="Reading your visualizers…" /> : (
            <div className="vizgrid" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(210px,1fr))', gap: 10 }}>
              {visible.map((v) => <VizCard key={v.id} v={v} on={v.id === sel.id} sub={[isOwn(v) ? `By ${v.by || 'you'}` : '', playWords(v)].filter(Boolean).join(' · ')} onPick={() => { setSelected(v.id); setNote(null); setAsking(null); setExporting(null); setTarget(null); }} />)}
              {!visible.length && <span className="hint">No visualizer matches.</span>}
            </div>
          )}
        </div>
      </div>

      <section className="panel fill" aria-label={sel.name} data-tour="viz-detail">
        <div className="ph"><h2 className="ellip">{sel.name}</h2><span className="hint nowrap">{playWords(sel)}</span></div>
        <div className="pb col scroll" style={{ gap: 14 }}>
          <DisplayScreen key={sel.id} v={sel} always label={`${sel.name}, as the display shows it`} />
          {sel.about && <p className="dim" style={{ fontSize: 13.5 }}>{sel.about}</p>}
          <span className="hint">By {isOwn(sel) ? sel.by || 'you' : 'Hiltwright'}. {sel.for.length ? `Made for ${list(sel.for.map((m) => displayMoment(m).name))}, and can go on any moment.` : 'Can go on any moment.'}</span>
          {note && <div className={`note ${note.tone}`} role="status"><Icon name={note.tone === 'green' ? 'check' : 'warn'} /><span>{note.text}</span></div>}

          {browser?.handOff(sel, () => void exportAs(sel, 'hwviz'))}
          {saber && model && (display ? (
            <div className="col" style={{ gap: 8 }} data-tour="viz-use">
              <span className="label">Show it on {saber.name}</span>
              {on.length > 0 && <span className="small">Picked for {list(on)}.</span>}
              <span className="row" style={{ gap: 8 }}>
                <label className="input sans grow" style={{ height: 32 }}><span className="ellip">{displayMoment(to).name}</span><span className="caret"><Icon name="down" /></span>
                  <Select value={to} aria-label="Moment" onChange={(e) => setTarget(e.target.value as DisplayMomentId)}>{DISPLAY_MOMENTS.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></label>
                <button type="button" className="btn sm pri" disabled={display.shows?.[to] === sel.id} onClick={() => void use()}><span className="b"><span className="i"><Icon name="check" />Use it</span></span></button>
              </span>
              <span className="hint">{displayMoment(to).when}. {displayMoment(to).stays && sel.play === 'once' ? 'This visualizer plays once, which is too short for that moment.' : ''}</span>
            </div>
          ) : <span className="hint">{saber.name} has no display set up. Add one on <button type="button" className="holo" onClick={onDisplay}>Install, Display</button> to use this there.</span>)}

          <span className="row wrap" style={{ gap: 8 }}>
            <button type="button" className="btn sm" onClick={() => onEdit(sel)}><span className="b"><span className="i"><Icon name="gear" />{isOwn(sel) ? 'Edit' : 'Edit a copy'}</span></span></button>
            <button type="button" className="btn sm" aria-expanded={exporting === sel.id} disabled={busy} onClick={() => { setNote(null); setAsking(null); setExporting(exporting === sel.id ? null : sel.id); }}><span className="b"><span className="i"><Icon name="export" />Export</span></span></button>
            {isOwn(sel) && <button type="button" className="btn sm ghost" onClick={() => { setExporting(null); setAsking(sel.id); }}><span className="b"><span className="i"><Icon name="trash" />Remove</span></span></button>}
          </span>
          {exporting === sel.id && (
            <div className="col" role="group" aria-label={`Export ${sel.name} as`} style={{ gap: 10 }}>
              <span className="label">Export as</span>
              {FILE_KINDS.map((k) => <span key={k.as} className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
                <button type="button" className="btn sm" style={{ flex: 'none', width: 136 }} disabled={busy} onClick={() => void exportAs(sel, k.as)}><span className="b"><span className="i">{k.name}</span></span></button>
                <span className="hint">{k.about}</span>
              </span>)}
            </div>
          )}
          {asking === sel.id && (() => {
            const users = sabersUsing(sel.id, board.library);
            return <div className="note amber" role="group" aria-label={`Remove ${sel.name}`}><Icon name="warn" /><span className="col grow" style={{ gap: 8 }}>
              <span>Remove {sel.name}? This cannot be undone.{users.length ? ` ${list(users.map((u) => u.name))} ${users.length === 1 ? 'shows' : 'show'} ${sel.name}, and ${users.length === 1 ? 'keeps' : 'keep'} a copy.` : ''}</span>
              <span className="row" style={{ gap: 8 }}><button type="button" className="btn sm danger" onClick={() => void remove(sel)}><span className="b"><span className="i">Remove it</span></span></button><button type="button" className="btn sm ghost" onClick={() => setAsking(null)}><span className="b"><span className="i">Keep it</span></span></button></span>
            </span></div>;
          })()}
        </div>
      </section>
    </div>
  );
}
