import { describe, expect, it } from 'vitest';
import { stepFont } from '../src/renderer/src/fontStep';

const fonts = ['Cal', 'Kylo', 'Ahsoka', 'Dooku'];

describe("the demo room's previous and next font", () => {
  it('goes one font along the list as shown, and round at either end', () => {
    expect(stepFont(fonts, 'Kylo', 1)).toBe('Ahsoka');
    expect(stepFont(fonts, 'Kylo', -1)).toBe('Cal');
    expect(stepFont(fonts, 'Dooku', 1)).toBe('Cal');
    expect(stepFont(fonts, 'Cal', -1)).toBe('Dooku');
  });

  it('starts at the first or the last font when none is chosen yet', () => {
    expect(stepFont(fonts, '', 1)).toBe('Cal');
    expect(stepFont(fonts, '', -1)).toBe('Dooku');
    expect(stepFont(fonts, 'Gone from the list', 1)).toBe('Cal');
  });

  it('has nowhere to go with no fonts, or only the one already playing', () => {
    expect(stepFont([], '', 1)).toBeNull();
    expect(stepFont(['Cal'], 'Cal', 1)).toBeNull();
    expect(stepFont(['Cal'], 'Cal', -1)).toBeNull();
    expect(stepFont(['Cal'], '', 1)).toBe('Cal');
  });
});
