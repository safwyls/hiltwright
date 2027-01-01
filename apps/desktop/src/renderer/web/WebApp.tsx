// The workshop on the website: the app's own Styles and Visualizers pages, their editors and the demo room, in the app's
// own frame, with no saber. Everything made here ends in a file the app opens (.hwstyle, .hwviz): the website is for
// trying, the app is for sabers.

import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { makeStyleShare, registerLookSim, STYLE_SHARE_EXTENSION, type LookDef, type Visualizer } from '@hiltwright/core';
import { Looks } from '../src/Looks';
import { StyleEditor } from '../src/StyleEditor';
import { VisualizerEditor } from '../src/VisualizerEditor';
import { Visualizers } from '../src/Visualizers';
import { ErrorBoundary } from '../src/ErrorBoundary';
import { DraftOfferNote } from '../src/DraftOffer';
import { useDraftOffer, type StyleDraft } from '../src/styleDraft';
import { Icon } from '../src/Icon';
import { Loader } from '../src/Loader';
import { Logo } from '../src/Logo';
import { Select } from '../src/Select';
import { applyTheme, currentTheme } from '../src/theme';
import { isOwn } from '../src/visualizerWords';
import { THEMES } from '../../shared/themes';
import { noSaberBoard, noSaberWorkspace } from './noSaber';
import { downloadFile } from './webFiles';

// The demo room carries three.js: fetched the first time the room opens, as in the app.
const Demo = lazy(() => import('../src/Demo').then((m) => ({ default: m.Demo })));

type Page = 'looks' | 'editor' | 'visualizers' | 'viz-editor' | 'demo';
/** The pages, in the app's order. Each has an address of its own, which the website and the docs link to. */
const PAGES: { id: Page; title: string; icon: 'looks' | 'gear' | 'display' | 'play'; hash: string; help: string }[] = [
  { id: 'looks', title: 'Styles', icon: 'looks', hash: '#', help: 'styles' },
  { id: 'editor', title: 'Style editor', icon: 'gear', hash: '#editor', help: 'styles' },
  { id: 'visualizers', title: 'Visualizers', icon: 'display', hash: '#visualizers', help: 'visualizers' },
  { id: 'viz-editor', title: 'Visualizer editor', icon: 'gear', hash: '#visualizer-editor', help: 'visualizers' },
  { id: 'demo', title: 'Demo room', icon: 'play', hash: '#demo', help: 'styles' },
];
const pageOf = (id: Page) => PAGES.find((p) => p.id === id)!;
const pageFromHash = (): Page => PAGES.find((p) => p.hash === location.hash)?.id ?? 'looks';

/** Where the website keeps the download page and the help, from /workshop/. */
const SITE = { download: '../download.html', help: (page: string) => `../docs/${page}.html`, home: '../index.html' };
const GetApp = () => <a className="btn sm" href={SITE.download}><span className="b"><span className="i"><Icon name="export" />Get the app</span></span></a>;

/** A file name from a style's name: letters, digits and dashes. */
const fileStem = (name: string) => name.trim().replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'styles';

/** Hand the visitor a .hwstyle file holding these styles. */
function saveForApp(styles: LookDef[], stem: string): void {
  downloadFile(JSON.stringify(makeStyleShare(styles, 'website'), null, 2), `${stem}.${STYLE_SHARE_EXTENSION}`, 'application/json');
}

/** In place of "Use it in": the way from this style to a saber, which is the app. */
function HandOff({ sel, yours }: { sel: LookDef; yours: LookDef[] }) {
  if (sel.source === 'starter') {
    return (
      <>
        <span className="hint">{sel.name} comes with the Hiltwright app. Put it on a saber there, with its colours set preset by preset.</span>
        <div className="row" style={{ gap: 8 }}><GetApp /></div>
      </>
    );
  }
  return (
    <>
      <div className="row wrap" style={{ gap: 8 }}>
        <button type="button" className="btn sm pri" onClick={() => saveForApp([sel], fileStem(sel.name))}><span className="b"><span className="i"><Icon name="export" />Save for the app</span></span></button>
        {yours.length > 1 && <button type="button" className="btn sm" onClick={() => saveForApp(yours, 'my-styles')}><span className="b"><span className="i">Save all {yours.length}</span></span></button>}
        <GetApp />
      </div>
      <span className="hint">Styles made here last until this tab is closed. To keep one and put it on a saber, save it, then in the app open Styles, choose <b>Import styles</b> and pick the file.</span>
    </>
  );
}

/** In place of "Show it on": the way from this visualizer to a saber's display, which is the app. */
function VisualizerHandOff({ sel, save }: { sel: Visualizer; save: () => void }) {
  if (!isOwn(sel)) {
    return (
      <>
        <span className="hint">{sel.name} comes with the Hiltwright app. Put this visualizer on a saber{'’'}s display there, on Install, Display.</span>
        <div className="row" style={{ gap: 8 }}><GetApp /></div>
      </>
    );
  }
  return (
    <>
      <div className="row wrap" style={{ gap: 8 }}>
        <button type="button" className="btn sm pri" onClick={save}><span className="b"><span className="i"><Icon name="export" />Save for the app</span></span></button>
        <GetApp />
      </div>
      <span className="hint">Visualizers made here last until this tab is closed. To keep one and put it on a saber{'’'}s display, save it, then in the app open Visualizers, choose <b>Import</b> and pick the file.</span>
    </>
  );
}

