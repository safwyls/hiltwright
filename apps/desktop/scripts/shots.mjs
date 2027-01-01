// Offscreen screenshots of every page at the default and the minimum window size, for checking layouts (layout-fit).
//
//   npm run shots -w @hiltwright/desktop -- <folder> [page ...]
//
// Writes <folder>/<page>-<width>x<height>.png. The guided tour: `tour` takes every step in one run per window size
// (tour-01-<size>.png and on), `tour-<n>` one step, `tour-offer` the first-launch offer, and `tour-entry-side` and
// `tour-entry-top` the two places it starts from. Each tour step's placement is printed from the run log. It uses the development aids of the main process (HILTWRIGHT_OFFSCREEN,
// HILTWRIGHT_W, HILTWRIGHT_H, HILTWRIGHT_SHOT, HILTWRIGHT_PAGE=fake:<page>), so it runs the app in development mode.
//
// It never reaches a board or a real card: HILTWRIGHT_NO_BOARD is always set (and the script stops if it cannot be),
// the app's data folder, font library and card are all fixture folders made under the OS temp folder, and nothing
// of the owner's is read.

import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const desktop = resolve(here, '..');

const SIZES = [{ w: 1480, h: 980 }, { w: 1180, h: 700 }];

const outDir = process.argv[2];
if (!outDir) { console.error('Usage: npm run shots -w @hiltwright/desktop -- <folder> [page ...]'); process.exit(2); }

// The pages, read from the app's own list so a new page is photographed without touching this script.
const appSource = readFileSync(join(desktop, 'src/renderer/src/App.tsx'), 'utf8');
const typeLine = /^type Page = ([^;]+);/m.exec(appSource);
const allPages = typeLine ? [...typeLine[1].matchAll(/'([a-z-]+)'/g)].map((m) => m[1]) : [];
if (!allPages.length) { console.error('Could not read the page ids from App.tsx.'); process.exit(2); }
const wanted = process.argv.slice(3);

