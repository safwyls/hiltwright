// The assistant beside the page: the owner asks about what is in front of them, or says what they want done, and
// ChatGPT, on their own plan, answers from the app's help and does it (assistantActions.ts). The conversation is main's
// (main/assistant.ts). Once opened the panel stays through every page, so a chat goes on while the pages change; the
// chat lasts until the owner starts a new one or closes Hiltwright.

import { useEffect, useReducer, useRef, useState } from 'react';
import type { AppToolResult } from '../../shared/appTools';
import { MESSAGE_MAX, type AssistantEvent, type AssistantModel, type AssistantOutcome, type AssistantProposal, type AssistantRequest } from '../../shared/assistant';
import { placeStyle, runAppTool, type ActionUi, type AppHandle } from './assistantActions';
import { chatReducer, emptyChat, type ChatEntry } from './assistantModel';
import { ChatGptWelcome, ContinueWithChatGpt, manageUsage, useChatGptAccount } from './chatgptAccount';
import { errorText } from './errorText';
import { Icon } from './Icon';
import { Loader } from './Loader';
import { Select } from './Select';

const ai = () => window.hiltwright.ai;
/** Whether the owner is in a box to type in. */
const typing = (): boolean => {
  const e = document.activeElement as HTMLElement | null;
  return !!e && (e.isContentEditable || e.tagName === 'TEXTAREA' || (e.tagName === 'INPUT' && /^(text|search|number|password|)$/.test((e as HTMLInputElement).type)));
};

