// The style editor: build a look and watch it on the blade, then save it as a look.
//
// Two ways in. "Simple" is a stack of plain-language blocks (core/styleBuilder.ts) for people who want a colour and a
// few effects. "Full" is the tree editor (TreeEditor.tsx): every ProffieOS template, nested however Layers<> allows,
// with the same reach as the official style editor. A simple look can be opened as a tree at any time; the C++ that
// gets compiled is the same kind of alias either way.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BASES, EFFECTS, POSTOFFS, PREONS, TRANSITIONS, aliasFor, checkStyle, defaultStyle, defaultTree, evaluateStyle, inFullColour, isStyleDoc, isTreeDoc, newBlock, offered, parseStyle, printStyle, registerStyleSim, sharedSettings, styleToCpp, styleToLook, withOrigin, styleToSim, treeFromCpp, treeToCpp, treeToLook, treeToSim, type Block, type BlockDef, type Cue, type Knob, type LookDef, type Node, type StyleDoc, type StyleOrigin, type StyleProblem, type TreeDoc } from '@hiltwright/core';
import { BladePreview } from './BladePreview';
import { ColourSwatch } from './ColourSwatch';
import { useHistory } from './editorHistory';
import { Icon } from './Icon';
import { Loader } from './Loader';
import { PreviewNote } from './PreviewNote';
import { PasteStyle, TreeEditor } from './TreeEditor';
import { itemOf } from './pageParts';
import type { Showing } from './showing';
import { Select } from './Select';
import { sameDoc, sameTree, saveTarget, type EditorMode } from './styleSave';
import { useKeepDraft, type EditorDraft, type StyleDraft } from './styleDraft';
import { errorText } from './errorText';
import { ASSISTANT_CREDIT, type AssistantProposal, type AssistantRequest } from '../../shared/assistant';

const api = () => window.hiltwright;

type Draft = EditorDraft;
/** Asked before the editor is left: `proceed` once the owner has saved or let the changes go, `stay` when they stay. */
export type LeaveGuard = (proceed: () => void, stay?: () => void) => void;

/** The open editor, as the assistant works with it (assistantActions.ts). */
export interface EditorHandle {
  /** The style as it stands, noted as the one the assistant was asked about. */
  style(): NonNullable<AssistantRequest['style']>;
  /** Put the assistant's style in, as one step to undo. False: the owner changed theirs meanwhile, so nothing was replaced. `anyway`: they said to. */
  take(p: AssistantProposal, anyway?: boolean): boolean;
  /** Save as the Save button does, and give the saved style. Throws with why not. */
  save(): Promise<LookDef>;
  /** What is saved already under this style, or null for a new one. */
  savedAs: string | null;
  unsaved: boolean;
}
const PREVIEW_ID = 'style_editor_preview';
/** A Simple style as the full editor opens it. */
const asTree = (doc: StyleDoc): TreeDoc => treeFromCpp(styleToCpp(doc, 'X'), doc.name);

