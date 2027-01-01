// What the assistant answers from and points at: the help pages built into the app (main/help.ts), and the parts of the
// pages it can ring (shared/appTools.ts). Both have to keep up with the site and the pages.

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { styleGuide } from '@hiltwright/core';
import { APP_GUIDE } from '../src/main/appGuide';
import { HELP_FOR, helpSections, readHelp, searchHelp } from '../src/main/help';
import { APP_PAGES, APP_PARTS, APP_TOOLS, APP_TOOL_WORDS, SHOW_ON, isAppPage, isAppTool, type AppPage } from '../src/shared/appTools';

const RENDERER = join(__dirname, '../src/renderer/src');
const DOCS = join(__dirname, '../../../site/content/docs');

describe('the help', () => {
  const doc = '---\ntitle: Presets\norder: 3\n---\nA preset is one setup. See [Fonts](/docs/fonts).\n\n![A picture](/shots/a.png)\n\n## Add a preset\n\nPress **Add a preset**.\n\n### Order\n\nDrag it.\n';

  it('is read as sections, without pictures and link addresses', () => {
    expect(helpSections('presets', doc)).toEqual([
      { page: 'presets', title: 'Presets', heading: '', text: 'A preset is one setup. See Fonts.' },
      { page: 'presets', title: 'Presets', heading: 'Add a preset', text: 'Press **Add a preset**.' },
      { page: 'presets', title: 'Presets', heading: 'Order', text: 'Drag it.' },
    ]);
    expect(helpSections('presets', doc.replace(/\n/g, '\r\n')).map((s) => s.heading)).toEqual(['', 'Add a preset', 'Order']);
  });

  it('finds the section on what was asked, the page the owner is on first', () => {
    const all = [...helpSections('presets', doc), { page: 'card', title: 'Card', heading: 'Order', text: 'Copy the fonts first.' }];
    expect(searchHelp(all, 'how do I add presets?')[0].heading).toBe('Add a preset');
    expect(searchHelp(all, 'what order?', 'card')[0].page).toBe('card');
    expect(searchHelp(all, 'zzz', 'presets')).toEqual([all[0]]);
    expect(searchHelp(all, 'zzz')).toEqual([]);
  });

  it('answers what owners ask, from the pages that ship', () => {
    for (const [question, page, says] of [
      ['How do I add a font I bought?', 'library', /zip|folder/i],
      ['My saber is plugged in but does not show up', 'armory', /## Troubleshooting › The saber is not detected/],
      ['Why does my saber not connect?', 'armory', /## Troubleshooting › The saber is not detected/],
      ['What does the assistant send to OpenAI?', 'settings', /OpenAI/],
      ['put my old firmware back', 'build', /› Backups and "Put back"/],
      ['Can I put my saber back the way it was?', 'build', /› Backups and "Put back"/],
      ['restore my old firmware', 'armory', /› Backups and "Put back"/],
      ['Windows asks for a driver', 'build', /› "Windows needs a driver"/],
      ['Why do some pads have a question mark?', 'wiring', /› Mark the soldered pads\n[\s\S]*question mark/],
      ['There is old solder on a pad nothing uses', 'wiring', /› Mark the soldered pads\n[\s\S]*leftover solder/],
      ['Can Hiltwright guess my wiring?', 'wiring', /^## Wiring › Let Hiltwright guess the wiring/],
      ['Is the guessed wiring right?', 'wiring', /› Let Hiltwright guess the wiring\n[\s\S]*check every pin with your installer/],
      ['What does Use this guess do?', 'wiring', /› Let Hiltwright guess the wiring\n[\s\S]*fills the wiring in/],
      ['Which LED pads usually power the main blade?', 'wiring', /LED 2 and LED 3, or LED 4 and LED 5/],
      ['The strips are chained on one data wire', 'wiring', /› Let Hiltwright guess the wiring/],
    ] as [string, AppPage, RegExp][]) {
      const r = readHelp(question, page);
      expect(r.ok, question).toBe(true); expect(r.text, question).toMatch(says);
      expect(r.text.length, question).toBeLessThan(8000);
    }
    expect(readHelp('What is a preset?', 'presets').text).toContain('The help on problems also has: Windows blocks the installer or the app; The saber is not detected;');
    expect(readHelp('  ', null).ok).toBe(false);
    expect(readHelp('qqqq zzzz', null).text).toMatch(/says nothing about that/);
  });

  it('has a page for every page of the app', () => {
    const there = readdirSync(DOCS).map((f) => f.replace(/\.md$/, ''));
    for (const p of Object.keys(APP_PAGES) as AppPage[]) expect(there, p).toContain(HELP_FOR[p]);
  });
});

describe('what the assistant can reach', () => {
  const source = readdirSync(RENDERER).filter((f) => /\.tsx$/.test(f)).map((f) => readFileSync(join(RENDERER, f), 'utf8')).join('\n');

  it('names only parts that are on the pages', () => {
    const names = new Set([...source.matchAll(/data-tour="([\w-]+)"/g)].map((m) => m[1]));
    // The sidebar's groups are named from their titles, as nav- and the title.
    for (const m of source.matchAll(/section: '(\w+)'/g)) names.add(`nav-${m[1].toLowerCase()}`);
    expect(source).toContain('data-tour={`nav-${');
    for (const part of Object.keys(APP_PARTS)) expect(names.has(part) || source.includes(`'${part}'`), part).toBe(true);
  });

  it('shows one thing at a time only on pages that mark it', () => {
    const at: Record<AppPage, string> = { armory: 'App', wiring: 'Wiring', fonts: 'FontChoice', presets: 'Presets', display: 'Display', card: 'Fonts', build: 'Build', 'live-presets': 'Presets', diag: 'Diagnostics', 'live-card': 'Fonts', looks: 'Looks', editor: 'StyleEditor', library: 'FontLibrary', visualizers: 'Visualizers', 'viz-editor': 'VisualizerEditor', contributors: 'Contributors', demo: 'Demo', settings: 'Settings', about: 'About' };
    for (const [what, pages] of Object.entries(SHOW_ON)) for (const page of pages) expect(readFileSync(join(RENDERER, `${at[page]}.tsx`), 'utf8'), `${what} on ${page}`).toContain(`itemOf('${what}', `);
  });

  it('is every page of the shell, and no other', () => {
    const type = /type Page = ([^;]+);/.exec(readFileSync(join(RENDERER, 'App.tsx'), 'utf8'))![1];
    expect([...type.matchAll(/'([\w-]+)'/g)].map((m) => m[1]).sort()).toEqual(Object.keys(APP_PAGES).sort());
  });

  it('comes in strict schemas, with words for the owner', () => {
    const check = (s: Record<string, unknown>, at: string) => {
      if (s.type === 'object') {
        expect(s.additionalProperties, at).toBe(false);
        expect(Object.keys(s.properties as object).sort(), at).toEqual([...(s.required as string[])].sort());
        for (const [k, v] of Object.entries(s.properties as Record<string, Record<string, unknown>>)) check(v, `${at}.${k}`);
      }
      if (s.type === 'array') check(s.items as Record<string, unknown>, `${at}[]`);
    };
    for (const t of APP_TOOLS) { check(t.parameters, t.name); expect(APP_TOOL_WORDS[t.name]).toBeTruthy(); }
    expect(Object.keys(APP_TOOL_WORDS).sort()).toEqual(APP_TOOLS.map((t) => t.name).sort());
    expect([isAppTool('go_to'), isAppTool('toString'), isAppPage('build'), isAppPage('constructor')]).toEqual([true, false, true, false]);
  });

  // The owner's own steps. A tool added for one of these has to be argued for here first.
  it('is none of the steps that stay the owner\'s', () => {
    expect(APP_TOOLS.map((t) => t.name)).toEqual(['go_to', 'show', 'point_at', 'read_page', 'look_up', 'choose_fonts', 'change_presets', 'put_style', 'open_style', 'save_style', 'change_saber', 'adjust_saber', 'change_app']);
    const actions = readFileSync(join(RENDERER, 'assistantActions.ts'), 'utf8');
    // Everything it asks of main and of the saber, by name: nothing here builds, installs, restores, deletes or confirms.
    const uses = (what: string) => [...new Set([...actions.matchAll(new RegExp(`\\b${what}\\.([\\w.]+)\\(`, 'g'))].map((m) => m[1]))].sort();
    expect(uses('api\\(\\)')).toEqual(['build.preview', 'library.rename', 'looks.list']);
    expect(uses('board')).toEqual(['choosePreset', 'deletePreset', 'duplicatePreset', 'editPreset', 'library.find', 'library.map', 'library.some', 'movePreset', 'planSaber', 'plugged.some', 'refreshLibrary', 'renameSaber', 'send', 'setPresetStyles', 'switchTo', 'updateSaber']);
    expect(actions).not.toMatch(/window\.hiltwright(?!;)|wiringConfirm|WiringConfirm|wiringReference|boardFrom/);
  });
});

describe('what the assistant is told', () => {
  it('has the pages of the app, and leaves how styles are made to the guide for that', () => {
    expect(APP_GUIDE).not.toContain(styleGuide());
    for (const name of ['Armory', 'Install', 'Live', 'Workshop']) expect(APP_GUIDE).toContain(name);
  });

  it('leaves the soldered pads and a guessed wiring to the owner', () => {
    expect(APP_GUIDE).toMatch(/no way to confirm the wiring, set pins, mark a soldered pad, use a guessed wiring/);
    expect(APP_GUIDE).toMatch(/never call a guess right, and never work out a wiring from the marks yourself/);
  });
});
