import { describe, expect, it } from 'vitest';
import { droppedDefines, gestureDefines, gestureSupport, gestureWords, gesturesFromDefines, generateConfig, isGestureSettings, modelFormProblems, readGeneratedHeader, tidyGestures, topDefines, type GestureSettings, type SaberConfigModel, type StockProp } from '../src';

const base: SaberConfigModel = {
  name: 'hiltwright_gestures', board: 'V2', boardFrom: 'owner', buttons: 2, prop: 'fett263',
  blades: [{ id: 'main', role: 'main', type: 'pixel', pixels: 132, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'bladePin', powerPins: ['bladePowerPin2', 'bladePowerPin3'] } }],
  presets: [{ font: 'A;common', track: '', name: 'A' }],
};
const EVERYTHING: GestureSettings = { on: ['swing', 'twist', 'stab', 'thrust'], twistOff: true, push: true, preon: true, battleMode: true, swingSpeed: 350, pushLength: 8 };
const added = (m: SaberConfigModel) => { const before = new Set(topDefines(generateConfig({ ...m, gestures: undefined }).text)); return topDefines(generateConfig(m).text).filter((d) => !before.has(d)); };

describe('gesture controls in a build', () => {
  it('a saber that sets none builds exactly as before, whatever is left in the settings', () => {
    for (const prop of ['fett263', 'sa22c', 'bc', 'sf24', 'default'] as const) {
      const plain = generateConfig({ ...base, prop }).text;
      // Nothing that is only a detail of a gesture reaches a build without the gesture.
      for (const gestures of [undefined, {}, { on: [] }, { twistOff: false, push: false }, { preon: true, battleMode: true, swingSpeed: 400 }] as (GestureSettings | undefined)[]) expect(generateConfig({ ...base, prop, gestures }).text).toBe(plain);
    }
  });

  it('writes each prop’s own names', () => {
    const g: GestureSettings = { on: ['swing', 'thrust'], twistOff: true, push: true };
    expect(added({ ...base, gestures: g })).toEqual(['FETT263_SWING_ON', 'FETT263_SWING_ON_NO_BM', 'FETT263_THRUST_ON', 'FETT263_THRUST_ON_NO_BM', 'FETT263_TWIST_OFF', 'FETT263_FORCE_PUSH_ALWAYS_ON']);
    expect(added({ ...base, prop: 'sa22c', gestures: g })).toEqual(['SA22C_SWING_ON', 'SA22C_THRUST_ON', 'SA22C_TWIST_OFF', 'SA22C_FORCE_PUSH']);
    expect(added({ ...base, prop: 'bc', gestures: g })).toEqual(['BC_SWING_ON', 'BC_THRUST_ON', 'BC_TWIST_OFF', 'BC_FORCE_PUSH']);
    expect(added({ ...base, prop: 'sf24', gestures: g })).toEqual(['SF24_SWING_ON', 'SF24_THRUST_ON', 'SF24_TWIST_OFF', 'SF24_FORCE_PUSH']);
    expect(added({ ...base, prop: 'default', gestures: g })).toEqual([]);
  });

  it('writes the preon, Battle Mode, swing speed and push length', () => {
    expect(added({ ...base, gestures: EVERYTHING })).toEqual([
      'FETT263_SWING_ON_PREON', 'FETT263_TWIST_ON_PREON', 'FETT263_STAB_ON_PREON', 'FETT263_THRUST_ON_PREON',
      'FETT263_SWING_ON_SPEED 350', 'FETT263_TWIST_OFF', 'FETT263_FORCE_PUSH_ALWAYS_ON', 'FETT263_FORCE_PUSH_LENGTH 8']);
    expect(added({ ...base, prop: 'sa22c', gestures: EVERYTHING })).toEqual([
      'SA22C_SWING_ON', 'SA22C_TWIST_ON', 'SA22C_STAB_ON', 'SA22C_THRUST_ON', 'GESTURE_AUTO_BATTLE_MODE',
      'SA22C_SWING_ON_SPEED 350', 'SA22C_TWIST_OFF', 'SA22C_FORCE_PUSH', 'SA22C_FORCE_PUSH_LENGTH 8']);
    // SF24's Battle Mode define has no prefix, as SA22C's.
    expect(added({ ...base, prop: 'sf24', gestures: EVERYTHING })).toEqual([
      'SF24_SWING_ON', 'SF24_TWIST_ON', 'SF24_STAB_ON', 'SF24_THRUST_ON', 'GESTURE_AUTO_BATTLE_MODE',
      'SF24_SWING_ON_SPEED 350', 'SF24_TWIST_OFF', 'SF24_FORCE_PUSH', 'SF24_FORCE_PUSH_LENGTH 8']);
    // BC has no stab, and no preon to choose.
    expect(added({ ...base, prop: 'bc', gestures: EVERYTHING })).toEqual([
      'BC_SWING_ON', 'BC_TWIST_ON', 'BC_THRUST_ON', 'BC_GESTURE_AUTO_BATTLE_MODE',
      'BC_SWING_ON_SPEED 350', 'BC_TWIST_OFF', 'BC_FORCE_PUSH', 'BC_FORCE_PUSH_LENGTH 8']);
  });

  it('never writes both forms of a Fett263 gesture, or a NO_BM without its gesture: the prop does not catch every mix', () => {
    const flags = [undefined, true];
    for (const on of [['swing'], ['twist'], ['stab'], ['thrust'], ['swing', 'twist', 'stab', 'thrust']] as GestureSettings['on'][]) for (const preon of flags) for (const battleMode of flags) {
      const d = gestureDefines('fett263', { on, preon, battleMode });
      for (const x of ['SWING', 'TWIST', 'STAB', 'THRUST']) {
        const fast = d.includes(`FETT263_${x}_ON`); const slow = d.includes(`FETT263_${x}_ON_PREON`);
        expect(fast && slow).toBe(false);
        expect(d.includes(`FETT263_${x}_ON_NO_BM`)).toBe((fast || slow) && !battleMode);
      }
    }
  });

  it('keeps the push length where force push works without being turned on, and drops it where it does not', () => {
    expect(gestureDefines('fett263', { pushLength: 2 })).toEqual(['FETT263_FORCE_PUSH_LENGTH 2']);
    expect(gestureDefines('bc', { pushLength: 2 })).toEqual([]);
  });

  it('gives a custom prop file the gestures of the prop it is a version of, and none when it is none of them', () => {
    const like = (l: StockProp | null): SaberConfigModel => ({ ...base, prop: 'custom', customProp: { file: 'mine.h', sha256: 'ab'.repeat(32), propType: null, like: l }, gestures: { on: ['twist'] } });
    expect(added(like('sa22c'))).toEqual(['SA22C_TWIST_ON']);
    expect(added(like(null))).toEqual([]);
  });

  it('makes a build out of date when a gesture changes, and is named in the header', () => {
    const plain = generateConfig(base); const g = generateConfig({ ...base, gestures: { on: ['twist'] } });
    expect(g.hash).not.toBe(plain.hash);
    expect(readGeneratedHeader(g.text)).toMatchObject({ gestures: { on: ['twist'] } });
    expect(readGeneratedHeader(plain.text)).not.toHaveProperty('gestures');
    // The order they were turned on in is no difference.
    expect(generateConfig({ ...base, gestures: { on: ['twist', 'swing'] } }).hash).toBe(generateConfig({ ...base, gestures: { on: ['swing', 'twist'] } }).hash);
  });
});

