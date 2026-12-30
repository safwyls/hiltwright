import { writeFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { STYLE_PARTS, aliasFor, stackParts, treeToLook, type ModelBlade, type PartPick, type SaberConfigModel } from '@hiltwright/core';
import { buildFirmware } from '../src/main/build';

// Compiles every part of the parts library (core/src/styleParts.ts) with the real toolchain, and measures what each adds
// to a plain style in flash on a V2: the `kb` of the part. Needs HILTWRIGHT_TOOLCHAIN_DIR. Each part takes 15 to 40
// seconds, so run a few shares side by side, each with a build folder of its own:
//   HILTWRIGHT_TOOLCHAIN_DIR=C:/ProgramData/Hiltwright HILTWRIGHT_BUILD_ROOT=<folder 1> HILTWRIGHT_PART_SHARE=1/6 HILTWRIGHT_PART_SIZES=<file 1> npx vitest run test/partSizes.test.ts
// HILTWRIGHT_PART_ONLY=fire,stars measures just those.
const root = process.env.HILTWRIGHT_TOOLCHAIN_DIR;
const out = process.env.HILTWRIGHT_PART_SIZES;
const [share, shares] = (process.env.HILTWRIGHT_PART_SHARE ?? '1/1').split('/').map(Number);
const only = process.env.HILTWRIGHT_PART_ONLY?.split(',').map((x) => x.trim()).filter(Boolean) ?? null;

const main: ModelBlade = { id: 'b1', role: 'main', type: 'pixel', pixels: 132, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'bladePin', powerPins: ['bladePowerPin2', 'bladePowerPin3'] } };

/** Two presets, the second with a style of these parts on it. */
function model(name: string, picks: PartPick[]): SaberConfigModel {
  const s = stackParts(picks); if ('error' in s) throw new Error(s.error);
  const id = `look_${name}`; const look = treeToLook({ version: 2, name, tree: s.tree, labels: s.labels }, id, aliasFor(id));
  return {
    name, board: 'V2', boardFrom: 'owner', buttons: 2, prop: 'sa22c', blades: [main], looks: [look],
    presets: [{ font: 'A;common', track: '', name: 'One' }, { font: 'B;common', track: '', name: 'Two', looks: [id] }],
  };
}

/** A deep style of many parts at once: they compile together, and cost less than the sum of them. */
const DEEP: PartPick[] = ['cracks', 'arcs', 'tracers', 'emitter', 'tip', 'swing_trail', 'swing_tip', 'raise', 'clash_sparks', 'clash_heat', 'blast_burn', 'force_wave', 'lockup_grind', 'drag_sparks', 'melt', 'lightning_storm', 'ignition_flash', 'stutter'].map((part) => ({ part }));

describe.skipIf(!root)('the parts on the real toolchain', () => {
  it('every one compiles, and its flash cost is known', async () => {
    const build = (name: string, picks: PartPick[]) => buildFirmware({ toolchainRoot: root!, saberId: 'part-sizes', model: model(name, picks), force: true });
    const plain = await build('hw_part_plain', [{ part: 'steady' }]);
    expect(plain.ok, `${plain.problems.join(' ')}\n${plain.output.slice(0, 800)}`).toBe(true);
    const kb: Record<string, number> = {}; const failures: string[] = [];
    const measure = async (id: string, picks: PartPick[]) => {
      const r = await build(`hw_part_${id}`, picks);
      if (!r.ok || r.textBytes == null || plain.textBytes == null) { failures.push(`${id}: ${r.problems[0] ?? 'no size'}\n${r.output.slice(0, 1500)}`); console.log(`[part] FAIL ${failures.at(-1)}`); return; }
      kb[id] = Math.max(0, Math.round(((r.textBytes - plain.textBytes) / 1024) * 10) / 10);
      console.log(`[part] ${id.padEnd(18)} +${kb[id].toFixed(1)} KB  (${(r.ms / 1000).toFixed(0)} s)`);
    };
    for (const [i, p] of STYLE_PARTS.entries()) if (only ? only.includes(p.id) : i % shares === share - 1) await measure(p.id, [{ part: p.id }]);
    if (!only && share === shares) await measure('DEEP', DEEP);
    if (out) await writeFile(out, JSON.stringify({ plain: plain.textBytes, kb }, null, 2));
    expect(failures).toEqual([]);
  }, 90 * 60 * 1000);

  // Every template that has a speed (core/src/layerSpeed.ts), each with one that follows the saber.
  it('a speed that follows the blade or the swing compiles, and costs little', async () => {
    const size = async (name: string, on: boolean) => {
      const as = (part: string, follows: PartPick['follows']): PartPick => ({ part, follows: on ? follows : null });
      const r = await buildFirmware({ toolchainRoot: root!, saberId: 'part-sizes', model: model(name, [as('cracks', 'raise'), as('surge', 'raise'), as('scanner', 'lower'), as('stars', 'swing')]), force: true });
      expect(r.ok, `${r.problems.join(' ')}\n${r.output.slice(0, 1500)}`).toBe(true);
      return r.textBytes!;
    };
    const [still, following] = [await size('hw_speed_still', false), await size('hw_speed_follows', true)];
    console.log(`[part] four speeds that follow: +${((following - still) / 1024).toFixed(1)} KB`);
    expect(following - still).toBeLessThan(4 * 1024);
  }, 10 * 60 * 1000);
});
