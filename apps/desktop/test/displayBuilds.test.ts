import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BoardModel, DisplaySetup, ModelBlade, SaberConfigModel } from '@hiltwright/core';
import { buildFirmware } from '../src/main/build';

// Compiles a saber with a small display with the real toolchain, for both boards, and measures what the display costs
// in flash. Needs HILTWRIGHT_TOOLCHAIN_DIR (each compile takes most of a minute). Two at a time, in a folder of its own.
const root = process.env.HILTWRIGHT_TOOLCHAIN_DIR;

const main: ModelBlade = { id: 'b1', role: 'main', type: 'pixel', pixels: 132, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'bladePin', powerPins: ['bladePowerPin2', 'bladePowerPin3'] } };
const model = (board: BoardModel, display?: DisplaySetup): SaberConfigModel => ({ name: 'hw_display', board, boardFrom: 'owner', buttons: 2, prop: 'fett263', blades: [main], presets: [{ font: display ? 'common/hw-obi;Obi;common' : 'Obi;common', track: '', name: 'Obi' }], looks: [], fonts: [], ...(display ? { display } : {}) }) as SaberConfigModel;
const PLAIN: DisplaySetup = { type: 'oled-128x32' };
const EVERYTHING: DisplaySetup = { type: 'oled-128x32', flip: true, mirror: true, darkAfter: 5 };

describe.skipIf(!root)('a display on the real toolchain', () => {
  let buildRoot = '';
  beforeAll(async () => { buildRoot = await mkdtemp(join(tmpdir(), 'hiltwright-display-builds-')); });
  afterAll(async () => { if (buildRoot) await rm(buildRoot, { recursive: true, force: true }); });

  it('compiles for both boards, upside down and mirrored too, and fits', async () => {
    const build = async (name: string, m: SaberConfigModel) => {
      const r = await buildFirmware({ toolchainRoot: root!, buildRoot, saberId: name, model: m, force: true });
      expect(r.ok, `${name}: ${r.problems[0] ?? ''}\n${r.output.slice(0, 1500)}`).toBe(true);
      expect(r.textBytes, name).toBeGreaterThan(0);
      return r;
    };
    const [v2, v2all] = await Promise.all([build('v2-without', model('V2')), build('v2-everything', model('V2', EVERYTHING))]);
    const [v3, v3plain] = await Promise.all([build('v3-without', model('V3')), build('v3-plain', model('V3', PLAIN))]);
    for (const [name, without, with_] of [['V2', v2, v2all], ['V3', v3, v3plain]] as const) {
      const more = with_.textBytes! - without.textBytes!;
      console.log(`[display] ${name}: +${(more / 1024).toFixed(1)} KB (${with_.flashPct}% of the flash, ${without.flashPct}% without)`);
      // The display's own code is in there, and does not take a board's flash over.
      expect(more, name).toBeGreaterThan(1000);
      expect(more, name).toBeLessThan(40 * 1024);
    }
  }, 30 * 60 * 1000);
});
