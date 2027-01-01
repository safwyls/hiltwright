// @vitest-environment jsdom
// The Presets screen (Presets.tsx), both ways it is mounted: Install › Presets, the saber's list for the next install,
// kept in the saber's model as a staged list and never sent to the saber; and Live › Presets, the list on the saber
// plugged in now, where each change is written to the saber at once. Written from the help pages (presets.md,
// live-presets.md) and docs/install-live-plan.md, over the real workspace and a plain Board.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { STARTER_LOOKS, formatBuiltin, hexToColorWord, parseStyle, starterLookFor, treeToLook, type FirmwareManifest, type PresetBank, type SaberConfigModel } from '@hiltwright/core';
import type { SaberRecord, SnapshotMeta } from '../../src/shared/api';
import { Presets } from '../../src/renderer/src/Presets';
import { presetBase } from '../../src/renderer/src/saberModel';
import { CRYSTAL, MAIN, boardInfo, colourLook, inModel, installApi, libFont, makeApi, model, mount, onSaber, optionsOf, pageText, saber, type ApiOpts, type BoardOpts } from './installScreens.harness';

beforeEach(() => {
  localStorage.clear();
  HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as never;
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => { vi.useRealTimers(); cleanup(); });

const LIBRARY = [libFont('Alpha', 'Alpha Font', 'Maker'), libFont('Gamma', 'Gamma Font', 'Forge'), libFont('Dark_Side', 'Dark Side', 'Forge')];

/** A saber with Alpha and Beta on it, and the same two in its model (no staged list). */
function twoPresets(over: Partial<SaberRecord> = {}, m: Partial<SaberConfigModel> = {}): SaberRecord {
  return saber({ presets: [onSaber('Alpha'), onSaber('Beta')], fonts: ['Alpha', 'Beta'], model: model({ presets: [inModel('Alpha'), inModel('Beta')], fonts: ['Alpha', 'Beta'], ...m }), ...over });
}

async function setup(mode: 'install' | 'live', rec: SaberRecord, o: BoardOpts & ApiOpts & { noSaber?: boolean } = {}) {
  const api = makeApi({ fonts: LIBRARY, ...o });
  await installApi(api);
  const go = vi.fn();
  const m = mount(rec, (ws, board) => <Presets ws={ws} board={board} go={go} mode={mode} />, { ...o, follow: mode === 'live' ? 'board' : 'pick' });
  const user = userEvent.setup();
  if (!o.noSaber && o.libraryLoaded !== false) await screen.findByRole('listbox', { name: 'Presets' });
  // Let the page's first loads (styles, sets, font library) land.
  await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
  return { ...m, api, go, user };
}

const options = () => optionsOf('Presets');
const names = () => options().map((o) => o.textContent ?? '');
const selectedIndex = () => options().findIndex((o) => o.getAttribute('aria-selected') === 'true');
const btn = (name: string | RegExp) => screen.getByRole('button', { name });
const qbtn = (name: string | RegExp) => screen.queryByRole('button', { name });
const isDisabled = (el: HTMLElement) => (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true';
const presetNames = (m: SaberConfigModel) => m.presets.map((p) => p.name);
const ap = "[’']";

/** The smallest part of a dialog that holds this text and a Use button. */
function rowOf(text: string): HTMLElement {
  let el: HTMLElement | null = screen.getAllByText(text, { exact: true }).find((e) => e.closest('[role="dialog"]')) ?? null;
  while (el && el.parentElement) {
    if (within(el).queryAllByRole('button').some((b) => /^Use(\s|$)/.test(b.textContent ?? ''))) return el;
    el = el.parentElement;
  }
  throw new Error(`no row for ${text}`);
}
const useIn = (row: HTMLElement) => within(row).getAllByRole('button').find((b) => /^Use(\s|$)/.test(b.textContent ?? ''))!;

// ---------------------------------------------------------------------------------------------------------------------

describe('the way on', () => {
  const card = () => within(screen.getByRole('group', { name: 'Next step' }));
  it('goes on to Display, or straight to Card for a saber without a screen', async () => {
    const s = await setup('install', twoPresets());
    await s.user.click(card().getByRole('button', { name: 'Display' }));
    expect(s.go).toHaveBeenLastCalledWith('display');
    await s.user.click(card().getByRole('button', { name: 'Go straight to Card' }));
    expect(s.go).toHaveBeenLastCalledWith('card');
  });

  it('does not offer to skip Display for a saber that has one', async () => {
    await setup('install', twoPresets({}, { display: { type: 'oled-128x32' } }));
    expect(card().queryByRole('button', { name: 'Go straight to Card' })).toBeNull();
  });

  it('is not in Live', async () => {
    await setup('live', twoPresets());
    expect(screen.queryByRole('group', { name: 'Next step' })).toBeNull();
  });
});

describe('with no saber', () => {
  it('says the sabers are being read while the list loads', async () => {
    await setup('install', saber(), { noSaber: true, libraryLoaded: false });
    expect(pageText()).toContain('Reading your sabers…');
  });

  it('says there is no saber yet and offers the Armory', async () => {
    const s = await setup('install', saber(), { noSaber: true });
    expect(pageText()).toContain('No saber to set presets for yet');
    await s.user.click(btn('Go to the Armory'));
    expect(s.go).toHaveBeenCalledWith('armory');
  });

  it('says the same in Live', async () => {
    const s = await setup('live', saber(), { noSaber: true });
    expect(pageText()).toContain('No saber to set presets for yet');
    await s.user.click(btn('Go to the Armory'));
    expect(s.go).toHaveBeenCalledWith('armory');
  });
});

describe('the list', () => {
  it('shows one option per preset with its number, name and font folder, the first selected', async () => {
    await setup('install', saber({ presets: [onSaber('Alpha'), onSaber('', 'Beta;common'), onSaber('Gamma', '')], model: model() }));
    expect(screen.getByRole('heading', { name: /Presets · 3/ })).toBeTruthy();
    const t = names();
    expect(t).toHaveLength(3);
    expect(t[0]).toMatch(/1/); expect(t[0]).toContain('Alpha');
    expect(t[1]).toMatch(/2/); expect(t[1]).toContain('Unnamed'); expect(t[1]).toContain('Beta');
    expect(t[2]).toMatch(/3/); expect(t[2]).toContain('Gamma'); expect(t[2]).toContain('no font');
    expect(selectedIndex()).toBe(0);
  });

  it('selects a preset when its row is pressed', async () => {
    const s = await setup('install', twoPresets());
    await s.user.click(options()[1]);
    expect(selectedIndex()).toBe(1);
    expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).value).toBe('Beta');
  });

  it('says so when there are no presets', async () => {
    await setup('install', saber({ model: model() }));
    expect(pageText()).toContain('No presets yet. Add one, or load a set.');
  });

  it('disables Move up on the first preset and Move down on the last', async () => {
    const s = await setup('install', twoPresets());
    expect(isDisabled(btn('Move preset up'))).toBe(true);
    expect(isDisabled(btn('Move preset down'))).toBe(false);
    await s.user.click(options()[1]);
    expect(isDisabled(btn('Move preset up'))).toBe(false);
    expect(isDisabled(btn('Move preset down'))).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------------

describe('Install: every change is staged', () => {
  it('reads "No changes yet" before a change and "Staged for install" after one', async () => {
    const s = await setup('install', twoPresets());
    expect(pageText()).toContain('No changes yet');
    await s.user.click(btn('Duplicate'));
    await waitFor(() => expect(pageText()).toContain('Staged for install'));
  });

  it('saves the model with presetsFrom set, based on the saber\'s presets, and every font the presets name', async () => {
    const s = await setup('install', twoPresets(), { plugged: true });
    await s.user.click(btn('Duplicate'));
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    const m = s.lastSave();
    expect(m.presetsFrom?.name).toBeTruthy();
    expect(Number.isNaN(Date.parse(m.presetsFrom!.at))).toBe(false);
    expect(m.presetsFrom?.base).toEqual(presetBase(boardInfo({ presets: [onSaber('Alpha'), onSaber('Beta')] })));
    expect(m.fonts?.map((f) => f.toLowerCase())).toEqual(expect.arrayContaining(['alpha', 'beta']));
  });

  it('sends nothing to the saber while plugged in', async () => {
    const s = await setup('install', twoPresets({}, { fonts: ['Alpha', 'Beta', 'Gamma'] }), { plugged: true });
    await s.user.click(btn('Add'));
    await s.user.click(btn('Duplicate'));
    await s.user.click(btn('Move preset down'));
    await s.user.click(btn('Delete preset'));
    await s.user.click(btn('Really delete'));
    await waitFor(() => expect(s.saves().length).toBeGreaterThanOrEqual(4));
    expect(s.writes()).toEqual([]);
    expect(s.fns.choosePreset).not.toHaveBeenCalled();
  });

  it('works the same with the saber unplugged', async () => {
    const s = await setup('install', twoPresets());
    await s.user.click(btn('Duplicate'));
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    expect(presetNames(s.lastSave())).toEqual(['Alpha', 'Alpha copy', 'Beta']);
    expect(s.writes()).toEqual([]);
  });

  it('is not read-only when the saber has no readable card, and still sends nothing', async () => {
    const s = await setup('install', twoPresets(), { plugged: true, info: { sdMissing: true } });
    expect(isDisabled(btn('Duplicate'))).toBe(false);
    await s.user.click(btn('Duplicate'));
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    expect(s.lastSave().presetsFrom).toBeTruthy();
    expect(s.writes()).toEqual([]);
  });

  it('is not read-only when the card is lent to this computer', async () => {
    const s = await setup('install', twoPresets(), { plugged: true, card: { shared: true, root: 'E:\\' } });
    await s.user.click(btn('Duplicate'));
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    expect(s.writes()).toEqual([]);
  });
});

describe('Install: Add', () => {
  it('puts a preset on the first chosen font no preset uses after the selected one, and selects it', async () => {
    const s = await setup('install', twoPresets({}, { fonts: ['Alpha', 'Beta', 'Dark_Side', 'Gamma'] }));
    await s.user.click(btn('Add'));
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    const m = s.lastSave();
    expect(presetNames(m)).toEqual(['Alpha', 'Dark Side', 'Beta']);
    expect(m.presets[1]).toMatchObject({ font: 'Dark_Side;common', track: '' });
    expect(m.presets[1].looks ?? []).toEqual([]);
    await waitFor(() => expect(selectedIndex()).toBe(1));
  });

  it('takes the first chosen font and names the preset after the count when every chosen font is used', async () => {
    const s = await setup('install', twoPresets());
    await s.user.click(options()[1]);
    await s.user.click(btn('Add'));
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    const m = s.lastSave();
    expect(presetNames(m)).toEqual(['Alpha', 'Beta', 'Preset 3']);
    expect(m.presets[2].font.split(';')[0]).toBe('Alpha');
    await waitFor(() => expect(selectedIndex()).toBe(2));
  });

  it('puts the first preset of an empty list at the start', async () => {
    const s = await setup('install', saber({ model: model({ fonts: ['Gamma'] }) }));
    await s.user.click(btn('Add'));
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    expect(s.lastSave().presets).toEqual([{ name: 'Gamma', font: 'Gamma;common', track: '' }]);
    await waitFor(() => expect(selectedIndex()).toBe(0));
  });
});

describe('Install: Duplicate, Delete and Move', () => {
  it('duplicates the selected preset after it as "<name> copy" and selects the copy', async () => {
    const s = await setup('install', twoPresets());
    await s.user.click(options()[0]);
    await s.user.click(btn('Duplicate'));
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    expect(presetNames(s.lastSave())).toEqual(['Alpha', 'Alpha copy', 'Beta']);
    expect(s.lastSave().presets[1].font).toBe('Alpha;common');
    await waitFor(() => expect(selectedIndex()).toBe(1));
  });

  it('cannot duplicate with no presets', async () => {
    await setup('install', saber({ model: model() }));
    expect(isDisabled(btn('Duplicate'))).toBe(true);
  });

  it('asks before deleting, then removes the selected preset and selects the one before', async () => {
    const s = await setup('install', saber({ presets: [onSaber('Alpha'), onSaber('Beta'), onSaber('Gamma')], model: model() }));
    await s.user.click(options()[2]);
    await s.user.click(btn('Delete preset'));
    expect(s.saves()).toHaveLength(0);
    await s.user.click(btn('Really delete'));
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    expect(presetNames(s.lastSave())).toEqual(['Alpha', 'Beta']);
    await waitFor(() => expect(selectedIndex()).toBe(1));
  });

  it('deletes nothing when the question is cancelled', async () => {
    const s = await setup('install', twoPresets());
    await s.user.click(btn('Delete preset'));
    await s.user.click(btn('Cancel'));
    expect(qbtn('Really delete')).toBeNull();
    expect(s.saves()).toHaveLength(0);
    expect(names()).toHaveLength(2);
  });

  it('may delete down to no presets at all', async () => {
    const s = await setup('install', saber({ presets: [onSaber('Alpha')], model: model() }));
    await s.user.click(btn('Delete preset'));
    await s.user.click(btn('Really delete'));
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    expect(s.lastSave().presets).toEqual([]);
    expect(s.lastSave().presetsFrom).toBeTruthy();
    await waitFor(() => expect(pageText()).toContain('No presets yet. Add one, or load a set.'));
  });

  it('moves the selected preset down and up, the selection following it', async () => {
    const s = await setup('install', twoPresets());
    await s.user.click(btn('Move preset down'));
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    expect(presetNames(s.lastSave())).toEqual(['Beta', 'Alpha']);
    await waitFor(() => expect(selectedIndex()).toBe(1));
    await s.user.click(btn('Move preset up'));
    await waitFor(() => expect(s.saves()).toHaveLength(2));
    expect(presetNames(s.lastSave())).toEqual(['Alpha', 'Beta']);
    await waitFor(() => expect(selectedIndex()).toBe(0));
  });
});

describe('Install: name, font, track and common', () => {
  it('saves a new name when the field is left', async () => {
    const s = await setup('install', twoPresets());
    const name = screen.getByRole('textbox', { name: 'Name' });
    await s.user.clear(name);
    await s.user.type(name, 'Ahsoka');
    expect(s.saves()).toHaveLength(0);
    await s.user.tab();
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    expect(presetNames(s.lastSave())).toEqual(['Ahsoka', 'Beta']);
    expect(s.lastSave().presetsFrom).toBeTruthy();
  });

  it('saves a new name when Enter is pressed', async () => {
    const s = await setup('install', twoPresets());
    const name = screen.getByRole('textbox', { name: 'Name' });
    await s.user.clear(name);
    await s.user.type(name, 'Ahsoka{Enter}');
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    expect(presetNames(s.lastSave())).toEqual(['Ahsoka', 'Beta']);
  });

  it('saves nothing when the name was not changed', async () => {
    const s = await setup('install', twoPresets());
    const name = screen.getByRole('textbox', { name: 'Name' });
    await s.user.click(name);
    await s.user.tab();
    await s.user.click(name);
    await s.user.keyboard('{Enter}');
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(s.saves()).toHaveLength(0);
  });

  it('sets the main folder from Choose a sound font, keeping the other folders and common, and adds the font', async () => {
    const s = await setup('install', saber({ presets: [onSaber('Alpha', 'Alpha;Extra;common')], model: model({ fonts: ['Alpha'] }) }));
    expect(pageText()).toContain('Also uses: Extra');
    await s.user.click(btn('Sound font: Alpha. Choose another'));
    expect(screen.getByRole('dialog', { name: 'Choose a sound font' })).toBeTruthy();
    await s.user.click(useIn(rowOf('Gamma Font')));
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    const m = s.lastSave();
    expect(m.presets[0].font).toBe('Gamma;Extra;common');
    expect(m.fonts).toEqual(expect.arrayContaining(['Gamma']));
    expect(m.presetsFrom).toBeTruthy();
  });

  it('lists the fonts chosen for the saber first in Choose a sound font', async () => {
    const s = await setup('install', saber({ presets: [onSaber('Alpha')], model: model({ fonts: ['Gamma', 'Alpha'] }) }));
    await s.user.click(btn('Sound font: Alpha. Choose another'));
    const dialog = screen.getByRole('dialog', { name: 'Choose a sound font' });
    const text = dialog.textContent ?? '';
    expect(text.indexOf('Gamma Font')).toBeGreaterThanOrEqual(0);
    expect(text.indexOf('Gamma Font')).toBeLessThan(text.indexOf('Dark Side'));
  });

  it('opens Choose a music track from the track field', async () => {
    const s = await setup('install', twoPresets());
    await s.user.click(btn('Track: none. Choose another'));
    expect(screen.getByRole('dialog', { name: 'Choose a music track' })).toBeTruthy();
  });

  it('names the track in the track field', async () => {
    await setup('install', saber({ presets: [onSaber('Alpha', 'Alpha;common', 'tracks/mars.wav')], model: model() }));
    expect(btn('Track: tracks/mars.wav. Choose another')).toBeTruthy();
  });

  it('drops and adds the common folder with its switch', async () => {
    const s = await setup('install', twoPresets());
    const sw = screen.getByRole('switch', { name: 'Also use the common folder' });
    expect(sw.getAttribute('aria-checked') === 'true' || (sw as HTMLInputElement).checked).toBe(true);
    await s.user.click(sw);
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    expect(s.lastSave().presets[0].font).toBe('Alpha');
    await s.user.click(screen.getByRole('switch', { name: 'Also use the common folder' }));
    await waitFor(() => expect(s.saves()).toHaveLength(2));
    expect(s.lastSave().presets[0].font).toBe('Alpha;common');
  });

  it('names the library font under the font field, with its maker', async () => {
    await setup('install', twoPresets());
    expect(pageText()).toContain('Alpha Font by Maker');
  });

  it('says a font is not in the font library', async () => {
    const s = await setup('install', twoPresets());
    await s.user.click(options()[1]);
    expect(pageText()).toContain('Not in the font library');
  });

  it('says from the saber\'s last-read fonts whether the font is on the card', async () => {
    const s = await setup('install', saber({ presets: [onSaber('Alpha'), onSaber('Gamma')], fonts: ['Alpha'], model: model() }), { plugged: true });
    expect(pageText()).toContain(' · on the card');
    await s.user.click(options()[1]);
    expect(pageText()).toContain(' · not on the card, copied on the Card step');
  });
});

// ---------------------------------------------------------------------------------------------------------------------

describe('Install: Add a preset for each new font', () => {
  const NEW_FONTS = ['Alpha', 'Beta', 'Gamma', 'Dark_Side'];

  it('is labelled for one font, and its title names it', async () => {
    await setup('install', twoPresets({}, { fonts: ['Alpha', 'Beta', 'Gamma'] }));
    const b = btn('Add a preset for the new font');
    expect(b.getAttribute('title')).toBe('One preset for each font chosen on Install › Fonts that no preset is on yet: Gamma');
  });

  it('is labelled with the count for several fonts, and its title names them in the order chosen', async () => {
    await setup('install', twoPresets({}, { fonts: NEW_FONTS }));
    const b = btn('Add a preset for each new font (2)');
    expect(b.getAttribute('title')).toBe('One preset for each font chosen on Install › Fonts that no preset is on yet: Gamma, Dark_Side');
  });

  it('appends one preset per new font in one save, staged, leaving the others as they were', async () => {
    const s = await setup('install', twoPresets({}, { fonts: NEW_FONTS }));
    await s.user.click(btn('Add a preset for each new font (2)'));
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(s.saves()).toHaveLength(1);
    const m = s.lastSave();
    expect(m.presets).toEqual([inModel('Alpha'), inModel('Beta'), { name: 'Gamma', font: 'Gamma;common', track: '' }, { name: 'Dark Side', font: 'Dark_Side;common', track: '' }]);
    expect(m.presetsFrom).toBeTruthy();
    expect(s.writes()).toEqual([]);
  });

  it('selects the first new preset and says what it added', async () => {
    const s = await setup('install', twoPresets({}, { fonts: NEW_FONTS }));
    await s.user.click(btn('Add a preset for each new font (2)'));
    await waitFor(() => expect(selectedIndex()).toBe(2));
    expect(pageText()).toContain('Added 2 presets at the end of the list, one for each font from Install › Fonts that had no preset. Each is named after its font, with the default style.');
  });

  it('says "1 preset" for one', async () => {
    const s = await setup('install', twoPresets({}, { fonts: ['Alpha', 'Beta', 'Gamma'] }));
    await s.user.click(btn('Add a preset for the new font'));
    await waitFor(() => expect(pageText()).toContain('Added 1 preset at the end of the list'));
  });

  it('goes away once every chosen font has a preset', async () => {
    const s = await setup('install', twoPresets({}, { fonts: NEW_FONTS }));
    await s.user.click(btn('Add a preset for each new font (2)'));
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    await waitFor(() => expect(qbtn(/Add a preset for (the|each) new font/)).toBeNull());
  });

  it('is not shown when every chosen font has a preset, comparing folders without regard to case', async () => {
    await setup('install', twoPresets({}, { fonts: ['alpha', 'BETA'] }));
    expect(qbtn(/Add a preset for (the|each) new font/)).toBeNull();
  });

  it('works on an empty list', async () => {
    const s = await setup('install', saber({ model: model({ fonts: ['Gamma', 'Dark_Side'] }) }));
    await s.user.click(btn('Add a preset for each new font (2)'));
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    expect(s.lastSave().presets).toEqual([{ name: 'Gamma', font: 'Gamma;common', track: '' }, { name: 'Dark Side', font: 'Dark_Side;common', track: '' }]);
    await waitFor(() => expect(selectedIndex()).toBe(0));
  });

  it('is hidden while Really delete is asked', async () => {
    const s = await setup('install', twoPresets({}, { fonts: NEW_FONTS }));
    await s.user.click(btn('Delete preset'));
    expect(qbtn(/Add a preset for (the|each) new font/)).toBeNull();
    await s.user.click(btn('Cancel'));
    expect(qbtn('Add a preset for each new font (2)')).not.toBeNull();
  });

  it('is not offered in Live', async () => {
    await setup('live', twoPresets({}, { fonts: NEW_FONTS }), { plugged: true });
    expect(qbtn(/Add a preset for (the|each) new font/)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------------------------

describe('Install: what the note says', () => {
  it('says these are the saber\'s presets, kept for the next install, and points to Live › Presets while plugged in', async () => {
    const s = await setup('install', twoPresets(), { plugged: true });
    expect(pageText()).toMatch(new RegExp(`These are Nihilus${ap}s presets\\. Changes here are kept for the next install`));
    await s.user.click(btn('Live › Presets'));
    expect(s.go).toHaveBeenCalledWith('live-presets');
  });

  it('says they are the presets as last read while unplugged', async () => {
    await setup('install', twoPresets());
    expect(pageText()).toMatch(/presets as last read\./);
  });

  it('calls a staged list the list for the next install, and what it replaces while plugged in', async () => {
    const at = new Date().toISOString();
    await setup('install', twoPresets({}, { presets: [inModel('One'), inModel('Two'), inModel('Three')], presetsFrom: { name: 'My list', at } }), { plugged: true });
    // Plugged in, the note counts the staged presets against the saber's own.
    expect(pageText()).toContain('These 3 presets are your list for the next install (My list, ');
    expect(pageText()).toContain('They replace the 2 on Nihilus when it is installed');
    expect(names().map((t) => t.replace(/^\d+/, ''))).toEqual([expect.stringContaining('One'), expect.stringContaining('Two'), expect.stringContaining('Three')]);
    expect(pageText()).toContain('Staged for install');
  });

  it('drops the staged list with Discard my changes, bringing the saber\'s own presets back', async () => {
    const at = new Date().toISOString();
    const s = await setup('install', twoPresets({}, { presets: [inModel('One')], presetsFrom: { name: 'My list', at } }), { plugged: true });
    await s.user.click(btn('Discard my changes'));
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    expect(s.lastSave().presetsFrom).toBeUndefined();
    await waitFor(() => expect(names()).toHaveLength(2));
    expect(names()[0]).toContain('Alpha');
    expect(pageText()).toContain('No changes yet');
  });
});

describe('Install: the saber changed since the list was made', () => {
  const at = '2026-11-20T10:00:00.000Z';
  /** A staged list started from Alpha and Beta; the saber now has Alpha and a renamed second preset. */
  function drifted(n: 1 | 2 = 1) {
    const now = n === 1 ? [onSaber('Alpha'), onSaber('Bravo', 'Beta;common')] : [onSaber('Ahsoka'), onSaber('Bravo', 'Beta;common')];
    return saber({ presets: now, fonts: ['Alpha', 'Beta'], model: model({ presets: [inModel('Alpha'), inModel('Beta'), inModel('Mine')], fonts: ['Alpha', 'Beta', 'Mine'], presetsFrom: { name: 'My list', at, base: [{ name: 'Alpha', font: 'Alpha;common' }, { name: 'Beta', font: 'Beta;common' }] } }) });
  }

  it('warns how many presets differ', async () => {
    await setup('install', drifted(1), { plugged: true });
    expect(pageText()).toContain('Nihilus has changed since this list was made: 1 preset differs, changed on the saber itself.');
  });

  it('counts several', async () => {
    await setup('install', drifted(2), { plugged: true });
    expect(pageText()).toContain('Nihilus has changed since this list was made: 2 presets differ, changed on the saber itself.');
  });

  it('does not warn while unplugged', async () => {
    await setup('install', drifted(1));
    expect(pageText()).not.toContain('has changed since this list was made');
  });

  it('keeps the list as a set, then brings in the saber\'s presets', async () => {
    const s = await setup('install', drifted(1), { plugged: true });
    await s.user.click(btn('Bring in the saber\'s presets'));
    await waitFor(() => expect(s.saves().some((m) => !m.presetsFrom)).toBe(true));
    expect(s.api.fn.banksSave).toHaveBeenCalledTimes(1);
    const bank = s.api.fn.banksSave.mock.calls[0][0] as PresetBank;
    expect(bank.name).toMatch(new RegExp(`^Nihilus, my list before bringing in the saber${ap}s \\(.+\\)$`));
    expect(bank.presets.map((p) => p.name)).toEqual(['Alpha', 'Beta', 'Mine']);
    // The set is kept before the list is replaced.
    expect(s.api.fn.banksSave.mock.invocationCallOrder[0]).toBeLessThan(s.updateSaber.mock.invocationCallOrder[s.updateSaber.mock.calls.length - 1]);
    // The saber's own presets are back on the page.
    await waitFor(() => expect(names()).toHaveLength(2));
    expect(names()[1]).toContain('Bravo');
    await waitFor(() => expect(pageText()).toContain(`Your earlier list is kept as the set "${bank.name}".`));
    expect(pageText()).toMatch(new RegExp(`These are Nihilus${ap}s presets now\\.`));
    expect(selectedIndex()).toBe(0);
    expect(pageText()).not.toContain('has changed since this list was made');
  });

  it('brings nothing in when the list cannot be kept as a set', async () => {
    const s = await setup('install', drifted(1), { plugged: true });
    s.api.fn.banksSave.mockRejectedValueOnce(new Error('disk full'));
    await s.user.click(btn('Bring in the saber\'s presets'));
    await waitFor(() => expect(pageText()).toMatch(new RegExp(`Your list could not be kept as a set, so the saber${ap}s presets were not brought in: .*disk full`)));
    expect(s.saves().some((m) => !m.presetsFrom)).toBe(false);
  });

  it('keeps the list with Keep my list, so the warning goes', async () => {
    const s = await setup('install', drifted(1), { plugged: true });
    await s.user.click(btn('Keep my list'));
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    const m = s.lastSave();
    expect(m.presetsFrom?.base).toEqual([{ name: 'Alpha', font: 'Alpha;common' }, { name: 'Bravo', font: 'Beta;common' }]);
    expect(presetNames(m)).toEqual(['Alpha', 'Beta', 'Mine']);
    await waitFor(() => expect(pageText()).not.toContain('has changed since this list was made'));
  });
});

// ---------------------------------------------------------------------------------------------------------------------

/** Open a style choice and return its list. */
async function openStyles(user: ReturnType<typeof userEvent.setup>, name: string | RegExp) {
  await user.click(screen.getByRole('combobox', { name }));
  return screen.getAllByRole('listbox').find((l) => l.getAttribute('aria-label') !== 'Presets')!;
}

describe('Install: a style for each blade', () => {
  const STEADY = STARTER_LOOKS.find((l) => l.id === 'hw_blade')!;

  it('offers the starter and saved styles for the blade\'s role, grouped, with the saber\'s default', async () => {
    const gone = colourLook('gone_one', 'Gone one');
    const s = await setup('install', twoPresets({}, { looks: [gone] }), { looks: [colourLook()] });
    const list = await openStyles(s.user, 'Style for blade 1, Main blade');
    const text = list.textContent ?? '';
    expect(text).toContain('Hiltwright');
    expect(text).toContain('Your styles');
    expect(text).toContain('Only on this saber (removed from your styles)');
    expect(within(list).getByRole('option', { name: new RegExp(`^Saber${ap}s default \\(uses ${starterLookFor('main').name}\\)`) })).toBeTruthy();
    expect(within(list).getByRole('option', { name: /^Steady/ })).toBeTruthy();
    expect(within(list).getByRole('option', { name: /^My red/ })).toBeTruthy();
    expect(within(list).getByRole('option', { name: /^Gone one/ })).toBeTruthy();
    expect(within(list).queryByRole('option', { name: /^Living crystal/ })).toBeNull();
  });

  it('offers each blade the styles for its own role', async () => {
    const s = await setup('install', twoPresets({}, { blades: [MAIN, CRYSTAL] }));
    const list = await openStyles(s.user, 'Style for blade 2, Crystal chamber');
    expect(within(list).getByRole('option', { name: /^Living crystal/ })).toBeTruthy();
    expect(within(list).queryByRole('option', { name: /^Steady/ })).toBeNull();
  });

  it('says when the font has no sound for a light the style has, and not when it has one', async () => {
    const glow = treeToLook({ version: 2, name: 'Glowing', tree: parseStyle('Layers<Blue,InOutTrL<TrWipe<300>,TrWipeIn<500>>,TransitionEffectL<TrConcat<TrInstant,AlphaL<White,Int<20000>>,TrFadeX<WavLen<EFFECT_PREON>>>,EFFECT_PREON>>') }, 'glowing', 'Glowing');
    const quiet = libFont('Alpha', 'Alpha Font'); const has = libFont('Beta', 'Beta Font'); has.support.effects = [...has.support.effects, 'pre-on'];
    const s = await setup('install', twoPresets({}, { looks: [glow], presets: [inModel('Alpha', 'Alpha;common', { looks: ['glowing'] }), inModel('Beta', 'Beta;common', { looks: ['glowing'] })], presetsFrom: { name: 'x', at: '2026-11-20T10:00:00.000Z' } }), { looks: [glow], fonts: [quiet, has] });
    expect(pageText()).toContain('Alpha Font has no preon sound, so the light Glowing has for before ignition does not play.');
    await s.user.click(options()[1]); expect(pageText()).not.toContain('has no preon sound');
  });

  it('stages a starter style for the selected preset\'s blade', async () => {
    const s = await setup('install', twoPresets({}, { blades: [MAIN, CRYSTAL] }));
    await s.user.click(options()[1]);
    const list = await openStyles(s.user, 'Style for blade 1, Main blade');
    await s.user.click(within(list).getByRole('option', { name: /^Steady/ }));
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    const m = s.lastSave();
    expect(m.presets[1].looks).toEqual([STEADY.id, null]);
    expect(m.presets[0].looks ?? []).toEqual([]);
    expect(m.looks ?? []).toEqual([]);
    expect(m.presetsFrom).toBeTruthy();
    expect(s.writes()).toEqual([]);
  });

  it('adds a saved style it uses to the saber\'s model', async () => {
    const s = await setup('install', twoPresets(), { looks: [colourLook()] });
    const list = await openStyles(s.user, 'Style for blade 1, Main blade');
    await s.user.click(within(list).getByRole('option', { name: /^My red/ }));
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    const m = s.lastSave();
    expect(m.presets[0].looks).toEqual(['my_red']);
    expect(m.looks?.map((l) => l.id)).toEqual(['my_red']);
  });

  it('goes back to the saber\'s default, choosing no style', async () => {
    const s = await setup('install', twoPresets({}, { presets: [inModel('Alpha', 'Alpha;common', { looks: ['hw_fire'] }), inModel('Beta')], presetsFrom: { name: 'x', at: '2026-11-20T10:00:00.000Z' } }));
    const list = await openStyles(s.user, 'Style for blade 1, Main blade');
    await s.user.click(within(list).getByRole('option', { name: new RegExp(`^Saber${ap}s default`) }));
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    expect(s.lastSave().presets[0].looks ?? [null]).toEqual([null].slice(0, (s.lastSave().presets[0].looks ?? [null]).length));
    expect((s.lastSave().presets[0].looks ?? []).some(Boolean)).toBe(false);
  });

  it('marks a chosen style the saber\'s firmware does not carry as Queued', async () => {
    const fw: FirmwareManifest = { hash: 'h', os: 'v8.10', at: '2026-11-01T00:00:00.000Z', looks: [{ id: 'hw_blade', name: 'Steady', args: [] }], presets: [{ name: 'Alpha', looks: ['hw_blade'] }, { name: 'Beta', looks: ['hw_blade'] }] };
    const s = await setup('install', twoPresets({ firmware: fw }, { presets: [inModel('Alpha', 'Alpha;common', { looks: ['hw_fire'] }), inModel('Beta', 'Beta;common', { looks: ['hw_blade'] })], presetsFrom: { name: 'x', at: '2026-11-20T10:00:00.000Z' } }), { plugged: true });
    expect(pageText()).toContain('Queued');
    await s.user.click(options()[1]);
    expect(pageText()).not.toContain('Queued');
  });

  it('opens Styles from Browse and try styles', async () => {
    const s = await setup('install', twoPresets());
    await s.user.click(btn('Browse and try styles'));
    expect(s.go).toHaveBeenCalledWith('looks');
  });
});

describe('Install: colours', () => {
  async function withColour() {
    const s = await setup('install', twoPresets({}, { presets: [inModel('Alpha', 'Alpha;common', { looks: ['my_red'] }), inModel('Beta')], looks: [colourLook()], presetsFrom: { name: 'x', at: '2026-11-20T10:00:00.000Z' } }), { looks: [colourLook()] });
    const input = screen.getByLabelText('Base colour for blade 1') as HTMLInputElement;
    vi.useFakeTimers();
    return { ...s, input };
  }
  const tick = async (ms: number) => { await act(async () => { vi.advanceTimersByTime(ms); }); await act(async () => {}); };
  const argsSaved = (m: SaberConfigModel) => m.presets[0].lookArgs?.[0] ?? null;

  it('shows a colour input per colour of the chosen style', async () => {
    await withColour();
    expect(screen.getByLabelText('Base colour for blade 1')).toBeTruthy();
  });

  it('writes nothing while the colour is dragged', async () => {
    const s = await withColour();
    fireEvent.input(s.input, { target: { value: '#00ff00' } });
    fireEvent.input(s.input, { target: { value: '#00ff10' } });
    await tick(1000);
    expect(s.saves()).toHaveLength(0);
  });

  it('writes the colour once, 0.3 s after it is let go', async () => {
    const s = await withColour();
    fireEvent.change(s.input, { target: { value: '#00ff00' } });
    await tick(290);
    expect(s.saves()).toHaveLength(0);
    await tick(20);
    expect(s.saves()).toHaveLength(1);
    expect(argsSaved(s.lastSave())).toContain(hexToColorWord('#00ff00'));
    expect(s.writes()).toEqual([]);
  });

  it('makes several picks within 0.3 s one write of the last colour', async () => {
    const s = await withColour();
    fireEvent.change(s.input, { target: { value: '#00ff00' } });
    await tick(100);
    fireEvent.change(s.input, { target: { value: '#0000ff' } });
    await tick(100);
    fireEvent.change(s.input, { target: { value: '#ffff00' } });
    await tick(400);
    expect(s.saves()).toHaveLength(1);
    expect(argsSaved(s.lastSave())).toContain(hexToColorWord('#ffff00'));
  });

  it('writes what is unsent at once when the swatch is left', async () => {
    const s = await withColour();
    fireEvent.change(s.input, { target: { value: '#00ff00' } });
    fireEvent.blur(s.input);
    await act(async () => {});
    expect(s.saves()).toHaveLength(1);
    expect(argsSaved(s.lastSave())).toContain(hexToColorWord('#00ff00'));
    await tick(500);
    expect(s.saves()).toHaveLength(1);
  });

  it('writes nothing on leaving the swatch when all was written', async () => {
    const s = await withColour();
    fireEvent.change(s.input, { target: { value: '#00ff00' } });
    await tick(400);
    expect(s.saves()).toHaveLength(1);
    fireEvent.blur(s.input);
    await tick(400);
    expect(s.saves()).toHaveLength(1);
  });

  it('clears the colours with Style\'s own colours', async () => {
    vi.useRealTimers();
    const s = await setup('install', twoPresets({}, { presets: [inModel('Alpha', 'Alpha;common', { looks: ['my_red'], lookArgs: [hexToColorWord('#00ff00')] }), inModel('Beta')], looks: [colourLook()], presetsFrom: { name: 'x', at: '2026-11-20T10:00:00.000Z' } }), { looks: [colourLook()] });
    await s.user.click(btn(/Style[’']s own colours/));
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    expect((s.lastSave().presets[0].lookArgs ?? []).some(Boolean)).toBe(false);
    expect(s.lastSave().presets[0].looks).toEqual(['my_red']);
  });
});

// ---------------------------------------------------------------------------------------------------------------------

const FW: FirmwareManifest = {
  hash: 'h1', os: 'v8.10', at: '2026-11-01T00:00:00.000Z',
  looks: [{ id: 'hw_fire', name: 'Fire', args: [] }, { id: 'hw_blade', name: 'Steady', args: [] }, { id: 'my_red', name: 'My red', args: [1] }],
  presets: [{ name: 'Alpha', looks: ['hw_fire'] }, { name: 'Beta', looks: ['hw_blade'] }, { name: 'Gamma', looks: ['my_red'] }],
};
/** A saber Hiltwright installed: Alpha (Fire), Beta (Steady) on it, its model matching. */
function installed(over: Partial<SaberRecord> = {}, m: Partial<SaberConfigModel> = {}): SaberRecord {
  return twoPresets({ firmware: FW, ...over }, { presets: [inModel('Alpha', 'Alpha;common', { looks: ['hw_fire'] }), inModel('Beta', 'Beta;common', { looks: ['hw_blade'] })], looks: [colourLook()], ...m });
}
const live = (rec: SaberRecord, o: BoardOpts & ApiOpts = {}) => setup('live', rec, { plugged: true, looks: [colourLook()], ...o });

describe('Live: writes to the saber', () => {
  it('reads "Live on the saber" and has no Add', async () => {
    await live(installed());
    expect(pageText()).toContain('Live on the saber');
    expect(qbtn('Add')).toBeNull();
  });

  it('shows the board\'s save state on the chip', async () => {
    const s = await live(installed(), { save: { kind: 'writing', what: 'Rename' } });
    expect(pageText()).toContain('Writing Rename…');
    act(() => s.set({ save: { kind: 'saved', what: 'Rename', ms: 120, at: Date.now() } }));
    expect(pageText()).toContain('Saved, Rename');
    act(() => s.set({ save: { kind: 'failed', what: 'Rename', error: 'no answer' } }));
    expect(pageText()).toContain('Rename failed: no answer');
  });

  it('selects the preset the saber reports as current', async () => {
    await live(installed(), { info: { currentPreset: 1 } });
    expect(selectedIndex()).toBe(1);
  });

  it('asks the saber to choose a preset when its row is pressed', async () => {
    const s = await live(installed());
    await s.user.click(options()[1]);
    await waitFor(() => expect(s.fns.choosePreset).toHaveBeenCalledWith(1));
  });

  it('renames on the saber, then saves the saber\'s model to match', async () => {
    const s = await live(installed());
    const name = screen.getByRole('textbox', { name: 'Name' });
    await s.user.clear(name);
    await s.user.type(name, 'Ahsoka{Enter}');
    await waitFor(() => expect(s.fns.editPreset).toHaveBeenCalledWith({ name: 'Ahsoka' }, 'Rename'));
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    const m = s.lastSave();
    expect(m.presets[0]).toMatchObject({ name: 'Ahsoka', looks: ['hw_fire'] });
    expect(m.presetsFrom).toBeUndefined();
  });

  it('changes the font on the saber', async () => {
    const s = await live(installed());
    await s.user.click(btn('Sound font: Alpha. Choose another'));
    await s.user.click(useIn(rowOf('Gamma Font')));
    await waitFor(() => expect(s.fns.editPreset).toHaveBeenCalledWith({ font: 'Gamma;common' }, 'Font → Gamma'));
  });

  it('changes the track on the saber', async () => {
    const s = await live(installed({ presets: [onSaber('Alpha', 'Alpha;common', 'tracks/mars.wav'), onSaber('Beta')] }));
    await s.user.click(btn('Track: tracks/mars.wav. Choose another'));
    await s.user.click(useIn(rowOf('No track')));
    await waitFor(() => expect(s.fns.editPreset).toHaveBeenCalledWith({ track: '' }, 'Track → none'));
  });

  it('drops and adds the common fallback on the saber', async () => {
    const s = await live(installed({ presets: [onSaber('Alpha'), onSaber('Beta', 'Beta')] }));
    await s.user.click(screen.getByRole('switch', { name: 'Also use the common folder' }));
    await waitFor(() => expect(s.fns.editPreset).toHaveBeenCalledWith({ font: 'Alpha' }, 'Drop common fallback'));
    await s.user.click(options()[1]);
    await s.user.click(screen.getByRole('switch', { name: 'Also use the common folder' }));
    await waitFor(() => expect(s.fns.editPreset).toHaveBeenCalledWith({ font: 'Beta;common' }, 'Add common fallback'));
  });

  it('duplicates, deletes and moves on the saber', async () => {
    const s = await live(installed());
    await s.user.click(btn('Duplicate'));
    await waitFor(() => expect(s.fns.duplicatePreset).toHaveBeenCalledTimes(1));
    await s.user.click(btn('Move preset down'));
    await waitFor(() => expect(s.fns.movePreset).toHaveBeenCalledWith(1));
    await s.user.click(btn('Delete preset'));
    expect(s.fns.deletePreset).not.toHaveBeenCalled();
    await s.user.click(btn('Really delete'));
    await waitFor(() => expect(s.fns.deletePreset).toHaveBeenCalledTimes(1));
    expect(s.saves().some((m) => m.presetsFrom)).toBe(false);
  });

  it('keeps at least one preset on the saber', async () => {
    await live(installed({ presets: [onSaber('Alpha')] }));
    const bin = btn('Delete preset');
    expect(isDisabled(bin)).toBe(true);
    expect(pageText() + (bin.getAttribute('title') ?? '')).toContain('The saber needs at least one preset');
  });

  it('writes a style from the firmware to the saber, then saves the model to match', async () => {
    const s = await live(installed());
    const list = await openStyles(s.user, 'Style for blade 1, Main blade');
    await s.user.click(within(list).getByRole('option', { name: /^Steady/ }));
    await waitFor(() => expect(s.fns.setPresetStyles).toHaveBeenCalledWith(0, { 1: formatBuiltin({ preset: 1, blade: 1, args: null }) }, 'Steady → Alpha'));
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    expect(s.lastSave().presets[0].looks).toEqual(['hw_blade']);
    expect(s.lastSave().presetsFrom).toBeUndefined();
  });

  it('lists styles not in the firmware as disabled', async () => {
    const s = await live(installed());
    const list = await openStyles(s.user, 'Style for blade 1, Main blade');
    const unstable = within(list).getByRole('option', { name: /^Unstable/ });
    expect(unstable.textContent).toContain('(not in the firmware)');
    expect(unstable.getAttribute('aria-disabled')).toBe('true');
    await s.user.click(unstable);
    expect(s.fns.setPresetStyles).not.toHaveBeenCalled();
  });

  it('writes a colour to the saber 0.3 s after it is let go, once', async () => {
    const s = await live(installed({ presets: [onSaber('Gamma'), onSaber('Beta')] }, { presets: [inModel('Gamma', 'Gamma;common', { looks: ['my_red'] }), inModel('Beta', 'Beta;common', { looks: ['hw_blade'] })] }));
    const input = screen.getByLabelText('Base colour for blade 1');
    vi.useFakeTimers();
    fireEvent.input(input, { target: { value: '#00ff10' } });
    fireEvent.change(input, { target: { value: '#00ff00' } });
    await act(async () => { vi.advanceTimersByTime(290); });
    expect(s.fns.setPresetStyles).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(20); });
    await act(async () => {});
    expect(s.fns.setPresetStyles).toHaveBeenCalledTimes(1);
    expect(s.fns.setPresetStyles).toHaveBeenCalledWith(0, { 1: formatBuiltin({ preset: 2, blade: 1, args: hexToColorWord('#00ff00') }) }, expect.any(String));
  });

  // HW 2026-12-07: a crystal or accent on "Follow the blade" changes colour with the blade, not at the next build.
  it("a new blade colour goes to the blades following it in the same write; an accent with a colour of its own stays", async () => {
    const fw: FirmwareManifest = {
      hash: 'h2', os: 'v8.10', at: '2026-12-07T00:00:00.000Z',
      looks: [{ id: 'hw_blade', name: 'Steady', args: [1], defaults: { 1: '#0000ff' } }, { id: 'hw_accent', name: 'Follow the blade', args: [1], defaults: { 1: '#0000ff' } }],
      presets: [{ name: 'Alpha', looks: ['hw_blade', 'hw_accent'], args: [null, '0,0,65535'], fromBlade: [1] }, { name: 'Beta', looks: ['hw_blade', 'hw_accent'], args: [null, '0,0,65535'], fromBlade: [1] }],
    };
    const rec = saber({
      firmware: fw, fonts: ['Alpha', 'Beta'],
      presets: [{ ...onSaber('Alpha'), styles: ['builtin 0 1', 'builtin 0 2'] }, { ...onSaber('Beta'), styles: ['builtin 1 1', 'builtin 1 2 65535,65535,0'] }],
      model: model({ blades: [MAIN, CRYSTAL], fonts: ['Alpha', 'Beta'], presets: [inModel('Alpha', 'Alpha;common', { looks: ['hw_blade', 'hw_accent'] }), inModel('Beta', 'Beta;common', { looks: ['hw_blade', 'hw_accent'] })] }),
    });
    const s = await live(rec);
    const pick = async (hex: string) => {
      vi.useFakeTimers();
      fireEvent.change(screen.getByLabelText('Base colour for blade 1'), { target: { value: hex } });
      await act(async () => { vi.advanceTimersByTime(310); });
      await act(async () => {});
      vi.useRealTimers();
    };
    await pick('#00ff00');
    expect(s.fns.setPresetStyles).toHaveBeenLastCalledWith(0, { 1: 'builtin 0 1 0,65535,0', 2: 'builtin 0 2 0,65535,0' }, expect.any(String));
    await s.user.click(options()[1]);
    await pick('#ff0000');
    // Beta's accent is yellow by choice: only the blade is written, to Beta's own slot.
    expect(s.fns.setPresetStyles).toHaveBeenLastCalledWith(1, { 1: 'builtin 1 1 65535,0,0' }, expect.any(String));
  });

  it('never saves a staged list', async () => {
    const s = await live(installed());
    await s.user.click(btn('Duplicate'));
    const name = screen.getByRole('textbox', { name: 'Name' });
    await s.user.clear(name);
    await s.user.type(name, 'X{Enter}');
    await waitFor(() => expect(s.fns.editPreset).toHaveBeenCalled());
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(s.saves().every((m) => !m.presetsFrom)).toBe(true);
  });
});

describe('Live: shows the saber\'s own list while a staged list waits', () => {
  const staged = () => installed({}, { presets: [inModel('Staged one')], presetsFrom: { name: 'My list', at: '2026-11-20T10:00:00.000Z' } });

  it('lists the saber\'s presets and says a list is waiting in Install', async () => {
    const s = await live(staged());
    expect(names()).toHaveLength(2);
    expect(names()[0]).toContain('Alpha');
    expect(pageText()).toContain('A list for the next install is waiting in Install › Presets. Changes here go to Nihilus now and leave that list as it is.');
    const link = screen.getAllByRole('button').find((b) => /Install › Presets/.test(b.textContent ?? ''))!;
    await s.user.click(link);
    expect(s.go).toHaveBeenCalledWith('presets');
  });

  it('writes to the saber and leaves the staged list as it is', async () => {
    const s = await live(staged());
    const name = screen.getByRole('textbox', { name: 'Name' });
    await s.user.clear(name);
    await s.user.type(name, 'Ahsoka{Enter}');
    await waitFor(() => expect(s.fns.editPreset).toHaveBeenCalledWith({ name: 'Ahsoka' }, 'Rename'));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    for (const m of s.saves()) expect(m.presets.map((p) => p.name)).toEqual(['Staged one']);
  });
});

describe('Live: read-only', () => {
  function expectLocked() {
    for (const n of ['Duplicate', 'Delete preset', 'Move preset down']) expect(isDisabled(btn(n)), n).toBe(true);
    expect((screen.getByRole('textbox', { name: 'Name' }) as HTMLInputElement).disabled || screen.getByRole('textbox', { name: 'Name' }).hasAttribute('readonly')).toBe(true);
    expect(isDisabled(btn('Sound font: Alpha. Choose another'))).toBe(true);
    expect(isDisabled(screen.getByRole('combobox', { name: 'Style for blade 1, Main blade' }))).toBe(true);
  }

  it('is read-only while unplugged, with the presets as last read', async () => {
    const s = await setup('live', installed());
    expect(pageText()).toContain('Nihilus is not plugged in. These are its presets as last read.');
    expect(pageText()).toContain('Not plugged in');
    expectLocked();
    await s.user.click(btn('Install › Presets'));
    expect(s.go).toHaveBeenCalledWith('presets');
    expect(s.writes()).toEqual([]);
  });

  it('says a planned saber has not been installed yet', async () => {
    await setup('live', installed({ planned: true }));
    expect(pageText()).toContain('Nihilus has not been installed yet');
  });

  it('is read-only when the saber has no readable card', async () => {
    const s = await live(installed(), { info: { sdMissing: true } });
    expect(pageText()).toContain('Nihilus has no readable SD card.');
    expect(pageText()).toContain('No SD card');
    expectLocked();
    await s.user.click(btn('Change them in Install › Presets'));
    expect(s.go).toHaveBeenCalledWith('presets');
  });

  it('is read-only while the card is borrowed by this computer', async () => {
    const s = await live(installed(), { card: { shared: true, root: 'E:\\' } });
    expect(pageText()).toMatch(new RegExp(`Nihilus${ap}s card is borrowed by this computer\\.`));
    expect(pageText()).toContain('Card borrowed');
    expectLocked();
    await s.user.click(btn('Go to Live › Card'));
    expect(s.go).toHaveBeenCalledWith('live-card');
  });

  it('turns every control off while the board is busy', async () => {
    await live(installed(), { busy: true });
    expectLocked();
  });

  it('does not let a locked row be chosen on the saber', async () => {
    const s = await live(installed(), { card: { shared: true, root: 'E:\\' } });
    await s.user.click(options()[1]);
    expect(s.fns.choosePreset).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------------------------------------------------

describe('Install: preset sets', () => {
  const bank = (id: string, name: string, presets: PresetBank['presets']): PresetBank => ({ id, name, presets, updated: '2026-11-20T10:00:00.000Z' });
  const CLEAN = bank('bank_clean', 'Jedi set', [{ name: 'One', font: 'One;common', track: '', looks: {} }, { name: 'Two', font: 'Two;common', track: '', looks: { main: 'hw_fire' } }]);
  const PROBLEM = bank('bank_problem', 'Odd set', [{ name: 'One', font: 'One;common', track: '', looks: { main: 'missing_style' } }]);
  const EMPTY = bank('bank_empty', 'Empty set', []);

  async function sets(rec: SaberRecord, banks: PresetBank[], o: BoardOpts = {}) {
    const s = await setup('install', rec, { banks, ...o });
    await s.user.click(screen.getByRole('tab', { name: /^Sets/ }));
    return s;
  }

  it('says the sets are being read, then lists each with its count, Load and Delete', async () => {
    let release!: () => void;
    const api = makeApi({ fonts: LIBRARY, banks: [CLEAN] });
    api.fn.banksList.mockImplementation(() => new Promise((r) => { release = () => r([CLEAN]); }));
    await installApi(api);
    mount(twoPresets(), (ws, board) => <Presets ws={ws} board={board} go={vi.fn()} mode="install" />);
    const user = userEvent.setup();
    await screen.findByRole('listbox', { name: 'Presets' });
    await user.click(screen.getByRole('tab', { name: /^Sets/ }));
    expect(pageText()).toContain('Reading your preset sets…');
    await act(async () => { release(); });
    await waitFor(() => expect(pageText()).toContain('Jedi set'));
    expect(pageText()).toMatch(/2 presets · /);
    expect(btn('Load')).toBeTruthy();
    expect(btn('Delete set Jedi set')).toBeTruthy();
  });

  it('shows the number of sets in the tab name', async () => {
    await setup('install', twoPresets(), { banks: [CLEAN, PROBLEM] });
    await waitFor(() => expect(screen.getByRole('tab', { name: /^Sets\D*2/ })).toBeTruthy());
  });

  it('says when there are no sets yet', async () => {
    await sets(twoPresets(), []);
    await waitFor(() => expect(pageText()).toContain('No sets yet.'));
  });

  it('deletes a set', async () => {
    const s = await sets(twoPresets(), [CLEAN, PROBLEM]);
    await s.user.click(await screen.findByRole('button', { name: 'Delete set Jedi set' }));
    await waitFor(() => expect(s.api.fn.banksRemove).toHaveBeenCalledWith('bank_clean'));
    await waitFor(() => expect(pageText()).not.toContain('Jedi set'));
    expect(pageText()).toContain('Odd set');
  });

  it('saves this list as a set named after the saber', async () => {
    const s = await sets(twoPresets(), []);
    await s.user.click(btn('Save this list as a set'));
    await waitFor(() => expect(s.api.fn.banksSave).toHaveBeenCalledTimes(1));
    const saved = s.api.fn.banksSave.mock.calls[0][0] as PresetBank;
    expect(saved.name).toBe('Nihilus presets');
    expect(saved.presets.map((p) => p.name)).toEqual(['Alpha', 'Beta']);
    await waitFor(() => expect(pageText()).toContain('Saved "Nihilus presets": 2 presets, to load onto any saber.'));
  });

  it('cannot save an empty list as a set', async () => {
    await sets(saber({ model: model() }), []);
    expect(isDisabled(btn('Save this list as a set'))).toBe(true);
  });

  it('loads a set with no problems at once onto nothing staged', async () => {
    const s = await sets(twoPresets(), [CLEAN], { plugged: true });
    await s.user.click(await screen.findByRole('button', { name: 'Load' }));
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    const m = s.lastSave();
    expect(presetNames(m)).toEqual(['One', 'Two']);
    expect(m.presets[1].looks).toEqual(['hw_fire']);
    expect(m.presetsFrom?.name).toBe('Jedi set');
    await waitFor(() => expect(pageText()).toContain('"Jedi set" is loaded: 2 presets, staged for the next install, replacing what is on Nihilus'));
    expect(selectedIndex()).toBe(0);
    expect(s.writes()).toEqual([]);
  });

  it('does not mention the saber when loading while it is unplugged', async () => {
    const s = await sets(twoPresets(), [CLEAN]);
    await s.user.click(await screen.findByRole('button', { name: 'Load' }));
    await waitFor(() => expect(pageText()).toContain('"Jedi set" is loaded: 2 presets, staged for the next install'));
    expect(pageText()).not.toContain('replacing what is on Nihilus');
  });

  it('asks before loading a set that does not fit, and loads it anyway', async () => {
    const s = await sets(twoPresets(), [PROBLEM]);
    await s.user.click(await screen.findByRole('button', { name: 'Load' }));
    expect(pageText()).toContain('This set does not fit Nihilus exactly:');
    expect(pageText()).toContain('its style "missing_style" is not in the style library any more');
    expect(s.saves()).toHaveLength(0);
    await s.user.click(btn('Load it anyway'));
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    expect(presetNames(s.lastSave())).toEqual(['One']);
  });

  it('loads nothing when the question is cancelled', async () => {
    const s = await sets(twoPresets(), [PROBLEM]);
    await s.user.click(await screen.findByRole('button', { name: 'Load' }));
    await s.user.click(btn('Cancel'));
    expect(pageText()).not.toContain('This set does not fit');
    expect(s.saves()).toHaveLength(0);
  });

  it('refuses an empty set', async () => {
    const s = await sets(twoPresets(), [EMPTY]);
    await s.user.click(await screen.findByRole('button', { name: 'Load' }));
    expect(pageText()).toContain('This set cannot be loaded:');
    expect(qbtn('Load it anyway')).toBeNull();
    expect(btn('Cancel')).toBeTruthy();
  });

  it('asks before replacing a staged list, and keeps the base the staged list started from', async () => {
    const base = [{ name: 'Alpha', font: 'Alpha;common' }, { name: 'Beta', font: 'Beta;common' }];
    const s = await sets(twoPresets({}, { presets: [inModel('Mine')], presetsFrom: { name: 'My list', at: '2026-11-20T10:00:00.000Z', base } }), [CLEAN]);
    await s.user.click(await screen.findByRole('button', { name: 'Load' }));
    expect(pageText()).toContain('Loading it replaces the 1 preset staged here (My list), which are not on the saber yet.');
    expect(s.saves()).toHaveLength(0);
    const go = screen.getAllByRole('button').find((b) => /^Load/.test(b.textContent ?? '') && b.textContent !== 'Load')!;
    await s.user.click(go);
    await waitFor(() => expect(s.saves()).toHaveLength(1));
    expect(presetNames(s.lastSave())).toEqual(['One', 'Two']);
    expect(s.lastSave().presetsFrom?.base).toEqual(base);
  });
});

// ---------------------------------------------------------------------------------------------------------------------

describe('Live: History', () => {
  const NOW = [onSaber('Alpha'), onSaber('Beta')];
  const snap = (label: string, at: string, complete = true, presets = 2): SnapshotMeta => ({ file: `${label}.txt`, at, label, presets, complete });
  const NEWEST = snap('Before Rename', '2026-11-20T12:00:00.000Z');
  const OLDER = snap('On connect', '2026-11-20T10:00:00.000Z');
  const CUT = snap('Cut short', '2026-11-19T10:00:00.000Z', false, 1);

  async function history(o: BoardOpts = {}) {
    const s = await live(installed({ presets: NOW }), { snapshots: [NEWEST, OLDER, CUT], ...o });
    await s.user.click(screen.getByRole('tab', { name: /^History/ }));
    return s;
  }
  const rowWith = (label: string) => { let el: HTMLElement | null = screen.getByText(label); while (el && !within(el).queryByRole('button')) el = el.parentElement; return el!; };

  it('has Try it and History tabs, History with the number of snapshots', async () => {
    await live(installed(), { snapshots: [NEWEST, OLDER, CUT] });
    expect(screen.getByRole('tab', { name: /^Try it/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /^History\D*3/ })).toBeTruthy();
  });

  it('says when there are no snapshots yet', async () => {
    const s = await live(installed(), { snapshots: [] });
    await s.user.click(screen.getByRole('tab', { name: /^History/ }));
    expect(pageText()).toContain('No snapshots yet.');
  });

  it('lists each snapshot with its presets, Undo on the newest and Restore on the older', async () => {
    await history();
    expect(pageText()).toMatch(/ · 2 presets/);
    expect(within(rowWith('Before Rename')).getByRole('button', { name: /Undo/ })).toBeTruthy();
    expect(within(rowWith('On connect')).getByRole('button', { name: /Restore/ })).toBeTruthy();
    expect(pageText()).toContain(' · incomplete');
  });

  it('turns off the button of a snapshot cut short', async () => {
    await history();
    const b = within(rowWith('Cut short')).getByRole('button');
    expect(isDisabled(b)).toBe(true);
    expect((b.getAttribute('title') ?? '') + pageText()).toContain('This snapshot was cut short when it was saved, so it cannot be restored.');
  });

  it('says there is nothing to restore when the saber matches the snapshot', async () => {
    const s = await history({ snapshot: NOW });
    await s.user.click(within(rowWith('Before Rename')).getByRole('button', { name: /Undo/ }));
    await waitFor(() => expect(s.fns.readSnapshot).toHaveBeenCalledWith(NEWEST));
    await waitFor(() => expect(pageText()).toContain('The saber\'s presets already match this snapshot. Nothing to restore.'));
    expect(s.fns.restoreSnapshot).not.toHaveBeenCalled();
  });

  it('shows the change before restoring one preset, and restores it', async () => {
    const s = await history({ snapshot: [onSaber('Alpha', 'Old;common'), onSaber('Beta')] });
    await s.user.click(within(rowWith('Before Rename')).getByRole('button', { name: /Undo/ }));
    await waitFor(() => expect(btn('Restore this preset')).toBeTruthy());
    expect(s.fns.restoreSnapshot).not.toHaveBeenCalled();
    await s.user.click(btn('Restore this preset'));
    await waitFor(() => expect(s.fns.restoreSnapshot).toHaveBeenCalledWith(NEWEST, 'preset', expect.objectContaining({ same: false })));
  });

  it('lists the numbered changes before restoring the whole list, and restores it', async () => {
    const s = await history({ snapshot: [onSaber('Alpha', 'Old;common'), onSaber('Beta', 'Older;common')] });
    await s.user.click(within(rowWith('On connect')).getByRole('button', { name: /Restore/ }));
    await waitFor(() => expect(btn('Restore the whole list')).toBeTruthy());
    expect(pageText()).toContain('font to "Old;common"');
    expect(pageText()).toContain('font to "Older;common"');
    await s.user.click(btn('Restore the whole list'));
    await waitFor(() => expect(s.fns.restoreSnapshot).toHaveBeenCalledWith(OLDER, 'list', expect.anything()));
  });

  it('restores nothing when cancelled', async () => {
    const s = await history({ snapshot: [onSaber('Alpha', 'Old;common'), onSaber('Beta')] });
    await s.user.click(within(rowWith('Before Rename')).getByRole('button', { name: /Undo/ }));
    await waitFor(() => expect(btn('Restore this preset')).toBeTruthy());
    await s.user.click(btn('Cancel'));
    expect(qbtn('Restore this preset')).toBeNull();
    expect(s.fns.restoreSnapshot).not.toHaveBeenCalled();
  });

  it('says when a snapshot could not be read', async () => {
    const s = await history({ snapshot: new Error('file is gone') });
    await s.user.click(within(rowWith('Before Rename')).getByRole('button', { name: /Undo/ }));
    await waitFor(() => expect(pageText()).toMatch(/That snapshot could not be read: .*file is gone/));
    expect(s.fns.restoreSnapshot).not.toHaveBeenCalled();
  });

  it('asks for the saber to be plugged in while it is not', async () => {
    const s = await setup('live', installed(), { snapshots: [NEWEST] });
    const tab = screen.queryByRole('tab', { name: /^History/ });
    if (tab) await s.user.click(tab);
    expect(pageText()).toContain('Plug Nihilus in to try its effects and to see the snapshots kept before each change.');
  });
});

// HW 2026-12-07 (Darksaber): unplugged, the page showed every style's own colours, not the ones on the saber.
describe('colours as the saber was last read', () => {
  // Alpha: both colours built in (green), none on the saber's card. Beta: red set on the saber, over blue built in.
  const fw: FirmwareManifest = {
    hash: 'h3', os: 'v8.10', at: '2026-12-07T00:00:00.000Z',
    looks: [{ id: 'hw_blade', name: 'Steady', args: [1], defaults: { 1: '#0000ff' } }, { id: 'hw_accent', name: 'Follow the blade', args: [1], defaults: { 1: '#0000ff' } }],
    presets: [
      { name: 'Alpha', looks: ['hw_blade', 'hw_accent'], args: ['0,65535,0', '0,65535,0'], fromBlade: [1] },
      { name: 'Beta', looks: ['hw_blade', 'hw_accent'], args: [null, '0,0,65535'], fromBlade: [1] },
    ],
  };
  const both = ['hw_blade', 'hw_accent'];
  const rec = (m: Partial<SaberConfigModel> = {}, presets = [inModel('Alpha', 'Alpha;common', { looks: both }), inModel('Beta', 'Beta;common', { looks: both })]) => saber({
    firmware: fw, fonts: ['Alpha', 'Beta'],
    presets: [{ ...onSaber('Alpha'), styles: ['builtin 0 1', 'builtin 0 2'] }, { ...onSaber('Beta'), styles: ['builtin 1 1 65535,0,0', 'builtin 1 2 65535,0,0'] }],
    model: model({ blades: [MAIN, CRYSTAL], fonts: ['Alpha', 'Beta'], presets, ...m }),
  });
  const colour = (blade: number) => (screen.getByLabelText(`Base colour for blade ${blade}`) as HTMLInputElement).value;
  const resetButton = () => screen.queryByRole('button', { name: /Colours from the last build|Style's own colours/ });

  it('Live, unplugged: the colours built in, with no button to change them', async () => {
    await setup('live', rec());
    expect([colour(1), colour(2)]).toEqual(['#00ff00', '#00ff00']);
    expect(resetButton()).toBeNull();
  });

  it("Install, with no list waiting: the same colours, the saber's own over them, and no button to reset colours only the saber holds", async () => {
    const s = await setup('install', rec());
    expect([colour(1), colour(2)]).toEqual(['#00ff00', '#00ff00']);
    await s.user.click(options()[1]);
    expect([colour(1), colour(2)]).toEqual(['#ff0000', '#ff0000']);
    expect(resetButton()).toBeNull();
  });

  it('Install: a colour waiting for the next install is shown, and can be reset', async () => {
    await setup('install', rec({}, [inModel('Alpha', 'Alpha;common', { looks: both, lookArgs: ['65535,65535,0', null] }), inModel('Beta', 'Beta;common', { looks: both })]));
    expect(colour(1)).toBe('#ffff00');
    expect(resetButton()).not.toBeNull();
  });

  it('not while a list for the next install waits: its places are not the saber\'s', async () => {
    await setup('install', rec({ presetsFrom: { name: 'edits made here', at: '2026-12-07T00:00:00.000Z' } }));
    expect(colour(1)).toBe('#0000ff');
  });

  // Each slot is pointed at its own preset's slot: another preset's would bring that preset's colours built in.
  it("Live, plugged in: resetting the blade resets the accent following it, each to the preset's own slot", async () => {
    const s = await setup('live', rec(), { plugged: true });
    await s.user.click(options()[1]);
    await s.user.click(screen.getByRole('button', { name: "Style's own colours" }));
    await waitFor(() => expect(s.fns.setPresetStyles).toHaveBeenCalledWith(1, { 1: 'builtin 1 1', 2: 'builtin 1 2' }, expect.any(String)));
  });

  it("Live, plugged in: an accent's own reset goes back to that preset's colours built in, not another preset's", async () => {
    const s = await setup('live', rec(), { plugged: true });
    await s.user.click(options()[1]);
    await s.user.click(screen.getByRole('button', { name: 'Colours from the last build' }));
    await waitFor(() => expect(s.fns.setPresetStyles).toHaveBeenCalledWith(1, { 2: 'builtin 1 2' }, expect.any(String)));
  });
});
