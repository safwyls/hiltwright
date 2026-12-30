// The moves the demo room makes by itself to show a style off (flourish.ts): which styles get which, and that a swing
// made this way turns the blade as fast as a real one, in both ways of holding the saber.

import { describe, expect, it } from 'vitest';
import { STARTER_LOOKS } from '@hiltwright/core';
import { SWINGS, TILTS, TWISTS, movesFor, type Move } from '../src/renderer/src/flourish';
import { Steer } from '../src/renderer/src/steer';
import { Wield, handOnArc } from '../src/renderer/src/wield';

// How the room holds the saber (demoScene.ts).
const HELD = { length: 0.92, chest: [0, 1.08, 0.5] as [number, number, number], stiffness: 70, damping: 9.5, handSpeed: 22 };
const STEERED = { yawPerPixel: 0.35, pitchPerPixel: 0.3, follow: 16, minPitch: -85, maxPitch: 85 };

const style = (id: string) => STARTER_LOOKS.find((l) => l.id === id)!;

describe('the moves for a style', () => {
  it('are the ones it answers to, and none for one that needs no moving', () => {
    expect(movesFor(style('hw_comet'))).toEqual(SWINGS);
    expect(movesFor(style('hw_horizon'))).toEqual(TILTS);
    expect(movesFor(style('hw_twist'))).toEqual(TWISTS);
    expect(movesFor(style('hw_unstable'))).toEqual([]);
    // One of the owner's own is known by its code alone.
    expect(movesFor({ code: 'StylePtr<Mix<SwingSpeed<400>,Red,White>>()' })).toEqual(SWINGS);
  });

  it('follow each other for a style that answers to several, and always end with the saber put back', () => {
    const all = movesFor({ code: 'Mix<SwingSpeed<400>,Mix<BladeAngle<>,Red,Blue>,TwistAngle<>>' });
    expect(all).toHaveLength(SWINGS.length + TILTS.length + TWISTS.length);
    expect(all.map((m) => m.at)).toEqual([...all.map((m) => m.at)].sort((a, b) => a - b));
    for (const list of [SWINGS, TILTS, TWISTS, all]) expect(list[list.length - 1]).toMatchObject({ back: true });
  });
});

describe('a swing made by itself', () => {
  const swing = (m: Move) => ('hand' in m ? m : null);
  /** The fastest swing the saber reports, in degrees a second and smoothed as the room does it, and how long it is over 250. */
  const run = (go: (m: Move) => void, step: (dt: number) => void, rate: () => number) => {
    let next = 0; let fastest = 0; let quick = 0; let swung = 0;
    for (let t = 0; t < 5000; t += 1000 / 60) { while (next < SWINGS.length && SWINGS[next].at <= t) go(SWINGS[next++]); step(1 / 60); swung += (rate() - swung) * (12 / 60); fastest = Math.max(fastest, swung); if (swung > 250) quick += 1 / 60; }
    return { fastest, quick };
  };

  it('is as fast as a real one with the hilt in hand', () => {
    const home = handOnArc(0.3, 1.3, 0.8, 0.32); const w = new Wield(home, HELD);
    for (let i = 0; i < 180; i++) w.step(1 / 60);
    const r = run((m) => { const s = swing(m); w.handTarget = s ? handOnArc(...s.hand, 0.8, 0.32) : home; }, (dt) => w.step(dt), () => w.turnRate);
    expect(r.fastest).toBeGreaterThan(450); expect(r.fastest).toBeLessThan(900); expect(r.quick).toBeGreaterThan(0.6);
  });

  it('is as fast as a real one with the blade steered', () => {
    const s = new Steer(62, 42, STEERED);
    for (let i = 0; i < 180; i++) s.step(1 / 60);
    const r = run((m) => { const x = swing(m); if (x) s.aimAt(...x.aim); else s.aimAt(62, 42); }, (dt) => s.step(dt), () => s.turnRate);
    expect(r.fastest).toBeGreaterThan(400); expect(r.fastest).toBeLessThan(900); expect(r.quick).toBeGreaterThan(0.4);
  });
});
