// @vitest-environment jsdom
// What the assistant knows of the page and the saber: the note that goes with a message (assistantContext.ts), the
// suggestions on each page (assistantIdeas.ts), a page read as words (pageText.ts), and the ring drawn around a part of a
// page (PointRing.tsx).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { withWiringConfirmation } from '@hiltwright/core';
import { APP_PAGES, type AppPage } from '../../src/shared/appTools';
import { appNote, ideaState, quoted, type AppState } from '../../src/renderer/src/assistantContext';
import { IDEA_COUNT, ideasFor } from '../../src/renderer/src/assistantIdeas';
import { PAGE_TEXT_MAX, pageText } from '../../src/renderer/src/pageText';
import { tabHolding } from '../../src/renderer/src/pageParts';
import { onPresets, setupWords, summed } from '../../src/renderer/src/assistantEdits';
import { reveal } from '../../src/renderer/src/pageParts';
import { PointRing } from '../../src/renderer/src/PointRing';
import { infoFromRecord } from '../../src/renderer/src/saberModel';
import { modelPreset, planModel } from './L1.fakes';
import { boardInfo, preset, saberRecord } from './cardTestFakes';

const PAGES = Object.keys(APP_PAGES) as AppPage[];
const rec = saberRecord({
  id: 'kylo', name: 'Kylo', presets: [preset('One'), preset('Two')],
  identity: { usbSerial: 'SERIAL-123', configName: 'config/kylo_house.h', version: 'v8.10 hiltwright', prop: 'fett263', buttons: 2, installed: 'Nov 20 2026', pixelBlades: [132], bladeConfig: 0 },
});
const model = planModel([modelPreset('One'), modelPreset('Two')], { fonts: ['One', 'Two'] });
const state = (over: Partial<AppState> = {}, ws: Partial<AppState['ws']> = {}): AppState => ({
  page: 'presets', other: null, unsavedStyle: false,
  ws: { saber: rec, info: { ...infoFromRecord(rec), battery: 3.91, currentPreset: 1 }, live: true, model, loading: false, ...ws } as AppState['ws'],
  board: { status: 'connected', error: null, card: { shared: false, root: null }, save: { kind: 'idle' }, library: [rec] } as unknown as AppState['board'],
  ...over,
});