describe('gestures from an installer’s config', () => {
  it('reads back what a build writes, for every prop', () => {
    for (const family of ['fett263', 'sa22c', 'bc', 'sf24'] as const) for (const g of [{ on: ['swing', 'twist'], twistOff: true }, { on: ['thrust'], battleMode: true, swingSpeed: 400, push: true, pushLength: 2 }, { push: true }] as GestureSettings[]) {
      const defines = gestureDefines(family, g);
      const back = gesturesFromDefines(defines);
      expect(back.from).toEqual(defines);
      expect(gestureDefines(family, back.gestures)).toEqual(defines);
    }
  });

  it('leaves alone what is no gesture, and a value that is out of range or no number', () => {
    expect(gesturesFromDefines(['VOLUME 1000', 'FETT263_SPIN_MODE', 'FETT263_SWING_ON_SPEED bladePin', 'FETT263_FORCE_PUSH_LENGTH 99', 'FETT263_TWIST_OFF_NO_POSTOFF'])).toEqual({ gestures: undefined, from: [] });
  });

  it('starts Battle Mode with Fett263’s plain gestures, as that prop does, and not with the other props’', () => {
    expect(gesturesFromDefines(['FETT263_TWIST_ON']).gestures).toEqual({ on: ['twist'], battleMode: true });
    expect(gesturesFromDefines(['FETT263_TWIST_ON', 'FETT263_TWIST_ON_NO_BM']).gestures).toEqual({ on: ['twist'] });
    expect(gesturesFromDefines(['SA22C_TWIST_ON']).gestures).toEqual({ on: ['twist'] });
  });

  it('does not call a define lost that only says what the prop does anyway', () => {
    const built = generateConfig(base).text;
    expect(droppedDefines(built, ['FETT263_FORCE_PUSH', 'FETT263_SWING_ON_SPEED 250', 'FETT263_FORCE_PUSH_LENGTH 5', 'FETT263_TWIST_ON']).map((d) => d.define)).toEqual(['FETT263_TWIST_ON']);
    // With another speed in the build, the config's own is a difference.
    const faster = generateConfig({ ...base, gestures: { on: ['swing'], swingSpeed: 400 } }).text;
    expect(droppedDefines(faster, ['FETT263_SWING_ON_SPEED 250'])).toEqual([{ define: 'FETT263_SWING_ON_SPEED 250', build: 'FETT263_SWING_ON_SPEED 400' }]);
  });
});

