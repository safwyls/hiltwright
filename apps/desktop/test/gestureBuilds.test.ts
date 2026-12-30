import { describe, expect, it } from 'vitest';
import type { GestureSettings, ModelBlade, SaberConfigModel, StockProp } from '@hiltwright/core';
import { buildFirmware } from '../src/main/build';

// Compiles the gesture controls of each prop with the real toolchain, in both of Fett263's forms, and measures what
// they cost in flash on a V2. Needs HILTWRIGHT_TOOLCHAIN_DIR (each compile takes most of a minute).
const root = process.env.HILTWRIGHT_TOOLCHAIN_DIR;

const main: ModelBlade = { id: 'b1', role: 'main', type: 'pixel', pixels: 132, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'bladePin', powerPins: ['bladePowerPin2', 'bladePowerPin3'] } };
const model = (name: string, prop: StockProp, buttons: 1 | 2, gestures?: GestureSettings): SaberConfigModel => ({ name, board: 'V2', boardFrom: 'owner', buttons, prop, blades: [main], presets: [{ font: 'A;common', track: '', name: 'One' }], ...(gestures ? { gestures } : {}) });
const ALL: GestureSettings = { on: ['swing', 'twist', 'stab', 'thrust'], twistOff: true, push: true, swingSpeed: 350, pushLength: 8 };

describe.skipIf(!root)('gesture controls on the real toolchain', () => {
  it('compile for every prop that has them', async () => {
    const failures: string[] = [];
    const build = async (name: string, m: SaberConfigModel) => {
      const r = await buildFirmware({ toolchainRoot: root!, saberId: 'gestures', model: m, force: true });
      if (!r.ok || r.textBytes == null) failures.push(`${name}: ${r.problems[0] ?? 'no size'}\n${r.output.slice(0, 1500)}`);
      return r;
    };
    for (const [prop, buttons, forms] of [
      ['fett263', 2, { 'at once': ALL, 'with preon and Battle Mode': { ...ALL, preon: true, battleMode: true } }],
      ['fett263', 1, { 'at once': ALL }],
      ['sa22c', 2, { 'with Battle Mode': { ...ALL, battleMode: true } }],
      ['bc', 2, { 'with Battle Mode': { ...ALL, battleMode: true } }],
      ['sf24', 2, { 'with Battle Mode': { ...ALL, battleMode: true } }],
    ] as [StockProp, 1 | 2, Record<string, GestureSettings>][]) {
      const plain = await build(`${prop} without`, model(`hw_gestures_${prop}`, prop, buttons));
      for (const [form, g] of Object.entries(forms)) {
        const r = await build(`${prop} ${form}`, model(`hw_gestures_${prop}`, prop, buttons, g));
        console.log(`[gestures] ${prop}, ${buttons} button${buttons === 1 ? '' : 's'}, ${form}: +${(((r.textBytes ?? 0) - (plain.textBytes ?? 0)) / 1024).toFixed(1)} KB (${r.flashPct}% of V2 flash, ${(r.ms / 1000).toFixed(0)} s)`);
      }
    }
    expect(failures).toEqual([]);
  }, 30 * 60 * 1000);
});