export function Assistant({ hidden, paused, where, ideas, app, request, onNeeded, onClose }: {
  hidden: boolean;
  /** The guided tour runs: whatever the assistant was doing is stopped. */
  paused: boolean;
  /** The page the owner is on, by name. */
  where: string;
  /** What they might ask there (assistantIdeas.ts). */
  ideas: string[];
  /** The app as it stands when called. */
  app: () => AppHandle;
  /** What goes with a message besides its words. Called as one is sent. */
  request: () => Omit<AssistantRequest, 'text'>;
  /** The assistant waits for the owner's answer: the panel has to be seen. */
  onNeeded: () => void;
  onClose: () => void;
}) {
  const account = useChatGptAccount();
  const ready = account.status?.state === 'ready';
  const [chat, act] = useReducer(chatReducer, emptyChat);
  const [text, setText] = useState('');
  const [models, setModels] = useState<{ models: AssistantModel[]; chosen: string | null } | null>(null);
  /** Counts chats: an answer to an earlier one is not shown in this one. */
  const talk = useRef(0);
  /** Something came of the last message, so sending it again would do that twice. */
  const acted = useRef(false);
  const halted = useRef(false);
  const count = useRef(0);
  const asks = useRef(new Map<string, (yes: boolean) => void>());
  const undos = useRef(new Map<string, { text: string; run: () => Promise<string | null> }>());
  /** What the owner took back since the last message: the assistant is told with the next one. */
  const undid = useRef<string[]>([]);
  const needed = useRef(onNeeded); needed.current = onNeeded;
  const box = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);

  const reply = (key: string, yes: boolean) => { const go = asks.current.get(key); if (!go) return; asks.current.delete(key); act({ type: 'replied', key, yes }); go(yes); };
  /** Questions left open when the answer ends were not answered with yes. */
  const closeAsks = () => { for (const go of asks.current.values()) go(false); asks.current.clear(); };
  const stop = () => { halted.current = true; closeAsks(); void ai().stop().catch(() => undefined); };

  useEffect(() => {
    const carryOut = async (e: Extract<AssistantEvent, { type: 'tool' | 'proposal' }>): Promise<AppToolResult> => {
      const mine = talk.current;
      if (e.type === 'proposal') {
        acted.current = true;
        const { result, waiting } = await placeStyle(e.proposal, app);
        if (mine === talk.current) act({ type: 'change', proposal: e.proposal, waiting });
        return result;
      }
      const ui: ActionUi = {
        done: (said, undo) => {
          acted.current = true;
          if (mine !== talk.current) return;
          const key = `d${++count.current}`;
          if (undo) undos.current.set(key, { text: said, run: undo });
          act({ type: 'done', key, text: said, undo: !!undo });
        },
        ask: (said, yes) => new Promise((resolve) => {
          if (halted.current || mine !== talk.current) { resolve(false); return; }
          const key = `a${++count.current}`;
          asks.current.set(key, resolve);
          act({ type: 'ask', key, text: said, yes });
          needed.current();
        }),
        stopped: () => halted.current || mine !== talk.current,
      };
      return runAppTool(e.name, e.args, app, ui);
    };
    const off = ai().onEvent((e) => {
      if (e.type === 'status') return;
      if (e.type === 'tool' || e.type === 'proposal') { void carryOut(e).then((r) => ai().toolResult(e.id, r)).catch(() => undefined); return; }
      act({ type: 'event', event: e });
    });
    // Main may still hold a chat from before the window was reloaded, which this panel does not show.
    void ai().reset().catch(() => undefined);
    return () => { off(); talk.current++; closeAsks(); void ai().reset().catch(() => undefined); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (paused) stop(); }, [paused]); // eslint-disable-line react-hooks/exhaustive-deps
  const who = account.status?.account?.email;
  useEffect(() => {
    if (!ready) { setModels(null); return; }
    let here = true;
    // Without the list there is no choice to offer; a message says itself what is wrong.
    ai().models().then((m) => { if (here) setModels(m); }, () => undefined);
    return () => { here = false; };
  }, [ready, who]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [chat.entries, chat.working]);
  // Ready to type in, unless the owner is typing elsewhere: the sign-in can be ready at any moment, and a question can
  // open the panel, and the rest of their word would land here.
  useEffect(() => { if (ready && !hidden && !typing()) box.current?.focus(); }, [ready, hidden]);

  const send = async (words = text) => {
    const said = words.trim();
    if (!said || chat.working !== null || !ready || paused) return;
    const mine = talk.current;
    const back = undid.current; undid.current = [];
    setText(''); acted.current = false; halted.current = false; act({ type: 'asked', text: said });
    let r: AssistantOutcome;
    try {
      const with_ = request();
      r = await ai().send({ text: said, ...with_, app: back.length ? `${with_.app}\nSince the last message the owner undid this: ${back.join(' ')}` : with_.app });
    } catch (err) { r = { ok: false, kind: 'failed', text: errorText(err) }; }
    if (mine !== talk.current) return;
    closeAsks();
    if (r.ok) { act({ type: 'answered' }); return; }
    act({ type: 'problem', why: r.kind, text: r.text });
    // Nothing came of the message, so it is back in the box to send again.
    if (r.kind !== 'stopped' && !acted.current) { undid.current = [...back, ...undid.current]; setText((t) => t || said); }
  };
  const newChat = async () => {
    talk.current++; halted.current = true; closeAsks(); undos.current.clear(); undid.current = [];
    await ai().reset().catch(() => undefined);
    act({ type: 'clear' });
  };
  const undo = async (key: string) => {
    const u = undos.current.get(key);
    if (!u) return;
    act({ type: 'undo', key, undo: 'undoing' });
    let why: string | null;
    try { why = await u.run(); } catch (err) { why = errorText(err); }
    if (why === null) { undos.current.delete(key); undid.current.push(u.text); act({ type: 'undo', key, undo: 'undone' }); } else act({ type: 'undo', key, undo: 'can', problem: why });
  };
  const take = async (id: number, p: AssistantProposal) => { if (!(await placeStyle(p, app, true)).waiting) act({ type: 'taken', id }); };
  const choose = (id: string) => { setModels((m) => (m ? { ...m, chosen: id } : m)); void ai().setModel(id).catch(() => undefined); };
  const working = chat.working !== null;

  return (
    <section className="panel assist" aria-label="Assistant" hidden={hidden}>
      <div className="ph">
        <h2>Assistant</h2>
        <div className="row" style={{ gap: 8 }}>
          {chat.entries.length > 0 && <button type="button" className="chip" onClick={() => void newChat()}>New chat</button>}
          <button type="button" className="chip" aria-label="Close the assistant" title="Close the assistant" onClick={onClose}><Icon name="x" /></button>
        </div>
      </div>
      <div className="pb col scroll assistlog" role="log" aria-label="Chat">
        {!ready && chat.entries.length === 0 && (
          <>
            <p className="dim" style={{ fontSize: 13.5 }}>Ask about the page you are on, or say what you want done: set up presets and fonts, make a style from a description, or find out why something does not work. Changes to a setup can be undone, and anything sent to a plugged-in saber is asked about first.</p>
            <span className="hint">The assistant uses your own ChatGPT plan. With each message, OpenAI gets what you type, the page you are on and how your saber's setup stands. When an answer needs more, the assistant looks that up and sends it too: the words on the page, your sabers, presets, fonts and styles by name, and a style's code with pictures of the simulated blade. Serial numbers, folders and sound files are never sent, and nothing is sent before you sign in.</span>
          </>
        )}
        {ready && chat.entries.length === 0 && (
          <>
            <span className="hint">Ask about {where}, or say what you want done. For example:</span>
            {ideas.map((i) => <button key={i} type="button" className="assistidea" onClick={() => void send(i)}>{i}</button>)}
          </>
        )}
        {chat.entries.map((e) => <Entry key={e.id} e={e} busy={working} onTake={take} onUndo={undo} onReply={reply} />)}
        {working && <div className="row hint" style={{ gap: 10 }} role="status"><Loader size="sm" />{chat.working}…</div>}
        <div ref={end} />
      </div>
      <div className="assistfoot">
        {ready ? (
          <>
            {chat.entries.length > 0 && !working && (
              <div className="assistmore" role="group" aria-label={`Ask about ${where}`} onWheel={(e) => { if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY; }}>{ideas.map((i) => <button key={i} type="button" className="chip" onClick={() => void send(i)}>{i}</button>)}</div>
            )}
            <textarea ref={box} className="textarea" rows={1} value={text} maxLength={MESSAGE_MAX} aria-label="Message to the assistant" placeholder="Ask, or say what you want done…"
              onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} />
            <div className="row between wrap" style={{ gap: 8 }}>
              {models && models.models.length > 1 && models.chosen
                ? <Select value={models.chosen} aria-label="Model" title="The ChatGPT model that answers" disabled={working} onChange={(e) => choose(e.target.value)}>{models.models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</Select>
                : <span />}
              {working
                ? <button type="button" className="btn sm" onClick={stop}><span className="b"><span className="i">Stop</span></span></button>
                : <button type="button" className="btn sm pri" disabled={!text.trim()} onClick={() => void send()}><span className="b"><span className="i">Send</span></span></button>}
            </div>
            <span className="hint">Using ChatGPT plan. <button type="button" className="holo" onClick={manageUsage}>Manage usage</button></span>
          </>
        ) : <ContinueWithChatGpt account={account} />}
      </div>
      {!hidden && <ChatGptWelcome account={account} />}
    </section>
  );
}

