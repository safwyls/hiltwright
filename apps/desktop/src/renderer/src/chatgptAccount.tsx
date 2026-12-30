// The owner's ChatGPT sign-in as the page shows it: one state for the assistant and for Settings, the
// button that starts it, and the note the first time. The sign-in itself is main's (main/chatgptAuth.ts); this page
// never has a token. OpenAI's guidelines give the wording of the button, the first-time note and "Using ChatGPT plan".

import { useCallback, useEffect, useState } from 'react';
import type { AssistantStatus } from '../../shared/assistant';
import { errorText } from './errorText';
import { Icon } from './Icon';
import { Loader } from './Loader';

const ai = () => window.hiltwright?.ai;

export interface ChatGptAccount {
  /** Null until main has said. */
  status: AssistantStatus | null;
  /** What the owner should know about the last sign-in or sign-out. */
  note: string | null;
  signIn: (other?: boolean) => Promise<void>;
  cancel: () => void;
  signOut: () => Promise<void>;
  welcomed: () => void;
}

export function useChatGptAccount(): ChatGptAccount {
  const [status, setStatus] = useState<AssistantStatus | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let here = true;
    void ai()?.status().then((s) => { if (here) setStatus(s); }, (err: unknown) => { if (here) setNote(errorText(err)); });
    const off = ai()?.onEvent((e) => { if (e.type === 'status') setStatus(e.status); });
    return () => { here = false; off?.(); };
  }, []);
  const signIn = useCallback(async (other = false) => {
    setNote(null);
    try { const r = await ai().signIn(other); setStatus(r.status); setNote(r.problem); } catch (err) { setNote(errorText(err)); }
  }, []);
  const signOut = useCallback(async () => {
    setNote(null);
    try {
      const r = await ai().signOut(); setStatus(r.status);
      if (!r.revoked) setNote('You are signed out here, but OpenAI did not confirm it. You can also disconnect Hiltwright in ChatGPT\'s own settings.');
    } catch (err) { setNote(errorText(err)); }
  }, []);
  const cancel = useCallback(() => { void ai().cancelSignIn().catch(() => undefined); }, []);
  const welcomed = useCallback(() => { setStatus((s) => (s ? { ...s, welcome: false } : s)); void ai().welcomed().catch(() => undefined); }, []);
  return { status, note, signIn, cancel, signOut, welcomed };
}

export const manageUsage = () => { void ai().openUsage().catch(() => undefined); };

/** Who is signed in, in the words the owner knows them by. */
export const accountName = (s: AssistantStatus | null): string => s?.account?.email ?? s?.account?.name ?? 'your ChatGPT account';

/** The way in: the button, what to do while the browser is open, and another account when one was used before. */
export function ContinueWithChatGpt({ account, disabled }: { account: ChatGptAccount; disabled?: boolean }) {
  const { status, note } = account;
  if (!status) return note ? <div className="note red" role="alert"><Icon name="x" /><span>{note}</span></div> : <Loader size="sm" />;
  if (status.state === 'signing-in') {
    return (
      <div className="note" role="status"><Loader size="sm" /><span>Finish signing in on the page that opened in your browser, then come back here. <button type="button" className="holo" onClick={account.cancel}>Cancel</button></span></div>
    );
  }
  return (
    <div className="col" style={{ gap: 10 }}>
      {status.state === 'no-plan' && <div className="note amber"><Icon name="warn" /><span>You are signed in as {accountName(status)}, but Hiltwright was not allowed to use your ChatGPT plan. Continue again and allow it on OpenAI's page.</span></div>}
      <div className="row wrap" style={{ gap: 12 }}>
        <button type="button" className="btn pri" disabled={disabled} onClick={() => void account.signIn()}><span className="b"><span className="i">Continue with ChatGPT</span></span></button>
        {status.account && <button type="button" className="holo small" disabled={disabled} onClick={() => void account.signIn(true)}>Use a different account</button>}
      </div>
      {status.state === 'signed-out' && status.account && <span className="hint">Last signed in as {accountName(status)}.</span>}
      {note && <div className="note amber" role="alert"><Icon name="info" /><span>{note}</span></div>}
    </div>
  );
}

/** Shown once, after the first sign-in: whose plan is used, and where to see and limit it. */
export function ChatGptWelcome({ account }: { account: ChatGptAccount }) {
  if (!account.status?.welcome) return null;
  return (
    <div className="dialog-back" role="presentation" onKeyDown={(e) => { if (e.key === 'Escape') account.welcomed(); }}>
      <section className="panel dialog" role="dialog" aria-modal="true" aria-labelledby="chatgpt-welcome" aria-describedby="chatgpt-welcome-text" style={{ width: 'min(480px, 92vw)' }}>
        <div className="ph"><h2 id="chatgpt-welcome">You're using your ChatGPT plan</h2></div>
        <div className="pb col" style={{ gap: 14 }}>
          <p id="chatgpt-welcome-text" className="dim" style={{ fontSize: 13.5 }}>What you ask the assistant counts towards the usage of your ChatGPT plan. Hiltwright itself charges nothing. You can see your usage, and set a limit for Hiltwright, in ChatGPT's settings.</p>
          <div className="row" style={{ gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="chip" onClick={manageUsage}>Manage usage</button>
            <button type="button" className="btn sm pri" autoFocus onClick={account.welcomed}><span className="b"><span className="i">Got it</span></span></button>
          </div>
        </div>
      </section>
    </div>
  );
}
