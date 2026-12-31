// Click the pads that have solder on them. They are kept with the saber and compared with the wiring here, which is the
// part that is certain. Beside that is the wiring they suggest (padGuess.ts), for an owner with no installer's notes: a
// guess, shown as one, with what it had to assume put to the owner to confirm or correct. Using it leaves the wiring to
// be checked and confirmed like any other.

import { useState } from 'react';
import { BUTTON_NAMES, buttonPins, type SaberConfigModel } from '@hiltwright/core';
import { FREE3_TWICE, PadDrawing } from './BoardPads';
import { bladeSummary, padLabel, padUses, ROLE_META } from './hardwareModel';
import { Icon } from './Icon';
import { gapShort, gapWords, guessWiring, padGaps, solderedOn } from './padGuess';
import { Select } from './Select';

export function PadPicker({ model, onMark, answers, onAnswer, busy, onUse, onClose }: {
  model: SaberConfigModel;
  /** Change the pads marked: `fn` gets the ones marked then. Saved with the saber as they change. */
  onMark: (fn: (was: ReadonlySet<string>) => string[]) => void;
  /** What the owner answered of the guess's questions, by question id, kept by the page so closing this does not lose it. */
  answers: Readonly<Record<string, string>>;
  onAnswer: (id: string, value: string) => void;
  /** The saber is being worked on: the wiring cannot change now. */
  busy: boolean;
  onUse: (patch: Pick<SaberConfigModel, 'blades' | 'buttons' | 'buttonPins'>) => void;
  onClose: () => void;
}) {
  const [back, setBack] = useState(false);
  const marked = solderedOn(model);
  const guess = guessWiring(marked, model, answers);
  const next = { ...model, buttons: guess.buttons, buttonPins: guess.buttonPins, blades: guess.blades ?? [] };
  const offer = !!guess.blades && !guess.same;
  // The marks are held against what stands beside them: the guess when there is one, or the wiring here. What the wiring
  // here leaves out is then only what the guess would change, and the page itself goes on pointing it out.
  const here = padGaps(model, marked);
  const gaps = offer ? padGaps(next, marked) : here;
  const lines = gaps ? gapWords(gaps, offer ? 'guess' : 'wiring') : [];
  const toggle = (id: string) => onMark((was) => (was.has(id) ? [...was].filter((p) => p !== id) : [...was, id]));
  return (
    <div className="dialog-back" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <section className="panel dialog" role="dialog" aria-modal="true" aria-labelledby="padpick-title" aria-describedby="padpick-text" style={{ width: 'min(920px, 94vw)', height: 'min(800px, 94vh)', maxHeight: 'none' }}>
        <div className="ph"><h2 id="padpick-title">Which pads have solder?</h2><button type="button" className="chip" aria-label="Close" autoFocus onClick={onClose}><Icon name="x" /></button></div>
        {/* The pads stay where they are as they are clicked: the dialog has one height, and only what they say scrolls. */}
        <div className="pb row" style={{ gap: 24, alignItems: 'stretch', flex: '1 1 auto', minHeight: 0 }}>
          <div className="col scroll" style={{ gap: 10, flex: '0 0 400px' }}>
            <span id="padpick-text" className="small dim">Look at the Proffieboard {model.board} in the hilt and click every pad with solder on it, both pads where one wire bridges two. The marks are saved with this saber.</span>
            <div className="row between" style={{ gap: 10 }}>
              <div className="seg" role="radiogroup" aria-label="Side of the board you are looking at">
                {[false, true].map((b) => <button key={String(b)} type="button" role="radio" aria-checked={back === b} className={back === b ? 'on' : ''} style={{ height: 28 }} onClick={() => setBack(b)}>{b ? 'SD card side' : 'USB side'}</button>)}
              </div>
              <button type="button" className="btn sm ghost" disabled={!marked.size} onClick={() => onMark(() => [])}><span className="b"><span className="i">Clear</span></span></button>
            </div>
            <PadDrawing board={model.board} uses={guess.blades ? padUses(next) : new Map()} marked={marked} onToggle={toggle} back={back} />
            {/* Its room is the same whatever it says, or the pads above would move. */}
            <div className="col scroll" style={{ gap: 10, flex: '1 0 110px', scrollbarGutter: 'stable' }} data-testid="pick-gaps">
              <div className="col" style={{ gap: 8 }} aria-live="polite">
                {!marked.size ? <span className="hint">Nothing marked yet. As you click, the pads are compared with the wiring entered here.</span>
                  : lines.length ? <div className="note amber"><Icon name="warn" /><span className="col" style={{ gap: 4 }}>{lines.map((l) => <span key={l}>{l}</span>)}</span></div>
                    : <div className="note green"><Icon name="check" /><span>{offer ? 'The guess accounts for every pad you marked.' : 'The pads you marked fit the wiring entered here.'}</span></div>}
                {offer && here && gapShort(here).map((l) => <span key={l} className="hint">{l}</span>)}
              </div>
              {model.board === 'V3' && <span className="hint">{FREE3_TWICE}</span>}
            </div>
          </div>
          <div className="col" style={{ gap: 12, flex: '1 1 320px', minWidth: 0 }} data-testid="pick-result">
            <div className="col scroll" style={{ gap: 12, flex: '1 1 auto', scrollbarGutter: 'stable' }}>
              {!marked.size && <span className="hint">A wiring that fits the pads you mark shows up here.</span>}
              {marked.size > 0 && <>
                {guess.blades && <>
                  <div className="row" style={{ gap: 10 }}><b style={{ fontWeight: 600 }}>{offer ? 'Wiring that would fit' : 'The wiring here'}</b>{offer && <span className="chip warn">Guess</span>}</div>
                  <div className="list" style={{ border: '1px solid var(--line)', flex: 'none' }}>
                    {guess.blades.map((b, i) => <div key={b.id} className="li" style={{ minHeight: 44, gap: 10 }}><span className="mono mute" style={{ fontSize: 11, width: 12 }}>{i + 1}</span><span className="col" style={{ gap: 1 }}><span style={{ fontWeight: 600 }}>{ROLE_META[b.role].label}</span><span className="small dim">{bladeSummary(guess.blades!, b, model.board, (pin) => padLabel(model.board, pin))}</span></span></div>)}
                    <div className="li" style={{ minHeight: 32, gap: 10 }}><span style={{ width: 12 }} /><span className="small">Buttons</span><span className="small dim">{buttonPins(next).map((pin, i) => `${BUTTON_NAMES[i]} on ${padLabel(model.board, pin)}`).join(' · ')}</span></div>
                  </div>
                </>}
                {guess.questions.length > 0 && <div className="col" style={{ gap: 8 }} role="group" aria-label="What the pads cannot show">
                  <span className="hint">Pads cannot show these, so check each one and change what is wrong:</span>
                  {guess.questions.map((q) => (
                    <div key={q.id} className="row between wrap" style={{ gap: '4px 12px' }}>
                      <span className="small">{q.ask}</span>
                      <span className="input sans" style={{ height: 30, width: 250, maxWidth: '100%' }}><span className="ellip">{q.options.find((o) => o.value === q.value)!.label}</span><span className="caret"><Icon name="down" /></span>
                        <Select value={q.value} aria-label={q.ask} onChange={(e) => onAnswer(q.id, e.target.value)}>{q.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select></span>
                    </div>
                  ))}
                </div>}
                {guess.notes.map((n) => <span key={n} className="hint">{n}</span>)}
              </>}
            </div>
            {offer && <div className="note amber"><Icon name="warn" /><span>This wiring is a guess from where the solder is; nothing was read from the saber. A wrong pin can damage the board, so check every pin with your installer if you can.</span></div>}
            <div className="row wrap" style={{ gap: 8 }}>
              {offer && <button type="button" className="btn pri" disabled={busy} onClick={() => onUse({ blades: guess.blades!, buttons: guess.buttons, buttonPins: guess.buttonPins })}><span className="b"><span className="i">Use this guess</span></span></button>}
              <button type="button" className={`btn ${offer ? 'ghost' : 'pri'}`} onClick={onClose}><span className="b"><span className="i">{offer ? 'Keep my wiring' : 'Done'}</span></span></button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