describe('gesture settings', () => {
  it('keep only what is on or off its default', () => {
    expect(tidyGestures({ on: ['thrust', 'swing'], twistOff: false, swingSpeed: 250, pushLength: 5 })).toEqual({ on: ['swing', 'thrust'] });
    expect(tidyGestures({ on: [], push: false })).toBeUndefined();
  });

  it('are said in plain words, only for what the prop has', () => {
    expect(gestureWords('fett263', { on: ['swing', 'twist', 'stab'], twistOff: true, push: true })).toBe('swing, twist or stab to turn on, twist to turn off, force push');
    expect(gestureWords('bc', { on: ['swing', 'stab'] })).toBe('swing to turn on');
    expect(gestureWords('sa22c', { push: true })).toBe('force push in Battle Mode');
    expect(gestureWords('default', { on: ['swing'] })).toBe('');
    expect(gestureSupport('default')).toBeNull();
  });

  it('are refused in any other form, as they are printed into the config', () => {
    const problems = (gestures: unknown) => modelFormProblems({ ...base, gestures });
    expect(problems(EVERYTHING)).toEqual([]);
    expect(isGestureSettings(undefined)).toBe(false);
    for (const bad of [null, [], 'swing', { on: ['wave'] }, { on: 'swing' }, { on: ['swing', 'swing'] }, { twistOff: 'yes' }, { swingSpeed: '250\n#define bladePin 3' }, { swingSpeed: 2.5 }, { swingSpeed: 5000 }, { pushLength: 0 }, { extra: 1 }]) {
      expect(problems(bad), JSON.stringify(bad)).toEqual(['The gesture controls are not in the expected form.']);
      expect(() => generateConfig({ ...base, gestures: bad as GestureSettings })).toThrow('The gesture controls are not in the expected form.');
    }
  });
});