export function StyleEditor({ editing, restored, keepDrafts = true, onSaved, onDemo, onLeaveGuard, onHandle, assistant, show, inBrowser }: {
  editing: LookDef | null;
  /** A layer the assistant shows here. */
  show?: Showing | null;
  /** Unsaved work a crash took away (styleDraft.ts), to carry on with. `editing` is then the saved style it was editing, if that is still there. */
  restored?: StyleDraft | null;
  /** False while an older draft is still on offer: this editor's work is not kept against a crash until the owner answers. */
  keepDrafts?: boolean;
  /** The assistant beside the page (App.tsx), where there is one: whether it is open, and opening and closing it. */
  assistant?: { open: boolean; toggle: () => void };
  onHandle?: (handle: EditorHandle | null) => void;
  onSaved: (look: LookDef) => void; onDemo: (lookId: string) => void; onLeaveGuard?: (guard: LeaveGuard | null) => void; /** The workshop on the website: saved styles last the visit. */ inBrowser?: boolean;
}) {
  const ownStyle = !!editing && (isStyleDoc(editing.style) || isTreeDoc(editing.style));
  // What the editor opens with. `from` is the saved style, or a new one: a restored draft is unsaved against it, in the
  // halves it had changed.
  const [opened] = useState((): { from: Draft; on: Draft } => {
    const base: Draft = {
      doc: editing && isStyleDoc(editing.style) ? inFullColour(structuredClone(editing.style)) : defaultStyle(),
      tree: editing && isTreeDoc(editing.style) ? structuredClone(editing.style) : defaultTree(),
      mode: editing && isTreeDoc(editing.style) ? 'tree' : 'simple',
      ...(editing && isTreeDoc(editing.style) && editing.madeWith ? { madeWith: editing.madeWith } : {}),
    };
    if (!restored) return { from: base, on: base };
    const r = structuredClone(restored.draft); r.doc = inFullColour(r.doc);
    return { from: { doc: restored.docChanged ? base.doc : r.doc, tree: restored.treeChanged ? base.tree : r.tree, mode: r.mode }, on: r };
  });
  // The whole document, both editors' halves of it and which one is showing, under undo and redo (editorHistory.ts).
  const history = useHistory<Draft>(() => opened.on, ownStyle && !restored);
  const { doc, tree, mode } = history.present;
  const setTree = (fn: (t: TreeDoc) => TreeDoc, step = false, keys?: string[]) => history.edit((s) => ({ ...s, tree: fn(s.tree), keys: keys ?? s.keys }), step);
  const setMode = (m: Draft['mode']) => history.view((s) => (s.mode === m ? s : { ...s, mode: m }));
  // Once saved, further saves update the same look rather than making another. A restored draft of a style that has
  // since gone from Styles is saved as a new one.
  const [editingId, setEditingId] = useState<string | null>(restored ? (restored.editingId && editing?.id === restored.editingId ? restored.editingId : null) : ownStyle ? editing!.id : null);
  // What Save writes is the half the owner changed, not whichever tab is showing (styleSave.ts).
  const [savedMode, setSavedMode] = useState<EditorMode>(restored?.savedMode ?? (editing && isTreeDoc(editing.style) ? 'tree' : 'simple'));
  const since = history.saved ?? opened.from;
  const docChanged = useMemo(() => !sameDoc(since.doc, doc), [since.doc, doc]);
  const treeChanged = useMemo(() => !sameTree(since.tree, tree), [since.tree, tree]);
  const target = saveTarget({ showing: mode, docChanged, treeChanged, originalMode: savedMode, isNew: !editingId });
  // Worth a warning on the way out: work that would be lost. A Simple style only opened in the full editor is not that.
  const onlyOpened = useMemo(() => treeChanged && sameTree(tree, asTree(since.doc)), [treeChanged, tree, since.doc]);
  const unsaved = docChanged || (treeChanged && !onlyOpened);
  const dirty = !editingId || unsaved;
  const [leaving, setLeaving] = useState<{ proceed: () => void; stay?: () => void; error?: string } | null>(null);
  const stay = () => { leaving?.stay?.(); setLeaving(null); };
  const unsavedRef = useRef(unsaved); unsavedRef.current = unsaved;
  useEffect(() => {
    onLeaveGuard?.((proceed, stay) => { if (unsavedRef.current) setLeaving({ proceed, stay }); else proceed(); });
    // Closing or reloading the window: main asks the owner (will-prevent-unload) when this says there is work to lose.
    const onUnload = (e: BeforeUnloadEvent) => { if (unsavedRef.current) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', onUnload);
    return () => { onLeaveGuard?.(null); window.removeEventListener('beforeunload', onUnload); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [saved, setSaved] = useState<{ id: string; sabers: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // What the check before saving found wrong with a full-editor style, by layer (ST33). Cleared by the next edit.
  // Where the style started, so saving keeps its author and header (ST16): from the style being edited, or from a paste
  // here (which applies to the full editor's half only).
  const [origin, setOrigin] = useState<StyleDraft['origin']>(() => (restored ? restored.origin : ownStyle ? { o: { by: editing!.by, header: editing!.header, editedBy: editing!.editedBy }, pasted: false } : null));
  // While there is unsaved work, it is kept on disk a moment after each change, so a crash does not lose it (styleDraft.ts).
  const keep = useKeepDraft(unsaved ? { version: 1, draft: history.present, editingId, savedMode, origin, docChanged, treeChanged } : null, !keepDrafts, [history.present, unsaved, editingId, savedMode, origin]);
  const [problems, setProblems] = useState<StyleProblem[] | null>(null);
  useEffect(() => { setProblems(null); }, [tree]);
  // Colours of a Simple style that share one live setting on the saber (ST32).
  const shared = useMemo(() => sharedSettings(doc), [doc]);
  // A new style's id is made once, so a second press can never make a second style.
  const newId = useRef<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [pasting, setPasting] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [previewKey, setPreviewKey] = useState(0);
  // The full editor can hide layers from the preview while you work, and ask it to show a layer off.
  const [previewTree, setPreviewTree] = useState<Node | null>(null);
  const [cue, setCue] = useState<(Cue & { n: number; at: number }) | null>(null);
  // The preview runs the current document through the simulator. Re-registered on every change; the preview restarts.
  const evaluated = useMemo(() => (mode === 'tree' ? evaluateStyle(previewTree ?? tree.tree) : null), [mode, tree, previewTree]);
  const docKey = useMemo(() => (mode === 'tree' ? JSON.stringify(previewTree ?? tree.tree) : JSON.stringify(doc)), [mode, tree, doc, previewTree]);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    registerStyleSim(PREVIEW_ID, mode === 'tree' ? evaluated!.make : styleToSim(doc));
    if (settle.current) clearTimeout(settle.current);
    settle.current = setTimeout(() => setPreviewKey((k) => k + 1), 120); // a slider drag restarts it once, not per step
    return () => { if (settle.current) clearTimeout(settle.current); };
  }, [docKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (fn: (d: StyleDoc) => void, step = false) => history.edit((s) => { const next = structuredClone(s.doc); fn(next); return { ...s, doc: next }; }, step);
  const name = mode === 'tree' ? tree.name : doc.name;
  const setName = (v: string) => (mode === 'tree' ? setTree((t) => ({ ...t, name: v })) : update((d) => { d.name = v; }));
  // Ctrl+Z and Ctrl+Y (or Ctrl+Shift+Z) anywhere on the page. A text box keeps its own undo for what is typed in it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && /^(text|search|number|)$/.test((t as HTMLInputElement).type)))) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); history.undo(); }
      else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); history.redo(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [history.undo, history.redo]); // eslint-disable-line react-hooks/exhaustive-deps

  const cpp = useMemo(() => (mode === 'tree' ? treeToCpp(tree, 'HwYourLook') : styleToCpp(doc, 'HwYourLook')), [mode, tree, doc]);

  const openAsTree = () => history.edit((s) => ({ ...s, tree: asTree(s.doc), mode: 'tree', keys: undefined, madeWith: undefined }), true);
  const openParsed = (t: Node, from: StyleOrigin) => { history.edit((s) => ({ ...s, tree: { ...s.tree, tree: t, labels: [] }, mode: 'tree', keys: undefined, madeWith: undefined }), true); setOrigin((prev) => ({ o: from, pasted: true, kept: prev ? (prev.pasted ? prev.kept ?? null : prev.o) : null })); setPasting(false); };

  // The assistant (Assistant.tsx) is told the style as it stands when a message is sent, and its answer goes into the
  // full editor as one step to undo, unless the owner has changed the style meanwhile.
  const latest = useRef(history.present); latest.current = history.present;
  const askedAbout = useRef<Draft | null>(null);
  const styleForAssistant = (): NonNullable<AssistantRequest['style']> => {
    const now = askedAbout.current = latest.current;
    const t = now.mode === 'tree' ? now.tree : asTree(now.doc);
    return { name: t.name, code: printStyle(t.tree), labels: t.labels ?? [] };
  };
  const takeProposal = (p: AssistantProposal, anyway = false): boolean => {
    const now = latest.current; const was = askedAbout.current;
    if (!anyway && (!was || was.doc !== now.doc || was.tree !== now.tree || was.mode !== now.mode)) return false;
    // A name the owner typed meanwhile stays, unless the assistant gave the style a new one.
    const [had, has] = [was, now].map((d) => (d?.mode === 'tree' ? d.tree.name : d?.doc.name));
    const next: Draft = { ...now, tree: { version: 2, name: p.name === had ? has! : p.name, tree: parseStyle(p.code), labels: p.labels }, mode: 'tree', keys: undefined, madeWith: ASSISTANT_CREDIT };
    history.edit(() => next, true);
    askedAbout.current = latest.current = next;
    return true;
  };

  /** Save what the owner changed (see `target`). One at a time; a failure is shown and rethrown for the leave dialog. */
  const save = async (anyway = false): Promise<LookDef> => {
    if (savingRef.current) throw new Error('The style is being saved already.');
    // A style that does not check out is not saved quietly: the owner is shown what is wrong, and can still save it.
    if (target.write === 'tree' && !anyway) {
      const found = checkStyle(tree.tree, tree.labels ?? []);
      if (found.length) { setProblems(found); throw new Error(`The style has ${found.length === 1 ? 'a problem' : `${found.length} problems`}; see the note in the editor.`); }
    }
    setProblems(null);
    savingRef.current = true; setSaving(true); setSaveError(null);
    try {
      const write = target.write;
      const title = write === 'tree' ? tree.name : doc.name;
      newId.current ??= `look_${title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'built'}_${Date.now().toString(36)}`;
      const id = editingId ?? newId.current;
      const built = write === 'tree' ? treeToLook(tree, id, aliasFor(id)) : styleToLook(doc, id);
      // The author set on Styles stays, and a pasted style keeps its author and header, edited by the owner; a new style is the owner's own.
      // A paste lands in Full only, so saving the Simple half keeps whoever the style was by before the paste.
      // An assistant's part in it is kept with it, for the credit; the assistant only ever writes the Full half.
      const by = history.present.madeWith;
      const look: LookDef = { ...withOrigin(built, !origin ? null : !origin.pasted || write === 'tree' ? origin.o : origin.kept ?? null), ...(write === 'tree' && by ? { madeWith: by } : {}) };
      registerStyleSim(id, write === 'tree' ? treeToSim(tree) : styleToSim(doc));
      const sabers = editingId ? (await api().looks.update(id, look)).sabersUpdated : ((await api().looks.add(look)), 0);
      setSaved({ id, sabers }); setEditingId(id); setSavedMode(write); history.markSaved(); keep.saved();
      onSaved(look);
      return look;
    } catch (err) {
      setSaveError(String(err).replace(/^Error: (Error invoking remote method '[^']+': Error: )?/, ''));
      throw err;
    } finally {
      savingRef.current = false; setSaving(false);
    }
  };
  // The handle reads whatever is newest when it is used, so it is handed over once and stays good.
  const now = useRef({ save, take: takeProposal, style: styleForAssistant, editingId, unsaved });
  now.current = { save, take: takeProposal, style: styleForAssistant, editingId, unsaved };
  useEffect(() => {
    onHandle?.({
      style: () => now.current.style(), take: (p, anyway) => now.current.take(p, anyway), save: () => now.current.save(),
      get savedAs() { return now.current.editingId; }, get unsaved() { return now.current.unsaved; },
    });
    return () => onHandle?.(null);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="work editorwork">
      <section className="panel fill" aria-label="Layers" data-tour="editor-layers">
        <div className="ph edhead">
          <div className="row" style={{ gap: 10, minWidth: 0 }}>
            <span className="input sans" style={{ height: 32, width: 220, minWidth: 120, flexShrink: 1 }}><input type="text" value={name} aria-label="Style name" onChange={(e) => setName(e.target.value)} /></span>
            <div className="seg" role="tablist" aria-label="Editor mode" style={{ height: 32, flex: 'none', flexWrap: 'nowrap' }} data-tour="editor-mode">
              <button type="button" role="tab" aria-selected={mode === 'simple'} className={mode === 'simple' ? 'on' : ''} style={{ height: 30, padding: '0 12px', fontSize: 12 }} data-tour="editor-simple" onClick={() => setMode('simple')}>Simple</button>
              <button type="button" role="tab" aria-selected={mode === 'tree'} className={mode === 'tree' ? 'on' : ''} style={{ height: 30, padding: '0 12px', fontSize: 12 }} data-tour="editor-full" onClick={() => setMode('tree')}>Full</button>
            </div>
            <span className={`hint nowrap edstatus ${dirty ? 'dirty' : ''}`} title={dirty ? 'Changes not saved yet' : 'Everything is saved'}><i /><span className="edhint">{dirty ? (editingId ? 'Unsaved changes' : 'Not saved yet') : 'Saved'}</span></span>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="chip" disabled={!history.canUndo} aria-label="Undo" title="Undo (Ctrl+Z)" onClick={history.undo}><Icon name="undo" /></button>
            <button type="button" className="chip" disabled={!history.canRedo} aria-label="Redo" title="Redo (Ctrl+Y or Ctrl+Shift+Z)" onClick={history.redo}><Icon name="redo" /></button>
            <button type="button" className="chip" aria-label="Paste a style" title="Paste a style" onClick={() => setPasting((p) => !p)}><Icon name="import" /><span className="chiptext">Paste a style</span></button>
            <button type="button" className="chip" aria-label={showCode ? 'Hide the code' : 'Show the code'} title={showCode ? 'Hide the code' : 'Show the code'} onClick={() => setShowCode((s) => !s)}><Icon name="code" /><span className="chiptext">{showCode ? 'Hide the code' : 'Show the code'}</span></button>
            <button type="button" className="btn sm pri" disabled={!name.trim() || saving} onClick={() => void save().catch(() => undefined)}><span className="b"><span className="i">{saving ? <Loader size="sm" /> : <Icon name="check" />}{saving ? 'Saving…' : editingId ? 'Save changes' : 'Save as a style'}</span></span></button>
          </div>
        </div>
        <div className="pb col scroll" style={{ gap: 14 }}>
          {target.dropsOther && <div className="note amber"><Icon name="warn" /><span>Saving keeps the {mode === 'tree' ? 'Full' : 'Simple'} version. Your changes in {mode === 'tree' ? 'Simple' : 'Full'} are not kept.</span></div>}
          {problems && problems.length > 0 && (
            <div className="note red" role="alert"><Icon name="warn" /><span>
              <b>Not saved: this style has {problems.length === 1 ? 'a problem' : `${problems.length} problems`}.</b> The build would probably stop on {problems.length === 1 ? 'it' : 'them'}.
              <ul style={{ margin: '6px 0 6px 18px', padding: 0 }}>{problems.map((p, i) => <li key={i}><b>{p.where}:</b> {p.text}</li>)}</ul>
              Fix {problems.length === 1 ? 'it' : 'them'} and save again, or <button type="button" className="holo" onClick={() => void save(true).catch(() => undefined)}>save it as it is</button> if you know better.
            </span></div>
          )}
          {saveError && <div className="note red" role="alert"><Icon name="x" /><span>Could not save the style: {saveError}</span></div>}
          {saved && inBrowser && <div className="note green"><Icon name="check" /><span>Saved for this visit. The style is in Styles now, where <b>Save for the app</b> takes it into Hiltwright. <button type="button" className="holo" onClick={() => onDemo(saved.id)}>Swing it in the demo room</button>.</span></div>}
          {saved && !inBrowser && <div className="note green"><Icon name="check" /><span>Saved. The style is in your Styles now: add it to a preset there, and its live colours can be changed once installed.{saved.sabers > 0 ? ` ${saved.sabers === 1 ? "1 saber's plan now has" : `${saved.sabers} sabers' plans now have`} this version; it needs a build to reach the saber.` : ''} <button type="button" className="holo" onClick={() => onDemo(saved.id)}>Swing it in the demo room</button>.</span></div>}
          {pasting && <PasteStyle onParsed={openParsed} onClose={() => setPasting(false)} />}

          {mode === 'tree' ? (
            <TreeEditor tree={tree.tree} labels={tree.labels ?? []} show={show}
              layerKeys={history.present.keys} onChange={(t, labels, step, keys) => setTree((cur) => ({ ...cur, tree: t, labels }), step, keys)} onPreview={setPreviewTree} onCue={(c) => setCue((p) => ({ ...c, n: (p?.n ?? 0) + 1, at: Date.now() }))} />
          ) : (
            <>
              {shared.map((x) => <div key={x.arg} className="note amber"><Icon name="warn" /><span>{x.text}</span></div>)}
              <div className="note"><Icon name="info" /><span>The simple editor covers a colour, a handful of effects and the ignition. For everything ProffieOS can do, <button type="button" className="holo" onClick={openAsTree}>open this style in the full editor</button>: every template, nested any way you like.</span></div>
              <div className="col" style={{ gap: 8 }}>
                <div className="row between">
                  <span className="small" style={{ fontWeight: 600 }}>Effects — top paints over the ones below</span>
                  {!adding && <button type="button" className="btn sm" onClick={() => setAdding(true)}><span className="b"><span className="i"><Icon name="plus" />Add an effect</span></span></button>}
                </div>
                {adding && (
                  <div className="col" style={{ gap: 6, padding: 12, border: '1px solid var(--holo)', background: 'var(--bar)' }}>
                    <div className="row between"><span className="small" style={{ fontWeight: 600 }}>Add an effect on top</span><button type="button" className="chip" onClick={() => setAdding(false)}><Icon name="x" /></button></div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 6 }}>
                      {EFFECTS.map((e) => (
                        <button key={e.kind} type="button" className="opt" style={{ flex: 'none' }} onClick={() => { update((d) => { d.effects.push(newBlock(e)); }, true); setAdding(false); }}>
                          <span className="col" style={{ gap: 2 }}><b style={{ fontWeight: 600, fontSize: 13 }}>{e.name}</b><span className="hint">{e.description}</span></span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {/* Shown top first: the last effect paints over the rest, as in an image editor's layer list. */}
                {doc.effects.map((b, i) => ({ b, i })).reverse().map(({ b, i }, shown) => {
                  const def = EFFECTS.find((e) => e.kind === b.kind) ?? EFFECTS[0];
                  return (
                    <BlockCard key={`${b.kind}-${i}`} item={`effect-${i}`} title={def.name} hint={def.description} def={def} block={b} index={shown}
                      onParam={(key, v) => update((d) => { d.effects[i].params[key] = v; })}
                      onMove={(dir) => update((d) => { const j = i - dir; if (j < 0 || j >= d.effects.length) return; [d.effects[i], d.effects[j]] = [d.effects[j], d.effects[i]]; }, true)}
                      onRemove={() => update((d) => { d.effects.splice(i, 1); }, true)} canUp={i < doc.effects.length - 1} canDown={i > 0} />
                  );
                })}
              </div>
              <BlockCard item="blade" title="Blade" hint="What the blade does on its own, underneath every effect" def={BASES.find((b) => b.kind === doc.base.kind) ?? BASES[0]} block={doc.base} choices={offered(BASES, doc.base.kind)}
                onKind={(k) => update((d) => { d.base = newBlock(BASES.find((b) => b.kind === k)!); }, true)} onParam={(key, v) => update((d) => { d.base.params[key] = v; })} />

              <div className="grid2" style={{ gap: 10 }}>
                <BlockCard item="ignition" title="Ignition" hint="How the blade comes on" def={TRANSITIONS.find((t) => t.kind === doc.ignition.kind) ?? TRANSITIONS[0]} block={doc.ignition} choices={TRANSITIONS}
                  onKind={(k) => update((d) => { d.ignition = newBlock(TRANSITIONS.find((t) => t.kind === k)!); }, true)} onParam={(key, v) => update((d) => { d.ignition.params[key] = v; })} />
                <BlockCard item="retraction" title="Retraction" hint="How it goes out" def={TRANSITIONS.find((t) => t.kind === doc.retraction.kind) ?? TRANSITIONS[0]} block={doc.retraction} choices={TRANSITIONS}
                  onKind={(k) => update((d) => { d.retraction = newBlock(TRANSITIONS.find((t) => t.kind === k)!); }, true)} onParam={(key, v) => update((d) => { d.retraction.params[key] = v; })} />
                {/* A style with nothing here has no block for it, so one that was never touched is still the style it was. */}
                {([['preon', 'Preon', 'before it lights', PREONS], ['postoff', 'Postoff', 'after it goes out', POSTOFFS]] as const).map(([when, title, plain, list]) => {
                  const def = list.find((b) => b.kind === doc[when]?.kind) ?? list[0];
                  return <BlockCard key={when} item={when} title={title} plain={plain} hint="" def={def} block={doc[when] ?? { kind: 'none', params: {} }} choices={list}
                    onKind={(k) => update((d) => { if (k === 'none') delete d[when]; else d[when] = newBlock(list.find((b) => b.kind === k)!); }, true)} onParam={(key, v) => update((d) => { d[when]!.params[key] = v; })} />;
                })}
              </div>
              {(doc.preon || doc.postoff) && <span className="hint">These play for as long as the font’s {doc.preon && doc.postoff ? 'preon and postoff sounds do' : doc.preon ? 'preon sound does' : 'postoff sound does'}. A font without {doc.preon && doc.postoff ? 'those sounds' : 'that sound'} shows no light there. The preview takes each sound to be one second long.</span>}
              {doc.postoff
                ? <span className="hint">A postoff light starts when the font’s retraction sound ends, so the blade goes out for as long as that sound. The ignition time is a live setting on the saber (300 ms unless you change the time on Presets).</span>
                : <span className="hint">Ignition and retraction times are live settings on the saber (300 and 500 ms unless you change them on Presets), so they are not set here.</span>}
            </>
          )}

          {showCode && (
            <div className="col" style={{ gap: 6 }}>
              <div className="row between"><span className="small" style={{ fontWeight: 600 }}>The C++ this compiles to</span><button type="button" className="chip" onClick={() => void navigator.clipboard.writeText(mode === 'tree' ? printStyle(tree.tree) : cpp)}><Icon name="copy" />Copy the style</button></div>
              <pre className="console" style={{ margin: 0, fontSize: 11, maxHeight: 320 }}>{cpp}</pre>
            </div>
          )}
        </div>
      </section>

      <section className="panel fill" aria-label="Preview" data-tour="editor-preview">
        <div className="ph"><h2>On the blade</h2>{!assistant
          ? <span className="hint">Simulated from the same maths the saber runs</span>
          : <button type="button" className={`chip ${assistant.open ? 'sel' : ''}`} aria-expanded={assistant.open} title="Describe a style and have it built, with your ChatGPT plan" onClick={assistant.toggle}><Icon name="chat" />Describe a style</button>}</div>
        <div className="pb col scroll" style={{ gap: 12 }}>
          <BladePreview version={previewKey} lookId={PREVIEW_ID} hilt controls cue={cue} />
          <PreviewNote report={evaluated?.report ?? null} />
          <span className="hint">{mode === 'tree' ? 'Colours wrapped in a live setting (RgbArg) can be changed on Presets once installed; everything else is baked in when the style is built.' : 'Every colour here is a live setting once the style is on a saber: change it on Presets without a rebuild. The sliders are baked into the style when it is built.'}</span>
        </div>
      </section>
      {leaving && (
        <div className="dialog-back" role="presentation" onKeyDown={(e) => { if (e.key === 'Escape') stay(); }}>
          <section className="panel dialog" role="alertdialog" aria-modal="true" aria-labelledby="leave-title" aria-describedby="leave-text" style={{ width: 'min(520px, 92vw)' }}>
            <div className="ph"><h2 id="leave-title">Save your style first?</h2></div>
            <div className="pb col" style={{ gap: 14 }}>
              <p id="leave-text" className="dim" style={{ fontSize: 13.5 }}>{name.trim() ? <>“{name.trim()}”</> : 'This style'} has changes that are not saved. Leave now and they are lost; undo cannot bring them back once you are off this page.</p>
              {leaving.error && <div className="note red"><Icon name="warn" /><span>Could not save: {leaving.error}</span></div>}
              {!name.trim() && <div className="note amber"><Icon name="warn" /><span>Give it a name to save it.</span></div>}
              <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
                <button type="button" className="chip" onClick={stay}>Stay</button>
                <button type="button" className="btn sm danger" onClick={() => { const go = leaving.proceed; setLeaving(null); keep.discard(); go(); }}><span className="b"><span className="i">Leave without saving</span></span></button>
                <button type="button" className="btn sm pri" autoFocus disabled={!name.trim()} onClick={() => { const go = leaving.proceed; void save().then(() => { setLeaving(null); go(); }, (err: unknown) => setLeaving({ proceed: go, stay: leaving.stay, error: errorText(err) })); }}><span className="b"><span className="i"><Icon name="check" />Save and leave</span></span></button>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function BlockCard({ item, title, plain, hint, def, block, choices, index, onKind, onParam, onMove, onRemove, canUp, canDown }: {
  /** What the card goes by when the assistant shows it, among the style's layers. */
  item: string; title: string;
  /** What a title in ProffieOS's own word means. The two go on a line above the choice, which has no room for them. */
  plain?: string; hint: string; def: BlockDef; block: Block; choices?: BlockDef[]; index?: number;
  onKind?: (kind: string) => void; onParam: (key: string, v: number | string) => void; onMove?: (dir: -1 | 1) => void; onRemove?: () => void; canUp?: boolean; canDown?: boolean;
}) {
  const full = plain ? `${title} (${plain})` : title;
  return (
    <div className="bcard col" data-item={itemOf('layer', item)} data-name={title} style={{ gap: 10, padding: 12 }}>
      <div className="row" style={{ gap: 10 }}>
        {index != null && <span className="nbox">{index + 1}</span>}
        <div className="col grow" style={{ gap: 2, minWidth: 0 }}>
          {choices && plain && <span className="small" style={{ marginBottom: 4 }}><b style={{ fontWeight: 600 }}>{title}</b> <span className="dim">({plain})</span></span>}
          {choices ? (
            <span className="input sans" style={{ height: 32, width: 260, maxWidth: '100%' }}><span className="ellip">{!plain && <><b style={{ fontWeight: 600 }}>{title}:</b> </>}{def.name}</span><span className="caret"><Icon name="down" /></span>
              <Select value={block.kind} aria-label={full} onChange={(e) => onKind?.(e.target.value)}>{choices.map((c) => <option key={c.kind} value={c.kind}>{c.name}</option>)}</Select></span>
          ) : <b style={{ fontWeight: 600, fontSize: 13.5 }}>{title}</b>}
          <span className="hint">{choices ? def.description : hint}</span>
        </div>
        {onMove && <button type="button" className="chip" disabled={!canUp} aria-label="Move up the stack" onClick={() => onMove(-1)}><Icon name="up" /></button>}
        {onMove && <button type="button" className="chip" disabled={!canDown} aria-label="Move down the stack" onClick={() => onMove(1)}><Icon name="down" /></button>}
        {onRemove && <button type="button" className="chip" aria-label={`Remove ${title}`} onClick={onRemove}><Icon name="trash" /></button>}
      </div>
      {def.knobs.length > 0 && (
        <div className="row wrap" style={{ gap: 10, alignItems: 'center' }}>
          {def.knobs.map((k) => <KnobControl key={k.key} knob={k} value={block.params[k.key] ?? def.defaults[k.key]} onChange={(v) => onParam(k.key, v)} />)}
        </div>
      )}
    </div>
  );
}

function KnobControl({ knob, value, onChange }: { knob: Knob; value: number | string; onChange: (v: number | string) => void }) {
  if (knob.kind === 'color') {
    return (
      <ColourSwatch led={String(value)} label={knob.label} title={knob.hint ?? knob.label} style={{ width: 'auto', height: 30, padding: '0 10px 0 8px', gap: 8 }} onMove={onChange}>
        <span className="small nowrap">{knob.label}</span>
      </ColourSwatch>
    );
  }
  if (knob.kind === 'choice') {
    return (
      <label className="row" style={{ gap: 6 }} title={knob.hint}>
        <span className="small dim">{knob.label}</span>
        <span className="input sans" style={{ height: 28, width: 150 }}><span className="ellip">{knob.options.find((o) => o.value === value)?.label}</span><span className="caret"><Icon name="down" /></span>
          <Select value={String(value)} aria-label={knob.label} onChange={(e) => onChange(e.target.value)}>{knob.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select></span>
      </label>
    );
  }
  return (
    <label className="row" style={{ gap: 8, minWidth: 220 }} title={knob.hint}>
      <span className="small dim nowrap" style={{ width: 84 }}>{knob.label}</span>
      <input type="range" min={knob.min} max={knob.max} step={knob.step} value={Number(value)} aria-label={knob.label} style={{ flex: 1, minWidth: 80 }} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="mono mute nowrap" style={{ fontSize: 11, minWidth: 56, textAlign: 'right' }}>{value}{knob.unit ?? ''}</span>
    </label>
  );
}