beforeEach(() => { document.body.innerHTML = ''; });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('the note with a message', () => {
  it('says where the owner is and how the saber stands, and never its serial number, port or config', () => {
    const note = appNote(state());
    expect(note).toContain('The owner is on the page Install › Presets.');
    expect(note).toMatch(/The saber worked on: "Kylo", plugged in\..*ProffieOS 8\.10, battery 3\.9 V.*preset 2.*"Two"/);
    expect(note).toMatch(/Its setup for the next install: 1 Wiring: .*; 4 Display: no screen set up; 5 Card: .*; 6 Build & Flash: .*\. The next step is Wiring\./);
    expect(note).not.toMatch(/SERIAL-123|COM\d|kylo_house/);
    expect(note.length).toBeLessThan(1500);
  });

  it('says what holds changes up', () => {
    const board = (over: object) => ({ board: { ...state().board, ...over } as AppState['board'] });
    expect(appNote(state({}, { info: { ...boardInfo(), sdMissing: true } as never }))).toContain('cannot read its SD card');
    expect(appNote(state(board({ card: { shared: true, root: 'E:' } })))).toContain('borrowed by this computer');
    expect(appNote(state(board({ save: { kind: 'failed', what: 'Rename preset', error: 'No answer.' } })))).toContain('Rename preset: No answer.');
    expect(appNote(state(board({ status: 'error', error: 'The port is in use.' })))).toContain('The port is in use.');
    expect(appNote(state({ unsavedStyle: true }))).toContain('changes that are not saved');
    expect(appNote(state({ other: 'Obi' }))).toContain('Live works on that one: "Obi"');
  });

  it('says on Wiring which pads are marked as soldered and where they disagree, and on every page that the wiring is a guess', () => {
    const blades = [{ ...model.blades[0], role: 'main' as const, type: 'pixel' as const, wiring: { kind: 'own' as const, dataPin: 'bladePin', powerPins: ['bladePowerPin2', 'bladePowerPin3'] } }];
    const marks = (pads: string[], guessed?: boolean) => ({ ...model, board: 'V3' as const, boardFrom: 'owner' as const, buttons: 1 as const, blades, solderedPads: { board: 'V3' as const, pads, ...(guessed ? { guessed } : {}) } });
    const off = marks(['bladePin', 'bladePowerPin1', 'bladePowerPin2', 'powerButtonPin', 'BATT +', 'BATT − by LED 1'], true);
    const at = (page: AppPage, m: typeof off) => appNote(state({ page }, { model: m }));
    const note = at('wiring', off);
    expect(note).toMatch(/Pads the owner marked as soldered: .*LED 1.*BATT − next to LED 1.*BATT \+.*\. Not in the wiring entered here: LED 1\. In the wiring entered here, with no solder marked: LED 3\./);
    expect(note).toContain('The wiring is a guess Hiltwright made from the pads marked as soldered, and the owner has not checked it yet.');
    expect(note.length).toBeLessThan(1500);
    expect(at('build', off)).toContain('The wiring is a guess');
    expect(at('build', off)).not.toContain('Pads the owner marked');
    // Confirmed, the guess is the owner's own wiring; and marks that fit say so.
    const fits = marks(['bladePin', 'bladePowerPin2', 'bladePowerPin3', 'powerButtonPin'], true);
    expect(at('wiring', withWiringConfirmation(fits, true) as typeof off)).toMatch(/They fit the wiring entered here\.\n(?!The wiring is a guess)/);
    expect(at('wiring', { ...off, board: 'V2' } as never)).not.toContain('Pads the owner marked');
    expect(appNote(state({ page: 'wiring' }))).not.toMatch(/soldered|a guess/);
    // Looked up from any page, with where each blade is.
    const setup = setupWords('Kylo', off, [], [], null, [], null);
    expect(setup).toMatch(/Wiring, not confirmed by the owner yet, on a Proffieboard V3: blade 1 main blade, .*Data 1 · LED 2 \+ LED 3\. Buttons on Button 1\./);
    expect(setup).toContain('Not in the wiring entered here: LED 1.');
    // The question mark is what they may well ask about.
    expect(ideaState(state({}, { model: off })).padsOff).toBe(true);
    expect(ideaState(state({}, { model: fits })).padsOff).toBe(false);
    expect(ideasFor('wiring', ideaState(state({}, { model: off })))[0]).toBe('Why do some pads have a question mark?');
    expect(ideasFor('wiring', ideaState(state({}, { model: fits })))).toContain('Can Hiltwright guess my wiring?');
  });

  it('has something to say with no saber at all', () => {
    const none = { saber: null, info: null, live: false, model: null } as Partial<AppState['ws']>;
    expect(appNote(state({ board: { ...state().board, status: 'idle', library: [] } as never }, none))).toContain('knows no saber yet');
    expect(appNote(state({}, { ...none, loading: true }))).toContain('still reading');
  });

  it('keeps a name to one short line in quotation marks', () => {
    expect(quoted('Red\n"Fury"  now')).toBe('"Red \'Fury\' now"');
    expect(quoted('x'.repeat(500)).length).toBeLessThan(65);
    expect(quoted(null)).toBe('""');
  });
});

describe('the suggestions', () => {
  it('are there on every page, however the saber stands, short and all different', () => {
    for (const page of PAGES) for (const saber of [true, false]) for (const live of [true, false]) for (const n of [0, 2]) for (const error of [true, false]) {
      const ideas = ideasFor(page, { saber, live: live && saber, confirmed: n > 0, padsOff: n > 0, fonts: n, presets: n, error });
      expect(ideas.length, page).toBeGreaterThan(1); expect(ideas.length).toBeLessThanOrEqual(IDEA_COUNT);
      expect(new Set(ideas).size).toBe(ideas.length);
      for (const i of ideas) expect(i.length, i).toBeLessThan(70);
    }
  });

  it('fit what the owner has', () => {
    const s = ideaState(state());
    expect(s).toEqual({ saber: true, live: true, confirmed: false, padsOff: false, fonts: 2, presets: 2, error: false });
    expect(ideaState(state({}, { model: withWiringConfirmation(model, true) })).confirmed).toBe(true);
    expect(ideasFor('armory', { ...s, saber: false, live: false })).toContain('How do I get started?');
    expect(ideasFor('armory', { ...s, error: true })[0]).toBe('Why does my saber not connect?');
    expect(ideasFor('presets', { ...s, presets: 0 })[0]).toBe('Make a preset for each font I chose');
    // Nothing is offered on the saber while none is plugged in.
    expect(ideasFor('diag', { ...s, live: false }).join()).not.toMatch(/turn it down|fix that/);
  });
});

