// Workshop › Visualizer editor (docs/display-plan.md): a display's picture built from a library of elements. Pick one on
// the left and it goes on the screen; drag it where it belongs, set it on the right, and say when it shows on the
// timeline underneath. What the screen shows here is what the saber's will, dot for dot.

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode, type Ref } from 'react';
import {
  BLENDS, DEFAULT_FPS, DISPLAY_MOMENTS, ELEMENTS, ELEMENT_GROUPS, MAX_ELEMENTS, MAX_SECONDS, MIN_SECONDS, STARTER_VISUALIZERS, cleanVisualizer, displayType, elementKind, frameCount, frameTime, settingValue, unpackFrames, visualizerNotes,
  type DisplayMomentId, type ElementKind, type Setting, type SettingValue, type VizElement, type Visualizer,
} from '@hiltwright/core';
import { DisplayScreen } from './DisplayScreen';
import { Icon } from './Icon';
import { Select } from './Select';
import { errorText } from './errorText';
import { useSharedList, visualizerList } from './sharedLists';
import type { LeaveGuard } from './StyleEditor';
import { SPOTS, addElement, change, changeBoxes, changeElement, changeSetting, copyElements, dragBox, dragBoxes, dragSpan, dragSpans, moveElements, putAt, redo, removeElements, startHistory, undo, type Grip, type History, type Spot } from './visualizerEdit';
import { fileBytes, isOwn, newVisualizerId, sizeWords } from './visualizerWords';

const api = () => window.hiltwright;
const SCREEN = displayType('oled-128x32');
const FPS = DEFAULT_FPS;
const DRAFT = 'visualizer';
const DRAFT_DELAY_MS = 800;
const NONE: Visualizer[] = [];

/** What opens in the editor: the owner's own to change, or one of ours as a copy with a name of its own. */
export function forEditing(v: Visualizer | null): Visualizer {
  if (!v) return { id: newVisualizerId(''), name: '', by: '', about: '', play: 'loop', seconds: 3, for: [], elements: [] };
  return isOwn(v) ? v : { ...v, id: newVisualizerId(v.name), name: `My ${v.name}`, by: '' };
}

/** Each element in motion, for the library on the left. One that runs from a start to an end plays once. */
const SAMPLES: Record<string, Pick<Visualizer, 'play' | 'seconds' | 'elements'>> = Object.fromEntries(ELEMENTS.map((k) => [k.id, sampleOf(k)]));
function sampleOf(k: ElementKind): Pick<Visualizer, 'play' | 'seconds' | 'elements'> {
  const e: VizElement = { id: 'a', kind: k.id, box: [...k.box] as VizElement['box'] };
  const runs = visualizerNotes({ play: 'loop', elements: [e] }).some((n) => n.element === 'a');
  return { play: runs ? 'once' : 'loop', seconds: runs ? 1.4 : 3, elements: [e] };
}

interface Props {
  /** What to open; null for a new one. Opened once: the page is drawn afresh for another. */
  editing: Visualizer | null;
  /** Keep unsaved work against a crash, and offer back what one left. Off during the tour. */
  keepDrafts: boolean;
  onSaved: (v: Visualizer) => void;
  /** Open another in its place (asks first when there is unsaved work). */
  onOpen: (v: Visualizer | null) => void;
  onLibrary: () => void;
  onLeaveGuard: (guard: LeaveGuard | null) => void;
}

