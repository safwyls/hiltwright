// Themes: the list is well formed, every theme has its block of tokens in styles.css (and no block is an orphan),
// and the saved choice survives a round trip and falls back to the default when it cannot be used.

import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_THEME, THEMES, themeById } from '../src/shared/themes';
import { readTheme, saveTheme } from '../src/main/appearance';

const dir = join(import.meta.dirname, '../src/renderer/src');
const base = readFileSync(join(dir, 'styles.css'), 'utf8');
const themesCss = readFileSync(join(dir, 'themes.css'), 'utf8');
const css = `${base}\n${themesCss}`;
const HEX = /^#[0-9a-f]{6}$/;

describe('the theme list', () => {
  it('has unique ids, a name and a line of description for each', () => {
    expect(new Set(THEMES.map((t) => t.id)).size).toBe(THEMES.length);
    for (const t of THEMES) {
      expect(t.id, t.id).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(t.name.length, t.id).toBeGreaterThan(0);
      expect(t.about.length, t.id).toBeGreaterThan(0);
    }
  });

  it('gives the window and the picker plain six-digit colours', () => {
    for (const t of THEMES) {
      for (const c of [t.window.back, t.window.bar, t.window.symbols, ...t.swatch]) expect(c, `${t.id} ${c}`).toMatch(HEX);
      for (const n of Object.values(t.scene)) expect(Number.isInteger(n) && n >= 0 && n <= 0xffffff, `${t.id} scene`).toBe(true);
    }
  });

  it('falls back to the default for an id it does not know', () => {
    expect(themeById('no-such-theme').id).toBe(DEFAULT_THEME);
    expect(themeById(undefined).id).toBe(DEFAULT_THEME);
    expect(themeById(42).id).toBe(DEFAULT_THEME);
  });

  it('opens a theme saved under an id it has since been renamed from', () => {
    expect(themeById('saberbench').id).toBe('original');
  });
});