// Extra states of a page (a toggle open, a dialog showing, a tab picked), each a snippet run in the page before the
// shot. They are photographed too when no page or state is named: <folder>/<state>-<width>x<height>.png.
const sleep = 'const sleep = (ms) => new Promise((r) => setTimeout(r, ms));';
const click = "const click = (sel, text) => { const e = [...document.querySelectorAll(sel)].find((x) => !text || x.textContent.trim().toLowerCase().includes(text.toLowerCase())); if (!e) throw new Error('not found: ' + sel + ' ' + text); e.click(); return e; };";
const typeInto = "const typeInto = (el, v) => { const set = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set; set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };";
const run = (body) => `(async () => { ${sleep} ${click} ${typeInto} ${body} })()`;
// A style of the owner's own, made and saved in the editor and then picked on Styles.
const YOURS = "typeInto(document.querySelector('input[aria-label=\"Style name\"]') ?? document.querySelector('main input, .edhead input'), 'Night watch'); await sleep(300); click('button', 'save as a style'); await sleep(900); window.hiltwrightGoto('fake:looks'); await sleep(1200); click('button, li, [role=button]', 'Night watch'); await sleep(700);";
const COLOURS = (blade, drag) => `const c = [...document.querySelectorAll('input[type=color][aria-label="Colour"]')]; typeInto(c[1], '${drag}'); await sleep(100); typeInto(c.at(-1), '${blade}'); await sleep(900); click('button', 'drag'); await sleep(900); console.log('[shots] swatches: ' + [...document.querySelectorAll('input[type=color]')].map((i) => i.value + ' = ' + i.dataset.led).join(', '));`;
// The fixture card made the fixture saber's own, and the page opened again, so Install › Fonts knows what is on it.
const CARD_SERIAL = '1A2B3C4D';
const OWN_CARD = `await window.hiltwright.library.linkCard('fixture0001', { serial: '${CARD_SERIAL}', label: 'FIXTURE' }); window.hiltwrightGoto('fake:armory'); await sleep(500); window.hiltwrightGoto('fake:fonts'); await sleep(2500); `;
const STATES = {
  'settings-tab-appearance': { page: 'settings', js: run("click('[role=tab]', 'appearance'); await sleep(300);") },
  'settings-tab-assistant': { page: 'settings', js: run("click('[role=tab]', 'assistant'); await sleep(500);") },
  'armory-remove': { page: 'armory', js: run("click('button[aria-label=\"Remove Spare Saber\"]'); await sleep(700);") },
  'about-licence': { page: 'about', js: run("click('button', 'show the licence'); await sleep(900);") },
  'about-notices': { page: 'about', js: run("click('button', 'show the third-party notices'); await sleep(900);") },
  'looks-tree': { page: 'looks', js: run("click('button, li, [role=button]', 'Trimmed tree'); await sleep(2500);") },
  'looks-battery': { page: 'looks', js: run("click('button, li, [role=button]', 'Battery gauge'); await sleep(500);") },
  'looks-yours': { page: 'editor', js: run(`${YOURS}`) },
  'looks-yours-remove': { page: 'editor', js: run(`${YOURS} click('button', 'remove from library'); await sleep(500);`) },
  'looks-paste': { page: 'looks', js: run("click('button', 'paste style code'); await sleep(500);") },
  'presets-sets': { page: 'presets', js: run("click('[role=tab]', 'sets'); await sleep(400);") },
  'presets-history': { page: 'presets', js: run("click('[role=tab]', 'history'); await sleep(600);") },
  // Picked colours beside the blade they give: a green blade with an orange drag held, and a dark red one with a violet drag.
  'editor-colours': { page: 'editor', js: run(COLOURS('#20c060', '#ff7800')) },
  'editor-colours-dark': { page: 'editor', js: run(COLOURS('#8b0000', '#8040ff')) },
  'editor-full': { page: 'editor', js: run("click('[role=tab]', 'full'); await sleep(700);") },
  'editor-add': { page: 'editor', js: run("click('[role=tab]', 'full'); await sleep(700); click('button', 'add'); await sleep(500);") },
  'editor-add-base': { page: 'editor', js: run("click('[role=tab]', 'full'); await sleep(700); click('button', 'add'); await sleep(500); click('button', 'base blade'); await sleep(400);") },
  'editor-add-scrolled': { page: 'editor', js: run("click('[role=tab]', 'full'); await sleep(700); click('button', 'add'); await sleep(500); click('button', 'base blade'); await sleep(300); document.querySelector('[data-part=\"ripple\"]').scrollIntoView({ block: 'center' }); await sleep(400);") },
  'editor-add-power': { page: 'editor', js: run("click('[role=tab]', 'full'); await sleep(700); click('button', 'add'); await sleep(500); click('button', 'on & off'); await sleep(400);") },
  // A light for before ignition and one for after retraction: on their cards in Simple, and over the ignition in Full.
  'editor-dark': { page: 'editor', js: run("for (const [card, light] of [['Preon (before it lights)', 'Hilt glow'], ['Postoff (after it goes out)', 'Gun smoke']]) { click('button[role=combobox][aria-label=\"' + card + '\"]'); await sleep(300); click('[role=option]', light); await sleep(400); } document.querySelector('button[role=combobox][aria-label=\"Postoff (after it goes out)\"]').scrollIntoView({ block: 'center' }); await sleep(500);") },
  'editor-dark-layers': { page: 'editor', js: run("click('[role=tab]', 'full'); await sleep(700); for (const part of ['cooling_hilt', 'charge_up']) { click('button', 'add'); await sleep(500); click('button', 'on & off'); await sleep(400); click('[data-part=\"' + part + '\"]'); await sleep(600); }") },
  'editor-dark-ahead': { page: 'editor', js: run("click('[role=tab]', 'full'); await sleep(700); click('button', 'add'); await sleep(500); click('button', 'on & off'); await sleep(400); click('[data-part=\"cooling_hilt\"]'); await sleep(600);") },
  'editor-dark-buried': { page: 'editor', js: run("click('button[aria-label=\"Paste a style\"]'); await sleep(400); typeInto(document.querySelector('textarea'), 'Layers<Blue,TransitionEffectL<TrConcat<TrInstant,AlphaL<White,Int<20000>>,TrFadeX<WavLen<EFFECT_PREON>>>,EFFECT_PREON>,ResponsiveClashL<White>,InOutTrL<TrWipe<300>,TrWipeIn<500>>>'); await sleep(200); click('label', 'author unknown'); await sleep(200); click('button', 'open it in the editor'); await sleep(800); click('.stack .li', 'preon'); await sleep(500);") },
  'editor-add-templates': { page: 'editor', js: run("click('[role=tab]', 'full'); await sleep(700); click('button', 'add'); await sleep(500); click('button', 'proffieos templates'); await sleep(400);") },
  'editor-add-search': { page: 'editor', js: run("click('[role=tab]', 'full'); await sleep(700); click('button', 'add'); await sleep(500); typeInto(document.querySelector('input[aria-label=\"Search layers\"]'), 'cutting through a door'); await sleep(500);") },
  'fonts-preset': { page: 'fonts', js: run("click('[role=tab]', 'preset fonts'); await sleep(500);") },
  'fonts-add': { page: 'fonts', js: run("click('[role=tab]', 'add a font'); await sleep(500);") },
  'fonts-tracks': { page: 'fonts', js: run("click('[role=tab]', 'tracks'); await sleep(500);") },
  'fonts-selected': { page: 'fonts', js: run("click('tbody tr:not(.grp)'); await sleep(400); click('[role=tab]', 'selected font'); await sleep(500);") },
  // In-app updates, each state pretended by HILTWRIGHT_UPDATE_STATE (development only; nothing reaches GitHub).
  // update-refused: the saber's card shared (the fake-shared aid), then Restart to update pressed.
  'update-available': { page: 'about', env: { HILTWRIGHT_UPDATE_STATE: 'available' }, js: run('await sleep(600);') },
  'update-mac': { page: 'about', env: { HILTWRIGHT_UPDATE_STATE: 'available:mac' }, js: run('await sleep(600);') },
  'update-downloading': { page: 'about', env: { HILTWRIGHT_UPDATE_STATE: 'downloading:42' }, js: run('await sleep(600);') },
  'update-ready': { page: 'about', env: { HILTWRIGHT_UPDATE_STATE: 'ready' }, js: run('await sleep(600);') },
  'update-refused': { page: 'about', env: { HILTWRIGHT_UPDATE_STATE: 'ready' }, js: run("window.hiltwrightGoto('fake-shared:about'); await sleep(900); click('.panel button', 'restart to update'); await sleep(900); console.log('[updates] shot check: ' + (document.querySelector('[role=alert]')?.textContent ?? 'no refusal shown'));") },
  'update-failed': { page: 'about', env: { HILTWRIGHT_UPDATE_STATE: 'failed' }, js: run('await sleep(600);') },
  'update-latest': { page: 'about', env: { HILTWRIGHT_UPDATE_STATE: 'latest' }, js: run('await sleep(600);') },
  // The aux button moved onto Data 1, which the main blade holds: the pin lists, the pin table and the refusal.
  'wiring-button-pins': { page: 'wiring', js: run("click('button[aria-label=\"Aux button pin\"]'); await sleep(300); click('[role=option]', 'Data 1'); await sleep(600);") },
  // A latching power switch and a touch aux switch: the kind lists and the touch threshold field.
  'wiring-switch-kinds': { page: 'wiring', js: run("click('button[aria-label=\"Power switch kind\"]'); await sleep(300); click('[role=option]', 'Latching'); await sleep(500); click('button[aria-label=\"Aux switch kind\"]'); await sleep(300); click('[role=option]', 'Touch'); await sleep(600);") },
  // The Shadowfoil prop chosen, with its gestures open: SA22C's choices, and no preon.
  'wiring-sf24': { page: 'wiring', js: run("click('[role=combobox][aria-label=\"Prop file\"]'); await sleep(300); click('[role=option]', 'Shadowfoil SF24'); await sleep(500); click('.gopen'); await sleep(500);") },
  // Fonts already on the card: the list under the chosen ones, a used font's X, and backing up and removing, asked and done
  // (the fixture card loses its last font each time).
  'fonts-also-on-card': { page: 'fonts', js: run(OWN_CARD + "[...document.querySelectorAll('.listsec')].find((e) => e.textContent.includes('Also on the card')).scrollIntoView({ block: 'center' }); await sleep(300);") },
  'fonts-drop-used': { page: 'fonts', js: run("await sleep(1500); click('button[aria-label^=\"Remove Obi\"]'); await sleep(300);") },
  'fonts-remove-ask': { page: 'fonts', js: run(OWN_CARD + "click('button', 'back up and remove'); await sleep(300); click('[role=dialog] button', 'tick all'); await sleep(300);") },
  'card-remove-ask': { page: 'card', js: run("await sleep(1500); click('button', 'back up and remove'); await sleep(300); click('[role=dialog] button', 'not in use'); await sleep(300);") },
  'card-remove-done': { page: 'card', js: run("await sleep(1500); click('button', 'back up and remove'); await sleep(300); [...document.querySelectorAll('[role=dialog] input[type=checkbox]')].at(-1).click(); await sleep(200); click('[role=dialog] button', 'back up and remove'); await sleep(2500);") },
  'card-font-picked': { page: 'live-card', js: run("await sleep(1500); click('tbody tr:not(.grp)'); await sleep(400);") },
  // Gestures opened, with a swing and a twist turned on: every choice the Fett263 prop has. The saber is kept between
  // window sizes, so a switch the last one turned on is left alone.
  'wiring-gestures-off': { page: 'wiring', js: run("click('.gopen'); await sleep(300); document.querySelector('.gcard').scrollIntoView(); await sleep(500);") },
  'wiring-gestures': { page: 'wiring', js: run("click('.gopen'); await sleep(300); for (const n of ['Swing to turn on', 'Twist to turn off']) { const s = document.querySelector('button[aria-label=\"' + n + '\"]'); if (s.getAttribute('aria-checked') === 'false') s.click(); await sleep(200); } document.querySelector('.gcard').scrollIntoView(); await sleep(500);") },
  'diag-reboot': { page: 'diag', js: run("const i = document.querySelector('input[placeholder=\"Type a command\"]'); i.focus(); typeInto(i, 'reboot'); await sleep(200); i.form.requestSubmit(); await sleep(600);") },
};
// The guided tour: its steps are counted from its words (src/renderer/src/tourSteps.ts: one `title:` per step; a test
// keeps that true). Each step is shown by the development aid hiltwrightTour(n), which waits until it is placed.
const tourSource = readFileSync(join(desktop, 'src/renderer/src/tourSteps.ts'), 'utf8');
const TOUR_COUNT = (tourSource.match(/^\s*title: '/gm) ?? []).length;
const pad = (n) => String(n).padStart(2, '0');
const tourJs = (n) => `window.hiltwrightTour(${n - 1})`;
for (let n = 1; n <= TOUR_COUNT; n++) STATES[`tour-${n}`] = { page: 'armory', js: tourJs(n), file: `tour-${pad(n)}` };
STATES['tour-offer'] = { page: 'armory', js: run("window.hiltwrightTourOffer(); await sleep(500);") };
STATES['tour-entry-side'] = { page: 'armory', js: run("document.querySelector('[data-tour=\"side-tour\"]').focus(); await sleep(300);") };
STATES['tour-entry-top'] = { page: 'presets', js: run("document.querySelector('[data-tour=\"top-tour\"]').focus(); await sleep(300);") };
// Started from Presets: a write tried during the tour, the keys, then Escape. The shot is the page after it ended,
// and the run log says what was refused, where the keys took the tour and what was back afterwards.
STATES['tour-ended'] = { page: 'presets', js: run(`
  await window.hiltwrightTour(14);
  let r; try { await window.hiltwright.library.update('fixture0001', { presets: [] }); r = 'written'; } catch (e) { r = 'refused: ' + String(e.message).replace(/^.*Error: /, ''); }
  console.log('[tour] step check: library.update during the tour -> ' + r);
  const key = (k) => (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
  key('ArrowRight'); await sleep(1200); key('ArrowRight'); await sleep(1200); key('ArrowLeft'); await sleep(1200);
  console.log('[tour] step check: Right, Right, Left -> ' + document.querySelector('.tourcard .mono').textContent + ', focus on "' + document.activeElement.textContent + '"');
  key('Escape'); await sleep(2500);
  const lib = await window.hiltwright.library.list();
  console.log('[tour] step check: after Escape, tour ' + (document.querySelector('.tour') ? 'still open' : 'gone') + ', page ' + document.querySelector('h1').textContent + ', top bar ' + document.querySelector('.ident b').textContent + ', library ' + lib.map((s) => s.id + ' ' + s.presets.length + ' presets').join(', ') + ', focus on "' + (document.activeElement && document.activeElement.textContent) + '"');
`) };
// Every step in one run: a series (HILTWRIGHT_SHOTS) rather than a start of the app per step.
const SERIES = { tour: { page: 'armory', shots: Array.from({ length: TOUR_COUNT }, (_v, k) => ({ name: `tour-${pad(k + 1)}`, js: tourJs(k + 1) })) } };
// Font library with several fonts selected, in every theme (the theme is switched in the page, so one run does all),
// then the remove question, the keys, and a copy of the selected fonts to the fixture card with its report. Nothing is
// removed: that would put the fixture's folders in the real recycle bin.
const themeIds = [...readFileSync(join(desktop, 'src/shared/themes.ts'), 'utf8').matchAll(/^\s*id: '([a-z0-9-]+)'/gm)].map((m) => m[1]);
const rowClick = "const rowClick = (i, mods = {}) => { const rows = [...document.querySelectorAll('[data-tour=\"library-row\"]')]; if (!rows[i]) throw new Error('no row ' + i); rows[i].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...mods })); };";
const said = "const said = (what) => console.log('[shots] ' + what + ': ' + (document.querySelector('[aria-label=\"Selected fonts\"] h2, [aria-label=\"Selected font\"] h2')?.textContent ?? 'nothing selected') + ', ' + document.querySelectorAll('tr[aria-selected=\"true\"]').length + ' rows marked');";
const many = (body) => run(`${rowClick} ${said} ${body}`);
SERIES['library-many'] = { page: 'library', shots: [
  { name: 'library-many-setup', js: many("rowClick(1); await sleep(200); said('click row 2'); rowClick(3, { ctrlKey: true }); await sleep(200); said('ctrl+click row 4'); rowClick(3, { ctrlKey: true }); await sleep(200); said('ctrl+click row 4 again'); rowClick(6, { shiftKey: true }); await sleep(200); said('shift+click row 7'); rowClick(9, { ctrlKey: true }); await sleep(300); said('ctrl+click row 10');") },
  ...themeIds.map((id) => ({ name: `library-many-${id}`, js: run(`document.documentElement.dataset.theme = '${id}'; await sleep(500);`) })),
  { name: 'library-many-remove', js: many(`document.documentElement.dataset.theme = '${themeIds[0]}'; click('[aria-label="Selected fonts"] button', 'remove'); await sleep(400); console.log('[shots] remove asks: ' + document.querySelector('[aria-label="Selected fonts"] [role=alert]')?.textContent + ' | buttons: ' + [...document.querySelectorAll('[aria-label="Selected fonts"] .btn')].map((b) => b.textContent).join(' / '));`) },
  { name: 'library-many-keys', js: many("const key = (k, mods = {}) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...mods })); key('Escape'); await sleep(300); said('Escape'); key('a', { ctrlKey: true }); await sleep(300); said('Ctrl+A'); const q = document.querySelector('input[aria-label=\"Search fonts\"]'); q.focus(); q.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sleep(200); said('Escape typed in the search box'); q.blur();") },
  { name: 'library-many-copied', js: many("click('[aria-label=\"Selected fonts\"] button', 'copy'); for (let i = 0; i < 100 && !document.querySelector('.note[role=status]'); i++) await sleep(200); await sleep(300); console.log('[shots] copy report: ' + [...document.querySelectorAll('.note[role=status] span.small')].map((s) => s.textContent).join(' | ')); console.log('[shots] copy headline: ' + document.querySelector('.note[role=status] > span > span')?.textContent);") },
] };
// The fixture library exported to one file and that file imported again (every font is already here, so none is
// added). HILTWRIGHT_DIALOG_FILE answers both dialogs; the file is made in the OS temp folder and deleted afterwards.
const exportFile = join(tmpdir(), `hiltwright-shots-export-${process.pid}.hwfonts`);
process.on('exit', () => rmSync(exportFile, { force: true }));
const noteSaid = "const noteSaid = async (what) => { for (let i = 0; i < 150 && (document.querySelector('.spinner.on') || !document.querySelector('.note.green, .note.amber, .note.red')); i++) await sleep(200); console.log('[shots] ' + what + ': ' + (document.querySelector('.note.green, .note.amber, .note.red')?.textContent ?? 'nothing said')); };";
// Five fonts are selected and exported with a passphrase (made up here, used nowhere else); the import is tried with
// a wrong passphrase, then the right one.
const pass = (label, v) => `typeInto(document.querySelector('input[aria-label="${label}"]'), '${v}'); await sleep(150);`;
const exp = (body) => run(`${rowClick} ${noteSaid} ${body}`);
SERIES['library-export'] = { page: 'library', env: { HILTWRIGHT_DIALOG_FILE: exportFile }, shots: [
  { name: 'library-export-form', js: exp(`rowClick(1); await sleep(150); rowClick(5, { shiftKey: true }); await sleep(300); click('[aria-label="Selected fonts"] button', 'export'); await sleep(300); ${pass('Passphrase for the export, optional', 'shots-fixture-phrase')} ${pass('The passphrase again', 'shots-fixture-phrasf')} console.log('[shots] passphrases differ: ' + (document.querySelector('form[aria-label="Export fonts"] [role=alert]')?.textContent ?? 'nothing said') + ' | save button ' + (document.querySelector('form[aria-label="Export fonts"] button[type=submit]').disabled ? 'off' : 'on')); ${pass('The passphrase again', 'shots-fixture-phrase')}`) },
  { name: 'library-export-saved', js: exp(`click('form[aria-label="Export fonts"] button', 'choose where'); await sleep(300); await noteSaid('export');`) },
  { name: 'library-export-locked', js: exp(`click('.toolbar button', 'add export file'); for (let i = 0; i < 50 && !document.querySelector('form[aria-label="Passphrase for the import"]'); i++) await sleep(200); console.log('[shots] import asks: ' + document.querySelector('form[aria-label="Passphrase for the import"] span span')?.textContent);`) },
  { name: 'library-export-wrong', js: exp(`${pass('Passphrase for the file', 'not-the-phrase')} click('form[aria-label="Passphrase for the import"] button', 'add the fonts'); await sleep(2500); console.log('[shots] wrong passphrase: ' + document.querySelector('form[aria-label="Passphrase for the import"] span span')?.textContent);`) },
  { name: 'library-export-imported', js: exp(`${pass('Passphrase for the file', 'shots-fixture-phrase')} click('form[aria-label="Passphrase for the import"] button', 'add the fonts'); await sleep(500); await noteSaid('import');`) },
] };
// A bundle exported from its heading in the By bundle view.
STATES['library-bundle'] = { page: 'library', env: { HILTWRIGHT_DIALOG_FILE: exportFile }, js: run(`${noteSaid} click('.seg button', 'by bundle'); await sleep(400); click('button[aria-label="Export the bundle Prequel set"]'); await sleep(300); console.log('[shots] form: ' + document.querySelector('form[aria-label="Export fonts"] span span')?.textContent.slice(0, 70)); click('form[aria-label="Export fonts"] button', 'choose where'); await sleep(300); await noteSaid('export bundle');`) };
// One font exported from its own panel, with no passphrase.
STATES['library-export-one'] = { page: 'library', env: { HILTWRIGHT_DIALOG_FILE: exportFile }, js: run(`${rowClick} ${noteSaid} rowClick(2); await sleep(300); click('[aria-label="Selected font"] button', 'export'); await sleep(300); console.log('[shots] form: ' + document.querySelector('form[aria-label="Export fonts"] span span')?.textContent.slice(0, 80)); click('form[aria-label="Export fonts"] button', 'choose where'); await sleep(300); await noteSaid('export one');`) };
// Favourites: three fixture fonts start hearted; the third row's heart is pressed, then the Favourites filter is on
// and the first favourite is picked. The run log says what each heart is called and whether it is pressed. The
// fixture library is shared by both window sizes, so the second run starts with the first run's press saved: it finds
// that heart already on (read back from the details file by a fresh start of the app) and takes it off.
STATES['library-favourite'] = { page: 'library', js: run(`${rowClick}
  const h = document.querySelectorAll('[data-tour="library-row"] button.heart')[2]; const label = h.getAttribute('aria-label'); const before = h.getAttribute('aria-pressed'); h.click(); await sleep(500);
  console.log('[shots] row heart: ' + label + ', pressed ' + before + ' -> ' + document.querySelector('[data-tour="library-row"] button.heart[aria-label="' + label + '"]').getAttribute('aria-pressed') + ', selected font still ' + document.querySelector('[aria-label="Selected font"] h2')?.textContent);
  click('.toolbar button', 'favourites'); await sleep(400);
  console.log('[shots] favourites shown: ' + [...document.querySelectorAll('[data-tour="library-row"]')].map((r) => r.querySelector('.ellip').textContent).join(', '));
  rowClick(0); await sleep(400);
  const d = document.querySelector('[aria-label="Selected font"] button.heart');
  console.log('[shots] panel heart: ' + d.getAttribute('aria-label') + ', pressed ' + d.getAttribute('aria-pressed'));
`) };
// Five fonts selected, one of them already a favourite, and Favourite all pressed. As above, the second window size
// starts from the first run's saved hearts, so it finds all five hearted and the button takes them off.
STATES['library-favourite-many'] = { page: 'library', js: run(`${rowClick}
  rowClick(0); await sleep(200); rowClick(4, { shiftKey: true }); await sleep(400);
  const panel = '[aria-label="Selected fonts"]';
  const state = () => document.querySelector(panel + ' .ph .hint').textContent + ' | ' + document.querySelectorAll('[data-tour="library-row"] button.heart[aria-pressed="true"]').length + ' hearts in the list';
  const before = click(panel + ' button', 'favourite').textContent; await sleep(600);
  console.log('[shots] pressed "' + before + '" -> button now "' + [...document.querySelectorAll(panel + ' button')].find((b) => /favourite/i.test(b.textContent)).textContent + '", ' + state());
`) };
// Favourites first (Settings › Fonts): the switch pressed on Settings, and the font picker opened on Live ›
// Presets and Install › Presets with the setting on. The fixture's favourites are Kylo Ren, Cal Kestis and Starkiller.
const favSwitch = '[role=switch][aria-label="Show favourite fonts first"]';
STATES['settings-favourites-first'] = { page: 'settings', js: run(`click('[role=tab]', 'fonts'); await sleep(200); const before = document.querySelector('${favSwitch}').getAttribute('aria-checked'); click('${favSwitch}'); await sleep(300); console.log('[shots] favourites first: ' + before + ' -> ' + document.querySelector('${favSwitch}').getAttribute('aria-checked') + ', stored ' + localStorage.getItem('hiltwright.fonts.favouritesFirst'));`) };
const pickerFavs = `localStorage.setItem('hiltwright.fonts.favouritesFirst', '1'); click('button[aria-label^="Sound font:"]'); for (let i = 0; i < 50 && !document.querySelector('[role=dialog] .li b'); i++) await sleep(200); await sleep(300);
  console.log('[shots] picker: ' + [...document.querySelectorAll('[role=dialog] .listsec, [role=dialog] .li b')].slice(0, 9).map((e) => e.classList.contains('listsec') ? '[' + e.firstChild.textContent + ']' : e.textContent).join(', '));`;
STATES['live-presets-favourites-first'] = { page: 'live-presets', js: run(pickerFavs) };
STATES['presets-favourites-first'] = { page: 'presets', js: run(pickerFavs) };
// Install › Fonts and the demo room read the setting when they open, so it is set and the page opened again.
const reopen = (page) => `localStorage.setItem('hiltwright.fonts.favouritesFirst', '1'); window.hiltwrightGoto('fake:settings'); await sleep(600); window.hiltwrightGoto('fake:${page}'); await sleep(2500);`;
STATES['fonts-favourites-first'] = { page: 'fonts', js: run(`${reopen('fonts')} console.log('[shots] library list: ' + [...document.querySelectorAll('[aria-label="Font library"] .li b')].slice(0, 5).map((b) => b.textContent).join(', '));`) };
STATES['demo-favourites-first'] = { page: 'demo', js: run(`${reopen('demo')} click('button', 'sound'); await sleep(800); click('button[role=combobox][aria-label="Sound font"]'); await sleep(500);
  console.log('[shots] demo fonts: ' + [...document.querySelectorAll('.sellist .selgroup, .sellist [role=option]')].slice(0, 7).map((e) => e.classList.contains('selgroup') ? '[' + e.firstChild.textContent + ']' : e.textContent).join(', '));`) };
// Borrowing the saber's card: Live › Card's button on a connected (pretend) saber, and Live › Presets while the card
// is borrowed (the fake-shared aid). The run log quotes the words shown.
STATES['card-borrow'] = { page: 'live-card', js: run(`window.hiltwrightGoto('fake:live-card'); await sleep(1200);
  console.log('[shots] card buttons: ' + [...document.querySelectorAll('button')].map((b) => b.textContent.trim()).filter((t) => /card/i.test(t)).join(' | '));`) };
STATES['card-borrowed'] = { page: 'live-presets', js: run(`window.hiltwrightGoto('fake-shared:live-presets'); await sleep(1200);
  console.log('[shots] borrowed: ' + [...document.querySelectorAll('.chip.warn, .note.amber')].map((e) => e.textContent.trim()).join(' | '));`) };
// Wiring's Built from: one more blade, opened, built from a Single LED or a Pixel strip. The run log quotes the hint
// and the buttons' tooltips.
const builtFrom = (kind) => run(`document.querySelector('[aria-label="More blades"]')?.click(); await sleep(600);
  const shut = [...document.querySelectorAll('button.bcard.sum')]; shut[shut.length - 1]?.click(); await sleep(500);
  click('[role=radiogroup][aria-label="Type"] button', '${kind}'); await sleep(500);
  console.log('[shots] built from: ' + [...document.querySelectorAll('[role=radiogroup][aria-label="Type"] button')].map((b) => b.textContent + ' = ' + b.title).join(' | '));
  console.log('[shots] hint: ' + [...document.querySelectorAll('.hint')].map((h) => h.textContent).filter((t) => /addressable/i.test(t)).join(' | '));`);
STATES['wiring-single-led'] = { page: 'wiring', js: builtFrom('single led') };
STATES['wiring-pixel-strip'] = { page: 'wiring', js: builtFrom('pixel strip') };
// The demo room's previous and next font buttons: Next twice, then Previous three times (round past the first font),
// each press waiting for the font to load. The run log names the font after each press.
STATES['demo-font-step'] = { page: 'demo', js: run(`try { click('button', 'sound'); await sleep(800);
  const now = () => document.querySelector('button[role=combobox][aria-label="Sound font"]').closest('.input').querySelector('.ellip').textContent;
  const press = async (label) => { const b = document.querySelector('button[aria-label="' + label + '"]'); for (let i = 0; i < 100 && b.disabled; i++) await sleep(200); b.click(); await sleep(300); for (let i = 0; i < 100 && b.disabled; i++) await sleep(200); return now(); };
  for (let i = 0; i < 100 && document.querySelector('button[aria-label="Next font"]').disabled; i++) await sleep(200);
  const seen = [now()];
  for (const l of ['Next font', 'Next font', 'Previous font', 'Previous font', 'Previous font']) seen.push(l.split(' ')[0] + ' -> ' + await press(l));
  console.log('[shots] font steps: ' + seen.join(' | ') + ' | next title: ' + document.querySelector('button[aria-label="Next font"]').title); } catch (e) { console.log('[shots] failed: ' + e.message); }`) };
// One preset for each new font: three library fonts chosen on Install › Fonts, then Install › Presets with its button
// (presets-per-font-offer), and after pressing it (presets-per-font). The run log quotes the button and the new list.
const perFont = (press) => run(`for (let k = 0; k < 3; k++) { const b = [...document.querySelectorAll('[aria-label="Font library"] .li button')].find((x) => /add/i.test(x.textContent) && !x.disabled); if (!b) break; b.click(); await sleep(700); }
  window.hiltwrightGoto('presets'); await sleep(1200);
  const btn = () => [...document.querySelectorAll('button')].find((b) => /preset for (each|the) new font/i.test(b.textContent));
  console.log('[shots] button: ' + (btn() ? btn().textContent + ' = ' + btn().title : 'none'));
  ${press ? "btn()?.click(); await sleep(800); console.log('[shots] list: ' + [...document.querySelectorAll('[role=listbox][aria-label=Presets] .li')].map((l) => l.textContent).join(' | ') + ' | note: ' + (document.querySelector('.note.green')?.textContent ?? 'none') + ' | button after: ' + (btn() ? 'still there' : 'gone'));" : ''}`);
STATES['presets-per-font-offer'] = { page: 'fonts', js: perFont(false) };
STATES['presets-per-font'] = { page: 'fonts', js: perFont(true) };
// Beta updates on Settings: the switch pressed, and main asked what it now holds (kept in the fixture's data folder).
const betaSwitch = '[role=switch][aria-label="Get beta updates"]';
STATES['settings-beta'] = { page: 'settings', js: run(`click('[role=tab]', 'updates'); await sleep(200); for (let i = 0; i < 25 && document.querySelector('${betaSwitch}').disabled; i++) await sleep(200);
  const before = document.querySelector('${betaSwitch}').getAttribute('aria-checked'); click('${betaSwitch}'); await sleep(500);
  console.log('[shots] beta updates: ' + before + ' -> ' + document.querySelector('${betaSwitch}').getAttribute('aria-checked') + ', main says ' + (await window.hiltwright.updates.beta()) + ', note ' + (document.querySelector('[aria-label="Updates"] [role=alert]')?.textContent ?? 'none'));`) };
// The assistant, from signing in to a used-up limit: a change on Presets, a part of a page pointed at, styles shown, one made, then
// every theme and Settings.
// It talks to the tests' stand-in for OpenAI on this computer: no account, no browser and nothing sent anywhere.
const DEMO_STYLE = `Layers<
  AudioFlicker<Rgb<0,90,20>,Rgb<0,200,60>>,
  AlphaL<Rgb<120,255,120>,SmoothStep<Scale<NoisySoundLevel,Int<0>,Int<32768>>,Int<-6000>>>,
  ResponsiveLockupL<White,TrInstant,TrFade<100>>,
  ResponsiveBlastL<White>,
  ResponsiveClashL<Rgb<255,190,40>,TrInstant,TrFade<700>>,
  InOutTrL<TrWipeX<IgnitionTime<300>>,TrWipeInX<RetractionTime<500>>>>`;
let openai = null;
async function standInForOpenAi() {
  const { FakeOpenAi, call, message, reasoning } = await import('../test/fakeOpenAi.ts');
  openai ??= await new FakeOpenAi().start();
  openai.replies = [
    { items: [reasoning(), call('look_up', { what: 'setup', search: null })] },
    { items: [call('put_style', { where: 'setup', presets: [1, 2, 3, 4, 5, 6, 7], blade: null, style: null, settings: [{ setting: 'Clash colour', value: '#ffbf28' }] })] },
    { items: [message('Every preset now has a gold clash. This is in the setup, so the saber shows it after your next build and install.')] },
    { items: [reasoning(), call('look_up', { what: 'check', search: null })] },
    { items: [call('point_at', { part: 'wiring-confirm' })] },
    { items: [message('Your wiring is not confirmed yet, and nothing can be installed until it is. I have ringed the switch for you. Check each pin against what your installer wrote down before you turn it on. That check has to be yours.')] },
    { items: [call('show', { what: 'style', name: 'glows from the tip when I swing', play: false, colour: null })] },
    { items: [message('This is Tip comet. A white glow starts at the tip and reaches further down the faster you swing. Drag the saber to try it yourself.')] },
    { items: [call('show', { what: 'style', name: 'a style that matches Obi-Wan', play: false, colour: null })] },
    { items: [message('This is a blue blade like Obi-Wan\'s, on the Film flicker style.')] },
    { items: [call('show', { what: 'font', name: 'deep and aggressive', play: false, colour: null })] },
    { items: [message('None of your fonts measures as really aggressive, so this is the nearest: a very deep hum, though its clashes are soft.')] },
    { items: [call('show', { what: 'style', name: 'like Kylo Ren', play: false, colour: null })] },
    { items: [message('Unstable is the closest: solid red with dark cracks racing to the tip. I have ringed it for you.')] },
    { items: [reasoning(), message('Let me try a deep green with a gold clash.'), call('find_templates', { query: 'responsive clash', kind: 'COLOR' }), call('preview_style', { code: DEMO_STYLE, scene: 'fight' })] },
    { items: [reasoning(), call('propose_style', { code: DEMO_STYLE, name: 'Forest', layer_names: ['Green base', 'Hum glow', 'Lockup', 'Blaster shot', 'Gold clash', null], summary: 'A deep green blade that glows with the hum, and gold clashes that fade slowly.', new_style: true })] },
    { items: [message('Your blade is a deep green that brightens near the hilt as the hum gets louder. Clashes flash gold and fade over about a second. The preview cannot show the exact green, so check the colour on the saber once the style is installed.')] },
    { status: 429, body: { error: { code: 'subscription_sharing_usage_limit_exceeded' } } },
  ];
  return { HILTWRIGHT_FAKE_OPENAI: openai.origin };
}
const until = "const until = async (what, f) => { for (let i = 0; i < 60; i++) { if (f()) return; await sleep(150); } console.log('[shots] never came: ' + what); };";
const ask = (words) => `const box = document.querySelector('textarea[aria-label="Message to the assistant"]'); typeInto(box, ${JSON.stringify(words)}); await sleep(100); click('.assistfoot button', 'send'); await sleep(200); await until('an answer', () => [...document.querySelectorAll('.assistfoot button')].some((b) => b.textContent === 'Send')); await sleep(900);
  console.log('[shots] chat: ' + [...document.querySelectorAll('.assistlog > *')].map((e) => e.textContent).filter(Boolean).join(' | ') + ' || page: ' + document.querySelector('.top h1').textContent + (document.querySelector('.edstatus') ? ', style: ' + document.querySelector('input[aria-label="Style name"]').value + ', ' + document.querySelector('.edstatus').textContent : '') + (document.querySelector('.pointring') ? ', ring shown' : ''));`;
SERIES.assistant = { page: 'armory', prepare: standInForOpenAi, shots: [
  { name: 'assistant-signed-out', js: run("click('.top button', 'assistant'); await sleep(700);") },
  { name: 'assistant-welcome', js: run(`${until} click('.assistfoot button', 'continue with chatgpt'); await until('the message box', () => document.querySelector('.assistfoot textarea')); await sleep(300);`) },
  // The welcome is shown once, so only the first window size has it.
  { name: 'assistant-empty', js: run("if (document.querySelector('#chatgpt-welcome')) click('.dialog button', 'got it'); await sleep(700);") },
  { name: 'assistant-presets', js: run(`${until} window.hiltwrightGoto('fake:presets'); await sleep(1200); ${ask('Make every clash gold')}`) },
  { name: 'assistant-point', js: run(`${until} ${ask('Is there anything I should fix before I build?')}`) },
  // The blade is mid-swing in the first, about two seconds after it came on.
  { name: 'assistant-show-demo', js: run(`${until} window.hiltwrightGoto('fake:demo'); await sleep(2500); ${ask('Show me a style that glows from the tip when I swing')} await sleep(1700);`) },
  { name: 'assistant-show-saber', js: run(`${until} ${ask('Pick a style that matches Obi-Wan')} await sleep(1700);`) },
  { name: 'assistant-show-font', js: run(`${until} ${ask('Pick a deep and aggressive font')} await sleep(1700);`) },
  { name: 'assistant-show-styles', js: run(`${until} window.hiltwrightGoto('fake:looks'); await sleep(1200); ${ask('Find me a style like Kylo Ren\'s')} await sleep(500);`) },
  { name: 'assistant-style', js: run(`${until} ${ask('Make me a deep green blade that glows with the hum, and gold clashes')}`) },
  ...themeIds.map((id) => ({ name: `assistant-${id}`, js: run(`document.documentElement.dataset.theme = '${id}'; await sleep(500);`) })),
  { name: 'assistant-limit', js: run(`${until} document.documentElement.dataset.theme = '${themeIds[0]}'; ${ask('Now make it blue')}`) },
  { name: 'assistant-settings', js: run("window.hiltwrightGoto('fake:settings'); await sleep(600); click('.dialog button', 'leave without saving'); await sleep(900); click('.main [role=tab]', 'assistant'); await sleep(300);") },
  // Signed out at the end, so the next window size starts from the beginning.
  { name: 'assistant-signed-out-again', js: run("click('.main [aria-label=\"Assistant\"] button', 'sign out'); await sleep(900);") },
] };
// Only the open panel, in every theme: how it meets the title bar, the page and the footer.
SERIES['assistant-themes'] = { page: 'presets', shots: [
  { name: 'assistant-open', js: run("click('.top button', 'assistant'); await sleep(700);") },
  ...themeIds.map((id) => ({ name: `assistant-open-${id}`, js: run(`document.documentElement.dataset.theme = '${id}'; await sleep(500);`) })),
] };
// Wiring's Gestures open, in every theme.
SERIES['wiring-gestures-themes'] = { page: 'wiring', shots: [
  { name: 'wiring-gestures-open', js: run("click('.gopen'); await sleep(300); for (const n of ['Swing to turn on', 'Twist to turn off']) { const s = document.querySelector('button[aria-label=\"' + n + '\"]'); if (s.getAttribute('aria-checked') === 'false') s.click(); await sleep(200); } document.querySelector('.gcard').scrollIntoView(); await sleep(500);") },
  ...themeIds.map((id) => ({ name: `wiring-gestures-${id}`, js: run(`document.documentElement.dataset.theme = '${id}'; await sleep(500);`) })),
] };
// The board drawing on Wiring: following the page as it changes, then the soldered pads marked in its dialog, the wiring
// kept and the page pointing out what it leaves out, and the guess used. The saber is kept between window sizes, so the
// second starts from the first's wiring and marks, taken back to one blade. The run log quotes the drawing's own
// description and what the dialog said.
const pads = (body) => run(`const mark = (...pins) => { for (const p of pins) { const g = document.querySelector('[role=dialog] [data-pad="' + p + '"]'); if (!g) throw new Error('no pad ' + p); if (g.getAttribute('aria-checked') !== 'true') g.dispatchEvent(new MouseEvent('click', { bubbles: true })); } };
  const drawn = (what) => {
    const svg = document.querySelector('[data-testid=board-pads] svg');
    console.log('[shots] ' + what + ': ' + (svg?.getAttribute('aria-label') ?? document.querySelector('[data-testid=board-pads]').textContent));
    if (!svg) return;
    const cut = [...svg.querySelectorAll('.bpad text')].filter((t) => { const b = t.getBBox(); return b.x < 0 || b.x + b.width > svg.viewBox.baseVal.width; });
    const margin = Math.floor(Number(svg.querySelector('.pcb').getAttribute('x')) - 5);
    // The longest labels there can be, put on a pad each side for a moment: a name in the margin must fit in it.
    const room = {};
    for (const words of ['Power btn Data 1', 'Aux 2 btn Data 1', 'Blades 7, 8 Data 1', 'Detect Button 3', 'not used Button 3', 'Serial RX']) { const [, use, name] = /^(.*?) ((?:Data|Button|LED|RX).*)$/.exec(words); const t = svg.querySelector('.bpad text'); const kept = t.innerHTML; t.innerHTML = '<tspan class="use">' + use + '</tspan> <tspan class="nm">' + name + '</tspan>'; room[words] = Math.round(t.getComputedTextLength()); t.innerHTML = kept; }
    console.log('[shots] labels cut off: ' + (cut.map((t) => t.textContent).join(', ') || 'none') + '; too wide: ' + (Object.keys(room).filter((w) => room[w] > margin).join(', ') || 'none') + '; widths out of ' + margin + ': ' + JSON.stringify(room));
  };
  // Marks pads one at a time and says whether any pad, or the dialog, was somewhere else after a click.
  const still = async (...pins) => {
    const at = () => ['[role=dialog]', ...[...document.querySelectorAll('[role=dialog] [data-pad]')].map((g) => '[role=dialog] [data-pad="' + g.dataset.pad + '"] .plate')].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return [q, r.x, r.y, r.width, r.height].join(' '); });
    const first = at(); const moved = new Set(); let tallest = 0;
    for (const p of pins) { mark(p); await sleep(120); at().forEach((a, i) => { if (a !== first[i]) moved.add(p + ' moved ' + first[i] + ' to ' + a); }); const r = document.querySelector('[data-testid=pick-result] .scroll'); tallest = Math.max(tallest, r.scrollHeight / r.clientHeight); }
    console.log('[shots] while marking ' + pins.length + ' pads, moved: ' + ([...moved].slice(0, 3).join('; ') || 'none of ' + first.length) + '; the results grew to ' + tallest.toFixed(2) + ' of their room');
  };
  const suggested = (what) => console.log('[shots] ' + what + ': ' + document.querySelector('[data-testid=pick-gaps]').textContent + ' || ' + document.querySelector('[data-testid=pick-result]').textContent);
  ${body}`);
SERIES['wiring-pads'] = { page: 'wiring', shots: [
  { name: 'wiring-pads-start', js: pads("await sleep(500); for (let b; (b = document.querySelector('[aria-label=\"Fewer blades\"]')) && !b.disabled;) { b.click(); await sleep(150); } drawn('start');") },
  { name: 'wiring-pads-v2', js: pads("click('[role=radio][aria-label=\"Proffieboard V2\"]'); await sleep(600); drawn('V2');") },
  // A saber with most of its pads soldered, all of them in the guess.
  { name: 'wiring-pads-many', js: pads("click('button', 'the soldered pads'); await sleep(400); await still('bladePin', 'blade2Pin', 'blade3Pin', 'bladePowerPin1', 'bladePowerPin2', 'bladePowerPin3', 'bladePowerPin4', 'powerButtonPin', 'auxPin', 'BATT +', 'GND by BATT +', 'Speaker +', 'Speaker −'); await sleep(300); suggested('many');") },
  { name: 'wiring-pads-blade', js: pads("click('[role=dialog] button', 'clear'); await sleep(200); click('[role=dialog] button', 'done'); await sleep(300); click('button.bcard.sum'); await sleep(600); drawn('blade 1 open');") },
  { name: 'wiring-pads-clash', js: pads("click('button[aria-label=\"Aux button pin\"]'); await sleep(300); click('[role=option]', 'Data 1'); await sleep(600); drawn('aux on Data 1');") },
  { name: 'wiring-pads-v3', js: pads("click('button[aria-label=\"Aux button pin\"]'); await sleep(300); click('[role=option]', 'Button 2'); await sleep(300); click('[role=radio][aria-label=\"Proffieboard V3\"]'); await sleep(600); drawn('V3');") },
  { name: 'wiring-pads-pick-empty', js: pads("click('button', 'the soldered pads'); await sleep(400); const c = [...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent === 'Clear'); if (!c.disabled) c.click(); await sleep(300); suggested('nothing marked');") },
  { name: 'wiring-pads-pick', js: pads("await still('bladePin', 'bladePowerPin1', 'bladePowerPin2', 'bladePowerPin3', 'bladePowerPin6', 'powerButtonPin', 'auxPin', 'blade5Pin', 'BATT +', 'GND by BATT +', 'Speaker +', 'Speaker −'); await sleep(300); if (!document.querySelector('[role=dialog] .chip.warn')) mark('blade2Pin'); await sleep(300); suggested('marked');") },
  { name: 'wiring-pads-pick-back', js: pads("click('[role=dialog] [role=radio]', 'sd card side'); await sleep(500);") },
  { name: 'wiring-pads-kept', js: pads("click('[role=dialog] button', 'keep my wiring'); await sleep(700); drawn('kept'); console.log('[shots] kept: ' + document.querySelector('[data-testid=pad-gaps]').textContent);") },
  { name: 'wiring-pads-used', js: pads(`click('button', 'the soldered pads'); await sleep(400); click('[role=dialog] button', 'use this guess'); await sleep(700); drawn('used'); console.log('[shots] after: confirmed ' + document.querySelector('[aria-label="I checked the wiring"]').getAttribute('aria-checked') + ', ' + [...document.querySelectorAll('.rail .note.amber')].map((n) => n.textContent).join(' | '));`) },
] };
// The drawing with a pad two things are on and pads the solder disagrees about, then the dialog, both in every theme.
SERIES['wiring-pads-themes'] = { page: 'wiring', shots: [
  { name: 'wiring-pads-themes-start', js: pads("click('[role=radio][aria-label=\"Proffieboard V2\"]'); await sleep(400); click('button[aria-label=\"Aux button pin\"]'); await sleep(300); click('[role=option]', 'Data 1'); await sleep(400); click('button', 'the soldered pads'); await sleep(400); mark('bladePin', 'blade2Pin', 'bladePowerPin1', 'bladePowerPin2', 'powerButtonPin', 'BATT +'); await sleep(300); click('[role=dialog] button', 'keep my wiring'); await sleep(500);") },
  ...themeIds.map((id) => ({ name: `wiring-pads-${id}`, js: pads(`document.documentElement.dataset.theme = '${id}'; await sleep(400); drawn('${id}');`) })),
  { name: 'wiring-pads-themes-dialog', js: pads("click('button', 'the soldered pads'); await sleep(400); mark('bladePowerPin3'); await sleep(500);") },
  ...themeIds.map((id) => ({ name: `wiring-pads-pick-${id}`, js: run(`document.documentElement.dataset.theme = '${id}'; await sleep(400);`) })),
] };
// A saber's small screen, from none to one with a picture of the owner's own: Install › Display, the Visualizers and the
// editor, with an element dragged, sized and timed by the mouse. The run log quotes what each came to.
const viz = (body) => run(`const press = (el, type, x, y) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y }));
  const drag = async (sel, dx, dy) => { const el = document.querySelector(sel); if (!el) throw new Error('nothing to drag: ' + sel); const r = el.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2; press(el, 'pointerdown', x, y); for (let i = 1; i <= 4; i++) { press(window, 'pointermove', x + dx * i / 4, y + dy * i / 4); await sleep(30); } press(window, 'pointerup', x + dx, y + dy); await sleep(150); };
  const box = () => ['Left', 'Top', 'Width', 'Height'].map((n) => document.querySelector('input[type=number][aria-label="' + n + '"]').value).join(', ');
  const wide = () => { const m = document.querySelector('.main'); return m.scrollWidth > m.clientWidth + 1 ? 'page scrolls sideways by ' + (m.scrollWidth - m.clientWidth) : 'fits'; };
  ${body} console.log('[shots] ' + document.querySelector('.top h1').textContent + ': ' + wide());`);
SERIES.display = { page: 'display', shots: [
  { name: 'display-none', js: viz("if (document.querySelector('[data-tour=display-setup]')) { click('button[aria-label=\"Kind of display\"]'); await sleep(300); click('[role=option]', 'No display'); await sleep(300); click('button', 'remove it'); await sleep(600); }") },
  { name: 'display-added', js: viz("click('button', 'add this display'); await sleep(1500);") },
  { name: 'display-clash', js: viz("click('button.moment', 'clash'); await sleep(900); const scroll = [...document.querySelectorAll('[data-tour=display-pick] .scroll')][0]; console.log('[shots] offered: ' + [...scroll.querySelectorAll('.label')].map((l) => l.textContent).join(', '));") },
  { name: 'display-dark', js: viz("click('button', 'upside down'); await sleep(300); click('button[aria-label=\"When the display goes dark\"]'); await sleep(300); click('[role=option]', '5 minutes'); await sleep(600); click('button.moment', 'blade on'); await sleep(600);") },
  { name: 'visualizers-all', js: viz("window.hiltwrightGoto('fake:visualizers'); await sleep(1500);") },
  { name: 'viz-editor-new', js: viz("click('button', 'build a visualizer'); await sleep(900);") },
  { name: 'viz-editor-elements', js: viz(`for (const k of ['Starfield', 'Reactor', 'Text']) { click('button[aria-label="Add ' + k + '"]'); await sleep(200); }
    typeInto(document.querySelector('input[aria-label="Words"]'), 'LIT'); await sleep(200); const was = box(); await drag('.vbox.on', -120, 0); const moved = box(); await drag('.vgrip.e', -140, 0); console.log('[shots] text box: ' + was + ' -> moved ' + moved + ' -> sized ' + box());
    await drag('.vlayer.on .vspan .l', 120, 0); await sleep(400);`) },
  { name: 'viz-editor-saved', js: viz("typeInto(document.querySelector('input[aria-label=\"Name\"]'), 'Night watch'); await sleep(200); click('[role=tab]', 'whole picture'); await sleep(200); click('.chip', 'blade on'); await sleep(200); click('button', 'save'); await sleep(900); console.log('[shots] library: ' + JSON.stringify((await window.hiltwright.visualizers.list()).map((v) => [v.name, v.elements.length, v.elements.at(-1).span])));") },
  { name: 'visualizers-own', js: viz("window.hiltwrightGoto('fake:visualizers'); await sleep(1200); click('.vizcard', 'night watch'); await sleep(900);") },
  { name: 'viz-editor-starter', js: viz("click('.vizcard:not(.on)'); await sleep(300); click('button', 'edit a copy'); await sleep(1000); click('.vname'); await sleep(400);") },
  { name: 'viz-editor-leave', js: viz("click('button[aria-label^=\"Duplicate \"]'); await sleep(300); window.hiltwrightGoto('fake:visualizers'); await sleep(500);") },
  // No visualizer of the owner's again, so the next window size starts from the beginning.
  { name: 'visualizers-removed', js: viz("click('.dialog button', 'leave without saving'); await sleep(900); click('.vizcard', 'night watch'); await sleep(300); click('button', 'remove'); await sleep(500); click('button', 'remove it'); await sleep(700); console.log('[shots] left: ' + (await window.hiltwright.visualizers.list()).length);") },
] };
SERIES['display-themes'] = { page: 'display', shots: [
  ...themeIds.map((id) => ({ name: `display-${id}`, js: viz(`if (!document.querySelector('.moment')) { click('button', 'add this display'); await sleep(900); } document.documentElement.dataset.theme = '${id}'; await sleep(400);`) })),
  ...themeIds.map((id) => ({ name: `viz-editor-${id}`, js: viz(`if (!document.querySelector('.vlayer')) { window.hiltwrightGoto('fake:visualizers'); await sleep(900); click('.vizcard'); await sleep(300); click('button', 'edit a copy'); await sleep(900); click('.vname'); await sleep(300); } document.documentElement.dataset.theme = '${id}'; await sleep(400);`) })),
] };
const isSingleTour = (name) => /^tour-\d+$/.test(name);
const allNames = [...allPages, ...Object.keys(STATES), ...Object.keys(SERIES)];
for (const p of wanted) if (!allNames.includes(p)) { console.error(`Unknown page or state "${p}". Pages: ${allPages.join(', ')}. States: ${Object.keys(STATES).filter((n) => !isSingleTour(n)).join(', ')}, tour, tour-1 to tour-${TOUR_COUNT}`); process.exit(2); }
const jobs = (wanted.length ? wanted : allNames.filter((n) => !isSingleTour(n))).map((name) => (SERIES[name] ? { name, ...SERIES[name] } : STATES[name] ? { name, ...STATES[name] } : { name, page: name }));

// Fixtures: a saber remembered in the app's data folder, a font library, and a card, all made up.
function wav(seconds = 0.1) {
  const data = Buffer.alloc(Math.round(44100 * 2 * seconds));
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(44100, 24);
  h.writeUInt32LE(88200, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}
const SOUNDS = ['hum01', 'hum02', 'out01', 'out02', 'in01', 'in02', 'clsh01', 'clsh02', 'clsh03', 'blst01', 'blst02', 'swng01', 'swng02', 'swng03', 'swng04', 'lock01', 'boot01', 'font01', 'force01', 'stab01', 'swingh01', 'swingl01', 'drag01', 'melt01'];
function makeFont(root, name) {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  for (const s of SOUNDS) writeFileSync(join(dir, `${s}.wav`), wav(s.startsWith('hum') ? 0.4 : 0.1));
  writeFileSync(join(dir, 'config.ini'), 'humstart=300\n');
}

const base = mkdtempSync(join(tmpdir(), 'hiltwright-shots-'));
const userData = join(base, 'userData');
const fontLibrary = join(base, 'fontlibrary');
const card = join(base, 'card');
for (const d of [userData, fontLibrary, card]) mkdirSync(d, { recursive: true });

const libFonts = ['Obi-Wan_Kenobi_Revenge_of_the_Sith', 'Kylo_Ren_Crossguard_Unstable', 'Ahsoka_Tano_Shoto_Pair', 'Mace_Windu_Purple', 'Darth_Maul_Double_Bladed', 'Luke_Skywalker_Return_Of_The_Jedi', 'Cal_Kestis_Fallen_Order', 'Rey_Skywalker_Yellow', 'Qui-Gon_Jinn_Phantom_Menace', 'Starkiller_Force_Unleashed', 'Count_Dooku_Curved_Hilt', 'Grand_Inquisitor_Spinning', 'Yoda_Green_Short', 'Revan_Knights_Of_The_Old_Republic'];
const makers = ['Kyberphonic', 'Greyscale Audio', 'Shadowfoil', '', 'Vader’s Workshop', 'Kyberphonic', '', 'Greyscale Audio', 'Shadowfoil', '', 'Kyberphonic', '', 'Greyscale Audio', ''];
const index = { version: 1, fonts: {}, makers: {} };
libFonts.forEach((f, i) => {
  makeFont(fontLibrary, f);
  index.fonts[f] = { name: f.replace(/_/g, ' '), maker: makers[i], notes: i % 3 === 0 ? 'Needs the volume up a notch; the swings are quiet.' : '', added: '2026-10-0' + (1 + (i % 9)) + 'T10:00:00.000Z', ...(i < 4 ? { bundle: 'Prequel set' } : i < 6 ? { bundle: 'Sequel set' } : {}), ...([1, 6, 9].includes(i) ? { favourite: true } : {}) };
});
writeFileSync(join(fontLibrary, 'hiltwright-fonts.json'), JSON.stringify(index));
// One maker with a logo and a link, so an export has a maker to carry.
mkdirSync(join(userData, 'contributors'), { recursive: true });
writeFileSync(join(userData, 'contributors', 'kyberphonic.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8" fill="#2a6"/><path d="M2 6V2l4 4V2" stroke="#fff" fill="none"/></svg>');
writeFileSync(join(userData, 'contributors.json'), JSON.stringify({ version: 1, people: { Kyberphonic: { logo: 'kyberphonic.svg', url: 'https://example.com/' } } }));

// The card has most of the library's fonts, one with a missing hum, and tracks.
libFonts.slice(0, 9).forEach((f) => makeFont(card, f));
mkdirSync(join(card, 'tracks'), { recursive: true });
for (const t of ['duel_of_the_fates.wav', 'imperial_march.wav', 'binary_sunset.wav']) writeFileSync(join(card, 'tracks', t), wav(1));
writeFileSync(join(card, 'presets.ini'), '');
rmSync(join(card, 'Mace_Windu_Purple', 'hum01.wav'));
rmSync(join(card, 'Mace_Windu_Purple', 'hum02.wav'));

const presetFonts = ['Obi-Wan_Kenobi_Revenge_of_the_Sith', 'Kylo_Ren_Crossguard_Unstable', 'Ahsoka_Tano_Shoto_Pair', 'Mace_Windu_Purple', 'Cal_Kestis_Fallen_Order', 'Yoda_Green_Short', 'Not_In_Library_Anywhere'];
const now = new Date().toISOString();
writeFileSync(join(userData, 'library.json'), JSON.stringify({
  version: 1,
  sabers: [{
    id: 'fixture0001', name: 'Fixture Saber', firstSeen: now, lastSeen: now,
    identity: { usbSerial: 'FIXTURE0001', configName: 'hiltwright_fixture_saber', version: '8.x', prop: 'saber', buttons: 2, installed: now, pixelBlades: [144], bladeConfig: 0 },
    presets: presetFonts.map((font, i) => ({ font, track: `tracks/${['duel_of_the_fates', 'imperial_march', 'binary_sunset'][i % 3]}.wav`, styles: [`builtin ${i} 1`], name: font.replace(/_/g, ' ').slice(0, 24), variation: 0 })),
    fonts: presetFonts, tracks: ['duel_of_the_fates.wav'],
  }, {
    // A saber seen before and not plugged in now: the one the Armory offers to remove.
    id: 'fixture0002', name: 'Spare Saber', firstSeen: '2026-10-01T10:00:00.000Z', lastSeen: '2026-10-20T10:00:00.000Z',
    identity: { usbSerial: 'FIXTURE0002', configName: 'hiltwright_spare_saber', version: '8.x', prop: 'saber', buttons: 2, installed: '2026-10-01T10:00:00.000Z', pixelBlades: [132], bladeConfig: 0 },
    presets: presetFonts.slice(0, 3).map((font, i) => ({ font, track: '', styles: [`builtin ${i} 1`], name: font.replace(/_/g, ' ').slice(0, 24), variation: 0 })),
    fonts: presetFonts.slice(0, 3), tracks: [],
  }],
}));

const env = {
  ...process.env,
  HILTWRIGHT_NO_BOARD: '1',
  HILTWRIGHT_OFFSCREEN: '1',
  HILTWRIGHT_USER_DATA: userData,
  HILTWRIGHT_FONT_LIBRARY: fontLibrary,
  HILTWRIGHT_SD_ROOT: card,
  HILTWRIGHT_SD_SERIAL: CARD_SERIAL,
};
delete env.ELECTRON_RUN_AS_NODE;
// The one thing this script must never run without.
if (env.HILTWRIGHT_NO_BOARD !== '1') { console.error('Could not set HILTWRIGHT_NO_BOARD. Not starting the app.'); process.exit(1); }

mkdirSync(outDir, { recursive: true });

// Pages that only show their detail once something is picked: pick the first font in the list before the shot.
const PICK_FIRST_ROW = "document.querySelector('tbody tr:not(.grp)')?.click()";
const OPEN = { fonts: PICK_FIRST_ROW, library: PICK_FIRST_ROW };
const viteBin = join(desktop, '../../node_modules/electron-vite/bin/electron-vite.js');

function shoot({ name, page, js, file: fileName, shots, env: extraEnv }, { w, h }) {
  const file = resolve(outDir, `${fileName ?? name}-${w}x${h}.png`);
  // The tour brings its own example saber, so its shots start from a plain page rather than the fixture's fake connection.
  const tour = name.startsWith('tour');
  return new Promise((done) => {
    const shotEnv = { ...env, ...extraEnv, HILTWRIGHT_W: String(w), HILTWRIGHT_H: String(h), HILTWRIGHT_PAGE: tour ? page : `fake:${page}` };
    if (shots) shotEnv.HILTWRIGHT_SHOTS = JSON.stringify(shots.map((s) => ({ file: resolve(outDir, `${s.name}-${w}x${h}.png`), js: s.js })));
    else shotEnv.HILTWRIGHT_SHOT = file;
    if (!shots && (js ?? OPEN[page])) shotEnv.HILTWRIGHT_SHOT_JS = js ?? OPEN[page];
    const child = spawn(process.execPath, [viteBin, 'dev'], { cwd: desktop, env: shotEnv });
    let log = '';
    let finished = false;
    const finish = (ok) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      else child.kill('SIGKILL');
      if (!ok) console.error(`${name} ${w}x${h}: failed\n${log.split('\n').slice(-15).join('\n')}`);
      else console.log(`${name} ${w}x${h}: ${shots ? `${shots.length} shots in ${outDir}` : file}`);
      // Where each tour card went, and anything wrong with it (Tour.tsx logs one line per step it places).
      if (tour) for (const l of log.split('\n')) if (/\[tour\] (step|refused|not )/.test(l)) console.log(`  ${l.replace(/^.*?\[tour\]/, '[tour]').trim()}`);
      // What a series said about itself as it went (lines it logged as [shots]).
      for (const l of log.split('\n')) if (l.includes('[shots] ')) console.log(`  ${l.replace(/^.*?\[shots\]/, '[shots]').trim()}`);
      setTimeout(() => done(ok), 1500);
    };
    const timer = setTimeout(() => finish(false), shots ? 600000 : 120000);
    const doneLine = shots ? '[main] screenshots done' : '[main] screenshot';
    const onData = (d) => { log += d; if (log.includes(doneLine)) finish(true); };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', () => finish(log.includes(doneLine)));
  });
}

let failed = 0;
try {
  for (const size of SIZES) for (const job of jobs) if (!(await shoot(job.prepare ? { ...job, env: { ...job.env, ...(await job.prepare()) } } : job, size))) failed++;
} finally {
  // What each "show" told the model, from the stand-in's side.
  const told = new Set((openai?.asked ?? []).flatMap((b) => (Array.isArray(b.input) ? b.input : [])).filter((i) => i.type === 'function_call_output' && /in the demo room|with a ring around it/.test(JSON.stringify(i.output))).map((i) => (typeof i.output === 'string' ? i.output : JSON.stringify(i.output))));
  for (const t of told) console.log(`  [shots] shown: ${t}`);
  await openai?.stop();
  rmSync(base, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