export function VisualizerEditor({ editing, keepDrafts, onSaved, onOpen, onLibrary, onLeaveGuard }: Props) {
  const [h, setH] = useState<History>(() => startHistory(forEditing(editing)));
  const v = h.now;
  // What is on disk: a visualizer of the owner's own as opened, or nothing yet.
  const [saved, setSaved] = useState<Visualizer | null>(() => (editing && isOwn(editing) ? editing : null));
  const first = useRef(v);
  const unsaved = saved ? JSON.stringify(cleanVisualizer(v)) !== JSON.stringify(cleanVisualizer(saved)) : v !== first.current;
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [tab, setTab] = useState<'element' | 'details'>('details');
  const [note, setNote] = useState<{ tone: 'green' | 'red'; text: string } | null>(null);
  const { value: library, read } = useSharedList(visualizerList, NONE);
  // A copy of one of ours, or one that was removed from the library while it was open here, can be saved as it is.
  const savable = !!v.name.trim() && (unsaved || (read && !library.some((x) => x.id === v.id)));
  const picked = v.elements.filter((e) => chosen.includes(e.id)), sel = picked.map((e) => e.id);
  // The one whose settings are on the right. Several chosen together move as one, and have none of their own.
  const el = picked.length === 1 ? picked[0] : null;

  const set = useCallback((next: Visualizer | ((v: Visualizer) => Visualizer), key?: string) => { setNote(null); setH((x) => change(x, typeof next === 'function' ? next(x.now) : next, key)); }, []);
  const choose = (ids: readonly string[]) => { setChosen(ids); setTab(ids.length ? 'element' : 'details'); };
  const pick = (id: string | null) => choose(id ? [id] : []);
  const put = (spot: Spot) => { const boxes = putAt(picked.map((e) => e.box), spot, DOT); set((x) => changeBoxes(x, new Map(picked.map((e, i) => [e.id, boxes[i]])))); };
  const copy = (ids: readonly string[]) => {
    const r = copyElements(v, ids);
    if (r) { set(r.v); choose(r.ids); }
    else if (ids.length > 1) setNote({ tone: 'red', text: `A visualizer holds ${MAX_ELEMENTS} elements at most, so there is no room for ${ids.length} more.` });
  };
  const stage = useRef<HTMLElement>(null);
  // Added with the mouse, it is the next thing the keys act on; from the keyboard, the library keeps the focus.
  const add = (kind: string, mouse: boolean) => {
    const r = addElement(v, kind);
    if (!r) return;
    set(r.v); pick(r.id);
    if (mouse) requestAnimationFrame(() => stage.current?.querySelector<HTMLElement>('.vbox.on')?.focus({ preventScroll: true }));
  };

  // ---- time ----
  const n = frameCount(v, FPS);
  const [playing, setPlaying] = useState(true);
  const [held, setHeld] = useState(0);
  const at = useRef(0);
  const clock = useRef<HTMLDivElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  const scrub = useRef<HTMLInputElement>(null);
  // The playhead moves with every frame, so it is moved here and not through React.
  const onFrame = useCallback((i: number | null) => {
    const f = i ?? n - 1;
    at.current = f;
    clock.current?.style.setProperty('--at', String(frameTime({ play: v.play }, f, n)));
    if (time.current) time.current.textContent = `${(f / FPS).toFixed(1)} s`;
    if (scrub.current) scrub.current.value = String(f);
  }, [n, v.play]);
  const toggle = useCallback(() => setPlaying((p) => { if (p) setHeld(at.current); return !p; }), []);
  const hold = (f: number) => { setPlaying(false); setHeld(Math.min(n - 1, Math.max(0, f))); };

  // ---- saving, and work not saved yet ----
  const draft = useDraft(unsaved ? v : null, keepDrafts);
  const save = async (): Promise<void> => {
    const clean = cleanVisualizer(v);
    if (!clean) throw new Error(v.name.trim() ? 'This visualizer is not in the expected form.' : 'Give the visualizer a name first.');
    await api().visualizers.save(clean);
    draft.clear();
    setSaved(clean); setH((x) => ({ ...x, now: x.now === v ? clean : x.now }));
    await visualizerList.refresh();
    onSaved(clean);
  };
  const saveNow = () => void save().then(() => setNote({ tone: 'green', text: 'Install, Display can use this visualizer now, and a saber that already shows it gets the new version on its next Card step.' }), (err: unknown) => setNote({ tone: 'red', text: `Not saved: ${errorText(err)}` }));
  const [leaving, setLeaving] = useState<{ proceed: () => void; stay?: () => void; error?: string } | null>(null);
  const unsavedRef = useRef(unsaved); unsavedRef.current = unsaved;
  useEffect(() => {
    onLeaveGuard((proceed, stay) => { if (unsavedRef.current) setLeaving({ proceed, stay }); else proceed(); });
    return () => onLeaveGuard(null);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const openOther = (other: Visualizer | null) => { const go = () => onOpen(other); if (unsaved) setLeaving({ proceed: go }); else go(); };

  // ---- keys ----
  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined);
  keys.current = (e) => {
    const t = e.target as HTMLElement | null;
    if (leaving || e.altKey) return;
    const typing = !!t?.closest?.('input[type=text], input[type=number], textarea, [contenteditable]');
    const ctrl = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    const done = () => e.preventDefault();
    // Saving works from the name field too: that is where the cursor is once a new one has its name.
    if (ctrl && key === 's') { done(); saveNow(); return; }
    if (typing) return;
    if (ctrl && key === 'z') { done(); setH(e.shiftKey ? redo : undo); return; }
    if (ctrl && key === 'y') { done(); setH(redo); return; }
    if (ctrl && key === 'd' && sel.length) { done(); copy(sel); return; }
    if (ctrl) return;
    // Keys a control under focus uses for itself stay that control's: a button has the space bar, a slider the arrows.
    if (e.key === ' ') { if (!t?.closest?.('input, button, select, [role=listbox]')) { done(); toggle(); } return; }
    if (!sel.length || t?.closest?.('input, select, [role=combobox], [role=listbox]')) return;
    const step = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
    if (step) { done(); const by = e.shiftKey ? 8 : 1; set((x) => changeBoxes(x, dragged(picked, 'move', step[0] * by * DOT[0], step[1] * by * DOT[1])), `nudge:${sel.join()}`); }
    else if (key === 'delete' || key === 'backspace') { done(); set((x) => removeElements(x, sel)); pick(null); }
    else if (key === 'escape') pick(null);
  };
  useEffect(() => { const on = (e: KeyboardEvent) => keys.current(e); window.addEventListener('keydown', on); return () => window.removeEventListener('keydown', on); }, []);

  const notes = useMemo(() => visualizerNotes(v), [v]);
  const full = v.elements.length >= MAX_ELEMENTS;
  const yours = library.filter((x) => x.id !== v.id);

  return (
    <div className="work veditor" ref={clock}>
      {/* The element library. */}
      <section className="panel fill" aria-label="Elements" data-tour="viz-elements">
        <div className="ph"><h2>Elements</h2></div>
        <div className="scroll col" style={{ gap: 12, padding: '12px 14px 16px' }}>
          {full && <span className="hint">A visualizer holds {MAX_ELEMENTS} elements at most.</span>}
          {ELEMENT_GROUPS.map((g) => (
            <div key={g} className="col" style={{ gap: 6 }}>
              <span className="label">{g}</span>
              {ELEMENTS.filter((k) => k.group === g).map((k) => (
                <button key={k.id} type="button" className="lookcard vizcard" disabled={full} title={k.about} aria-label={`Add ${k.name}`} onClick={(e) => add(k.id, e.detail > 0)}>
                  <DisplayScreen v={SAMPLES[k.id]} fps={FPS} />
                  <span className="cap" style={{ padding: '5px 9px 6px' }}><b style={{ fontWeight: 600, fontSize: 13 }}>{k.name}</b></span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </section>

      <div className="col" style={{ gap: 12, minHeight: 0, minWidth: 0 }}>
        <div className="toolbar">
          <label className="input sans" style={{ flex: '1 1 180px', height: 36 }}><input type="text" value={v.name} maxLength={80} placeholder="Name your visualizer" aria-label="Name" onChange={(e) => set({ ...v, name: e.target.value }, 'name')} /></label>
          {/* One piece, so a narrow window puts the name above them all. */}
          <span className="row" style={{ gap: 8 }}>
          <label className="input sans" style={{ width: 130, height: 36 }}><span>Open…</span><span className="caret"><Icon name="down" /></span>
            <Select value="" aria-label="Open a visualizer" onChange={(e) => { const id = e.target.value; openOther(id === 'new' ? null : library.find((x) => x.id === id) ?? STARTER_VISUALIZERS.find((x) => x.id === id) ?? null); }}>
              <option value="new">A new one</option>
              {yours.length > 0 && <optgroup label="Yours">{yours.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>}
              <optgroup label="Ours, as a copy">{STARTER_VISUALIZERS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>
            </Select></label>
          <button type="button" className="btn sm" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!h.past.length} onClick={() => setH(undo)}><span className="b"><span className="i"><Icon name="undo" /></span></span></button>
          <button type="button" className="btn sm" aria-label="Redo" title="Redo (Ctrl+Y)" disabled={!h.future.length} onClick={() => setH(redo)}><span className="b"><span className="i"><Icon name="redo" /></span></span></button>
          <button type="button" className="btn sm pri" disabled={!savable} title={!v.name.trim() ? 'Give the visualizer a name first' : 'Ctrl+S'} onClick={saveNow} data-tour="viz-save"><span className="b"><span className="i"><Icon name="check" />{savable || !saved ? 'Save' : 'Saved'}</span></span></button>
          </span>
        </div>
        {draft.found && <div className="note amber" role="status"><Icon name="undo" /><span className="row wrap" style={{ gap: 10 }}><span>“{draft.found.name.trim() || 'A visualizer'}” was not saved when Hiltwright last stopped.</span>
          <button type="button" className="btn sm" onClick={() => { const back = draft.found!; draft.take(); set(back); pick(null); }}><span className="b"><span className="i">Bring it back</span></span></button>
          <button type="button" className="btn sm ghost" onClick={draft.dismiss}><span className="b"><span className="i">Throw it away</span></span></button></span></div>}
        {note && <div className={`note ${note.tone}`} role="status"><Icon name={note.tone === 'green' ? 'check' : 'warn'} /><span>{note.tone === 'green' && <>Saved to <button type="button" className="holo" onClick={onLibrary}>Visualizers</button>. </>}{note.text}</span></div>}

        <section ref={stage} className="panel" style={{ flex: 'none' }} aria-label="Screen" data-tour="viz-stage">
          <Stage v={v} sel={sel} onSel={choose} onBoxes={(boxes, key) => set((x) => changeBoxes(x, boxes), key)}>
            {(over, picture) => <DisplayScreen v={v} fps={FPS} always frame={playing ? undefined : Math.min(held, n - 1)} onFrame={onFrame} label="The screen" picture={picture}>{over}</DisplayScreen>}
          </Stage>
          <div className="row" style={{ gap: 12, padding: '0 18px 12px' }}>
            <button type="button" className="btn sm" aria-label={playing ? 'Pause' : 'Play'} title="Space" onClick={toggle}><span className="b"><span className="i">{playing ? <PauseMark /> : <Icon name="play" />}{playing ? 'Pause' : 'Play'}</span></span></button>
            <span className="slider"><span className="track" /><span className="fill" style={{ width: 'calc(var(--at,0)*100%)' }} /><input ref={scrub} type="range" min={0} max={n - 1} step={1} defaultValue={0} aria-label="Time" onChange={(e) => hold(Number(e.target.value))} /></span>
            <span className="hint mono nowrap"><span ref={time}>0.0 s</span> of {v.seconds} s</span>
          </div>
          {notes.length > 0 && <div className="col" style={{ gap: 6, padding: '0 18px 14px' }}>{notes.map((x) => <button key={`${x.element}${x.text}`} type="button" className={`note${x.element ? ' amber' : ''}`} style={{ padding: '8px 12px', textAlign: 'left' }} disabled={!x.element} onClick={() => pick(x.element)}><Icon name={x.element ? 'warn' : 'info'} /><span>{x.text}</span></button>)}</div>}
        </section>

        <section className="panel fill" style={{ flex: '1 1 180px' }} aria-label="Layers" data-tour="viz-layers">
          <div className="ph"><h2>Layers</h2><span className="hint">The top one is drawn over the rest. Drag a bar’s ends to say when it shows. Ctrl+click to choose several.</span></div>
          <div className="scroll vlayers">
            {!v.elements.length && <div className="li hint">Pick an element on the left to start.</div>}
            {[...v.elements].reverse().map((e) => {
              // Moving one of several chosen moves them all. Hiding, duplicating and removing go for the row they are on.
              const going = sel.includes(e.id) ? sel : [e.id];
              return (
                <Layer key={e.id} e={e} sel={sel} full={full} top={going.includes(v.elements[v.elements.length - 1].id)} bottom={going.includes(v.elements[0].id)}
                  onSel={choose} onMove={(by) => set((x) => moveElements(x, going, by))}
                  onHide={() => set((x) => changeElement(x, e.id, { hidden: e.hidden ? undefined : true }))}
                  onCopy={() => copy([e.id])}
                  onRemove={() => { set((x) => removeElements(x, [e.id])); if (sel.includes(e.id)) choose(sel.filter((id) => id !== e.id)); }}
                  onSpan={(span, key) => set((x) => changeElement(x, e.id, { span }), key)}
                  onShift={(ids) => { const from = v.elements.filter((x) => ids.includes(x.id)); return (by, key) => { const spans = dragSpans(from.map((x) => x.span), by); set((x) => from.reduce((y, f, i) => changeElement(y, f.id, { span: spans[i] }), x), key); }; }} />
              );
            })}
          </div>
        </section>
      </div>

      <section className="panel fill" aria-label="Settings" data-tour="viz-settings">
        <div className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === 'element'} className={tab === 'element' ? 'on' : ''} disabled={!sel.length} onClick={() => setTab('element')}>{el ? nameOf(el) : sel.length ? `${sel.length} layers` : 'Element'}</button>
          <button type="button" role="tab" aria-selected={tab === 'details' || !sel.length} className={tab === 'details' || !sel.length ? 'on' : ''} onClick={() => setTab('details')}>The whole picture</button>
        </div>
        <div className="scroll col" style={{ gap: 14, padding: '14px 18px 18px' }}>
          {el && tab === 'element'
            ? <ElementSettings key={el.id} e={el} seconds={v.seconds} onPut={put}
                onSetting={(s, value) => set((x) => changeSetting(x, el.id, s, value), `set:${el.id}:${s}`)}
                onPatch={(patch, key) => set((x) => changeElement(x, el.id, patch), key && `${key}:${el.id}`)} />
            : sel.length && tab === 'element'
              ? <Several n={sel.length} onPut={put} />
              : <Details v={v} set={set} />}
        </div>
      </section>

      {leaving && (
        <div className="dialog-back" role="presentation" onKeyDown={(e) => { if (e.key === 'Escape') { leaving.stay?.(); setLeaving(null); } }}>
          <section className="panel dialog" role="alertdialog" aria-modal="true" aria-labelledby="viz-leave-title" aria-describedby="viz-leave-text" style={{ width: 'min(520px, 92vw)' }}>
            <div className="ph"><h2 id="viz-leave-title">Save your visualizer first?</h2></div>
            <div className="pb col" style={{ gap: 14 }}>
              <p id="viz-leave-text" className="dim" style={{ fontSize: 13.5 }}>{v.name.trim() ? `“${v.name.trim()}”` : 'This visualizer'} has changes that are not saved. Leave now and they are lost.</p>
              {leaving.error && <div className="note red"><Icon name="warn" /><span>Not saved: {leaving.error}</span></div>}
              {!v.name.trim() && <label className="input sans"><input type="text" autoFocus value={v.name} maxLength={80} placeholder="Give the visualizer a name to save it" aria-label="Name to save under" onChange={(e) => set({ ...v, name: e.target.value }, 'name')} /></label>}
              <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
                <button type="button" className="chip" onClick={() => { leaving.stay?.(); setLeaving(null); }}>Stay</button>
                <button type="button" className="btn sm danger" onClick={() => { const go = leaving.proceed; setLeaving(null); draft.clear(); go(); }}><span className="b"><span className="i">Leave without saving</span></span></button>
                <button type="button" className="btn sm pri" disabled={!v.name.trim()} onClick={() => { const go = leaving.proceed; void save().then(() => { setLeaving(null); go(); }, (err: unknown) => setLeaving({ ...leaving, error: errorText(err) })); }}><span className="b"><span className="i"><Icon name="check" />Save and leave</span></span></button>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

const PauseMark = () => <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 3h3v10H4zM9 3h3v10H9z" fill="currentColor" /></svg>;

/** An element as the layer list calls it: its words, when it has some. */
function nameOf(e: VizElement): string {
  const k = elementKind(e.kind)!;
  const words = k.settings.find((s) => s.kind === 'text');
  return words ? `${k.name}: ${String(settingValue(k, e.set, words.id)) || 'empty'}` : k.name;
}

/**
 * Follow a pointer from where it was pressed until it is let go; `move` is given how far it is from there, in pixels,
 * and whether Alt is held. `click` is for one let go where it was pressed, give or take a hand that is not quite still.
 */
function follow(e: ReactPointerEvent, move: (dx: number, dy: number, alt: boolean) => void, click?: () => void): void {
  e.stopPropagation();
  if (e.button !== 0) return;
  e.preventDefault();
  const x = e.clientX, y = e.clientY;
  let moved = false;
  const on = (m: PointerEvent) => { moved ||= Math.hypot(m.clientX - x, m.clientY - y) >= 3; if (moved) move(m.clientX - x, m.clientY - y, m.altKey); };
  const end = (u: PointerEvent) => { window.removeEventListener('pointermove', on); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end); if (!moved && u.type === 'pointerup') click?.(); };
  window.addEventListener('pointermove', on); window.addEventListener('pointerup', end); window.addEventListener('pointercancel', end);
}
let drags = 0;

/** Ctrl, or Command on a Mac: choose one more, or one less. */
const also = (e: { ctrlKey: boolean; metaKey: boolean }) => e.ctrlKey || e.metaKey;
/** What is chosen once one is clicked. */
const clicked = (sel: readonly string[], id: string, more: boolean): readonly string[] => (!more ? [id] : sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);
/** What is chosen while one is held, and goes along when it is dragged: several stay together until it turns out to be a click. */
const pressed = (sel: readonly string[], id: string, more: boolean): readonly string[] => (sel.includes(id) ? sel : clicked(sel, id, more));

/** One of the screen's dots, in percent across and down. */
const DOT = [100 / SCREEN.w, 100 / SCREEN.h] as const;
/** The boxes these have after a drag: one by what is held of it, several as one. */
function dragged(from: readonly VizElement[], grip: Grip, dx: number, dy: number, snap?: readonly [number, number]): Map<string, VizElement['box']> {
  const boxes = from.length > 1 ? dragBoxes(from.map((e) => e.box), dx, dy, DOT, snap) : from.map((e) => dragBox(e.box, grip, dx, dy, snap));
  return new Map(from.map((e, i) => [e.id, boxes[i]]));
}

const GRIPS: readonly Exclude<Grip, 'move'>[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const boxStyle = ([x, y, w, h]: readonly number[]): CSSProperties => ({ left: `${x}%`, top: `${y}%`, width: `${w}%`, height: `${h}%` });

/** The screen with the boxes of its elements over it: press one to choose it, drag it to move it, drag an edge to size it. */
function Stage({ v, sel, onSel, onBoxes, children }: { v: Visualizer; sel: readonly string[]; onSel: (ids: readonly string[]) => void; onBoxes: (boxes: Map<string, VizElement['box']>, key: string) => void; children: (over: ReactNode, picture: Ref<HTMLDivElement>) => ReactNode }) {
  const area = useRef<HTMLDivElement>(null);
  const start = (e: ReactPointerEvent, el: VizElement, grip: Grip) => {
    const r = area.current!.getBoundingClientRect(), key = `drag${++drags}`;
    const ids = pressed(sel, el.id, also(e)), from = v.elements.filter((x) => ids.includes(x.id));
    onSel(ids);
    if (grip === 'move') (e.currentTarget as HTMLElement).focus?.({ preventScroll: true });
    // Six pixels on the owner's screen is close enough to catch an edge or the middle; held Alt, nothing catches.
    follow(e, (dx, dy, alt) => onBoxes(dragged(from, grip, (dx / r.width) * 100, (dy / r.height) * 100, alt ? [0, 0] : [(6 / r.width) * 100, (6 / r.height) * 100]), key),
      grip === 'move' && on(el) ? () => onSel(clicked(sel, el.id, also(e))) : undefined);
  };
  const on = (e: VizElement) => sel.includes(e.id), only = sel.length === 1 ? v.elements.find(on) : undefined;
  // Small ones over large ones, whatever is drawn over what, so a scene that fills the screen never covers the rest from
  // the mouse. Of two the same size a chosen one is on top.
  const size = (e: VizElement) => e.box[2] * e.box[3];
  const boxes = v.elements.filter((e) => !e.hidden || on(e)).sort((a, b) => size(b) - size(a) || Number(on(a)) - Number(on(b)));
  const label = (e: VizElement) => (!on(e) ? nameOf(e) : only ? `${nameOf(e)}, chosen. The arrow keys move it.` : `${nameOf(e)}, one of ${sel.length} chosen. The arrow keys move them as one.`);
  return (
    <div className="vstage" onPointerDown={(p) => { if (!also(p)) onSel([]); }}>
      {children(<>
        {boxes.map((e) => <div key={e.id} className={`vbox${on(e) ? ' on' : ''}`} style={boxStyle(e.box)} tabIndex={on(e) ? 0 : -1} role="group" title={nameOf(e)} aria-label={label(e)} onPointerDown={(p) => start(p, e, 'move')} />)}
        {only && <div className="vgrips" style={boxStyle(only.box)}>{GRIPS.map((g) => <span key={g} className={`vgrip ${g}`} onPointerDown={(p) => start(p, only, g)} />)}</div>}
      </>, area)}
    </div>
  );
}

/** One element in the layer list, with the time it shows. */
function Layer({ e, sel, top, bottom, full, onSel, onMove, onHide, onCopy, onRemove, onSpan, onShift }: { e: VizElement; sel: readonly string[]; top: boolean; bottom: boolean; /** No room for one more. */ full: boolean; onSel: (ids: readonly string[]) => void; onMove: (by: 1 | -1) => void; onHide: () => void; onCopy: () => void; onRemove: () => void; onSpan: (span: [number, number] | undefined, key: string) => void; /** Several are about to be moved in time together: what to call as they are. */ onShift: (ids: readonly string[]) => (by: number, key: string) => void }) {
  const lane = useRef<HTMLDivElement>(null);
  const span = e.span ?? [0, 1] as const, on = sel.includes(e.id);
  const click = (p: { ctrlKey: boolean; metaKey: boolean }) => onSel(clicked(sel, e.id, also(p)));
  const start = (p: ReactPointerEvent, end: 'move' | 'from' | 'to') => {
    const w = lane.current!.getBoundingClientRect().width || 1, key = `drag${++drags}`, from: [number, number] = [span[0], span[1]];
    const ids = pressed(sel, e.id, also(p)), shift = end === 'move' && ids.length > 1 ? onShift(ids) : null;
    onSel(ids);
    follow(p, (dx) => (shift ? shift(dx / w, key) : onSpan(dragSpan(from, end, dx / w), key)), on ? () => click(p) : undefined);
  };
  const name = nameOf(e), going = on && sel.length > 1 ? `the ${sel.length} chosen layers` : name;
  return (
    <div className={`vlayer${on ? ' on' : ''}${e.hidden ? ' off' : ''}`}>
      <button type="button" className="chip" aria-pressed={!e.hidden} aria-label={`${e.hidden ? 'Show' : 'Hide'} ${name}`} title={e.hidden ? 'Hidden: left out of the picture' : 'Hide it'} onClick={onHide}><Icon name={e.hidden ? 'x' : 'eye'} /></button>
      <button type="button" className="ellip vname" aria-pressed={on} title="Ctrl+click to choose several" onClick={click}>{name}</button>
      <div ref={lane} className="vlane" onPointerDown={click}>
        <div className="vspan" style={{ left: `${span[0] * 100}%`, width: `${(span[1] - span[0]) * 100}%` }} onPointerDown={(p) => start(p, 'move')}>
          <i className="l" onPointerDown={(p) => start(p, 'from')} /><i className="r" onPointerDown={(p) => start(p, 'to')} />
        </div>
      </div>
      <span className="row" style={{ gap: 2 }}>
        <button type="button" className="chip" aria-label={`Move ${going} up`} title={going === name ? 'Move up' : `Move ${going} up`} disabled={top} onClick={() => onMove(1)}><Icon name="up" /></button>
        <button type="button" className="chip" aria-label={`Move ${going} down`} title={going === name ? 'Move down' : `Move ${going} down`} disabled={bottom} onClick={() => onMove(-1)}><Icon name="down" /></button>
        <button type="button" className="chip" aria-label={`Duplicate ${name}`} title="Duplicate" disabled={full} onClick={onCopy}><Icon name="copy" /></button>
        <button type="button" className="chip vdel" aria-label={`Remove ${name}`} title="Remove" onClick={onRemove}><Icon name="trash" /></button>
      </span>
    </div>
  );
}

function Range({ name, value, min, max, step = 1, unit, onChange }: { name: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (n: number) => void }) {
  const fill = ((Math.min(max, Math.max(min, value)) - min) / (max - min)) * 100;
  return (
    <div className="field"><span className="row between"><span className="small">{name}</span><span className="hint mono">{value}{unit ?? ''}</span></span>
      <span className="slider"><span className="track" /><span className="fill" style={{ width: `${fill}%` }} /><input type="range" min={min} max={max} step={step} value={value} aria-label={name} onChange={(e) => onChange(Number(e.target.value))} /></span></div>
  );
}

function SettingField({ s, value, onChange }: { s: Setting; value: SettingValue; onChange: (v: SettingValue) => void }) {
  switch (s.kind) {
    case 'range': return <Range name={s.name} value={value as number} min={s.min} max={s.max} step={s.step} unit={s.unit && (/^[%°]/.test(s.unit) ? s.unit : ` ${s.unit}`)} onChange={onChange} />;
    case 'choice': return <label className="field"><span className="small">{s.name}</span><span className="input sans" style={{ height: 34 }}><span className="ellip">{s.options.find((o) => o.id === value)?.name}</span><span className="caret"><Icon name="down" /></span>
      <Select value={value as string} aria-label={s.name} onChange={(e) => onChange(e.target.value)}>{s.options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></span></label>;
    case 'switch': return <div className="row between"><span className="small">{s.name}</span><button type="button" className={`tog ${value ? 'on' : ''}`} role="switch" aria-checked={!!value} aria-label={s.name} onClick={() => onChange(!value)}><i /></button></div>;
    case 'text': return <label className="field"><span className="small">{s.name}</span><span className="input sans" style={{ height: 34 }}><input type="text" value={value as string} maxLength={s.max} aria-label={s.name} onChange={(e) => onChange(e.target.value)} /></span></label>;
    case 'frames': { const f = unpackFrames(value as string); return <div className="row between"><span className="small">{s.name}</span><span className="hint mono">{f ? `${f.n}, ${f.w} × ${f.h} each` : 'None'}</span></div>; }
  }
}

/** A number to type. What is typed stays as typed until the field is left: half of "120" may be too small, or nothing yet. */
function NumberField({ name, value, min, max, step, onChange }: { name: string; value: number; min: number; max: number; step: number; onChange: (n: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const leave = () => { const n = text?.trim() ? Number(text) : NaN; if (n < min || n > max) onChange(Math.min(max, Math.max(min, n))); setText(null); };
  return (
    <label className="field" style={{ gap: 4 }}><span className="hint">{name}</span><span className="input" style={{ height: 32, padding: '0 8px' }}>
      <input type="number" value={text ?? value} min={min} max={max} step={step} aria-label={name} onBlur={leave} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        onChange={(e) => { setText(e.target.value); const n = e.target.valueAsNumber; if (n >= min && n <= max) onChange(n); }} /></span></label>
  );
}

/** Against an edge of the screen, or in the middle of it. */
const Spots = ({ onPut }: { onPut: (spot: Spot) => void }) => <>{SPOTS.map((s) => <button key={s.id} type="button" className="chip" onClick={() => onPut(s.id)}>{s.name}</button>)}</>;

function ElementSettings({ e, seconds, onSetting, onPatch, onPut }: { e: VizElement; seconds: number; onSetting: (s: string, v: SettingValue) => void; onPatch: (patch: Partial<VizElement>, key?: string) => void; onPut: (spot: Spot) => void }) {
  const k = elementKind(e.kind)!;
  // In the screen's own pixels, as everything else about a small display is.
  const px = (i: 0 | 1 | 2 | 3) => Math.round((e.box[i] / 100) * (i % 2 ? SCREEN.h : SCREEN.w));
  const place = (i: 0 | 1 | 2 | 3, n: number) => { const box = [...e.box] as VizElement['box']; box[i] = (n / (i % 2 ? SCREEN.h : SCREEN.w)) * 100; onPatch({ box }, `box${i}`); };
  const span = e.span ?? [0, 1];
  const when = (from: number, to: number) => onPatch({ span: from <= 0 && to >= 1 ? undefined : [Math.max(0, from), Math.min(1, to)] }, 'span');
  return (
    <>
      <span className="hint">{k.about}.</span>
      {k.settings.map((s) => <SettingField key={s.id} s={s} value={settingValue(k, e.set, s.id)} onChange={(v) => onSetting(s.id, v)} />)}
      <div className="field"><span className="small">Over what is under it</span>
        <div className="seg" role="group" aria-label="Over what is under it">{BLENDS.map((b) => <button key={b.id} type="button" className={(e.blend ?? 'light') === b.id ? 'on' : ''} aria-pressed={(e.blend ?? 'light') === b.id} onClick={() => onPatch({ blend: b.id === 'light' ? undefined : b.id })}>{b.name}</button>)}</div></div>
      <div className="col" style={{ gap: 8 }}>
        <span className="label">Place, in pixels</span>
        <div className="grid4" style={{ gap: 8 }}>
          <NumberField name="Left" value={px(0)} min={-256} max={256} step={1} onChange={(n) => place(0, n)} />
          <NumberField name="Top" value={px(1)} min={-64} max={64} step={1} onChange={(n) => place(1, n)} />
          <NumberField name="Width" value={px(2)} min={2} max={512} step={1} onChange={(n) => place(2, n)} />
          <NumberField name="Height" value={px(3)} min={1} max={128} step={1} onChange={(n) => place(3, n)} />
        </div>
        <span className="row wrap" style={{ gap: 6 }}>
          <button type="button" className="chip" onClick={() => onPatch({ box: [0, 0, 100, 100] })}>Fill the screen</button>
          <Spots onPut={onPut} />
        </span>
      </div>
      <div className="col" style={{ gap: 8 }}>
        <span className="label">Shows, in seconds</span>
        <div className="grid2" style={{ gap: 8 }}>
          <NumberField name="From" value={Math.round(span[0] * seconds * 100) / 100} min={0} max={seconds} step={0.1} onChange={(n) => when(Math.min(n / seconds, span[1] - 0.02), span[1])} />
          <NumberField name="Until" value={Math.round(span[1] * seconds * 100) / 100} min={0} max={seconds} step={0.1} onChange={(n) => when(span[0], Math.max(n / seconds, span[0] + 0.02))} />
        </div>
      </div>
    </>
  );
}

/** In place of the settings when several are chosen: what can be done to them together. */
function Several({ n, onPut }: { n: number; onPut: (spot: Spot) => void }) {
  return (
    <>
      <span className="hint">These {n} layers move as one. Drag any of them on the screen, or use the arrow keys.</span>
      <span className="hint">Ctrl+click a layer to add another or take one out. To change a layer’s settings, click that layer on its own.</span>
      <div className="col" style={{ gap: 8 }}>
        <span className="label">Place them together</span>
        <span className="row wrap" style={{ gap: 6 }}><Spots onPut={onPut} /></span>
      </div>
    </>
  );
}

/** How the whole of it plays, what it is for, and who made it. */
function Details({ v, set }: { v: Visualizer; set: (next: Visualizer, key?: string) => void }) {
  const flip = (id: DisplayMomentId) => set({ ...v, for: v.for.includes(id) ? v.for.filter((m) => m !== id) : [...v.for, id] });
  return (
    <>
      <div className="field"><span className="small">How it plays</span>
        <div className="seg" role="group" aria-label="How it plays">
          <button type="button" className={v.play === 'loop' ? 'on' : ''} aria-pressed={v.play === 'loop'} onClick={() => set({ ...v, play: 'loop' })}>Over and over</button>
          <button type="button" className={v.play === 'once' ? 'on' : ''} aria-pressed={v.play === 'once'} onClick={() => set({ ...v, play: 'once' })}>Once</button>
        </div>
        <span className="hint">{v.play === 'loop' ? 'For moments that go on, such as Blade on and Blade off.' : 'For moments that pass, such as a clash. The display then goes back to what it showed.'}</span></div>
      <Range name="Length" value={v.seconds} min={MIN_SECONDS} max={MAX_SECONDS} step={0.1} unit=" s" onChange={(n) => set({ ...v, seconds: Math.round(n * 10) / 10 }, 'seconds')} />
      <span className="hint">About {sizeWords(fileBytes(v, SCREEN, FPS))} on the card.</span>
      <div className="col" style={{ gap: 8 }}><span className="label">Made for</span>
        <span className="row wrap" style={{ gap: 6 }}>{DISPLAY_MOMENTS.map((m) => <button key={m.id} type="button" className={`chip${v.for.includes(m.id) ? ' sel' : ''}`} aria-pressed={v.for.includes(m.id)} title={m.when} onClick={() => flip(m.id)}>{m.name}</button>)}</span>
        <span className="hint">The picked moments offer this visualizer first. Any moment can show any visualizer.</span></div>
      <label className="field"><span className="small">About</span><textarea className="textarea" rows={2} value={v.about} maxLength={400} placeholder="What the picture shows" aria-label="About" onChange={(e) => set({ ...v, about: e.target.value }, 'about')} /></label>
      <label className="field"><span className="small">By</span><span className="input sans" style={{ height: 34 }}><input type="text" value={v.by} maxLength={80} placeholder="You" aria-label="By" onChange={(e) => set({ ...v, by: e.target.value }, 'by')} /></span></label>
    </>
  );
}

/** Unsaved work kept on disk against a crash, as the Style editor's is (styleDraft.ts), and what a crash left behind. */
function useDraft(v: Visualizer | null, on: boolean): { found: Visualizer | null; /** It is open again. */ take: () => void; /** Throw away what was found. */ dismiss: () => void; /** The work here is saved, or let go. */ clear: () => void } {
  // Undefined until what is on disk has been read.
  const [found, setFound] = useState<Visualizer | null | undefined>(undefined);
  /** The draft on disk is of the work here, not one still on offer. */
  const ours = useRef(false);
  useEffect(() => {
    if (!on) return;
    let live = true;
    void api().drafts.get(DRAFT).then((d) => { if (live) setFound(d ? draftOf(d.value) : null); }, () => { if (live) setFound(null); });
    return () => { live = false; };
  }, [on]);
  const drop = () => { ours.current = false; void api().drafts.clear(DRAFT).catch(() => undefined); };
  const clear = () => { if (ours.current) drop(); };
  // One left by a crash stays on disk, and nothing is written over it, until the owner says what to do with it.
  useEffect(() => {
    if (!on || found !== null) return;
    if (!v) { clear(); return; }
    const t = setTimeout(() => { ours.current = true; void api().drafts.put(DRAFT, v).catch((err: unknown) => console.warn(`[visualizer] the unsaved work could not be kept against a crash: ${errorText(err)}`)); }, DRAFT_DELAY_MS);
    return () => clearTimeout(t);
  }, [v, on, found]); // eslint-disable-line react-hooks/exhaustive-deps
  return { found: found ?? null, take: () => { ours.current = true; setFound(null); }, dismiss: () => { setFound(null); drop(); }, clear };
}
/** A draft as it can be opened: it may have no name yet, which a saved one must. */
function draftOf(raw: unknown): Visualizer | null {
  const r = raw as Visualizer | null, named = typeof r?.name === 'string' && !!r.name.trim();
  const v = cleanVisualizer(r && typeof r === 'object' ? { ...r, name: named ? r.name : 'x' } : r);
  return v && { ...v, name: named ? v.name : '' };
}
