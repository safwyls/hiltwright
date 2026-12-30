// In-app updates, the page's half: the state main reports, the checks made by themselves (when the owner leaves that
// on), the small chip in the sidebar and the Updates panel on the About page. The decisions are in
// shared/updates.ts; main runs electron-updater (main/updates.ts). Nothing here shows or runs during the tour.

import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { workNow } from './work';
import { BY_HAND_NOTE, CHECK_ON_START_KEY, actionLabel, actionsFor, checksOnStart, chipText, initialState, networkNote, nextCheckIn, statusText, type UpdateAction, type UpdateState } from '../../shared/updates';

export interface UpdatesView {
  state: UpdateState;
  /** Check by itself when Hiltwright starts, and every few hours after. */
  auto: boolean;
  setAuto(on: boolean): void;
  run(a: UpdateAction): void;
  /** Why the last Restart to update was refused, or the download page did not open, as a plain sentence. */
  refused: string | null;
}

/**
 * The update state and its buttons. `tourOn`: nothing is checked by itself while the guided tour runs. `beforeRestart`
 * gives a page with unsaved work (the Style editor) its say first. `cardShared`: a saber's card is shared now.
 */
export function useUpdates(opts: { tourOn: boolean; cardShared: boolean; beforeRestart: (proceed: () => void) => void }): UpdatesView {
  const api = window.hiltwright?.updates;
  const [state, setState] = useState<UpdateState>(() => initialState(window.hiltwright?.appVersion ?? '?', false));
  const [auto, setAutoNow] = useState(() => { try { return checksOnStart(localStorage.getItem(CHECK_ON_START_KEY)); } catch { return true; } });
  const [refused, setRefused] = useState<string | null>(null);
  // Checks made by themselves so far in this run: after the first, the next waits a few hours.
  const [tries, setTries] = useState(0);
  const optsRef = useRef(opts); optsRef.current = opts;

  useEffect(() => {
    if (!api) return;
    void api.state().then(setState, () => undefined);
    return api.onChange(setState);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!api || opts.tourOn) return;
    const wait = nextCheckIn({ on: auto, phase: state.phase, checkedBefore: tries > 0 || !!state.checkedAt });
    if (wait === null) return;
    const t = setTimeout(() => { setTries((n) => n + 1); void api.check(false).then(setState, () => undefined); }, wait);
    return () => clearTimeout(t);
  }, [auto, state.phase, state.checkedAt, tries, opts.tourOn]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (state.phase !== 'ready') setRefused(null); }, [state.phase]);

  const setAuto = (on: boolean) => {
    setAutoNow(on);
    try { localStorage.setItem(CHECK_ON_START_KEY, on ? '1' : '0'); } catch { /* private mode */ }
  };
  const settle = (done: Promise<{ ok: boolean; text: string }>) => void done.then((r) => { if (!r.ok) setRefused(r.text); }, (err) => setRefused(String(err).replace(/^Error: (Error invoking remote method '[^']+': Error: )?/, '')));
  const run = (a: UpdateAction) => {
    if (!api || optsRef.current.tourOn) return;
    setRefused(null);
    if (a === 'check') { void api.check(true).then(setState, () => undefined); return; }
    if (a === 'download') { void api.download().then(setState, () => undefined); return; }
    if (a === 'page') { settle(api.openPage()); return; }
    optsRef.current.beforeRestart(() => settle(api.install({ work: workNow(), cardShared: optsRef.current.cardShared })));
  };
  return { state, auto, setAuto, run, refused };
}

/**
 * Beside the version in the sidebar: shown only when there is something to press. A version found downloads (on a Mac,
 * its download page opens), and one downloaded restarts to update, from the chip itself (with the same checks as on
 * About). While it downloads, after a failure, or when a restart was refused (a build running, say), it opens the
 * About page, which says why.
 */
export function UpdateChip({ view, onOpen }: { view: UpdatesView; onOpen: () => void }) {
  const { state, refused, run } = view;
  const text = chipText(state);
  if (!text) return null;
  const action: UpdateAction | null = refused ? null : state.phase === 'available' ? (state.byHand ? 'page' : 'download') : state.phase === 'ready' ? 'restart' : null;
  const tone = state.phase === 'failed' || refused ? 'warn' : state.phase === 'ready' ? 'ok' : 'live';
  const title = refused ? `${refused} Open About to try again.`
    : action === 'download' ? `Download version ${state.version}. Nothing is installed until you press Restart to update.`
    : action === 'page' ? `Open the download page for version ${state.version} in your browser`
    : action === 'restart' ? 'Hiltwright closes, the installer runs, and Hiltwright opens again. Your sabers, styles and fonts are kept.'
    : 'Open About for the update';
  return (
    <button type="button" className={`chip ${tone} updchip`} title={title} onClick={() => (action ? run(action) : onOpen())}>
      <span className="dot" /><span>{text}</span>
    </button>
  );
}

/** The switch for checking by itself, on About and on Settings › Updates. Both show the one choice the view holds. */
export function CheckOnStart({ view, disabled = false }: { view: UpdatesView; disabled?: boolean }) {
  const { auto, setAuto, state } = view;
  return (
    <div className="col" style={{ gap: 6 }}>
      <label className="row" style={{ gap: 10, fontSize: 13, alignItems: 'center' }}>
        <button type="button" className={`tog ${auto ? 'on' : ''}`} role="switch" aria-checked={auto} aria-label="Check for updates when Hiltwright starts" disabled={disabled} onClick={() => setAuto(!auto)}><i /></button>
        Check for updates when Hiltwright starts
      </label>
      <span className="hint">{networkNote(state.byHand)}</span>
    </div>
  );
}

/** The Updates panel on the About page. */
export function UpdatesPanel({ view }: { view: UpdatesView }) {
  const { state, run, refused } = view;
  const actions = actionsFor(state);
  const tone = state.phase === 'failed' ? 'red' : state.phase === 'available' || state.phase === 'ready' ? 'green' : '';
  return (
    <section className="panel" aria-label="Updates">
      <div className="ph"><h2>Updates</h2></div>
      <div className="pb col" style={{ gap: 14 }}>
        <div className="col" style={{ gap: 8 }}>
          <div className={tone ? `note ${tone}` : 'note'} role="status">
            <Icon name={state.phase === 'failed' ? 'warn' : state.phase === 'checking' || state.phase === 'downloading' ? 'clock' : state.phase === 'latest' || state.phase === 'ready' ? 'check' : 'info'} />
            <span>{statusText(state)}</span>
          </div>
          {state.phase === 'downloading' && (
            <div className="col" style={{ gap: 5 }} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={state.percent} aria-label="Download progress">
              <div style={{ height: 8, background: 'var(--track)' }}><div style={{ height: '100%', width: `${state.percent}%`, background: 'var(--holo)', transition: 'width .3s linear' }} /></div>
              <span className="hint">You can keep working while it downloads. Nothing is installed until you press Restart to update.</span>
            </div>
          )}
          {state.phase === 'available' && state.byHand && <span className="hint">{BY_HAND_NOTE}</span>}
          {state.phase === 'ready' && <span className="hint">Hiltwright closes, the installer runs, and Hiltwright opens again. Your sabers, styles and fonts are kept.</span>}
          {refused && <div className="note amber" role="alert"><Icon name="warn" /><span>{refused}</span></div>}
          {actions.length > 0 && (
            <span className="row wrap" style={{ gap: 8 }}>
              {actions.map((a, i) => (
                <button key={a} type="button" className={`btn sm ${i === 0 && a !== 'check' ? 'pri' : ''}`} onClick={() => run(a)}>
                  <span className="b"><span className="i"><Icon name={a === 'check' ? 'undo' : a === 'download' ? 'import' : a === 'page' ? 'link' : 'power'} />{actionLabel(a, state)}</span></span>
                </button>
              ))}
            </span>
          )}
        </div>
        <CheckOnStart view={view} />
      </div>
    </section>
  );
}
