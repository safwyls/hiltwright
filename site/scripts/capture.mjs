// Takes the site's screenshots from the app's own guided tour, and writes the tour's words beside them.
//
//   npm run capture                   (in site/; needs the workspace installed at the repo root: npm ci)
//   npm run capture -- --assistant    (only the picture of the assistant)
//   npm run capture -- --steps 10-13  (only the pictures of these tour steps, here Wiring's)
//
// Writes site/assets/shots/tour-NN.png (each tour step, with its card), clean-NN.png (the same page with the tour
// hidden, for the steps listed in CLEAN), wiring-guess.png and wiring-marks.png (the soldered pads, after Wiring's last
// step), display-set.png and viz-editor-set.png (a display that is set up, and one of our visualizers in the editor),
// site/assets/themes/<theme>.jpg and site/data/themes.json (the Styles page in every theme, and the themes' names) and
// site/data/tour.json (chapters, titles and text, from tourSteps.ts).
//
// It runs the app in development mode with the main process's development aids, as apps/desktop/scripts/shots.mjs
// does. It never reaches a board or a real card: HILTWRIGHT_NO_BOARD is always set (the script stops if it cannot
// be), and the app's data folder, font library and card are made-up folders under the OS temp folder.

import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const site = resolve(here, '..');
const root = resolve(site, '..');
const desktop = join(root, 'apps/desktop');
const outDir = join(site, 'assets/shots');
const W = 1480, H = 980;

// Steps (counted from 1) that are also photographed without the tour over them.
const CLEAN = [7, 11, 14, 16, 20, 23, 24, 28, 29, 30, 34, 36, 39, 41, 44, 45, 47, 48, 49, 51, 52];
// The step photographed once in every theme, for the home page's hero: the Styles page, a grid of lit blades on the
// theme's own painting and cards. (The Demo room's dark 3D scene covered most of the page, so the themes looked alike.)
const THEME_STEP = 34;
// The theme the assistant's picture is taken in.
const ASSISTANT_THEME = 'original';
// Steps photographed for the promo pages' feature rows, and the theme each is taken in.
const FEATURE = { 7: 'kashyyyk', 11: 'hull', 14: 'hoth', 16: 'coruscant', 23: 'ronin', 24: 'naboo', 28: 'original', 29: 'hull', 34: 'ninth', 36: 'hoth', 39: 'station', 41: 'crait', 44: 'naboo', 45: 'coruscant', 48: 'crait' };

// Wiring's last step. The soldered pads are photographed after it, on the tour's example saber.
const PADS_STEP = 13;
// Display's step and the Visualizer editor's. The tour's example saber has no screen and the tour saves nothing, so a
// display that is set up, and a visualizer with more to it, are photographed in a run of their own, in these themes.
const DISPLAY_STEP = 21, DISPLAY_THEME = 'kashyyyk';
const VIZ_EDITOR_STEP = 46, VIZ_EDITOR_THEME = 'ronin';
// --steps 10-13: only what is taken on these steps. The rest of the site's pictures stay as they are.
const range = process.argv.includes('--steps') ? /^(\d+)(?:-(\d+))?$/.exec(process.argv[process.argv.indexOf('--steps') + 1] ?? '') : null;
if (process.argv.includes('--steps') && !range) { console.error('Usage: --steps <first>[-<last>]'); process.exit(2); }
const taken = (k) => !range || (k >= Number(range[1]) && k <= Number(range[2] ?? range[1]));

// The tour's words: tourSteps.ts only imports a type, so Node can load it with its types stripped.
const { TOUR } = await import(pathToFileURL(join(desktop, 'src/renderer/src/tourSteps.ts')).href);
const { latestFull, versionOf } = await import(pathToFileURL(join(root, 'scripts/release/lib.mjs')).href);
const { tagsIn } = await import(pathToFileURL(join(root, 'scripts/release/git.mjs')).href);
const pad = (n) => String(n).padStart(2, '0');
let n = 0;
const chapters = TOUR.map((c) => ({ id: c.id, name: c.name, page: c.page, steps: c.steps.map((s) => ({ n: ++n, title: s.title, text: s.text, shot: `tour-${pad(n)}.png` })) }));
const COUNT = n;
mkdirSync(join(site, 'data'), { recursive: true });
writeFileSync(join(site, 'data/tour.json'), JSON.stringify({ chapters, clean: CLEAN }, null, 2) + '\n');
console.log(`tour.json: ${chapters.length} chapters, ${COUNT} steps`);
if (process.argv.includes('--words')) process.exit(0);

