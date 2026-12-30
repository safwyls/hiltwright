import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUNDLED_PROPS, gestureDefines, generateConfig, inspectPropText, type ModelBlade, type SaberConfigModel, type StockProp } from '@hiltwright/core';
import { buildFirmware } from '../src/main/build';
import { bundledProp } from '../src/main/bundledProps';
import { saberBuildDir } from '../src/main/firmwareColours';
import { userBuildRoot } from '../src/main/toolchain';

const main: ModelBlade = { id: 'b1', role: 'main', type: 'pixel', pixels: 132, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'bladePin', powerPins: ['bladePowerPin2', 'bladePowerPin3'] } };
const model = (over: Partial<SaberConfigModel> = {}): SaberConfigModel => ({ name: 'hw_sf24', board: 'V2', boardFrom: 'owner', buttons: 2, prop: 'sf24', blades: [main], presets: [{ font: 'A;common', track: '', name: 'One' }], ...over });

describe('the props that come with Hiltwright', () => {
  it.each(Object.keys(BUNDLED_PROPS) as StockProp[])('%s: core names the very file the app has, and the file is that prop', (prop) => {
    const { name, text } = bundledProp(prop)!;
    expect(name).toBe(BUNDLED_PROPS[prop]!.file);
    // Changed the prop file? Put its new SHA-256 in BUNDLED_PROPS, so sabers built with the old one show as needing a build.
    expect(createHash('sha256').update(text, 'utf8').digest('hex')).toBe(BUNDLED_PROPS[prop]!.sha256);
    expect(inspectPropText(text).like).toBe(prop);
    expect(generateConfig(model({ prop })).text).toContain(`#include "../props/${name}"`);
  });

  it('are only those: ProffieOS has the others, and a custom file is the owner’s', () => {
    for (const prop of ['fett263', 'sa22c', 'bc', 'default', 'custom'] as const) expect(bundledProp(prop)).toBeNull();
  });

  it('the SF24 file reads every gesture define a build writes for it', () => {
    const { text } = bundledProp('sf24')!;
    const defines = gestureDefines('sf24', { on: ['swing', 'twist', 'stab', 'thrust'], battleMode: true, twistOff: true, push: true, swingSpeed: 350, pushLength: 8 });
    expect(defines).toHaveLength(9);
    for (const d of defines) expect(text, d).toMatch(new RegExp(`^#ifn?def ${d.split(' ')[0]}$`, 'm'));
  });
});

// Needs HILTWRIGHT_TOOLCHAIN_DIR. Each number of buttons is other code in the prop; gestureBuilds.test.ts has the gestures.
const root = process.env.HILTWRIGHT_TOOLCHAIN_DIR;
describe.skipIf(!root)('the SF24 prop, with a real toolchain', () => {
  it.each([['V2', 1], ['V2', 2], ['V3', 3]] as const)('compiles for a %s with %i button(s)', async (board, buttons) => {
    const lines: string[] = [];
    const r = await buildFirmware({ toolchainRoot: root!, saberId: 'test-sf24', model: model({ board, buttons }), onLine: (l) => lines.push(l), force: true });
    if (!r.ok) console.log(r.problems, r.output.slice(0, 4000));
    expect(r.ok).toBe(true);
    expect(lines).toContain('using props/saber_SF24_buttons.h, which comes with Hiltwright');
    expect(await readFile(join(saberBuildDir(userBuildRoot(), 'test-sf24'), 'ProffieOS', 'props', 'saber_SF24_buttons.h'), 'utf8')).toBe(bundledProp('sf24')!.text);
    console.log(`[sf24] ${board}, ${buttons} button(s): .text ${r.textBytes} bytes, ${r.flashPct}% of flash, ${(r.ms / 1000).toFixed(0)} s`);
  }, 10 * 60 * 1000);
});