describe('what was done, in one line', () => {
  it('says the same thing on several presets once', () => {
    const on = (act: string, ...names: string[]) => names.map((n) => ({ act, on: n }));
    expect(summed(onPresets(on('set Clash colour #ffbf28', 'A', 'B', 'C', 'D'), 4))).toBe('Set Clash colour #ffbf28 on all 4 presets');
    expect(summed(onPresets(on('set Clash colour #ffbf28', 'A', 'B', 'C', 'D'), 9))).toBe('Set Clash colour #ffbf28 on A, B, C and 1 more preset');
    expect(summed(onPresets([...on('put Ember', 'A', 'B'), ...on('put Steady', 'C')], 3))).toBe('Put Ember on A and B and put Steady on C');
  });
});

describe('a page read as words', () => {
  const read = (html: string, max?: number) => { document.body.innerHTML = `<main>${html}</main>`; return pageText(document.querySelector('main')!, max); };

  it('has headings, text, buttons and fields in order, with what is chosen and what is off', () => {
    expect(read(`<h2>Wiring</h2><p>Choose the <b>board</b>.</p>
      <label>Name <input value="Kylo"></label><input type="checkbox" aria-label="Status LED" checked>
      <select aria-label="Board"><option>V2</option><option selected>V3</option></select>
      <button aria-pressed="true">Two buttons</button><button disabled>Build</button><div role="tablist"><span role="tab" aria-selected="true">Full</span></div>
      <div class="note amber">Blade 2 has no power pin.</div>`)).toBe([
      '# Wiring', 'Choose the board .', 'Name [Field "Name": Kylo] [Tick box "Status LED": on] [Choice "Board": V3] [Button "Two buttons", chosen][Button "Build", not available now]'.replace('][', '] ['),
      '[Tab "Full", chosen]', 'Warning: Blade 2 has no power pin.'].join('\n'));
  });

  it('gives a colour as its field shows it, and the LED values it stands for', () => {
    expect(read('<input type="color" aria-label="Clash" value="#ff7800" data-led="#ff3000">')).toBe('[Field "Clash": #ff7800, LED values Rgb<255,48,0>]');
  });

  it('leaves out what is hidden, passwords, addresses, ports and folders', () => {
    const t = read(`<p hidden>secret one</p><p style="display:none">secret two</p><p aria-hidden="true">secret three</p><svg><text>secret four</text></svg>
      <input type="password" aria-label="Key" value="secret five"><p>Signed in as owner@example.com.</p><p>On COM12</p><p>Saved to C:\\Users\\Some One\\Fonts</p><p>and /Users/someone/Fonts today</p>`);
    expect(t).not.toMatch(/secret|owner@|COM12|Some One|someone/);
    expect(t).toContain('[Field "Key": not read]'); expect(t).toContain('Signed in as (an e-mail address)');
  });

  it('reads a drawing by its label, with what is marked in it, and leaves out one that has none', () => {
    expect(read('<svg role="img" aria-label="Pads. In use: Data 1: Blade 1."><text>Data 1</text></svg>')).toBe('[Drawing "Pads. In use: Data 1: Blade 1."]');
    expect(read('<svg role="group" aria-label="Pads"><g role="checkbox" aria-checked="true" aria-label="LED 1"></g><g role="checkbox" aria-checked="false" aria-label="LED 2"></g></svg>')).toBe('[Drawing "Pads", marked: LED 1]');
    expect(read('<button>Close <svg aria-hidden="true" aria-label="x"></svg></button><svg aria-hidden="true" aria-label="An icon"></svg><svg><text>no label</text></svg>')).toBe('[Button "Close"]');
  });

  it('keeps every note when several stand together', () => {
    expect(read('<label>I checked</label><span class="note amber"><span>The wiring is a guess.</span></span><span class="note amber"><span><span>LED 1 has solder.</span><span>LED 3 has none.</span></span></span><span>After</span>').split('\n'))
      .toEqual(['I checked', 'Warning: The wiring is a guess.', 'Warning: LED 1 has solder. LED 3 has none.', 'After']);
  });

  it('is cut short, and says so', () => {
    const t = read(`<p>${'word '.repeat(5000)}</p>`);
    expect(t.length).toBeLessThan(PAGE_TEXT_MAX + 60); expect(t).toMatch(/The rest of the page is left out/);
  });
});