// Fixtures: a font library and a card with made-up fonts, and an empty data folder.
function wav(seconds = 0.1) {
  const data = Buffer.alloc(Math.round(44100 * 2 * seconds));
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(44100, 24);
  h.writeUInt32LE(88200, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}
const SOUNDS = ['hum01', 'hum02', 'out01', 'out02', 'in01', 'in02', 'clsh01', 'clsh02', 'clsh03', 'blst01', 'blst02', 'swng01', 'swng02', 'swng03', 'swng04', 'lock01', 'boot01', 'font01', 'force01', 'stab01', 'swingh01', 'swingl01', 'drag01', 'melt01'];
function makeFont(dir, name) {
  const d = join(dir, name);
  mkdirSync(d, { recursive: true });
  for (const s of SOUNDS) writeFileSync(join(d, `${s}.wav`), wav(s.startsWith('hum') ? 0.4 : 0.1));
  writeFileSync(join(d, 'config.ini'), 'humstart=300\n');
}
const base = mkdtempSync(join(tmpdir(), 'hiltwright-site-'));
const userData = join(base, 'userData'), fontLibrary = join(base, 'fontlibrary'), card = join(base, 'card');
for (const d of [userData, fontLibrary, card]) mkdirSync(d, { recursive: true });
const fonts = ['Ember_Vault', 'Glacier_Hum', 'Iron_Monk', 'Night_Orchard', 'Signal_Fire', 'Tidewalker', 'Old_Republic_Radio', 'Quiet_Storm', 'Brass_Lantern', 'Violet_Hour'];
const makers = ['Kyberphonic', 'Greyscale Audio', 'Shadowfoil', '', 'Kyberphonic', 'Greyscale Audio', '', 'Shadowfoil', '', 'Kyberphonic'];
const index = { version: 1, fonts: {}, makers: {} };
fonts.forEach((f, i) => {
  makeFont(fontLibrary, f);
  index.fonts[f] = { name: f.replace(/_/g, ' '), maker: makers[i], notes: i % 4 === 0 ? 'Swings are quiet; turn the volume up a notch.' : '', added: `2026-10-0${1 + (i % 9)}T10:00:00.000Z` };
});
writeFileSync(join(fontLibrary, 'hiltwright-fonts.json'), JSON.stringify(index));
fonts.slice(0, 7).forEach((f) => makeFont(card, f));
// The example saber's own fonts and a version 2 voice pack, so the card shown beside it reads as its card.
for (const f of ['SmthJedi', 'SmthGrey', 'SmthFuzz', 'RgueCmdr', 'TeensySF', 'TthCrstl']) makeFont(card, f);
mkdirSync(join(card, 'common', 'mnum'), { recursive: true });
writeFileSync(join(card, 'common', 'voicepack.ini'), 'voice_pack_version=2\n');
for (let i = 1; i <= 3; i++) writeFileSync(join(card, 'common', 'mnum', `mnum${i}.wav`), wav(0.2));
mkdirSync(join(card, 'tracks'), { recursive: true });
for (const t of ['duel.wav', 'march.wav', 'sunset.wav']) writeFileSync(join(card, 'tracks', t), wav(1));
writeFileSync(join(card, 'presets.ini'), '');

const env = { ...process.env, HILTWRIGHT_NO_BOARD: '1', HILTWRIGHT_OFFSCREEN: '1', HILTWRIGHT_USER_DATA: userData, HILTWRIGHT_FONT_LIBRARY: fontLibrary, HILTWRIGHT_SD_ROOT: card, HILTWRIGHT_W: String(W), HILTWRIGHT_H: String(H), HILTWRIGHT_PAGE: 'armory' };
delete env.ELECTRON_RUN_AS_NODE;
if (env.HILTWRIGHT_NO_BOARD !== '1') { console.error('Could not set HILTWRIGHT_NO_BOARD. Not starting the app.'); process.exit(1); }

const HIDE = "(() => { if (!document.getElementById('site-hide')) { const s = document.createElement('style'); s.id = 'site-hide'; s.textContent = '.site-clean .tour{visibility:hidden!important}.site-clean .top button:disabled{opacity:1!important}'; document.head.appendChild(s); } })();";
// No picture may show this computer's folders (they carry the account's name): wherever the made-up data folder's
// path is on the page, it is shown as a neutral one. Every step waits, then cleans, then is photographed.
const NEUTRAL = 'D:\\Sabers';
// The made-up card is a plain folder, so the app marks it as a developer's stand-in and cannot read its size or
// format. In the pictures it reads as the example card it stands for. So does the pretend port of the display's run.
const EXAMPLE_CARD = [[' (dev override)', ''], ['— free of —', '14.2 GB free of 29.7 GB'], ['format not reported', 'FAT32'], ['FAKE', 'Example']];
// A copy run from source has the version in package.json, which only a release build sets. The pictures show the newest
// full release's, as the rest of the site does.
const newest = latestFull(tagsIn(root));
if (newest) EXAMPLE_CARD.push([JSON.parse(readFileSync(join(desktop, 'package.json'), 'utf8')).version, versionOf(newest)]);
const SCRUB = `(() => { const swap = (s) => { let out = s; for (const from of ${JSON.stringify([base, base.replace(/\\/g, '/')])}) out = out.split(from).join(${JSON.stringify(NEUTRAL)}); for (const [a, b] of ${JSON.stringify(EXAMPLE_CARD)}) out = out.split(a).join(b); return out; }; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode());) { const t = swap(n.nodeValue); if (t !== n.nodeValue) n.nodeValue = t; } for (const el of document.querySelectorAll('input,[title]')) { if (el.value && swap(el.value) !== el.value) el.value = swap(el.value); if (el.title && swap(el.title) !== el.title) el.title = swap(el.title); } })();`;
const step = (statements, wait = 450) => `(async () => { ${statements}; await new Promise((r) => setTimeout(r, ${wait})); ${SCRUB} })()`;
const shots = [];
for (let k = 1; k <= COUNT; k++) {
  if (!taken(k)) continue;
  shots.push({ file: join(outDir, `tour-${pad(k)}.png`), js: step(`${HIDE} document.documentElement.classList.remove('site-clean'); window.hiltwrightTour(${k - 1})`) });
  if (CLEAN.includes(k)) shots.push({ file: join(outDir, `clean-${pad(k)}.png`), js: step("document.documentElement.classList.add('site-clean')", 300) });
}
// The same Styles page in every theme, for the theme stage on the home page: site/assets/themes/<id>.jpg. The walkthrough
// above is taken in the default theme; the app is put back to it afterwards.
const { THEMES, DEFAULT_THEME } = await import(pathToFileURL(join(desktop, 'src/shared/themes.ts')).href);
const themeDir = join(site, 'assets/themes');
if (taken(THEME_STEP)) for (const t of THEMES) {
  shots.push({ file: join(themeDir, `${t.id}.jpg`), js: step(`${HIDE} document.documentElement.classList.add('site-clean'); window.hiltwrightTheme(${JSON.stringify(t.id)}); window.hiltwrightTour(${THEME_STEP - 1})`, 900) });
}
// The pictures beside the promo pages' feature rows: each page of the app in a different theme, so the site shows
// all of them. site/assets/feature/<step>.jpg, and which theme each is in.
const featureDir = join(site, 'assets/feature');
for (const [n, theme] of Object.entries(FEATURE)) {
  if (!THEMES.some((t) => t.id === theme)) { console.error(`FEATURE: no theme "${theme}"`); process.exit(1); }
  if (taken(Number(n))) shots.push({ file: join(featureDir, `${pad(Number(n))}.jpg`), js: step(`${HIDE} document.documentElement.classList.add('site-clean'); window.hiltwrightTheme(${JSON.stringify(theme)}); window.hiltwrightTour(${Number(n) - 1})`, 900) });
}
mkdirSync(featureDir, { recursive: true });
writeFileSync(join(site, 'data/feature.json'), JSON.stringify(Object.fromEntries([...Object.entries(FEATURE).map(([n, id]) => [pad(Number(n)), id]), ['display', DISPLAY_THEME], ['vizeditor', VIZ_EDITOR_THEME], ['assistant', ASSISTANT_THEME]].map(([n, id]) => [n, { id, name: THEMES.find((t) => t.id === id).name }])), null, 2) + '\n');
// What the snippets below need: something to press, by its words, and a wait until something is on the page.
const HELP = `const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const find = (sel, words) => [...document.querySelectorAll(sel)].find((e) => !words || e.textContent.trim().toLowerCase().includes(words));
  const until = async (sel, words) => { for (let i = 0; i < 80; i++) { const e = find(sel, words); if (e) return e; await sleep(150); } throw new Error('never came: ' + sel + ' ' + (words ?? '')); };
  const press = async (sel, words) => { (await until(sel, words)).click(); await sleep(500); };`;
// The soldered pads, for the Wiring help page. The example's accent is entered on LED 5 and its solder is on LED 6, so
// there is something to point out: the dialog with its guess, then the page with the wiring kept. After the pictures
// above, since the marks stay on the example saber.
const SOLDER = ['bladePin', 'bladePowerPin2', 'bladePowerPin3', 'bladePowerPin6', 'powerButtonPin', 'auxPin', 'BATT +'];
if (taken(PADS_STEP)) shots.push(
  { file: join(outDir, 'wiring-guess.png'), js: step(`${HIDE} ${HELP} document.documentElement.classList.add('site-clean'); window.hiltwrightTheme(${JSON.stringify(DEFAULT_THEME)}); await window.hiltwrightTour(${PADS_STEP - 1}); await press('button', 'soldered pads'); for (const p of ${JSON.stringify(SOLDER)}) { (await until('[role=dialog] [data-pad="' + p + '"]')).dispatchEvent(new MouseEvent('click', { bubbles: true })); await sleep(120); } document.activeElement?.blur()`, 700) },
  { file: join(outDir, 'wiring-marks.png'), js: step(`${HELP} await press('[role=dialog] button', 'keep my wiring'); document.activeElement?.blur()`, 700) },
);
// The display, set up, in a run of its own on a made-up saber: with the set of pictures a new display starts with and one
// of ours that shows the preset's name. Then one of our fuller visualizers in the editor, with an element picked. Each
// is taken twice: a PNG for its help page, and a JPEG in its own theme for its feature row.
const screens = [];
const inTheme = (theme) => `window.hiltwrightTheme(${JSON.stringify(theme)})`;
// Shuffled name is readable from 1.6 to 2.6 seconds in, then dark until it plays again. This waits for it to start over,
// then until the name will be up when the picture is taken (the app takes it about half a second after the script ends).
const NAME_UP = `const dots = document.querySelector('.moment.one canvas'); const lit = () => { const d = dots.getContext('2d').getImageData(0, 0, dots.width, dots.height).data; for (let i = 0; i < d.length; i += 4) if (d[i] > 180) return true; return false; };
  const turns = async (on) => { for (let i = 0; i < 150; i++) { if (lit() === on) return; await sleep(40); } throw new Error('the preset names never played'); };
  await turns(false); await turns(true); await sleep(1350)`;
if (taken(DISPLAY_STEP)) screens.push(
  { file: join(outDir, 'display-set.png'), js: step(`${HELP} ${inTheme(DEFAULT_THEME)}; window.hiltwrightGoto('fake:display'); await press('button', 'add this display'); await press('button.moment', 'preset change'); await press('[data-tour=display-pick] .vizcard', 'shuffled name'); document.activeElement?.blur(); await sleep(600); ${NAME_UP}`, 50) },
  { file: join(featureDir, 'display.jpg'), js: step(`${HELP} ${inTheme(DISPLAY_THEME)}; await sleep(600); ${NAME_UP}`, 50) },
);
if (taken(VIZ_EDITOR_STEP)) screens.push(
  { file: join(outDir, 'viz-editor-set.png'), js: step(`${HELP} ${inTheme(DEFAULT_THEME)}; window.hiltwrightGoto('fake:visualizers'); await press('[data-tour=viz-grid] .vizcard', 'long watch'); await press('[data-tour=viz-detail] button', 'edit a copy'); await press('.vname'); if (!document.querySelector('input[aria-label="Name"]').value.includes('Long watch')) throw new Error('the editor has another visualizer open'); document.activeElement?.blur()`, 1200) },
  { file: join(featureDir, 'vizeditor.jpg'), js: step(inTheme(VIZ_EDITOR_THEME), 1200) },
);
// The assistant, last, since the style it makes is saved: site/assets/feature/assistant.jpg. The words are from a real
// chat with ChatGPT, played again by the tests' stand-in for OpenAI on this computer, so there is no account and nothing
// is sent anywhere. The app builds the style itself, from the parts the reply describes.
const { FakeOpenAi, call, message } = await import(pathToFileURL(join(desktop, 'test/fakeOpenAi.ts')).href);
const openai = await new FakeOpenAi().start();
openai.models = openai.models.slice(0, 1); // one model, so the made-up names of the stand-in's are not on the page
const part = (name, id, colours, more = {}) => ({ part: id, colours, pace: null, size: null, strength: null, at: null, follows: null, instead_of: null, name, ...more });
openai.replies = [
  { items: [call('build_style', { start: null, change: [], replace: false, bare: false, scene: 'idle', show_code: false, parts: [
    part('Stellar embers', 'embers', ['#ff2a00', '#ff7a00']), part('Golden core', 'core', ['#ffb800'], { pace: 45, size: 150 }), part('Solar flares', 'swing_streaks', ['#ffc040']),
    part('Supernova', 'clash_flash', ['#ffffff']), part('Shockwave', 'clash_rings', ['#ffd890']), part('Core ignition', 'from_middle', null),
  ] })] },
  { items: [call('propose_style', { code: null, name: 'Dying Star', layer_names: [], new_style: true, summary: 'A golden core pulses inside a red-orange blade, flares streak toward the tip on swings, and clashes erupt in a white supernova.' })] },
  { items: [message(`I’ve created Dying Star, inspired by a red giant on the verge of going supernova.

- A slowly pulsing red-orange blade with a swollen golden core.
- Flickering stellar embers and solar flares when you swing.
- A brilliant white supernova on clash, followed by an expanding shockwave.
- Ignition from the centre outward, collapsing back into the core on retraction.

Dying Star is open in the Style editor, ready to save.`)] },
];
env.HILTWRIGHT_FAKE_OPENAI = openai.origin;
const assistant = [
  `find('.tour button', 'end the tour')?.click(); window.hiltwrightGoto('demo'); await sleep(1500); await press('.top button', 'assistant'); await press('.assistfoot button', 'continue with chatgpt'); await until('.assistfoot textarea'); await sleep(500); if (find('#chatgpt-welcome')) await press('.dialog button', 'got it')`,
  `const box = find('.assistfoot textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, 'make me a saber that looks like a dying star'); box.dispatchEvent(new Event('input', { bubbles: true })); await sleep(150); await press('.assistfoot button', 'send'); await until('.assistlog > *', 'ready to save'); await sleep(900); await press('button', 'save as a style')`,
  `window.hiltwrightTheme(${JSON.stringify(ASSISTANT_THEME)}); window.hiltwrightGoto('demo'); await sleep(2500); await press('[aria-label="Saber panel"] [role=tab]', 'blade'); await press('button[role=combobox][aria-label="Style"]'); await press('[role=option]', 'dying star'); await sleep(3500)`,
].map((js, i, all) => ({ file: i === all.length - 1 ? join(featureDir, 'assistant.jpg') : join(base, `assistant-${i}.png`), js: step(`${HELP} ${js}`) }));
if (process.argv.includes('--assistant')) shots.length = 0;
if (!range) shots.push(...assistant);
shots.push({ file: join(base, 'reset.png'), js: `window.hiltwrightTheme(${JSON.stringify(DEFAULT_THEME)})` });
writeFileSync(join(site, 'data/themes.json'), JSON.stringify(THEMES.map((t) => ({ id: t.id, name: t.name, about: t.about, accent: t.swatch[2] })), null, 2) + '\n');
mkdirSync(outDir, { recursive: true });
mkdirSync(themeDir, { recursive: true });

// The saber the display is set up on: the tour's example again, in a data folder of its own. The tour's run does not see
// it, so the Armory's pictures list the tour's example alone.
const screenData = join(base, 'screenData');
mkdirSync(screenData, { recursive: true });
const AT = '2026-11-01T18:00:00.000Z';
const presets = [['Jedi', 'SmthJedi', 'hw_aurora'], ['Grey', 'SmthGrey', 'hw_hum'], ['Fuzz', 'SmthFuzz', 'hw_unstable'], ['Rogue', 'RgueCmdr', 'hw_lava'], ['Teensy', 'TeensySF', 'hw_pulse'], ['Crystal', 'TthCrstl', 'hw_film']]
  .map(([name, font, look]) => ({ name, font: `${font};common`, track: '', look }));
writeFileSync(join(screenData, 'library.json'), JSON.stringify({ version: 1, sabers: [{
  id: 'site-example', name: 'Example saber', firstSeen: AT, lastSeen: AT,
  identity: { usbSerial: 'EXAMPLE', configName: 'config/hiltwright_example_saber.h', version: 'v8.10 hiltwright', prop: 'fett263', buttons: 2, installed: 'Nov 1 2026 18:00:00', pixelBlades: [132], bladeConfig: 0 },
  presets: presets.map(({ look: _look, ...p }, i) => ({ ...p, styles: [`builtin ${i} 1`], variation: 0 })),
  fonts: ['common', 'SmthJedi', 'SmthGrey', 'SmthFuzz', 'RgueCmdr', 'TeensySF', 'TthCrstl'], tracks: [],
  model: {
    name: 'hiltwright_example_saber', board: 'V2', boardFrom: 'firmware', buttons: 2, prop: 'fett263', looks: [], generator: 'hiltwright site',
    blades: [{ id: 'b1', role: 'main', type: 'pixel', pixels: 132, order: 'GRB', extra: [], leds: [], parallel: 1, wiring: { kind: 'own', dataPin: 'bladePin', powerPins: ['bladePowerPin2', 'bladePowerPin3'] } }],
    presets: presets.map(({ look, ...p }) => ({ ...p, looks: [look] })),
  },
}] }));

// Starts the app, takes one list of pictures, and closes the app again.
const take = (list, more = {}) => new Promise((done) => {
  const child = spawn(process.execPath, [join(root, 'node_modules/electron-vite/bin/electron-vite.js'), 'dev'], { cwd: desktop, env: { ...env, ...more, HILTWRIGHT_SHOTS: JSON.stringify(list) } });
  let log = '', over = false;
  const finish = (ended) => {
    if (over) return; over = true;
    clearTimeout(limit);
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); else child.kill('SIGKILL');
    const count = (log.match(/\[main\] screenshot /g) ?? []).length, lines = log.split('\n');
    console.log(ended ? `${count} screenshots in ${outDir}` : `FAILED after ${count} screenshots\n${lines.slice(-15).join('\n')}`);
    for (const l of lines) if (/screenshot script failed|\[tour\] (refused|not )/.test(l)) console.log('  ' + l.trim());
    // A picture whose steps failed shows the wrong page, so the whole run counts as failed.
    setTimeout(() => done(ended && !log.includes('screenshot script failed')), 1200);
  };
  const limit = setTimeout(() => finish(false), 600000);
  const onData = (d) => { log += d; if (log.includes('[main] screenshots done')) finish(true); };
  child.stdout.on('data', onData); child.stderr.on('data', onData);
  child.on('exit', () => finish(log.includes('[main] screenshots done')));
});
let good = await take(shots);
if (screens.length && !process.argv.includes('--assistant')) good = (await take(screens, { HILTWRIGHT_USER_DATA: screenData })) && good;
rmSync(base, { recursive: true, force: true });
void openai.stop();
setTimeout(() => process.exit(good ? 0 : 1), 200);
