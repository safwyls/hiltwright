// Workshop › Visualizers: the pictures a saber's small display can show, ours and the owner's own, beside Styles and the
// Font library. Any of them can go on any moment of a saber that has a display, and any can be opened in the editor.

import { useMemo, useState } from 'react';
import { DISPLAY_MOMENTS, STARTER_VISUALIZERS, displayMoment, displayOf, withDisplay, withShow, type DisplayMomentId, type Visualizer } from '@hiltwright/core';
import type { Board } from './board';
import type { Workspace } from './workspace';
import { DisplayScreen } from './DisplayScreen';
import { Icon } from './Icon';
import { LoadingSpace } from './Loader';
import { Select } from './Select';
import { errorText } from './errorText';
import { list } from './padGuess';
import { useSharedList, visualizerList } from './sharedLists';
import { VizCard, isOwn, momentsOf, playWords, sabersUsing } from './visualizerWords';

const NONE: Visualizer[] = [];

export function Visualizers({ ws, board, onEdit, onNew, onDisplay }: { ws: Workspace; board: Board; onEdit: (v: Visualizer) => void; onNew: () => void; /** Install › Display. */ onDisplay: () => void }) {
  const { saber, model } = ws;
  const { value: library, read, failed } = useSharedList(visualizerList, NONE);
  const all = useMemo(() => [...library, ...STARTER_VISUALIZERS], [library]);
  const [selected, setSelected] = useState(STARTER_VISUALIZERS[0].id);
  const [q, setQ] = useState('');
  const [whose, setWhose] = useState<'all' | 'own' | 'ours'>('all');
  const [forMoment, setForMoment] = useState<DisplayMomentId | ''>('');
  const [target, setTarget] = useState<DisplayMomentId | null>(null);
  const [note, setNote] = useState<{ tone: 'green' | 'red'; text: string } | null>(null);
  const [asking, setAsking] = useState<string | null>(null);

  const words = q.trim().toLowerCase();
  const visible = all.filter((v) => (whose === 'all' || isOwn(v) === (whose === 'own')) && (!forMoment || v.for.includes(forMoment)) && (!words || `${v.name} ${v.about} ${v.by} ${v.for.map((m) => displayMoment(m).name).join(' ')}`.toLowerCase().includes(words)));
  const sel = visible.find((v) => v.id === selected) ?? visible[0] ?? all.find((v) => v.id === selected) ?? all[0];
  const display = model ? displayOf(model) : null;
  const to = target ?? sel.for[0] ?? 'on';
  const on = momentsOf(display, sel.id);

  const use = async () => {
    if (!model || !saber || !display) return;
    try {
      await ws.saveModel({ ...model, ...withDisplay(model, withShow(display, to, sel.id, library)) });
      setNote({ tone: 'green', text: `${saber.name} shows ${sel.name} for ${displayMoment(to).name}. The picture goes on the card on the Card step.` });
    } catch (err) { setNote({ tone: 'red', text: `Not saved: ${errorText(err)}` }); }
  };
  const remove = async (v: Visualizer) => {
    try { await window.hiltwright.visualizers.remove(v.id); await visualizerList.refresh(); setAsking(null); setNote({ tone: 'green', text: `${v.name} is removed.` }); }
    catch (err) { setNote({ tone: 'red', text: `Not removed: ${errorText(err)}` }); }
  };

  return (
    <div className="work" style={{ gridTemplateColumns: 'minmax(0,1fr) 420px' }}>
      <div className="col" style={{ gap: 12, minHeight: 0 }}>
        <div className="toolbar">
          <label className="input sans" style={{ width: 200, height: 32 }}><Icon name="search" /><input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search visualizers" aria-label="Search visualizers" style={{ position: 'static' }} /></label>
          {([['own', `Yours ${library.length}`], ['ours', 'Hiltwright’s']] as const).map(([id, name]) => <button key={id} type="button" className={`chip ${whose === id ? 'sel' : ''}`} aria-pressed={whose === id} onClick={() => setWhose(whose === id ? 'all' : id)}>{name}</button>)}
          <label className="input sans" style={{ width: 190, height: 32 }}><span className="ellip">{forMoment ? `For ${displayMoment(forMoment).name}` : 'For any moment'}</span><span className="caret"><Icon name="down" /></span>
            <Select value={forMoment} aria-label="Made for" onChange={(e) => setForMoment(e.target.value as DisplayMomentId | '')}><option value="">For any moment</option>{DISPLAY_MOMENTS.filter((m) => all.some((v) => v.for.includes(m.id))).map((m) => <option key={m.id} value={m.id}>For {m.name}</option>)}</Select></label>
          <button type="button" className="btn sm pri" style={{ marginLeft: 'auto' }} onClick={onNew}><span className="b"><span className="i"><Icon name="plus" />Build a visualizer</span></span></button>
        </div>
        {failed && <div className="note red"><Icon name="warn" /><span>Your own visualizers could not be read: {failed}</span></div>}
        <div className="scroll" style={{ paddingRight: 4 }} data-tour="viz-grid">
          {!read ? <LoadingSpace text="Reading your visualizers…" /> : (
            <div className="vizgrid" style={{ gridTemplateColumns: 'repeat(auto-fill,minmax(210px,1fr))', gap: 10 }}>
              {visible.map((v) => <VizCard key={v.id} v={v} on={v.id === sel.id} sub={[isOwn(v) ? `By ${v.by || 'you'}` : '', playWords(v)].filter(Boolean).join(' · ')} onPick={() => { setSelected(v.id); setNote(null); setAsking(null); setTarget(null); }} />)}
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
            {isOwn(sel) && <button type="button" className="btn sm ghost" onClick={() => setAsking(sel.id)}><span className="b"><span className="i"><Icon name="trash" />Remove</span></span></button>}
          </span>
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
