// Settings: the owner's own preferences for this app, not about any one saber, in tabs by subject. A new setting joins the
// tab it belongs to.

import { useEffect, useState, type ReactNode } from 'react';
import { Icon } from './Icon';
import { THEMES } from '../../shared/themes';
import { CHECK_ON_START_KEY, checksOnStart } from '../../shared/updates';
import { chooseTheme, currentTheme } from './theme';
import { favouritesFirst, setFavouritesFirst } from './favouritesFirst';
import { itemOf } from './pageParts';
import { useShowing, type Showing } from './showing';
import { CheckOnStart, type UpdatesView } from './Updates';
import { ChatGptWelcome, ContinueWithChatGpt, accountName, manageUsage, useChatGptAccount } from './chatgptAccount';

const TABS = [
  { id: 'appearance', label: 'Appearance', icon: 'eye' },
  { id: 'fonts', label: 'Fonts', icon: 'fonts' },
  { id: 'assistant', label: 'Assistant', icon: 'chat' },
  { id: 'updates', label: 'Updates', icon: 'import' },
] as const;
type Tab = (typeof TABS)[number]['id'];
/** The tab that was open last, with the page's other small settings. */
export const SETTINGS_TAB_KEY = 'hiltwright.settings.tab';
const lastTab = (): Tab => { try { return TABS.find((t) => t.id === localStorage.getItem(SETTINGS_TAB_KEY))?.id ?? 'appearance'; } catch { return 'appearance'; } };

/**
 * What one tab holds. A tab that is not open keeps its settings on the page, hidden: a sign-in under way goes on, and
 * the assistant can read them and open the tab one is in (pageText.ts, pageParts.ts).
 */
function Pane({ of, open, children }: { of: Tab; open: Tab; children: ReactNode }) {
  return (
    <div role="tabpanel" id={`settings-${of}`} aria-labelledby={`settings-tab-${of}`} hidden={open !== of}>
      <div className="pb">{children}</div>
    </div>
  );
}

/** The assistant's account: whose ChatGPT plan is used, and the way out. */
function AssistantPane({ open, touring }: { open: Tab; touring: boolean }) {
  const account = useChatGptAccount();
  const ready = account.status?.state === 'ready';
  return (
    <>
      <Pane of="assistant" open={open}>
        <section className="col" aria-label="Assistant" style={{ gap: 12 }} data-tour="settings-assistant">
          <span className="hint">"Assistant", in the top bar, answers questions about the page you are on and does things for you. The assistant uses your own ChatGPT plan, and Hiltwright charges nothing for it. Nothing goes to OpenAI before you sign in, and nothing after that until you send a message.</span>
          {ready ? (
            <>
              <div className="row wrap" style={{ gap: 12 }}>
                <span style={{ fontSize: 13 }}>Signed in as <b>{accountName(account.status)}</b>. Using ChatGPT plan.</span>
                <button type="button" className="chip" onClick={manageUsage}>Manage usage</button>
                <button type="button" className="chip" disabled={touring} onClick={() => void account.signOut()}>Sign out</button>
              </div>
              {!account.status!.kept && <div className="note amber"><Icon name="info" /><span>This computer cannot store the sign-in safely, so you stay signed in only until Hiltwright closes.</span></div>}
              {account.note && <div className="note amber" role="alert"><Icon name="info" /><span>{account.note}</span></div>}
            </>
          ) : <ContinueWithChatGpt account={account} disabled={touring} />}
        </section>
      </Pane>
      {/* Outside the tab, so a sign-in that ends while another tab is open is still told. */}
      {!touring && <ChatGptWelcome account={account} />}
    </>
  );
}

/**
 * `touring`: the guided tour runs, so nothing is saved and the choices are shown but not offered. `show`: a theme the
 * assistant wants seen. `checks`: whether Hiltwright checks for updates by itself, which About shows as well.
 */
