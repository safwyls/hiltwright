// @vitest-environment jsdom
// The style editor (StyleEditor): opening a new or saved style, editing the Simple block stack, undo and redo, which
// half is saved and how, the check on a Full style with problems, pasting a style in, the code and the colours,
// drafts kept against a crash, and asking before leaving with unsaved work. The preview is a stand-in.
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  BASES, EFFECTS, aliasFor, analyzeStyleCode, checkStyle, defaultStyle, defaultTree, newBlock, parseStyle, printStyle, sharedSettings,
  styleToCpp, styleToLook, swatchHex, swatchToLed, treeFromCpp, treeToLook, type LookDef, type StyleDoc,
} from '@hiltwright/core';
import { DRAFT_DELAY_MS, STYLE_DRAFT_KEY, type StyleDraft } from '../../src/renderer/src/styleDraftModel';
import { deferred, fakeLooksApi, installDomStubs, remoteError, type FakeLooksApi } from './L1.fakes';

const previews: { lookId: string; version: number }[] = [];
vi.mock('../../src/renderer/src/BladePreview', async (orig) => ({
  ...(await orig<object>()),
  BladePreview: (p: { lookId: string; version?: number }) => {
    previews.push({ lookId: p.lookId, version: p.version ?? 0 });
    return <div data-testid="preview" data-look={p.lookId} data-version={p.version ?? 0} />;
  },
}));

import { StyleEditor } from '../../src/renderer/src/StyleEditor';

let clip: ReturnType<typeof installDomStubs>;
let api: FakeLooksApi;
beforeEach(() => {
  clip = installDomStubs();
  api = fakeLooksApi();
  previews.length = 0;
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Props = Partial<Parameters<typeof StyleEditor>[0]>;
/** `timers: 'exact'`: fake timers that move only when a test moves them, for checks a few ms either side of a delay
 *  (with `true` they also follow the clock, and a busy machine fires them early). */
function open(p: Props = {}, o: { timers?: boolean | 'exact'; /** As the app runs it (main.tsx). */ strict?: boolean } = {}) {
  if (o.timers) vi.useFakeTimers(o.timers === 'exact' ? {} : { shouldAdvanceTime: true });
  const props = { editing: null as LookDef | null, onSaved: vi.fn(), onDemo: vi.fn(), ...p };
  const user = userEvent.setup({ delay: null, ...(o.timers ? { advanceTimers: vi.advanceTimersByTime } : {}) });
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: clip.writeText }, configurable: true });
  const utils = render(<StyleEditor {...(props as Parameters<typeof StyleEditor>[0])} />, o.strict ? { wrapper: StrictMode } : {});
  return { props, user, ...utils };
}
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

