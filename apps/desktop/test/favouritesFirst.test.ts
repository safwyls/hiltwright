import { describe, expect, it } from 'vitest';
import { FAVOURITES_FIRST_KEY, favouritesFirst, favouritesOnTop, setFavouritesFirst } from '../src/renderer/src/favouritesFirst';
import { restorePrefs, snapshotPrefs } from '../src/renderer/src/tourLock';

const memory = () => {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, v); },
    removeItem: (k: string) => { m.delete(k); },
  };
};
const font = (name: string, favourite = false) => ({ name, meta: { name, maker: '', notes: '', added: '', ...(favourite ? { favourite: true as const } : {}) } });

describe('favourites first in the font pickers', () => {
  it('is off until the owner turns it on, and remembers the choice', () => {
    const s = memory();
    expect(favouritesFirst(s)).toBe(false);
    setFavouritesFirst(true, s);
    expect(s.getItem(FAVOURITES_FIRST_KEY)).toBe('1');
    expect(favouritesFirst(s)).toBe(true);
    setFavouritesFirst(false, s);
    expect(favouritesFirst(s)).toBe(false);
    // Anything but '1' is off, and no storage at all is off.
    s.setItem(FAVOURITES_FIRST_KEY, 'true');
    expect(favouritesFirst(s)).toBe(false);
    expect(favouritesFirst(null)).toBe(false);
  });

  it('puts the hearted fonts first and keeps each part in the order it had', () => {
    const list = [font('Ahsoka'), font('Cal', true), font('Dooku'), font('Kylo', true), font('Luke')];
    expect(favouritesOnTop(list, true).map((f) => f.name)).toEqual(['Cal', 'Kylo', 'Ahsoka', 'Dooku', 'Luke']);
    expect(favouritesOnTop(list, false).map((f) => f.name)).toEqual(['Ahsoka', 'Cal', 'Dooku', 'Kylo', 'Luke']);
    expect(favouritesOnTop([font('A'), font('B')], true).map((f) => f.name)).toEqual(['A', 'B']);
    // A new list either way: the library's own list is never reordered in place.
    expect(favouritesOnTop(list, false)).not.toBe(list);
    expect(list.map((f) => f.name)).toEqual(['Ahsoka', 'Cal', 'Dooku', 'Kylo', 'Luke']);
  });

  it('is one of the settings the guided tour puts back as they were', () => {
    const s = memory();
    setFavouritesFirst(true, s);
    const snap = snapshotPrefs(s);
    setFavouritesFirst(false, s);
    restorePrefs(s, snap);
    expect(favouritesFirst(s)).toBe(true);
  });
});