/** Narrower than the app's pages are laid out for. */
const NARROW = '(max-width: 899px)';

/** On a phone or a narrow window: the workshop is laid out like the app, for a computer screen. */
function TooNarrow({ onAnyway }: { onAnyway: () => void }) {
  return (
    <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 16, boxSizing: 'border-box', background: 'var(--bg0)' }}>
      <section className="panel" style={{ maxWidth: 420, width: '100%' }}>
        <div className="ph"><div className="row" style={{ gap: 10 }}><Logo size={24} /><h2>The workshop needs a bigger screen</h2></div></div>
        <div className="pb col" style={{ gap: 12 }}>
          <span>The workshop is Hiltwright{'’'}s own Styles and Visualizers pages with their editors, laid out for a computer. Open this page on a computer, or widen the window.</span>
          <div className="row wrap" style={{ gap: 8 }}>
            <a className="btn sm pri" href={SITE.home}><span className="b"><span className="i">Back to the website</span></span></a>
            <button type="button" className="btn sm ghost" onClick={onAnyway}><span className="b"><span className="i">Open it anyway</span></span></button>
          </div>
        </div>
      </section>
    </div>
  );
}

export function WebApp() {
  const [narrow, setNarrow] = useState(() => matchMedia(NARROW).matches);
  const [anyway, setAnyway] = useState(false);
  useEffect(() => { const m = matchMedia(NARROW); const on = () => setNarrow(m.matches); m.addEventListener('change', on); return () => m.removeEventListener('change', on); }, []);
  return narrow && !anyway ? <TooNarrow onAnyway={() => setAnyway(true)} /> : <Workshop />;
}

