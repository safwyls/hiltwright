// Install › Display (docs/display-plan.md): the small screen a saber may have. Which one it is and which way up it sits
// are built into the firmware; what it shows at each moment is a picture file on the card, put there by Install › Card.
// Most sabers have no screen: one without is left as it is, and no other step waits for this one.

import { useEffect, useState } from 'react';
import {
  DARK_AFTER, DEFAULT_FPS, DISPLAY_MOMENTS, DISPLAY_TYPES, FRAME_RATES, STARTER_VISUALIZERS, SUGGESTED_SHOWS, displayMoment, displayNotes, displayOf, displayType, findVisualizer, presetsWithoutCommon, withDisplay, withShow, withShows,
  type DisplayMomentId, type DisplaySetup, type Visualizer,
} from '@hiltwright/core';
import type { Workspace } from './workspace';
import { BareScreen, DisplayScreen } from './DisplayScreen';
import { Icon } from './Icon';
import { NextStep } from './NextStep';
import { LoadingSpace } from './Loader';
import { Select } from './Select';
import { errorText } from './errorText';
import { useSharedList, visualizerList } from './sharedLists';
import { VizCard, fileBytes, isOwn, offeredFor, playWords, sizeWords } from './visualizerWords';

const NONE: Visualizer[] = [];
type GoTo = (page: 'armory' | 'card' | 'build' | 'visualizers') => void;