describe('the tokens in styles.css', () => {
  const blocks = [...css.matchAll(/:root\[data-theme="([^"]+)"\]\{/g)].map((m) => m[1]);

  it('has one block for every theme but the default, whose tokens are the plain :root block', () => {
    expect(blocks.sort()).toEqual(THEMES.map((t) => t.id).filter((id) => id !== DEFAULT_THEME).sort());
    expect(base).toMatch(/^:root\{/m);
  });

  it('never moves anything: no theme rule sets a size, a margin, a grid or an order', () => {
    // Padding is allowed only where a button's shape needs room for its points.
    const moved = [...themesCss.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(?:^|[;{\s])((?:min-|max-)?(?:width|height)|margin(?:-[a-z]+)?|grid(?:-[a-z-]+)?|order|flex(?:-[a-z]+)?|gap|top|left|right|bottom|position|display)\s*:/g)].map((m) => m[1]);
    expect(moved).toEqual([]);
  });

  it('sets, in each block, every surface token a theme has to decide', () => {
    const must = ['--bg0', '--bg1', '--text', '--mute', '--holo', '--holo-fill', '--sel', '--plate', '--tape-ink', '--rail', '--ground', '--btn', '--pri', '--lit'];
    for (const id of blocks) {
      const start = css.indexOf(`:root[data-theme="${id}"]{`);
      const block = css.slice(start, css.indexOf('\n}', start));
      for (const token of must) expect(block.includes(`${token}:`), `${id} ${token}`).toBe(true);
    }
  });
});

// The well colour is near black in every theme, pale ones included, so text on it must come from a dark set of
// tokens. The pale themes swap that set in for the recess classes (.dark, .well and so on); anything else painted
// with the well colour has to be one of them, or carry one, or its text is the page's dark ink on black.
describe('text on the well colour', () => {
  const recess = themesCss.match(/^:root:is\(([^)]+)\) :is\(([^)]+)\)\{([^}]+)\}/m)!;
  const pale = [...recess[1].matchAll(/data-theme="([^"]+)"/g)].map((m) => m[1]);
  const recessClasses = recess[2].split(',').map((c) => c.trim().replace(/^\./, ''));
  const hasRecess = (classes: string) => classes.split(/\s+/).some((c) => recessClasses.includes(c));
  const sources = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx'))
    .map((f) => ({ file: f, lines: readFileSync(join(dir, f), 'utf8').split(/\r?\n/) }));

  const token = (block: string, name: string) => block.match(new RegExp(`${name}:(#[0-9a-f]{3,6})\\b`))?.[1];
  const themeBlock = (id: string) => {
    if (id === DEFAULT_THEME) return base.slice(base.search(/^:root\{/m), base.indexOf('\n}', base.search(/^:root\{/m)));
    const start = css.indexOf(`:root[data-theme="${id}"]{`);
    return css.slice(start, css.indexOf('\n}', start));
  };
  const luminance = (hex: string) => {
    const h = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join('') : hex.slice(1);
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

  it('finds the pale themes and their recess classes', () => {
    expect(pale.length).toBeGreaterThan(0);
    expect(recessClasses).toContain('dark');
    for (const id of pale) expect(THEMES.some((t) => t.id === id), id).toBe(true);
  });

  it('is readable in every theme: text, dim and mute against the well', () => {
    for (const t of THEMES) {
      const own = themeBlock(t.id);
      const well = token(own, '--well')!;
      expect(well, `${t.id} --well`).toBeDefined();
      for (const name of ['--text', '--dim', '--mute']) {
        const ink = pale.includes(t.id) ? token(recess[3], name) : token(own, name);
        expect(ink, `${t.id} ${name}`).toBeDefined();
        expect(contrast(ink!, well), `${t.id} ${name} ${ink} on ${well}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('marks every class with a well background as a dark recess wherever it is used', () => {
    const classes = [...base.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\.([a-z][\w-]*)\{[^}]*background:var\(--well\)/g)].map((m) => m[1]);
    expect(classes).toContain('litchip');
    for (const cls of classes.filter((c) => !recessClasses.includes(c))) {
      const word = new RegExp(`(?<![\\w-])${cls}(?![\\w-])`);
      const uses = sources.flatMap((s) => s.lines.flatMap((line, i) =>
        [...line.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})/g)].map((m) => m[1] ?? m[2]).filter((c) => word.test(c)).map((c) => ({ at: `${s.file}:${i + 1}`, classes: c }))));
      expect(uses.length, `.${cls} is used somewhere`).toBeGreaterThan(0);
      for (const u of uses) expect(hasRecess(u.classes), `${u.at} className="${u.classes}" needs one of ${recessClasses.join(', ')}`).toBe(true);
    }
  });

  it('marks every element given a well background inline as a dark recess', () => {
    for (const s of sources) {
      s.lines.forEach((line, i) => {
        if (!/background: 'var\(--well\)'/.test(line)) return;
        const classes = line.match(/className="([^"]*)"/)?.[1] ?? '';
        expect(hasRecess(classes), `${s.file}:${i + 1} needs one of ${recessClasses.join(', ')}`).toBe(true);
      });
    }
  });
});

describe('the saved theme', () => {
  const dirs: string[] = [];
  const dir = () => { const d = mkdtempSync(join(tmpdir(), 'hw-theme-')); dirs.push(d); return d; };
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
  const other = THEMES.find((t) => t.id !== DEFAULT_THEME)!;

  it('is the default when nothing is saved', () => {
    expect(readTheme(dir()).id).toBe(DEFAULT_THEME);
  });

  it('comes back after saving', async () => {
    const d = dir();
    expect((await saveTheme(d, other.id)).id).toBe(other.id);
    expect(readTheme(d).id).toBe(other.id);
  });

  it('saves the default in place of an id it does not know', async () => {
    const d = dir();
    expect((await saveTheme(d, 'no-such-theme')).id).toBe(DEFAULT_THEME);
    expect(readTheme(d).id).toBe(DEFAULT_THEME);
  });

  it('is the default when the file is damaged or names a theme that is gone', () => {
    const d = dir();
    writeFileSync(join(d, 'appearance.json'), '{ not json');
    expect(readTheme(d).id).toBe(DEFAULT_THEME);
    writeFileSync(join(d, 'appearance.json'), JSON.stringify({ version: 1, theme: 'removed-theme' }));
    expect(readTheme(d).id).toBe(DEFAULT_THEME);
  });

  it('lets the development switch show a theme without saving it, and ignores a switch that names none', async () => {
    const d = dir();
    await saveTheme(d, DEFAULT_THEME);
    expect(readTheme(d, other.id).id).toBe(other.id);
    expect(readTheme(d).id).toBe(DEFAULT_THEME);
    expect(readTheme(d, 'no-such-theme').id).toBe(DEFAULT_THEME);
  });
});