function Workshop() {
  const [page, setPageNow] = useState<Page>(pageFromHash);
  const [editing, setEditing] = useState<LookDef | null>(null);
  // The style the demo room opens with, when Styles or the editor sends one there.
  const [demoLook, setDemoLook] = useState<string | null>(null);
  // Bumped each time Styles opens the editor, so it starts afresh on that style (or a new one).
  const [editorOpen, setEditorOpen] = useState(0);
  // The same for the Visualizer editor. As in the app, its visualizer stays while the visitor looks at other pages.
  const [editingViz, setEditingViz] = useState<Visualizer | null>(null);
  const [vizOpen, setVizOpen] = useState(0);
  const [theme, setTheme] = useState(() => currentTheme().id);
  const leaveGuard = useRef<((proceed: () => void) => void) | null>(null);

  const setPage = (p: Page, then?: () => void) => {
    const move = () => { then?.(); setPageNow(p); history.replaceState(null, '', pageOf(p).hash); };
    // Staying on the page with something to do (Style editor pressed in the editor opens a new style) asks too.
    if ((p !== page || then) && leaveGuard.current) leaveGuard.current(move); else move();
  };
  // A style the tab lost before it was saved (a reload, a page fault, the browser bringing the tab back): offered back.
  const draftOffer = useDraftOffer();
  const [restoring, setRestoring] = useState<StyleDraft | null>(null);
  const restoreDraft = () => {
    const open = () => {
      const d = draftOffer.take();
      if (!d) return;
      void window.hiltwright.looks.list().catch(() => [] as LookDef[]).then((ls) => {
        setEditing(ls.find((l) => l.id === d.editingId) ?? null); setRestoring(d); setEditorOpen((n) => n + 1);
        setPageNow('editor'); history.replaceState(null, '', pageOf('editor').hash);
      });
    };
    if (leaveGuard.current) leaveGuard.current(open); else open();
  };
  const openEditor = (l: LookDef | null) => { setRestoring(null); setEditing(l); setEditorOpen((n) => n + 1); };
  const openViz = (v: Visualizer | null) => setPage('viz-editor', () => { setEditingViz(v); setVizOpen((n) => n + 1); });
  // Styles made earlier in this tab preview like the built-in ones.
  // Storage the browser refuses leaves them without a preview; the Styles page says so itself.
  useEffect(() => { void window.hiltwright.looks.list().then((ls) => { for (const l of ls) registerLookSim(l); }, (err: unknown) => console.warn(`[looks] styles not read for previews: ${String(err)}`)); }, []);
  const pickTheme = (id: string) => { const t = applyTheme(id); setTheme(t.id); void window.hiltwright.theme.set(t.id); };
  // Full screen: the whole workshop, so the demo room and the editor get the browser's chrome back as room. Esc, or
  // the same button, leaves it; the browser's own way out (F11, its bar) is followed too.
  const [full, setFull] = useState(() => !!document.fullscreenElement);
  useEffect(() => { const on = () => setFull(!!document.fullscreenElement); document.addEventListener('fullscreenchange', on); return () => document.removeEventListener('fullscreenchange', on); }, []);
  const toggleFull = () => { void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => undefined); };

  return (
    <div className="app">
      <aside className="side" aria-label="Primary">
        <a className="brand" href={SITE.home} style={{ textDecoration: 'none', color: 'inherit' }}><Logo size={28} /><span className="wordmark">Hiltwright</span></a>
        <nav className="nav" aria-label="Sections">
          <div className="col" style={{ gap: 2 }}>
            <span className="sec">Workshop</span>
            {PAGES.map((p) => (
              <a key={p.id} href={p.hash} className={page === p.id ? 'on' : ''} aria-current={page === p.id ? 'page' : undefined} onClick={(e) => { e.preventDefault(); setPage(p.id, p.id === 'editor' ? () => openEditor(null) : undefined); }}>
                <Icon name={p.icon} /><span>{p.title}</span>
              </a>
            ))}
          </div>
          <div className="col" style={{ gap: 2 }}>
            <span className="sec">For your saber</span>
            <a href={SITE.download}><Icon name="export" /><span>Get the app</span></a>
            <a href={SITE.help(pageOf(page).help)}><Icon name="info" /><span>Help</span></a>
          </div>
          {/* In the sidebar, not the top bar: on a tablet held upright the top bar runs past the edge of the screen. */}
          {document.fullscreenEnabled && (
            <div className="col" style={{ gap: 2 }}>
              <span className="sec">View</span>
              <a href="#" aria-pressed={full} title={full ? 'Leave full screen (Esc)' : 'Fill the screen with the workshop'} onClick={(e) => { e.preventDefault(); toggleFull(); }}><Icon name={full ? 'exitfull' : 'fullscreen'} /><span>{full ? 'Leave full screen' : 'Full screen'}</span></a>
            </div>
          )}
        </nav>
      </aside>

      <header className="top">
        <div className="row" style={{ gap: 0, minWidth: 0 }}>
          <h1>{pageOf(page).title}</h1>
          <div className="ident">
            <b className="nowrap">Workshop on the web</b>
            <span className="hint ellip">try and build styles and visualizers here; the app puts them on a saber</span>
          </div>
        </div>
        <div className="row" style={{ gap: 12 }}>
          <label className="input sans" style={{ width: 150, height: 32 }} title="Theme">
            <span className="ellip">{THEMES.find((t) => t.id === theme)?.name ?? 'Theme'}</span><span className="caret"><Icon name="down" /></span>
            <Select value={theme} aria-label="Theme" onChange={(e) => pickTheme(e.target.value)}>{THEMES.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>
          </label>
          <a className="btn sm pri" href={SITE.download}><span className="b"><span className="i"><Icon name="export" />Get the app</span></span></a>
        </div>
      </header>

      <main className="main">
        {draftOffer.offer && <DraftOfferNote offer={draftOffer.offer} onRestore={restoreDraft} onDiscard={draftOffer.dismiss} />}
        <ErrorBoundary key={page} what={`the ${pageOf(page).title} page`} onReset={draftOffer.check}>
          {page === 'looks'
            ? <Looks ws={noSaberWorkspace} board={noSaberBoard} onPresets={() => undefined} onBuild={() => undefined} onDemo={(id) => setPage('demo', () => setDemoLook(id))}
                onEdit={(l) => setPage('editor', () => openEditor(l))} onNew={() => setPage('editor', () => openEditor(null))}
                browser={{ handOff: (sel, yours) => <HandOff sel={sel} yours={yours} />, demo: true }} />
            : page === 'editor'
            ? <StyleEditor key={editorOpen} editing={editing} restored={restoring} keepDrafts={!draftOffer.offer} inBrowser onSaved={() => undefined} onDemo={(id) => setPage('demo', () => setDemoLook(id))} onLeaveGuard={(g) => { leaveGuard.current = g; }} />
            : page === 'visualizers'
            ? <Visualizers ws={noSaberWorkspace} board={noSaberBoard} onEdit={openViz} onNew={() => openViz(null)} onDisplay={() => undefined} browser={{ handOff: (sel, save) => <VisualizerHandOff sel={sel} save={save} />, start: editingViz?.id }} />
            : page === 'viz-editor'
            ? <VisualizerEditor key={vizOpen} editing={editingViz} keepDrafts inBrowser onSaved={setEditingViz} onOpen={openViz} onLibrary={() => setPage('visualizers')} onLeaveGuard={(g) => { leaveGuard.current = g; }} />
            : <Suspense fallback={<span className="hint row" style={{ gap: 14, padding: 24 }}><Loader />Opening the demo room…</span>}><Demo initialLook={demoLook} board={noSaberBoard} inBrowser /></Suspense>}
        </ErrorBoundary>
      </main>
    </div>
  );
}