export function Display({ ws, go, onEdit }: { ws: Workspace; go: GoTo; /** Open a visualizer in the editor: one of the owner's own, or a copy of one of ours. */ onEdit: (v: Visualizer) => void }) {
  const { saber, model } = ws;
  const { value: library, read, failed } = useSharedList(visualizerList, NONE);
  const [note, setNote] = useState<{ tone: 'green' | 'red'; text: string } | null>(null);
  const [moment, setMoment] = useState<DisplayMomentId>('on');
  const [more, setMore] = useState(false);
  const [removing, setRemoving] = useState(false);
  useEffect(() => { setNote(null); setMoment('on'); setRemoving(false); }, [saber?.id]);

  if (!saber && ws.loading) return <section className="panel fill"><LoadingSpace text="Reading your sabers…" /></section>;
  if (!saber || !model) {
    return <section className="panel"><div className="pb col" style={{ gap: 6 }}><h3>No saber to set a display up for yet</h3><span className="dim small">Plug a saber in, or start one in the Armory.</span><button type="button" className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => go('armory')}><span className="b"><span className="i">Armory</span></span></button></div></section>;
  }

  const save = async (next: DisplaySetup | null, text?: string) => {
    try { await ws.saveModel({ ...model, ...withDisplay(model, next) }); setNote(text ? { tone: 'green', text } : null); } catch (err) { setNote({ tone: 'red', text: `Not saved: ${errorText(err)}` }); }
  };

  const d = displayOf(model);
  if (!d) {
    return (
      <>
      <section className="panel" style={{ flex: 'none' }} aria-label="Add a display" data-tour="display-main">
        <div className="ph"><h2>A display for {saber.name}</h2></div>
        <div className="pb col" style={{ gap: 16 }}>
          <p className="lead">Some hilts have a small screen on the electronics. If {saber.name} has one, say which, and pick what it shows when the saber is waiting, lit, in a clash and so on. If not, skip this step.</p>
          {note && <div className={`note ${note.tone}`} role="status"><Icon name="info" /><span>{note.text}</span></div>}
          {DISPLAY_TYPES.map((t) => (
            <div key={t.id} className="opt" style={{ alignItems: 'center', gap: 20, maxWidth: 760 }}>
              <div style={{ width: 220, flex: 'none' }}><DisplayScreen v={findVisualizer(SUGGESTED_SHOWS.on!, library)!} type={t.id} /></div>
              <div className="col grow" style={{ gap: 6 }}>
                <b style={{ fontWeight: 600 }}>{t.name}</b>
                <span className="small dim">{t.about}</span>
                <span className="hint">{wireWords(t)}</span>
              </div>
              <button type="button" className="btn sm pri" onClick={() => void save(withShows({ type: t.id }, { ...SUGGESTED_SHOWS }, library), `${saber.name} has a display now, with a set of pictures to start from. Change any of them below.`)}><span className="b"><span className="i"><Icon name="plus" />Add this display</span></span></button>
            </div>
          ))}
          <span className="hint">Colour displays on four SPI wires are planned next.</span>
        </div>
      </section>
      <div className="nextalone"><NextStep from="display" go={go}>No screen on this saber? Go on: the card is next.</NextStep></div>
      </>
    );
  }

  const type = displayType(d.type), fps = d.fps ?? DEFAULT_FPS, shows = d.shows ?? {};
  // With the ones a saber shared with the owner brought along.
  const all = [...STARTER_VISUALIZERS, ...library, ...(d.own ?? []).filter((v) => !library.some((l) => l.id === v.id))];
  const at = displayMoment(moment);
  const showing = shows[moment] ? findVisualizer(shows[moment]!, library, d.own) : null;
  const picks = Object.values(shows).map((id) => findVisualizer(id, library, d.own)).filter((v): v is Visualizer => !!v);
  const notes = read ? displayNotes(d, library) : [];
  const apart = presetsWithoutCommon(model.presets);
  const change = (patch: Partial<DisplaySetup>) => void save(tidy({ ...d, ...patch }));
  const pick = (id: string | null) => void save(withShow(d, moment, id, library));
  const unset = (Object.keys(SUGGESTED_SHOWS) as DisplayMomentId[]).filter((m) => !shows[m]);
  const moments = DISPLAY_MOMENTS.filter((m) => !m.more || more || shows[m.id]);
  const hidden = DISPLAY_MOMENTS.length - moments.length;

  return (
    <>
      {failed && <div className="note red"><Icon name="warn" /><span>Your own visualizers could not be read: {failed}</span></div>}
      {note && <div className={`note ${note.tone}`} role="status"><Icon name={note.tone === 'green' ? 'check' : 'warn'} /><span>{note.text}</span></div>}
      {notes.map((n) => <div key={n} className="note amber"><Icon name="warn" /><span>{n}</span></div>)}
      {picks.length > 0 && apart > 0 && <div className="note amber"><Icon name="warn" /><span>{apart === 1 ? 'One preset leaves' : `${apart} presets leave`} the card’s common folder out of {apart === 1 ? 'its' : 'their'} font, and the pictures are in that folder. On Presets, end the font with <b>;common</b> to have them there too.</span></div>}

      <section className="panel" style={{ flex: 'none' }} aria-label="The display" data-tour="display-setup">
        <div className="ph"><h2>The display</h2><span className="hint">Changing these needs a new build</span></div>
        <div className="dfields">
          <label className="field"><span className="label">Kind</span><span className="input sans"><span className="ellip">{type.name}</span><span className="caret"><Icon name="down" /></span>
            <Select value={d.type} aria-label="Kind of display" onChange={(e) => (e.target.value ? change({ type: e.target.value as DisplaySetup['type'] }) : setRemoving(true))}>
              {DISPLAY_TYPES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              <option value="">No display</option>
            </Select></span></label>
          <div className="field"><span className="label">How it sits</span>
            <div className="seg" role="group" aria-label="How the display sits">
              <button type="button" className={d.flip ? '' : 'on'} aria-pressed={!d.flip} onClick={() => change({ flip: undefined })}>Right way up</button>
              <button type="button" className={d.flip ? 'on' : ''} aria-pressed={!!d.flip} onClick={() => change({ flip: true })}>Upside down</button>
            </div></div>
          <div className="field"><span className="label">Mirror image</span>
            <span className="row" style={{ height: 36, gap: 10 }}><button type="button" className={`tog ${d.mirror ? 'on' : ''}`} role="switch" aria-checked={!!d.mirror} aria-label="Mirror image" onClick={() => change({ mirror: d.mirror ? undefined : true })}><i /></button><span className="hint">For one seen in a mirror</span></span></div>
          <label className="field"><span className="label">Goes dark</span><span className="input sans"><span className="ellip">{darkWords(d.darkAfter)}</span><span className="caret"><Icon name="down" /></span>
            <Select value={d.darkAfter ?? 0} aria-label="When the display goes dark" onChange={(e) => change({ darkAfter: Number(e.target.value) || undefined })}>
              {[0, ...DARK_AFTER].map((m) => <option key={m} value={m}>{darkWords(m || undefined)}</option>)}
            </Select></span></label>
        </div>
        <div className="col" style={{ gap: 4, padding: '0 18px 14px' }}>
          <span className="hint">{wireWords(type)} If the picture comes out upside down on {saber.name}, choose the other way up.</span>
          <span className="hint">{d.darkAfter ? `The display goes dark ${d.darkAfter} minute${d.darkAfter === 1 ? '' : 's'} after the blade goes off. Lights that show while the blade is off go out then too.` : shows.idle ? 'The Blade off picture stays on while the saber waits, which uses some battery. Goes dark sets a limit.' : ''}</span>
        </div>
        {removing && <div style={{ padding: '0 18px 14px' }}><div className="note amber" role="group" aria-label="Remove the display"><Icon name="warn" /><span className="col grow" style={{ gap: 8 }}>
          <span>Remove the display from {saber.name}’s setup? The pictures picked here are forgotten, and the next build leaves the display out.</span>
          <span className="row" style={{ gap: 8 }}><button type="button" className="btn sm danger" onClick={() => { setRemoving(false); void save(null); }}><span className="b"><span className="i">Remove it</span></span></button><button type="button" className="btn sm ghost" onClick={() => setRemoving(false)}><span className="b"><span className="i">Keep it</span></span></button></span>
        </span></div></div>}
      </section>

      <div className="work dwork">
        <section className="panel fill" aria-label={`What ${saber.name} shows`} data-tour="display-moments">
          <div className="ph"><h2>What {saber.name} shows</h2>
            <div className="row" style={{ gap: 6 }}>
              {unset.length > 0 && <button type="button" className="btn sm" title="Puts one of ours on each moment that has no picture yet, and leaves your picks alone" onClick={() => void save(withShows(d, { ...SUGGESTED_SHOWS, ...shows }, library))}><span className="b"><span className="i"><Icon name="plus" />Fill the gaps</span></span></button>}
            </div>
          </div>
          <div className="scroll">
            {moments.map((m) => {
              const id = shows[m.id], v = id ? findVisualizer(id, library, d.own) : null;
              return (
                <button key={m.id} type="button" className={`moment${m.id === moment ? ' on' : ''}`} aria-pressed={m.id === moment} onClick={() => setMoment(m.id)}>
                  {v ? <DisplayScreen v={v} type={d.type} fps={fps} /> : <BareScreen text="" type={d.type} small />}
                  <span className="col" style={{ gap: 2, minWidth: 0 }}><b className="ellip" style={{ fontWeight: 600 }}>{m.name}</b><span className="hint ellip">{m.when}</span></span>
                  <span className="small" style={{ textAlign: 'right', maxWidth: 200, color: v ? 'var(--text)' : 'var(--mute)' }}>{v ? v.name : id ? 'Gone from your library' : m.stock}</span>
                </button>
              );
            })}
            {hidden > 0 && <button type="button" className="gopen" onClick={() => setMore(true)}><Icon name="down" />{hidden} less used moments</button>}
          </div>
          <div className="dfoot">
            <span className="hint">{picks.length ? `${picks.length} picture${picks.length === 1 ? '' : 's'}, ${sizeWords(picks.reduce((n, v) => n + fileBytes(v, type, fps), 0))}, for the Card step. Changing them needs no new build.` : 'Nothing picked: ProffieOS shows what it does by itself.'}</span>
            <label className="input sans" style={{ width: 176, height: 32, flex: 'none' }} title="More frames are smoother, and keep the saber busier."><span className="ellip">{fps} frames a second</span><span className="caret"><Icon name="down" /></span>
              <Select value={fps} aria-label="Frames a second" onChange={(e) => change({ fps: Number(e.target.value) })}>{FRAME_RATES.map((f) => <option key={f} value={f}>{f} frames a second{f === DEFAULT_FPS ? ' (usual)' : ''}</option>)}</Select></label>
          </div>
        </section>

        <div className="stepcol">
        <section className="panel fill" aria-label={`Pick for ${at.name}`} data-tour="display-pick">
          <div className="ph"><h2>{at.name}</h2><span className="hint ellip">{at.when}</span></div>
          <div className="col" style={{ gap: 10, padding: '14px 18px', borderBottom: 'var(--rule)' }}>
            {showing ? <DisplayScreen key={showing.id} v={showing} type={d.type} fps={fps} always label={`${showing.name}, as the display shows it`} /> : <BareScreen text={at.stock} type={d.type} />}
            <div className="row between" style={{ gap: 10 }}>
              <span className="col" style={{ gap: 2, minWidth: 0 }}><b className="ellip" style={{ fontWeight: 600 }}>{showing ? showing.name : 'Left to ProffieOS'}</b><span className="hint">{showing ? `${showing.about} ${playWords(showing)}.`.trim() : 'Pick a visualizer below to show one of yours or ours.'}</span></span>
              {showing && <span className="row" style={{ gap: 6, flex: 'none' }}>
                <button type="button" className="btn sm" onClick={() => onEdit(showing)}><span className="b"><span className="i"><Icon name="gear" />{isOwn(showing) ? 'Edit' : 'Edit a copy'}</span></span></button>
                <button type="button" className="btn sm ghost" title={`ProffieOS then shows: ${at.stock}`} onClick={() => pick(null)}><span className="b"><span className="i">Take off</span></span></button>
              </span>}
            </div>
          </div>
          <div className="scroll col" style={{ gap: 14, padding: '12px 18px 16px' }}>
            {!read && <LoadingSpace text="Reading your visualizers…" compact />}
            {read && offeredFor(moment, all).map((g) => (
              <div key={g.name} className="col" style={{ gap: 8 }}>
                <span className="label">{g.name}</span>
                <div className="vizgrid">{g.list.map((v) => <VizCard key={v.id} v={v} fps={fps} on={v.id === shows[moment]} sub={at.stays && v.play === 'once' ? 'Plays once: too short here' : undefined} onPick={() => pick(v.id)} />)}</div>
              </div>
            ))}
            <span className="hint">Build your own in the <button type="button" className="holo" onClick={() => go('visualizers')}>Workshop</button>.</span>
          </div>
        </section>
        <NextStep from="display" go={go}>{picks.length ? 'Copy the fonts and these pictures onto the saber’s card.' : 'Copy the fonts onto the saber’s card.'}</NextStep>
        </div>
      </div>
    </>
  );
}

const darkWords = (minutes: number | undefined): string => (minutes ? `${minutes} minute${minutes === 1 ? '' : 's'} after the blade` : 'Never');
const wireWords = (t: (typeof DISPLAY_TYPES)[number]): string => `Wires: ${t.wires.map((w) => `${w.display} to ${w.board}`).join(', ')}.`;
/** Without the settings that are at their usual value, which the setup leaves out. */
function tidy(d: DisplaySetup): DisplaySetup {
  return Object.fromEntries(Object.entries(d).filter(([k, v]) => v !== undefined && !(k === 'fps' && v === DEFAULT_FPS))) as unknown as DisplaySetup;
}