const said = (el: Element = document.body) => (el.textContent ?? '').replace(/\s+/g, ' ');
/** The save status beside the tabs: 'Not saved yet', 'Saved' or 'Unsaved changes'. */
const status = () => (screen.queryByText(/^(Not saved yet|Saved|Unsaved changes)$/)?.textContent ?? '');
const tab = (name: 'Simple' | 'Full') => screen.getByRole('tab', { name });
const nameBox = () => screen.getByRole('textbox', { name: 'Style name' }) as HTMLInputElement;
const btn = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement;
const saveBtn = () => screen.getByRole('button', { name: /^(Save as a style|Save changes|Saving…)$/ }) as HTMLButtonElement;
const put = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });
/** The effects as the stack shows them, top first, read from their Remove buttons. */
const stack = () => screen.queryAllByRole('button', { name: /^Remove / }).map((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').replace(/^Remove /, ''));
const effectName = (kind: string) => EFFECTS.find((e) => e.kind === kind)!.name;
const DEFAULT_TOP_FIRST = defaultStyle().effects.map((b) => effectName(b.kind)).reverse();

async function choose(user: ReturnType<typeof userEvent.setup>, combo: string, option: string | RegExp) {
  await user.click(screen.getByRole('combobox', { name: combo }));
  await user.click(within(screen.getByRole('listbox')).getByRole('option', { name: option }));
}
/** Add an effect from the "Add an effect" list. */
async function addEffect(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(btn('Add an effect'));
  const pick = screen.getAllByRole('button', { name: new RegExp(`^${name}(?=[A-Z]|$)`) }).find((b) => !/^Remove /.test(b.getAttribute('aria-label') ?? ''))!;
  await user.click(pick);
}
const lastAdded = () => api.looks.add.mock.calls.at(-1)![0];
const lastUpdated = () => api.looks.update.mock.calls.at(-1)!;

const simpleLook = (over: Partial<LookDef> = {}): LookDef => ({ ...styleToLook(defaultStyle('Ember'), 'look_ember_1'), ...over });
const fullLook = (over: Partial<LookDef> = {}): LookDef => ({ ...treeToLook({ ...defaultTree(), name: 'Ember' }, 'look_ember_1', aliasFor('look_ember_1')), ...over });

const BAD = 'Layers<Red,AlphaL<Whte,Int<16384>>,InOutTrL<TrWipe<300>,TrWipeIn<500>>>';

async function pasteIn(user: ReturnType<typeof userEvent.setup>, code: string, author: string | null) {
  await user.click(btn('Paste a style'));
  put(screen.getByRole('textbox', { name: 'Style code' }), code);
  if (author === null) await user.click(screen.getByRole('checkbox', { name: 'Author unknown' }));
  else put(screen.getByRole('textbox', { name: 'Style author' }), author);
  await user.click(btn('Open it in the editor'));
}

// ---------------- opening ----------------

describe('opening', () => {
  it('opens a new style on Simple, named "My style", not saved yet, with the default effects top first', () => {
    open();
    expect(screen.getByRole('tablist', { name: 'Editor mode' })).toBeTruthy();
    expect(tab('Simple').getAttribute('aria-selected')).toBe('true');
    expect(tab('Full').getAttribute('aria-selected')).toBe('false');
    expect(nameBox().value).toBe('My style');
    expect(said()).toContain('Not saved yet');
    expect(saveBtn().textContent).toContain('Save as a style');
    expect(stack()).toEqual(DEFAULT_TOP_FIRST);
    const ups = screen.getAllByRole('button', { name: 'Move up the stack' }) as HTMLButtonElement[];
    const downs = screen.getAllByRole('button', { name: 'Move down the stack' }) as HTMLButtonElement[];
    expect(ups).toHaveLength(DEFAULT_TOP_FIRST.length);
    expect(downs).toHaveLength(DEFAULT_TOP_FIRST.length);
    expect(ups.map((b) => b.disabled)).toEqual(DEFAULT_TOP_FIRST.map((_n, i) => i === 0));
    expect(downs.map((b) => b.disabled)).toEqual(DEFAULT_TOP_FIRST.map((_n, i) => i === DEFAULT_TOP_FIRST.length - 1));
    for (const c of ['Blade', 'Ignition', 'Retraction']) expect(screen.getByRole('combobox', { name: c })).toBeTruthy();
  });

  it('opens a saved Simple style by name, saved, with Undo disabled', () => {
    open({ editing: simpleLook() });
    expect(tab('Simple').getAttribute('aria-selected')).toBe('true');
    expect(nameBox().value).toBe('Ember');
    expect(status()).toBe('Saved');
    expect(said()).not.toContain('Not saved yet');
    expect(saveBtn().textContent).toContain('Save changes');
    expect(btn('Undo').disabled).toBe(true);
  });

  it('opens a saved Full style on Full, with its layers', () => {
    open({ editing: fullLook() });
    expect(tab('Full').getAttribute('aria-selected')).toBe('true');
    expect(nameBox().value).toBe('Ember');
    expect(screen.queryByRole('button', { name: 'Add an effect' })).toBeNull();
    // defaultTree: the blade, three layers that can move, and the ignition.
    expect(screen.getAllByTitle(/Drag to move it/)).toHaveLength(3);
  });

  it('previews as "style_editor_preview", restarting once, about 120 ms after the edits stop', async () => {
    open({}, { timers: 'exact' });
    const preview = () => screen.getAllByTestId('preview').find((p) => p.getAttribute('data-look') === 'style_editor_preview')!;
    expect(preview()).toBeTruthy();
    const v0 = Number(preview().getAttribute('data-version'));
    const fade = screen.getAllByRole('slider', { name: 'Fade' })[0] as HTMLInputElement;
    put(fade, String(Number(fade.value) + Number(fade.step || 25)));
    await wait(60);
    put(fade, String(Number(fade.value) + Number(fade.step || 25)));
    await wait(100);
    expect(Number(preview().getAttribute('data-version'))).toBe(v0);
    await wait(40);
    expect(Number(preview().getAttribute('data-version'))).toBe(v0 + 1);
    await wait(1000);
    expect(Number(preview().getAttribute('data-version'))).toBe(v0 + 1);
  });
});

// ---------------- editing (Simple) ----------------

describe('editing the Simple stack', () => {
  it('lists every effect to add, and adds the chosen one at the top, closing the list', async () => {
    const { user } = open();
    await user.click(btn('Add an effect'));
    for (const e of EFFECTS) expect(screen.getAllByText(e.name).length, e.name).toBeGreaterThan(0);
    const swing = screen.getAllByRole('button', { name: new RegExp(`^${effectName('swing')}(?=[A-Z]|$)`) })[0];
    await user.click(swing);
    expect(stack()).toEqual([effectName('swing'), ...DEFAULT_TOP_FIRST]);
    // The list has closed: Core pulse (not in the stack) is no longer offered.
    expect(screen.queryByText(effectName('core'))).toBeNull();
    await user.click(btn('Undo'));
    expect(stack()).toEqual(DEFAULT_TOP_FIRST);
  });

  it('removes an effect, as one undo step', async () => {
    const { user } = open();
    await user.click(btn(`Remove ${DEFAULT_TOP_FIRST[2]}`));
    expect(stack()).toEqual(DEFAULT_TOP_FIRST.filter((_n, i) => i !== 2));
    await user.click(btn('Undo'));
    expect(stack()).toEqual(DEFAULT_TOP_FIRST);
  });

  it('swaps an effect with its neighbour, as one undo step', async () => {
    const { user } = open();
    await user.click(screen.getAllByRole('button', { name: 'Move down the stack' })[0]);
    expect(stack()).toEqual([DEFAULT_TOP_FIRST[1], DEFAULT_TOP_FIRST[0], ...DEFAULT_TOP_FIRST.slice(2)]);
    await user.click(screen.getAllByRole('button', { name: 'Move up the stack' })[5]);
    expect(stack()).toEqual([DEFAULT_TOP_FIRST[1], DEFAULT_TOP_FIRST[0], DEFAULT_TOP_FIRST[2], DEFAULT_TOP_FIRST[3], DEFAULT_TOP_FIRST[5], DEFAULT_TOP_FIRST[4]]);
    await user.click(btn('Undo'));
    expect(stack()).toEqual([DEFAULT_TOP_FIRST[1], DEFAULT_TOP_FIRST[0], ...DEFAULT_TOP_FIRST.slice(2)]);
    await user.click(btn('Undo'));
    expect(stack()).toEqual(DEFAULT_TOP_FIRST);
  });

  it('replaces the base with the chosen blade\'s defaults and shows its knobs', async () => {
    const { user } = open();
    const pulse = BASES.find((b) => b.kind === 'pulse')!;
    await choose(user, 'Blade', pulse.name);
    for (const k of pulse.knobs) {
      if (k.kind === 'color') expect(screen.getAllByLabelText(k.label).some((e) => (e as HTMLInputElement).type === 'color'), k.label).toBe(true);
      else if (k.kind === 'number') expect(screen.getAllByRole('slider', { name: k.label }).length, k.label).toBeGreaterThan(0);
      else expect(screen.getByRole('combobox', { name: k.label })).toBeTruthy();
    }
    await user.click(saveBtn());
    await waitFor(() => expect(api.looks.add).toHaveBeenCalledTimes(1));
    expect((lastAdded().style as StyleDoc).base).toEqual(newBlock(pulse));
  });

  it('adds a light for before ignition and one for after retraction, and takes them out again', async () => {
    const { user } = open(); const plain = styleToCpp(defaultStyle(), 'X');
    expect(said()).not.toContain('A font without');
    await choose(user, 'Preon (before it lights)', 'Hilt glow'); expect(said()).toContain('as long as the font’s preon sound does');
    await choose(user, 'Postoff (after it goes out)', 'Gun smoke'); expect(said()).toContain('A font without those sounds shows no light there'); expect(said()).toContain('the blade goes out for as long as that sound');
    await user.click(saveBtn()); await waitFor(() => expect(status()).toBe('Saved'));
    await choose(user, 'Preon (before it lights)', 'Nothing'); await choose(user, 'Postoff (after it goes out)', 'Nothing');
    await user.click(saveBtn()); await waitFor(() => expect(status()).toBe('Saved'));
    const [first, second] = [api.looks.add.mock.calls[0], api.looks.update.mock.calls[0]].map((c) => (c as unknown[]).flatMap((a) => (a && typeof a === 'object' && 'style' in a ? [(a as LookDef).style as StyleDoc] : []))[0]);
    expect([first.preon?.kind, first.postoff?.kind]).toEqual(['hilt_glow', 'gun_smoke']);
    expect('preon' in second || 'postoff' in second).toBe(false); expect(styleToCpp(second, 'X')).toBe(plain);
  });

  it('keeps a saved older Unstable as it was, and offers the new one in its place', async () => {
    const older = { ...defaultStyle('Ember'), base: newBlock(BASES.find((b) => b.kind === 'unstable')!) };
    const { user } = open({ editing: styleToLook(older, 'look_ember_1') });
    const blade = screen.getByRole('combobox', { name: 'Blade' });
    expect(said(blade.parentElement!)).toContain('Unstable (older)');
    await choose(user, 'Blade', 'Unstable');
    expect(screen.getByRole('slider', { name: 'Crack depth' })).toBeTruthy();
    await user.click(screen.getByRole('combobox', { name: 'Blade' }));
    expect(within(screen.getByRole('listbox')).queryByRole('option', { name: 'Unstable (older)' })).toBeNull();
  });

  it('says when two effects share one live setting, and stops once one is removed', async () => {
    const { user } = open();
    await addEffect(user, effectName('sparkle'));
    await addEffect(user, effectName('sparkle'));
    const doc: StyleDoc = { ...defaultStyle(), effects: [...defaultStyle().effects, newBlock(EFFECTS.find((e) => e.kind === 'sparkle')!), newBlock(EFFECTS.find((e) => e.kind === 'sparkle')!)] };
    const shared = sharedSettings(doc);
    expect(shared).toHaveLength(1);
    expect(said()).toContain(shared[0].text);
    await user.click(screen.getAllByRole('button', { name: `Remove ${effectName('sparkle')}` })[0]);
    expect(said()).not.toContain('share one live setting');
  });

  it('opens the Simple style in the full editor as layers, one undo step back to Simple', async () => {
    const { user } = open();
    await user.click(btn('open this style in the full editor'));
    expect(tab('Full').getAttribute('aria-selected')).toBe('true');
    await user.click(btn('Show the code'));
    await user.click(btn('Copy the style'));
    const expected = printStyle(treeFromCpp(styleToCpp(defaultStyle(), 'HwYourLook'), 'My style').tree);
    expect(clip.writeText).toHaveBeenLastCalledWith(expected);
    await user.click(btn('Undo'));
    expect(tab('Simple').getAttribute('aria-selected')).toBe('true');
  });

  it('renames the half showing, and cannot save with no name', async () => {
    const { user } = open();
    put(nameBox(), 'Ember Glow');
    expect(nameBox().value).toBe('Ember Glow');
    put(nameBox(), '   ');
    expect(saveBtn().disabled).toBe(true);
    put(nameBox(), 'Ember Glow');
    expect(saveBtn().disabled).toBe(false);
    await user.click(saveBtn());
    await waitFor(() => expect(api.looks.add).toHaveBeenCalledTimes(1));
    expect(lastAdded().name).toBe('Ember Glow');
  });
});

// ---------------- undo and redo ----------------

describe('undo and redo', () => {
  it('steps back and forward with the buttons, each disabled at its end', async () => {
    const { user } = open();
    expect(btn('Undo').disabled).toBe(true);
    expect(btn('Redo').disabled).toBe(true);
    await addEffect(user, effectName('swing'));
    await addEffect(user, effectName('tip'));
    expect(btn('Redo').disabled).toBe(true);
    await user.click(btn('Undo'));
    expect(stack()[0]).toBe(effectName('swing'));
    await user.click(btn('Undo'));
    expect(stack()).toEqual(DEFAULT_TOP_FIRST);
    expect(btn('Undo').disabled).toBe(true);
    await user.click(btn('Redo'));
    expect(stack()[0]).toBe(effectName('swing'));
    await user.click(btn('Redo'));
    expect(stack()[0]).toBe(effectName('tip'));
    expect(btn('Redo').disabled).toBe(true);
  });

  it.each([
    ['Ctrl+Z, Ctrl+Y', '{Control>}z{/Control}', '{Control>}y{/Control}'],
    ['Ctrl+Z, Ctrl+Shift+Z', '{Control>}z{/Control}', '{Control>}{Shift>}z{/Shift}{/Control}'],
  ])('undoes and redoes from the keyboard with %s', async (_keys, undoKey, redoKey) => {
    const { user } = open();
    await addEffect(user, effectName('swing'));
    (document.activeElement as HTMLElement | null)?.blur();
    await user.keyboard(undoKey);
    expect(stack()).toEqual(DEFAULT_TOP_FIRST);
    await user.keyboard(redoKey);
    expect(stack()[0]).toBe(effectName('swing'));
  });

  it('leaves Ctrl+Z to a text box being typed in', async () => {
    const { user } = open();
    await addEffect(user, effectName('swing'));
    await user.click(nameBox());
    await user.keyboard('{Control>}z{/Control}');
    expect(stack()[0]).toBe(effectName('swing'));
  });

  it('undoes two slider moves less than 600 ms apart together', async () => {
    open({}, { timers: true });
    const fade = () => screen.getAllByRole('slider', { name: 'Fade' })[0] as HTMLInputElement;
    const start = fade().value;
    put(fade(), String(Number(start) + 50));
    await wait(200);
    put(fade(), String(Number(start) + 100));
    await wait(50);
    fireEvent.click(btn('Undo'));
    expect(fade().value).toBe(start);
    expect(btn('Undo').disabled).toBe(true);
  });

  it('undoes two slider moves further apart one at a time', async () => {
    open({}, { timers: true });
    const fade = () => screen.getAllByRole('slider', { name: 'Fade' })[0] as HTMLInputElement;
    const start = fade().value;
    put(fade(), String(Number(start) + 50));
    await wait(700);
    put(fade(), String(Number(start) + 100));
    fireEvent.click(btn('Undo'));
    expect(fade().value).toBe(String(Number(start) + 50));
  });
});

// ---------------- saving ----------------

describe('saving a new style', () => {
  it('adds it as a built Simple style of yours, then says so and offers the demo room', async () => {
    const { user, props } = open();
    put(nameBox(), 'Ember Glow');
    await user.click(saveBtn());
    await waitFor(() => expect(api.looks.add).toHaveBeenCalledTimes(1));
    const look = lastAdded();
    expect(look.id).toMatch(/^look_ember_glow_[0-9a-z]+$/);
    expect(look).toEqual(styleToLook(defaultStyle('Ember Glow'), look.id));
    expect(look).toMatchObject({ source: 'built', by: 'you', style: defaultStyle('Ember Glow') });
    await waitFor(() => expect(props.onSaved).toHaveBeenCalledWith(look));
    expect(status()).toBe('Saved');
    expect(saveBtn().textContent).toContain('Save changes');
    expect(said()).toContain('Saved. The style is in your Styles now:');
    await user.click(btn('Swing it in the demo room'));
    expect(props.onDemo).toHaveBeenCalledWith(look.id);
  });

  it('updates the same style on a second save, never adding another', async () => {
    const { user } = open();
    await user.click(saveBtn());
    await waitFor(() => expect(api.looks.add).toHaveBeenCalledTimes(1));
    const id = lastAdded().id;
    await waitFor(() => expect(saveBtn().textContent).toContain('Save changes'));
    put(nameBox(), 'Second go');
    await user.click(saveBtn());
    await waitFor(() => expect(api.looks.update).toHaveBeenCalledTimes(1));
    expect(lastUpdated()[0]).toBe(id);
    expect(lastUpdated()[1]).toMatchObject({ id, name: 'Second go' });
    expect(api.looks.add).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Crème Brûlée!!', 'cr_me_br_l_e'],
    ['!!!', 'built'],
    ['A'.repeat(50), 'a'.repeat(40)],
    ['Dark   Side--Two', 'dark_side_two'],
  ])('gives "%s" an id built from "%s"', async (name, slug) => {
    const { user } = open();
    put(nameBox(), name);
    await user.click(saveBtn());
    await waitFor(() => expect(api.looks.add).toHaveBeenCalledTimes(1));
    expect(lastAdded().id).toMatch(new RegExp(`^look_${slug}_[0-9a-z]+$`));
  });

  it('says "Saved for this visit" on the website', async () => {
    const { user } = open({ inBrowser: true });
    await user.click(saveBtn());
    await waitFor(() => expect(said()).toContain('Saved for this visit.'));
  });
});

describe('saving an existing style', () => {
  it('updates the style being edited', async () => {
    const editing = simpleLook();
    const { user, props } = open({ editing });
    put(nameBox(), 'Ember Two');
    await user.click(saveBtn());
    await waitFor(() => expect(api.looks.update).toHaveBeenCalledTimes(1));
    expect(lastUpdated()[0]).toBe('look_ember_1');
    expect(lastUpdated()[1]).toEqual(styleToLook(defaultStyle('Ember Two'), 'look_ember_1'));
    expect(api.looks.add).not.toHaveBeenCalled();
    await waitFor(() => expect(props.onSaved).toHaveBeenCalledWith(lastUpdated()[1]));
  });

  it.each([
    [1, "1 saber's plan now has this version; it needs a build to reach the saber."],
    [3, "3 sabers' plans now have this version; "],
  ])('with %i saber(s) given the new version, says so', async (n, words) => {
    api.looks.update.mockImplementation(async (_id: string, look: LookDef) => ({ looks: [look], sabersUpdated: n }));
    const { user } = open({ editing: simpleLook() });
    put(nameBox(), 'Ember Two');
    await user.click(saveBtn());
    await waitFor(() => expect(said()).toContain(words));
  });

  it('says nothing about sabers when none had it', async () => {
    const { user } = open({ editing: simpleLook() });
    put(nameBox(), 'Ember Two');
    await user.click(saveBtn());
    await waitFor(() => expect(said()).toContain('Saved.'));
    expect(said()).not.toMatch(/saber's plan|sabers' plans/);
  });

  it('keeps someone else\'s credit and header, edited by you', async () => {
    const { user } = open({ editing: simpleLook({ by: 'Fett263', header: '// by Fett263' }) });
    put(nameBox(), 'Ember Two');
    await user.click(saveBtn());
    await waitFor(() => expect(api.looks.update).toHaveBeenCalledTimes(1));
    expect(lastUpdated()[1]).toMatchObject({ by: 'Fett263', header: '// by Fett263', editedBy: 'you' });
  });

  it('keeps the owner\'s own style theirs, with no "edited by"', async () => {
    const { user } = open({ editing: simpleLook() });
    put(nameBox(), 'Ember Two');
    await user.click(saveBtn());
    await waitFor(() => expect(api.looks.update).toHaveBeenCalledTimes(1));
    expect(lastUpdated()[1].by).toBe('you');
    expect(lastUpdated()[1]).not.toHaveProperty('editedBy');
  });
});

describe('which half is saved', () => {
  it('saves the changed Simple half while Full is showing untouched', async () => {
    const { user } = open();
    await addEffect(user, effectName('swing'));
    await user.click(tab('Full'));
    expect(tab('Full').getAttribute('aria-selected')).toBe('true');
    await user.click(saveBtn());
    await waitFor(() => expect(api.looks.add).toHaveBeenCalledTimes(1));
    const style = lastAdded().style as StyleDoc;
    expect(style.version).toBe(1);
    expect(style.effects.at(-1)!.kind).toBe('swing');
    expect(said()).not.toContain('are not kept');
  });

  it('saves the Full half showing when both changed, and says the Simple changes are not kept', async () => {
    const { user } = open();
    await addEffect(user, effectName('swing'));
    await user.click(tab('Full'));
    put(nameBox(), 'Full one');
    await waitFor(() => expect(said()).toContain('Saving keeps the Full version. Your changes in Simple are not kept.'));
    await user.click(saveBtn());
    await waitFor(() => expect(api.looks.add).toHaveBeenCalledTimes(1));
    expect((lastAdded().style as { version: number }).version).toBe(2);
    expect(lastAdded().name).toBe('Full one');
  });

  it('saves the Simple half showing when both changed, and says the Full changes are not kept', async () => {
    const { user } = open();
    await user.click(tab('Full'));
    put(nameBox(), 'Full one');
    await user.click(tab('Simple'));
    await addEffect(user, effectName('swing'));
    await waitFor(() => expect(said()).toContain('Saving keeps the Simple version. Your changes in Full are not kept.'));
    await user.click(saveBtn());
    await waitFor(() => expect(api.looks.add).toHaveBeenCalledTimes(1));
    expect((lastAdded().style as StyleDoc).version).toBe(1);
  });
});

describe('while saving, and when a save fails', () => {
  it('reads "Saving…" and takes no second press', async () => {
    const d = deferred<LookDef[]>();
    api.looks.add.mockReturnValue(d.promise);
    const { user } = open();
    await user.click(saveBtn());
    const saving = screen.getByRole('button', { name: 'Saving…' }) as HTMLButtonElement;
    expect(saving.disabled).toBe(true);
    await user.click(saving);
    fireEvent.click(saving);
    expect(api.looks.add).toHaveBeenCalledTimes(1);
    await act(async () => { d.resolve([]); await d.promise; });
  });

  it('shows why a save was refused, stays unsaved, and tries again with the same id', async () => {
    api.looks.add.mockRejectedValueOnce(remoteError('looks:add', 'disk full'));
    const { user, props } = open();
    await user.click(saveBtn());
    const alert = await screen.findByRole('alert');
    expect(said(alert)).toContain('Could not save the style: disk full');
    expect(props.onSaved).not.toHaveBeenCalled();
    expect(said()).toContain('Not saved yet');
    expect(saveBtn().textContent).toContain('Save as a style');
    const firstId = api.looks.add.mock.calls[0][0].id;
    await user.click(saveBtn());
    await waitFor(() => expect(api.looks.add).toHaveBeenCalledTimes(2));
    expect(api.looks.add.mock.calls[1][0].id).toBe(firstId);
  });
});

describe('a Full style with problems', () => {
  it('saves nothing, lists each problem, and saves on "save it as it is"', async () => {
    const { user } = open();
    await pasteIn(user, BAD, 'Fett263');
    expect(tab('Full').getAttribute('aria-selected')).toBe('true');
    await user.click(saveBtn());
    const alert = await screen.findByRole('alert');
    expect(said(alert)).toContain('Not saved: this style has a problem.');
    const problems = checkStyle(parseStyle(BAD));
    expect(problems.length).toBeGreaterThan(0);
    for (const p of problems) expect(said(alert)).toContain(`${p.where}: ${p.text}`);
    expect(api.looks.add).not.toHaveBeenCalled();
    await user.click(within(alert).getByRole('button', { name: 'save it as it is' }));
    await waitFor(() => expect(api.looks.add).toHaveBeenCalledTimes(1));
  });

  it('clears the note on the next change to the layers', async () => {
    const { user } = open();
    await pasteIn(user, BAD, 'Fett263');
    await user.click(saveBtn());
    await screen.findByText(/Not saved: this style has a problem\./);
    // Hide nothing, move nothing: add a layer from the full editor's list.
    await user.click(screen.getByRole('button', { name: 'Add' }));
    const firstChoice = document.querySelector<HTMLButtonElement>('.pickgrid button')!;
    await user.click(firstChoice);
    await waitFor(() => expect(said()).not.toContain('Not saved: this style has a problem.'));
  });
});

// ---------------- pasting into the editor ----------------

describe('pasting a style in', () => {
  const CODE = '/* Crimson Wave by Fett263 */\nStylePtr<Layers<Red,ResponsiveClashL<White>,InOutTrL<TrWipe<300>,TrWipeIn<500>>>>()';

  it('toggles the paste box, which needs code and an author', async () => {
    const { user } = open();
    await user.click(btn('Paste a style'));
    const go = btn('Open it in the editor');
    expect(go.disabled).toBe(true);
    put(screen.getByRole('textbox', { name: 'Style code' }), CODE);
    expect(btn('Open it in the editor').disabled).toBe(true);
    await user.click(screen.getByRole('checkbox', { name: 'Author unknown' }));
    expect(btn('Open it in the editor').disabled).toBe(false);
    await user.click(btn('Paste a style'));
    expect(screen.queryByRole('button', { name: 'Open it in the editor' })).toBeNull();
  });

  it('opens a good paste on Full, and saves it with its author and header, edited by you', async () => {
    const { user } = open();
    await pasteIn(user, CODE, 'Fett263');
    expect(tab('Full').getAttribute('aria-selected')).toBe('true');
    await user.click(saveBtn());
    await waitFor(() => expect(api.looks.add).toHaveBeenCalledTimes(1));
    expect(lastAdded()).toMatchObject({ by: 'Fett263', header: analyzeStyleCode(CODE).header, editedBy: 'you' });
    expect(printStyle((lastAdded().style as { tree: ReturnType<typeof parseStyle> }).tree)).toBe(printStyle(parseStyle(CODE)));
  });

  it('keeps the style\'s own credit when its Simple half is saved after a paste into Full', async () => {
    const { user } = open({ editing: simpleLook({ by: 'Fett263', header: '// by Fett263' }) });
    await pasteIn(user, CODE, 'Someone Else');
    await user.click(tab('Simple'));
    put(nameBox(), 'Ember Two');
    await user.click(saveBtn());
    await waitFor(() => expect(api.looks.update).toHaveBeenCalledTimes(1));
    expect(lastUpdated()[1]).toMatchObject({ name: 'Ember Two', by: 'Fett263', header: '// by Fett263', editedBy: 'you' });
  });

  it('shows the parser\'s message for code that does not parse, and changes nothing', async () => {
    const { user } = open();
    const bad = 'Layers<Red,,>>';
    let message = '';
    try { parseStyle(bad); } catch (e) { message = (e as Error).message; }
    expect(message).not.toBe('');
    await pasteIn(user, bad, 'Fett263');
    await waitFor(() => expect(said()).toContain(message));
    expect(tab('Simple').getAttribute('aria-selected')).toBe('true');
    expect(stack()).toEqual(DEFAULT_TOP_FIRST);
    expect(btn('Undo').disabled).toBe(true);
  });
});

// ---------------- code and notes ----------------

describe('the code and the colours', () => {
  it('shows the C++ and copies it in Simple', async () => {
    const { user } = open();
    await user.click(btn('Show the code'));
    expect(btn('Hide the code')).toBeTruthy();
    expect(said()).toContain('The C++ this compiles to');
    expect(said()).toContain('using HwYourLook = ');
    await user.click(btn('Copy the style'));
    const copied = clip.writeText.mock.calls.at(-1)![0];
    expect(copied.startsWith('using HwYourLook = ')).toBe(true);
    expect(said().replace(/\s+/g, '')).toContain(copied.replace(/\s+/g, ''));
    await user.click(btn('Hide the code'));
    expect(said()).not.toContain('using HwYourLook = ');
  });

  it('copies the layers alone in Full', async () => {
    const { user } = open({ editing: fullLook() });
    await user.click(btn('Show the code'));
    expect(said()).toContain('using HwYourLook = ');
    await user.click(btn('Copy the style'));
    expect(clip.writeText).toHaveBeenLastCalledWith(printStyle(defaultTree().tree));
  });

  const colours = (name: string) => screen.getAllByLabelText<HTMLInputElement>(name, { selector: 'input[type=color]' });

  it('shows each colour as it looks lit, and writes the LED values that look like the one picked', async () => {
    const { user } = open();
    const stab = defaultStyle().effects.at(-1)!; expect(stab.kind).toBe('stab');
    // The top card is the last effect, the stab.
    const input = colours('Colour')[0];
    expect(input.value).toBe(swatchHex(String(stab.params.color)));
    fireEvent.change(input, { target: { value: '#ff7800' } });
    expect(colours('Colour')[0].value).toBe('#ff7800');
    await user.click(saveBtn());
    await waitFor(() => expect(api.looks.add).toHaveBeenCalledTimes(1));
    expect((lastAdded().style as StyleDoc).effects.at(-1)!.params.color).toBe(swatchToLed('#ff7800'));
    expect(lastAdded().define).toContain('RgbArg<STAB_COLOR_ARG, Rgb<255,48,0>>');
    expect(screen.queryByText('On the blade', { selector: 'span' })).toBeNull();
  });

  it('opens an older style with the whole of its colours, and leaves the saved one alone until it is saved', async () => {
    const was = defaultStyle('Ember'); was.effects.forEach((b) => { if ('glow' in b.params) { delete b.params.glow; b.params.reach = 2; } });
    const { user } = open({ editing: simpleLook({ style: was }) });
    expect(screen.getAllByLabelText('Reach', { selector: 'input' }).map((i) => (i as HTMLInputElement).value)).toEqual(['12', '5']);
    expect(btn('Undo').disabled).toBe(true); expect(was.effects.at(-1)!.params).toEqual({ color: '#ff7800', reach: 2 });
    put(nameBox(), 'Ember Two');
    await user.click(saveBtn());
    await waitFor(() => expect(api.looks.update).toHaveBeenCalledTimes(1));
    expect((lastUpdated()[1].style as StyleDoc).effects.at(-1)!.params).toEqual({ color: '#ff7800', glow: 12 });
  });
});

// ---------------- drafts ----------------

describe('keeping unsaved work', () => {
  it('writes a draft one delay after a change, and clears it on save', async () => {
    open({}, { timers: 'exact' });
    put(nameBox(), 'Ember Glow');
    await wait(DRAFT_DELAY_MS - 50);
    expect(api.drafts.put).not.toHaveBeenCalled();
    await wait(60);
    expect(api.drafts.put).toHaveBeenCalled();
    const [key, value] = api.drafts.put.mock.calls.at(-1)! as [string, StyleDraft];
    expect(key).toBe(STYLE_DRAFT_KEY);
    expect(key).toBe('style-editor');
    expect(value).toMatchObject({
      version: 1, editingId: null, savedMode: 'simple', origin: null, docChanged: true, treeChanged: false,
      draft: { doc: defaultStyle('Ember Glow'), tree: defaultTree(), mode: 'simple' },
    });
    // A plain click: user-event waits on a timer of its own, which these exact fake timers never run.
    await act(async () => { fireEvent.click(saveBtn()); });
    await wait(50);
    expect(api.drafts.clear).toHaveBeenCalledWith('style-editor');
  });

  it('keeps the layer keys in a Full draft', async () => {
    const { user } = open({}, { timers: true });
    await user.click(tab('Full'));
    put(nameBox(), 'Full one');
    // Move the top layer down a place, so the layers themselves changed too.
    fireEvent.keyDown(screen.getAllByTitle(/Drag to move it/)[0], { key: 'ArrowDown', altKey: true });
    await wait(DRAFT_DELAY_MS + 10);
    const value = api.drafts.put.mock.calls.at(-1)![1] as StyleDraft;
    expect(value.draft.mode).toBe('tree');
    expect(value.treeChanged).toBe(true);
    expect(value.draft.tree.name).toBe('Full one');
    expect(Array.isArray(value.draft.keys)).toBe(true);
  });

  it('writes nothing while nothing is unsaved', async () => {
    open({ editing: simpleLook() }, { timers: true });
    await wait(DRAFT_DELAY_MS * 3);
    expect(api.drafts.put).not.toHaveBeenCalled();
  });

  it('writes nothing when drafts are not kept', async () => {
    open({ keepDrafts: false }, { timers: true });
    put(nameBox(), 'Ember Glow');
    await wait(DRAFT_DELAY_MS * 3);
    expect(api.drafts.put).not.toHaveBeenCalled();
  });
});

describe('a restored draft', () => {
  const restored = (over: Partial<StyleDraft> = {}): StyleDraft => ({
    version: 1, draft: { doc: defaultStyle('Restored'), tree: defaultTree(), mode: 'simple' }, editingId: null, savedMode: 'simple', origin: null, docChanged: true, treeChanged: false, ...over,
  });

  it('opens on the draft\'s document and tab, unsaved', () => {
    open({ restored: restored({ draft: { doc: defaultStyle('Restored'), tree: { ...defaultTree(), name: 'Restored tree' }, mode: 'tree' }, treeChanged: true }) });
    expect(tab('Full').getAttribute('aria-selected')).toBe('true');
    expect(nameBox().value).toBe('Restored tree');
    expect(status()).not.toBe('Saved');
  });

  it('updates the style it was editing when that style is still there', async () => {
    const editing = simpleLook();
    const { user } = open({ editing, restored: restored({ editingId: editing.id }) });
    expect(nameBox().value).toBe('Restored');
    expect(status()).not.toBe('Saved');
    await user.click(saveBtn());
    await waitFor(() => expect(api.looks.update).toHaveBeenCalledTimes(1));
    expect(lastUpdated()[0]).toBe(editing.id);
    expect(lastUpdated()[1].name).toBe('Restored');
    expect(api.looks.add).not.toHaveBeenCalled();
  });

  it.each([
    ['no style is being edited', null],
    ['another style is being edited', simpleLook({ id: 'look_other_1' })],
  ])('adds a new style when the one it was editing is gone (%s)', async (_why, editing) => {
    const { user } = open({ editing, restored: restored({ editingId: 'look_gone_1' }) });
    await user.click(saveBtn());
    await waitFor(() => expect(api.looks.add).toHaveBeenCalledTimes(1));
    expect(lastAdded().id).not.toBe('look_gone_1');
    expect(lastAdded().id).not.toBe('look_other_1');
    expect(lastAdded().name).toBe('Restored');
    expect(api.looks.update).not.toHaveBeenCalled();
  });
});

// ---------------- leaving ----------------

const leaveDialog = () => screen.queryByRole('alertdialog', { name: 'Save your style first?' }) ?? screen.queryByRole('dialog', { name: 'Save your style first?' });

describe('leaving', () => {
  function guarded(p: Props = {}, o: Parameters<typeof open>[1] = {}) {
    let guard: ((proceed: () => void) => void) | null = null;
    const onLeaveGuard = vi.fn((g: ((proceed: () => void) => void) | null) => { guard = g; });
    const r = open({ ...p, onLeaveGuard }, o);
    return { ...r, onLeaveGuard, leave: (proceed: () => void) => act(() => { guard!(proceed); }), get guard() { return guard; } };
  }

  it('hands over a guard on mount and takes it back on unmount', () => {
    const g = guarded();
    expect(typeof g.onLeaveGuard.mock.calls[0][0]).toBe('function');
    g.unmount();
    expect(g.onLeaveGuard).toHaveBeenLastCalledWith(null);
  });

  it('lets an untouched new style go at once', () => {
    const g = guarded();
    const proceed = vi.fn();
    g.leave(proceed);
    expect(proceed).toHaveBeenCalledTimes(1);
    expect(leaveDialog()).toBeNull();
  });

  describe('without a question when there is nothing to lose', () => {
    const asks = (g: ReturnType<typeof guarded>) => { const proceed = vi.fn(); g.leave(proceed); return !proceed.mock.calls.length; };

    it.each([['a new style', null], ['a saved Simple style', simpleLook()], ['a saved Full style', fullLook()]])('%s left alone, as the app runs it', async (_what, editing) => {
      const g = guarded({ editing }, { strict: true, timers: true });
      await wait(DRAFT_DELAY_MS * 3);
      expect(api.drafts.put).not.toHaveBeenCalled();
      expect(said()).not.toContain('are not kept');
      expect(asks(g)).toBe(false);
      put(nameBox(), 'Ember Two');
      expect(asks(g)).toBe(true);
    });

    it('a change that was put back, in either editor', async () => {
      const g = guarded({ editing: fullLook() });
      put(nameBox(), 'Ember Two'); expect(status()).toBe('Unsaved changes'); expect(asks(g)).toBe(true);
      await g.user.click(btn('Stay'));
      put(nameBox(), 'Ember'); expect(status()).toBe('Saved'); expect(asks(g)).toBe(false);
      const handle = () => screen.getAllByTitle(/Drag to move it/)[0];
      fireEvent.keyDown(handle(), { key: 'ArrowDown', altKey: true }); expect(status()).toBe('Unsaved changes');
      fireEvent.keyDown(screen.getAllByTitle(/Drag to move it/)[1], { key: 'ArrowUp', altKey: true }); expect(status()).toBe('Saved');
      expect(asks(g)).toBe(false);
      g.unmount();
      const s = guarded();
      const top = stack()[0];
      await s.user.click(btn(`Remove ${top}`)); expect(asks(s)).toBe(true); await s.user.click(btn('Stay'));
      await addEffect(s.user, top); expect(stack()).toEqual(DEFAULT_TOP_FIRST);
      expect(asks(s)).toBe(false);
    });

    it.each([['a new style', null], ['a saved one', simpleLook()]])('%s that was only opened in the full editor', async (_what, editing) => {
      const g = guarded({ editing });
      await g.user.click(btn('open this style in the full editor'));
      expect(tab('Full').getAttribute('aria-selected')).toBe('true');
      expect(asks(g)).toBe(false);
      put(nameBox(), 'Ember Two');
      expect(asks(g)).toBe(true);
    });

    it('but asks about a style that was changed first and then opened in the full editor, and saves what is showing', async () => {
      const g = guarded();
      await g.user.click(btn(`Remove ${stack()[0]}`));
      await g.user.click(btn('open this style in the full editor'));
      expect(asks(g)).toBe(true);
      await g.user.click(btn('Save and leave'));
      await waitFor(() => expect(api.looks.add).toHaveBeenCalledTimes(1));
      expect((lastAdded().style as { version: number }).version).toBe(2);
    });
  });

  it('lets a saved style with no changes go at once', () => {
    const g = guarded({ editing: simpleLook() });
    const proceed = vi.fn();
    g.leave(proceed);
    expect(proceed).toHaveBeenCalledTimes(1);
  });

  it('asks first when there is unsaved work, and "Stay" keeps the owner here', async () => {
    const g = guarded({ editing: simpleLook() });
    put(nameBox(), 'Ember Two');
    const proceed = vi.fn();
    g.leave(proceed);
    const dlg = leaveDialog()!;
    expect(dlg).not.toBeNull();
    expect(said(dlg)).toContain('“Ember Two” has changes that are not saved.');
    await g.user.click(within(dlg).getByRole('button', { name: 'Stay' }));
    expect(leaveDialog()).toBeNull();
    expect(proceed).not.toHaveBeenCalled();
  });

  it('"Leave without saving" drops the draft and goes', async () => {
    const g = guarded({ editing: simpleLook() });
    put(nameBox(), 'Ember Two');
    const proceed = vi.fn();
    g.leave(proceed);
    await g.user.click(within(leaveDialog()!).getByRole('button', { name: 'Leave without saving' }));
    expect(api.drafts.clear).toHaveBeenCalledWith('style-editor');
    expect(proceed).toHaveBeenCalledTimes(1);
    expect(api.looks.update).not.toHaveBeenCalled();
  });

  it('"Save and leave" saves, then goes', async () => {
    const g = guarded({ editing: simpleLook() });
    put(nameBox(), 'Ember Two');
    const proceed = vi.fn();
    g.leave(proceed);
    await g.user.click(within(leaveDialog()!).getByRole('button', { name: 'Save and leave' }));
    await waitFor(() => expect(proceed).toHaveBeenCalledTimes(1));
    expect(api.looks.update).toHaveBeenCalledTimes(1);
    expect(api.looks.update.mock.invocationCallOrder[0]).toBeLessThan(proceed.mock.invocationCallOrder[0]);
  });

  it('stays, saying why, when "Save and leave" cannot save', async () => {
    api.looks.update.mockRejectedValue(remoteError('looks:update', 'disk full'));
    const g = guarded({ editing: simpleLook() });
    put(nameBox(), 'Ember Two');
    const proceed = vi.fn();
    g.leave(proceed);
    await g.user.click(within(leaveDialog()!).getByRole('button', { name: 'Save and leave' }));
    await waitFor(() => expect(said(leaveDialog()!)).toContain('Could not save: '));
    expect(said(leaveDialog()!)).toContain('disk full');
    expect(proceed).not.toHaveBeenCalled();
  });

  it('asks for a name before "Save and leave" when the name is empty', () => {
    const g = guarded({ editing: simpleLook() });
    put(nameBox(), '');
    const proceed = vi.fn();
    g.leave(proceed);
    const dlg = leaveDialog()!;
    expect(said(dlg)).toContain('Give it a name to save it.');
    expect((within(dlg).getByRole('button', { name: 'Save and leave' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('cancels closing the window only while work is unsaved', () => {
    open({ editing: simpleLook() });
    const fire = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
    expect(fire()).toBe(false);
    put(nameBox(), 'Ember Two');
    expect(fire()).toBe(true);
  });
});
