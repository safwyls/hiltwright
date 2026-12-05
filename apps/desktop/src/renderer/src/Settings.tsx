// Settings: the owner's own preferences for this app, not about any one saber. The theme first; more join it here.

import { useEffect, useState } from 'react';
import { Icon } from './Icon';
import { THEMES } from '../../shared/themes';
import { CHECK_ON_START_KEY, checksOnStart } from '../../shared/updates';
import { chooseTheme, currentTheme } from './theme';
import { favouritesFirst, setFavouritesFirst } from './favouritesFirst';

/** `touring`: the guided tour runs, so nothing is saved and the choices are shown but not offered. */
export function Settings({ touring }: { touring: boolean }) {
  const [theme, setTheme] = useState(() => currentTheme().id);
  const [favFirst, setFavFirst] = useState(() => favouritesFirst());
  const toggleFavFirst = () => { const on = !favFirst; setFavouritesFirst(on); setFavFirst(on); };
  // Beta updates live in main, which checks for updates (main/updates.ts). Null until main has said.
  const updates = window.hiltwright?.updates;
  const [beta, setBeta] = useState<boolean | null>(null);
  const [betaNote, setBetaNote] = useState<string | null>(null);
  useEffect(() => { void updates?.beta().then(setBeta, () => undefined); }, [updates]);
  const toggleBeta = async () => {
    if (!updates || beta === null) return;
    const on = !beta;
    setBetaNote(null);
    try {
      const now = await updates.setBeta(on);
      setBeta(on);
      // Look again at once the new way, when the owner lets Hiltwright check by itself; otherwise About's Check now does.
      let auto = true;
      try { auto = checksOnStart(localStorage.getItem(CHECK_ON_START_KEY)); } catch { /* private mode */ }
      if (auto && now.phase === 'idle') void updates.check(false);
    } catch (err) { setBetaNote(`Not saved: ${String(err).replace(/^Error: (Error invoking remote method '[^']+': Error: )?/, '')}`); }
  };
  return (
    <div className="col" style={{ gap: 16, maxWidth: 900, flex: 'none' }}>
      <section className="panel" aria-label="Theme" data-tour="settings-theme">
        <div className="ph"><h2>Theme</h2></div>
        {touring && <div className="note" style={{ margin: '14px 18px 0' }}><Icon name="info" /><span>Choosing a theme saves a setting, and nothing is saved while the tour runs. Pick one after the tour.</span></div>}
        <div className="pb row wrap" role="radiogroup" aria-label="Theme" style={{ gap: 10, alignItems: 'stretch' }}>
          {THEMES.map((t) => (
            <button key={t.id} type="button" role="radio" aria-checked={theme === t.id} disabled={touring} className={`opt ${theme === t.id ? 'on' : ''}`} style={{ minWidth: 260 }} onClick={() => void chooseTheme(t.id).then((now) => setTheme(now.id))}>
              <span className="radio" />
              <span className="col grow" style={{ gap: 6, minWidth: 0 }}>
                <b style={{ fontWeight: 600 }}>{t.name}</b>
                <span className="hint">{t.about}</span>
                <span className="themeswatch" aria-hidden="true">{t.swatch.map((c, i) => <i key={i} style={{ background: c }} />)}</span>
              </span>
            </button>
          ))}
        </div>
      </section>
      <section className="panel" aria-label="Font pickers">
        <div className="ph"><h2>Font pickers</h2></div>
        <div className="pb col" style={{ gap: 6 }}>
          <label className="row" style={{ gap: 10, fontSize: 13, alignItems: 'center' }}>
            <button type="button" className={`tog ${favFirst ? 'on' : ''}`} role="switch" aria-checked={favFirst} aria-label="Show favourite fonts first" disabled={touring} onClick={toggleFavFirst}><i /></button>
            Show favourite fonts first
          </label>
          <span className="hint">Fonts you heart in the Font library come first when you choose a font: in a preset's font picker, in the library list on Install › Fonts, and in the demo room.</span>
        </div>
      </section>
      {updates && (
        <section className="panel" aria-label="Updates">
          <div className="ph"><h2>Updates</h2></div>
          <div className="pb col" style={{ gap: 6 }}>
            <label className="row" style={{ gap: 10, fontSize: 13, alignItems: 'center' }}>
              <button type="button" className={`tog ${beta ? 'on' : ''}`} role="switch" aria-checked={!!beta} aria-label="Get beta updates" disabled={touring || beta === null} onClick={() => void toggleBeta()}><i /></button>
              Get beta updates
            </label>
            <span className="hint">Betas are early versions with the newest features, and they can have rough edges. With this on, Hiltwright offers the newest version, beta or full release; with it off, full releases only. Turning betas off never takes you back to an older version: you get the next full release newer than the one you have. Check for updates on the About page.</span>
            {betaNote && <div className="note red" role="alert"><Icon name="x" /><span>{betaNote}</span></div>}
          </div>
        </section>
      )}
    </div>
  );
}