export function Settings({ touring, show = null, checks = null }: { touring: boolean; show?: Showing | null; checks?: UpdatesView | null }) {
  const updates = window.hiltwright?.updates;
  const tabs = TABS.filter((t) => (t.id !== 'assistant' || window.hiltwright?.ai) && (t.id !== 'updates' || updates));
  // The tour starts from the themes, wherever the owner was.
  const [chosen, setChosen] = useState<Tab>(() => (touring ? 'appearance' : lastTab()));
  const tab = tabs.some((t) => t.id === chosen) ? chosen : 'appearance';
  const openTab = (id: Tab) => { setChosen(id); if (!touring) try { localStorage.setItem(SETTINGS_TAB_KEY, id); } catch { /* private mode */ } };
  useShowing(show, true, (s) => { if (s.what === 'theme') openTab('appearance'); });

  const [theme, setTheme] = useState(() => currentTheme().id);
  const [favFirst, setFavFirst] = useState(() => favouritesFirst());
  const toggleFavFirst = () => { const on = !favFirst; setFavouritesFirst(on); setFavFirst(on); };
  // Beta updates live in main, which checks for updates (main/updates.ts). Null until main has said.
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
    <div className="panel" style={{ maxWidth: 900, flex: 'none' }}>
      <div className="tabs" role="tablist" aria-label="Settings">
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" id={`settings-tab-${t.id}`} aria-controls={`settings-${t.id}`} aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} data-tour={`settings-tab-${t.id}`} onClick={() => openTab(t.id)}><Icon name={t.icon} />{t.label}</button>
        ))}
      </div>
      <Pane of="appearance" open={tab}>
        <section className="col" aria-label="Theme" data-tour="settings-theme">
          <h3>Theme</h3>
          {touring && <div className="note"><Icon name="info" /><span>Choosing a theme saves a setting, and nothing is saved while the tour runs. Pick one after the tour.</span></div>}
          <div className="row wrap" role="radiogroup" aria-label="Theme" style={{ gap: 10, alignItems: 'stretch' }}>
            {THEMES.map((t) => (
              <button key={t.id} type="button" role="radio" data-item={itemOf('theme', t.id)} data-name={t.name} aria-checked={theme === t.id} disabled={touring} className={`opt ${theme === t.id ? 'on' : ''}`} style={{ minWidth: 260 }} onClick={() => void chooseTheme(t.id).then((now) => setTheme(now.id))}>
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
      </Pane>
      <Pane of="fonts" open={tab}>
        <section className="col" aria-label="Font pickers" style={{ gap: 6 }} data-tour="settings-fonts">
          <label className="row" style={{ gap: 10, fontSize: 13, alignItems: 'center' }}>
            <button type="button" className={`tog ${favFirst ? 'on' : ''}`} role="switch" aria-checked={favFirst} aria-label="Show favourite fonts first" disabled={touring} onClick={toggleFavFirst}><i /></button>
            Show favourite fonts first
          </label>
          <span className="hint">Fonts you heart in the Font library come first when you choose a font: in a preset's font picker, in the library list on Install › Fonts, and in the demo room.</span>
        </section>
      </Pane>
      {window.hiltwright?.ai && <AssistantPane open={tab} touring={touring} />}
      {updates && (
        <Pane of="updates" open={tab}>
          <section className="col" aria-label="Updates" style={{ gap: 18 }} data-tour="settings-updates">
            {checks && <CheckOnStart view={checks} disabled={touring} />}
            <div className="col" style={{ gap: 6 }}>
              <label className="row" style={{ gap: 10, fontSize: 13, alignItems: 'center' }}>
                <button type="button" className={`tog ${beta ? 'on' : ''}`} role="switch" aria-checked={!!beta} aria-label="Get beta updates" disabled={touring || beta === null} onClick={() => void toggleBeta()}><i /></button>
                Get beta updates
              </label>
              <span className="hint">Betas are early versions with the newest features, and they can have rough edges. With this on, Hiltwright offers the newest version, beta or full release; with it off, full releases only. Turning betas off never takes you back to an older version: you get the next full release newer than the one you have. Check for updates on the About page.</span>
              {betaNote && <div className="note red" role="alert"><Icon name="x" /><span>{betaNote}</span></div>}
            </div>
          </section>
        </Pane>
      )}
    </div>
  );
}