function Entry({ e, busy, onTake, onUndo, onReply }: { e: ChatEntry; busy: boolean; onTake: (id: number, p: AssistantProposal) => void; onUndo: (key: string) => void; onReply: (key: string, yes: boolean) => void }) {
  switch (e.kind) {
    case 'you': return <div className="assistyou">{e.text}</div>;
    case 'ai': return <div className="assistai">{e.text}</div>;
    case 'change':
      return e.waiting
        ? <div className="note amber"><Icon name="info" /><span>{e.proposal.summary} {e.proposal.fresh ? 'You stayed with the style you have open, so this one is not in the editor.' : 'You changed the style in the meantime, so yours is still in the editor.'} <button type="button" className="holo" disabled={busy} onClick={() => onTake(e.id, e.proposal)}>{e.proposal.fresh ? 'Open this style' : 'Use this version instead'}</button></span></div>
        : <div className="note green"><Icon name="check" /><span>{e.proposal.summary} The {e.proposal.fresh ? 'new style' : 'change'} is in the style editor, not saved yet.</span></div>;
    case 'done':
      return (
        <div className="assistdone"><Icon name="check" /><span className="col" style={{ gap: 4 }}>
          <span>{e.text} {e.undo === 'undone' ? <b>Undone.</b> : e.undo !== 'none' && <button type="button" className="holo" disabled={busy || e.undo === 'undoing'} aria-label={`Undo: ${e.text}`} onClick={() => onUndo(e.key)}>Undo</button>}</span>
          {e.problem && <span className="amber" role="alert">{e.problem}</span>}
        </span></div>
      );
    case 'ask':
      return (
        <div className="note amber" role="group" aria-label="The assistant asks"><Icon name="info" /><span className="col" style={{ gap: 8 }}>
          <span>{e.text}</span>
          {e.answer === 'waiting'
            ? <span className="row" style={{ gap: 8 }}>
                <button type="button" className="btn sm pri" onClick={() => onReply(e.key, true)}><span className="b"><span className="i">{e.yes}</span></span></button>
                <button type="button" className="btn sm ghost" onClick={() => onReply(e.key, false)}><span className="b"><span className="i">Not now</span></span></button>
              </span>
            : <span className="hint">{e.answer === 'yes' ? 'You said yes.' : 'Not done.'}</span>}
        </span></div>
      );
    case 'problem':
      if (e.why === 'stopped') return <span className="hint">Stopped.</span>;
      return (
        <div className={`note ${e.why === 'limit' ? 'amber' : 'red'}`} role="alert"><Icon name="warn" /><span className="col" style={{ gap: 8 }}>
          <span>{e.text}</span>
          {e.why === 'limit' && <button type="button" className="btn sm pri" style={{ alignSelf: 'flex-start' }} onClick={manageUsage}><span className="b"><span className="i">Manage usage</span></span></button>}
        </span></div>
      );
  }
}