describe('a page with tabs that keeps what the closed ones hold', () => {
  const page = '<div role="tablist"><button role="tab" id="t1" aria-selected="true">Fonts</button><button role="tab" id="t2" aria-selected="false">Updates</button></div>'
    + '<div role="tabpanel" aria-labelledby="t1"><p>Hearts first</p></div><div role="tabpanel" aria-labelledby="t2" hidden><button role="switch" aria-checked="true" aria-label="Get beta updates"></button><p>Early versions</p><p hidden>Secret</p></div><div hidden>Not for reading</div>';
  it('is read with the closed tabs named, and other hidden parts still left out', () => {
    document.body.innerHTML = `<main>${page}</main>`;
    expect(pageText(document.querySelector('main')!).split('\n')).toEqual(['[Tab "Fonts", chosen] [Tab "Updates"]', 'Hearts first', '(In the tab "Updates", which is not open:)', '[Button "Get beta updates", chosen]', 'Early versions']);
  });
  it('tells which tab holds the words, and none for words in sight or nowhere', () => {
    document.body.innerHTML = `<main>${page}</main>`; const main = document.querySelector('main')!;
    expect(tabHolding('beta updates', main)?.id).toBe('t2');
    expect(tabHolding('Hearts first', main)).toBeNull();
    expect(tabHolding('Install everything', main)).toBeNull();
  });
});

describe('the ring around a part of a page', () => {
  const part = (name: string, left = 100) => {
    const el = document.createElement('div'); el.dataset.tour = name;
    el.getBoundingClientRect = () => ({ left, top: 50, width: 200, height: 40, right: left + 200, bottom: 90, x: left, y: 50, toJSON: () => '' });
    document.body.append(el); return el;
  };

  it('stands around the part, and goes with a press anywhere but the chat', () => {
    part('build-build'); const onEnd = vi.fn();
    render(<><PointRing at={{ part: 'build-build', n: 1 }} page="build" onEnd={onEnd} /><div className="assist"><button type="button">In the chat</button></div><button type="button">On the page</button></>);
    expect(screen.getByTestId('point-ring').style).toMatchObject({ left: '95px', top: '45px', width: '210px', height: '50px' });
    fireEvent.pointerDown(screen.getByText('In the chat')); expect(onEnd).not.toHaveBeenCalled();
    fireEvent.pointerDown(screen.getByText('On the page')); expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('is cut to what the page shows, and is not drawn while the part is scrolled away', () => {
    vi.useFakeTimers();
    const el = part('build-build'); const box = document.createElement('div'); box.style.overflow = 'auto'; document.body.append(box); box.append(el);
    let right = 250; box.getBoundingClientRect = () => ({ left: 0, top: 0, width: right, height: 500, right, bottom: 500, x: 0, y: 0, toJSON: () => '' });
    render(<PointRing at={{ part: 'build-build', n: 1 }} page="build" onEnd={vi.fn()} />);
    expect(screen.getByTestId('point-ring').style).toMatchObject({ left: '95px', width: '160px' });
    right = 90; act(() => { vi.advanceTimersByTime(250); });
    expect(screen.queryByTestId('point-ring')).toBeNull();
  });

  it('brings the part into view sideways for the assistant, and never for the tour', () => {
    const el = part('build-build', 700); const box = document.createElement('div'); box.style.overflow = 'auto'; document.body.append(box); box.append(el);
    box.getBoundingClientRect = () => ({ left: 0, top: 0, width: 500, height: 500, right: 500, bottom: 500, x: 0, y: 0, toJSON: () => '' });
    Object.defineProperties(box, { scrollWidth: { value: 1000 }, clientWidth: { value: 500 } });
    reveal(el); expect(box.scrollLeft).toBe(0);
    reveal(el, true); expect(box.scrollLeft).toBe(408);
  });

  it('follows the part, and goes with another page or after a while', () => {
    vi.useFakeTimers();
    const el = part('build-build'); const onEnd = vi.fn(); const at = { part: 'build-build', n: 1 };
    const { rerender } = render(<PointRing at={at} page="build" onEnd={onEnd} />);
    el.remove(); part('build-build', 300);
    act(() => { vi.advanceTimersByTime(250); });
    expect(screen.getByTestId('point-ring').style.left).toBe('295px');
    rerender(<PointRing at={at} page="wiring" onEnd={onEnd} />); expect(onEnd).toHaveBeenCalledTimes(1);
    act(() => { vi.advanceTimersByTime(20_000); }); expect(onEnd).toHaveBeenCalledTimes(2);
  });
});
