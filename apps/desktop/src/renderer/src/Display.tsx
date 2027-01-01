// Install › Display (docs/display-plan.md): the small screen a saber may have. Which one it is and which way up it sits
// are built into the firmware; what it shows at each moment is a picture file on the card, put there by Install › Card.
// Most sabers have no screen: one without is left as it is, and no other step waits for this one.

import { Fragment, useEffect, useState } from 'react';
import {
  DARK_AFTER, DEFAULT_FPS, DISPLAY_MOMENTS, DISPLAY_TYPES, FRAME_RATES, STARTER_VISUALIZERS, SUGGESTED_SHOWS, cardPictures, displayCard, displayMoment, displayNotes, displayOf, displayType, findVisualizer, presetsWithoutCommon, showsPresetName, withShow, withShows,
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
import { FOLDERS_STAGED, foldersNeeded, waitingPictures, withDisplaySetup, withFolders } from './displaySetup';
import { list } from './padGuess';
import { VizCard, fileBytes, forPreset, isOwn, offeredFor, playWords, presetWords, sizeWords } from './visualizerWords';

const NONE: Visualizer[] = [];
type GoTo = (page: 'armory' | 'card' | 'build' | 'visualizers') => void;

export function Display({ ws, go, onEdit }: { ws: Workspace; go: GoTo; /** Open a visualizer in the editor: one of the owner's own, or a copy of one of ours. */ onEdit: (v: Visualizer) => void }) {
  const { saber, model } = ws;
  const { value: library, read, failed } = useSharedList(visualizerList, NONE);
  const [note, setNote] = useState<{ tone: 'green' | 'red'; text: string } | null>(null);
  const [moment, setMoment] = useState<DisplayMomentId>('on');
  // Preset change can be picked for a single preset: its place in the list, or null for the one every preset shows.
  const [who, setWho] = useState<number | null>(null);
  const [more, setMore] = useState(false);
  const [removing, setRemoving] = useState(false);
  useEffect(() => { setNote(null); setMoment('on'); setWho(null); setRemoving(false); }, [saber?.id]);

  if (!saber && ws.loading) return <section className="panel fill"><LoadingSpace text="Reading your sabers…" /></section>;
  if (!saber || !model) {
    return <section className="panel"><div className="pb col" style={{ gap: 6 }}><h3>No saber to set a display up for yet</h3><span className="dim small">Plug a saber in, or start one in the Armory.</span><button type="button" className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => go('armory')}><span className="b"><span className="i">Armory</span></span></button></div></section>;
  }

  const save = async (next: DisplaySetup | null, text?: string, presets = model.presets) => {
    try {
      const { model: m, staged } = withDisplaySetup(model, ws.info, next, library, presets);
      await ws.saveModel(m);
      const said = [text, staged && next ? FOLDERS_STAGED : ''].filter(Boolean).join(' ');
      setNote(said ? { tone: 'green', text: said } : null);
    } catch (err) { setNote({ tone: 'red', text: `Not saved: ${errorText(err)}` }); }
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
  const at = displayMoment(moment), presets = model.presets;
  const found = (id: string | undefined) => (id ? findVisualizer(id, library, d.own) : null);
  // The preset being picked for, and the name a visualizer that shows one is previewed with.
  const one = moment === 'font' && who !== null ? presets[who] ?? null : null, oneName = one ? presetWords(one, who!) : '';
  const sample = (one ?? presets[0])?.name, mine = found(one?.picture);
  const every = found(shows[moment]), showing = mine ?? every;
  const card = displayCard(d, library, presets).card, pictures = card ? cardPictures(card) : [], waiting = waitingPictures(model, ws.info, card).moments;
  const notes = read ? displayNotes(d, library, presets) : [];
  const apart = presetsWithoutCommon(presets);
  const need = read ? foldersNeeded(model, library) : { fixable: [], full: [] };
  const change = (patch: Partial<DisplaySetup>) => void save(tidy({ ...d, ...patch }));
  const pick = (id: string | null) => {
    if (!one) { void save(withShow(d, moment, id, library)); return; }
    void save(d, undefined, presets.map((p, i) => { if (i !== who) return p; const { picture: _was, ...rest } = p; return id ? { ...rest, picture: id } : rest; }));
  };
  const addFolders = async () => {
    try { await ws.saveModel(withFolders(model, ws.info, library).model); setNote({ tone: 'green', text: FOLDERS_STAGED }); } catch (err) { setNote({ tone: 'red', text: `Not saved: ${errorText(err)}` }); }
  };
  const unset = (Object.keys(SUGGESTED_SHOWS) as DisplayMomentId[]).filter((m) => !shows[m]);
  const moments = DISPLAY_MOMENTS.filter((m) => !m.more || more || shows[m.id]);
  const hidden = DISPLAY_MOMENTS.length - moments.length;

  return (
    <>
      {failed && <div className="note red"><Icon name="warn" /><span>Your own visualizers could not be read: {failed}</span></div>}
      {note && <div className={`note ${note.tone}`} role="status"><Icon name={note.tone === 'green' ? 'check' : 'warn'} /><span>{note.text}</span></div>}
      {notes.map((n) => <div key={n} className="note amber"><Icon name="warn" /><span>{n}</span></div>)}
      {need.fixable.length > 0 && <div className="note amber"><Icon name="warn" /><span className="col grow" style={{ gap: 8 }}>
        <span>{list(need.fixable.map((i) => presetWords(presets[i], i)))} {need.fixable.length === 1 ? 'has a picture of its own here, but no folder' : 'have pictures of their own here, but no folders'} on the card to show {need.fixable.length === 1 ? 'the picture' : 'them'} from. A new preset list adds what is missing at the next flash.</span>
        <button type="button" className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => void addFolders()}><span className="b"><span className="i"><Icon name="plus" />Add with the next flash</span></span></button></span></div>}
      {need.full.length > 0 && <div className="note amber"><Icon name="warn" /><span>{list(need.full.map((i) => presetWords(presets[i], i)))} {need.full.length === 1 ? 'names' : 'name'} so many font folders that none for a picture fits, so the picture will not show. On Presets, take an extra folder out of the font.</span></div>}
      {(card?.shows.length ?? 0) > 0 && apart > 0 && <div className="note amber"><Icon name="warn" /><span>{apart === 1 ? 'One preset leaves' : `${apart} presets leave`} the card’s common folder out of {apart === 1 ? 'its' : 'their'} font, and the pictures are in that folder. On Presets, end the font with <b>;common</b> to have them there too.</span></div>}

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
              const id = shows[m.id], v = found(id), on = m.id === moment && !one, apartFrom = m.id === 'font' ? presets.filter((p) => p.picture).length : 0;
              return (
                <Fragment key={m.id}>
                <button type="button" className={`moment${on ? ' on' : ''}`} aria-pressed={on} onClick={() => { setMoment(m.id); setWho(null); }}>
                  {v ? <DisplayScreen v={forPreset(v, presets[0]?.name)} type={d.type} fps={fps} /> : <BareScreen text="" type={d.type} small />}
                  <span className="col" style={{ gap: 2, minWidth: 0 }}><b className="ellip" style={{ fontWeight: 600 }}>{m.name}</b><span className="hint ellip">{m.when}</span></span>
                  <span className="small" style={{ textAlign: 'right', maxWidth: 200, color: v ? 'var(--text)' : 'var(--mute)' }}>{v ? v.name : id ? 'Gone from your library' : m.stock}{apartFrom > 0 && <span className="hint" style={{ display: 'block' }}>{apartFrom} preset{apartFrom === 1 ? ' has its' : 's have their'} own</span>}</span>
                </button>
                {m.id === 'font' && moment === 'font' && presets.map((p, i) => {
                  const its = found(p.picture), shown = its ?? v;
                  return (
                    <button key={i} type="button" className={`moment one${i === who ? ' on' : ''}`} aria-pressed={i === who} onClick={() => setWho(i)}>
                      {shown ? <DisplayScreen v={forPreset(shown, p.name)} type={d.type} fps={fps} /> : <BareScreen text="" type={d.type} small />}
                      <b className="small ellip" style={{ fontWeight: 600 }}>{presetWords(p, i)}</b>
                      <span className="small" style={{ textAlign: 'right', maxWidth: 200, color: its ? 'var(--text)' : 'var(--mute)' }}>{its ? its.name : p.picture ? 'Gone from your library' : 'Same as the rest'}</span>
                    </button>
                  );
                })}
                </Fragment>
              );
            })}
            {hidden > 0 && <button type="button" className="gopen" onClick={() => setMore(true)}><Icon name="down" />{hidden} less used moments</button>}
          </div>
          <div className="dfoot">
            <span className="hint">{pictures.length ? `${pictures.length} picture${pictures.length === 1 ? '' : 's'}, ${sizeWords(pictures.reduce((n, s) => n + fileBytes(s.visualizer, type, fps), 0))}, for the Card step. ${waiting ? `The ones for ${waiting} show only after the next flash.` : 'Changing them needs no new build.'}` : 'Nothing picked: ProffieOS shows what it does by itself.'}</span>
            <label className="input sans" style={{ width: 176, height: 32, flex: 'none' }} title="More frames are smoother, and keep the saber busier."><span className="ellip">{fps} frames a second</span><span className="caret"><Icon name="down" /></span>
              <Select value={fps} aria-label="Frames a second" onChange={(e) => change({ fps: Number(e.target.value) })}>{FRAME_RATES.map((f) => <option key={f} value={f}>{f} frames a second{f === DEFAULT_FPS ? ' (usual)' : ''}</option>)}</Select></label>
          </div>
        </section>

        <div className="stepcol">
        <section className="panel fill" aria-label={`Pick for ${one ? oneName : at.name}`} data-tour="display-pick">
          <div className="ph"><h2 className="ellip">{one ? oneName : at.name}</h2><span className="hint ellip">{one ? `When ${oneName} is chosen` : at.when}</span></div>
          <div className="col" style={{ gap: 10, padding: '14px 18px', borderBottom: 'var(--rule)' }}>
            {showing ? <DisplayScreen key={`${showing.id}:${who}`} v={forPreset(showing, sample)} type={d.type} fps={fps} always label={`${showing.name}, as the display shows it`} /> : <BareScreen text={at.stock} type={d.type} />}
            <div className="row between" style={{ gap: 10 }}>
              <span className="col" style={{ gap: 2, minWidth: 0 }}><b className="ellip" style={{ fontWeight: 600 }}>{one && !mine ? 'Same as the rest' : showing ? showing.name : 'Left to ProffieOS'}</b><span className="hint">{one && !mine ? `${showing ? `${showing.name}, unless the font brings a picture.` : 'The font’s own picture, or the preset’s name.'} Pick a visualizer below for ${oneName} alone.` : showing ? `${showing.about} ${playWords(showing)}.`.trim() : 'Pick a visualizer below to show one of yours or ours.'}</span></span>
              {showing && (!one || mine) && <span className="row" style={{ gap: 6, flex: 'none' }}>
                <button type="button" className="btn sm" onClick={() => onEdit(showing)}><span className="b"><span className="i"><Icon name="gear" />{isOwn(showing) ? 'Edit' : 'Edit a copy'}</span></span></button>
                <button type="button" className="btn sm ghost" title={one ? `${oneName} then shows the same as the other presets` : `ProffieOS then shows: ${at.stock}`} onClick={() => pick(null)}><span className="b"><span className="i">Take off</span></span></button>
              </span>}
            </div>
            {moment === 'font' && !one && presets.length > 0 && <span className="hint">{every && showsPresetName(every) ? 'Each preset gets this picture with its own name. ' : ''}A font that brings its own picture shows that one. To replace it, or to give a preset something else, choose the preset in the list.</span>}
          </div>
          <div className="scroll col" style={{ gap: 14, padding: '12px 18px 16px' }}>
            {!read && <LoadingSpace text="Reading your visualizers…" compact />}
            {read && offeredFor(moment, all).map((g) => (
              <div key={g.name} className="col" style={{ gap: 8 }}>
                <span className="label">{g.name}</span>
                <div className="vizgrid">{g.list.map((v) => <VizCard key={v.id} v={forPreset(v, sample)} fps={fps} on={v.id === (one ? one.picture : shows[moment])} sub={at.stays && v.play === 'once' ? 'Plays once: too short here' : undefined} onPick={() => pick(v.id)} />)}</div>
              </div>
            ))}
            <span className="hint">Build your own in the <button type="button" className="holo" onClick={() => go('visualizers')}>Workshop</button>.</span>
          </div>
        </section>
        <NextStep from="display" go={go}>{pictures.length ? 'Copy the fonts and these pictures onto the saber’s card.' : 'Copy the fonts onto the saber’s card.'}</NextStep>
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
