// What the assistant can do around the app, whichever assistant it is: the tools a model is told about, and the words
// the owner reads while one runs. Main offers them (main/assistant.ts) and the page carries them out through the same
// functions its own buttons use (renderer assistantActions.ts), so the tour, a borrowed card and a style not saved yet
// hold the assistant back as they hold the owner.
//
// Some steps stay the owner's, and no tool for them may be added: confirming the wiring and changing pins, building,
// installing or restoring firmware, the driver, anything that deletes from a card, and removing a saber or a style. For
// those the assistant opens the page and points at the button.

/** The pages, by the shell's ids (App.tsx), as the assistant and the owner call them. */
export const APP_PAGES = {
  armory: 'Armory', wiring: 'Install › Wiring', fonts: 'Install › Fonts', presets: 'Install › Presets', display: 'Install › Display', card: 'Install › Card', build: 'Install › Build & Flash',
  'live-presets': 'Live › Presets', diag: 'Live › Controls', 'live-card': 'Live › Card',
  looks: 'Styles', editor: 'Style editor', library: 'Font library', visualizers: 'Visualizers', 'viz-editor': 'Visualizer editor', contributors: 'Contributors', demo: 'Demo room', settings: 'Settings', about: 'About',
} as const;
export type AppPage = keyof typeof APP_PAGES;
export const isAppPage = (v: unknown): v is AppPage => typeof v === 'string' && Object.hasOwn(APP_PAGES, v);

/** Things on the pages the assistant can point at: `data-tour` names, with the page each is on (null: on every page). */
export const APP_PARTS = {
  'top-status': null, 'nav-install': null, 'nav-live': null,
  'armory-sabers': 'armory', 'armory-new': 'armory', 'armory-progress': 'armory',
  'wiring-board': 'wiring', 'wiring-basics': 'wiring', 'wiring-blades': 'wiring', 'wiring-pins': 'wiring', 'wiring-confirm': 'wiring', 'wiring-pads': 'wiring',
  'fontchoice-chosen': 'fonts', 'fontchoice-library': 'fonts',
  'presets-list': 'presets', 'presets-fields': 'presets', 'presets-styles': 'presets', 'presets-sets': 'presets',
  'display-main': 'display', 'display-setup': 'display', 'display-moments': 'display', 'display-pick': 'display',
  'card-trip': 'card',
  'build-steps': 'build', 'build-compiler': 'build', 'build-build': 'build', 'build-install': 'build', 'build-workspace': 'build',
  'diag-console': 'diag', 'diag-save': 'diag', 'fonts-card': 'live-card',
  'looks-grid': 'looks', 'looks-detail': 'looks', 'looks-use': 'looks', 'looks-new': 'looks',
  'editor-mode': 'editor', 'editor-layers': 'editor', 'editor-preview': 'editor',
  'library-table': 'library',
  'viz-grid': 'visualizers', 'viz-detail': 'visualizers', 'viz-use': 'visualizers',
  'viz-elements': 'viz-editor', 'viz-stage': 'viz-editor', 'viz-layers': 'viz-editor', 'viz-settings': 'viz-editor', 'viz-save': 'viz-editor',
  'contributors-list': 'contributors', 'demo-panel': 'demo', 'demo-deck': 'demo', 'demo-scene': 'demo', 'about-panel': 'about',
  'settings-theme': 'settings', 'settings-fonts': 'settings', 'settings-assistant': 'settings', 'settings-updates': 'settings',
} as const satisfies Record<string, AppPage | null>;
export type AppPart = keyof typeof APP_PARTS;

/** Single things the assistant can show, with the pages that have them. One that is open is used; the first is where it goes from any other page. */
export const SHOW_ON = {
  style: ['looks', 'demo'], font: ['library', 'demo', 'fonts', 'card', 'live-card'], preset: ['presets', 'live-presets'],
  saber: ['armory'], contributor: ['contributors'], theme: ['settings'], layer: ['editor'],
} as const satisfies Record<string, readonly AppPage[]>;
export type ShowKind = keyof typeof SHOW_ON;
export const isShowKind = (v: unknown): v is ShowKind => typeof v === 'string' && Object.hasOwn(SHOW_ON, v);

export type AppToolName =
  | 'go_to' | 'show' | 'point_at' | 'read_page' | 'look_up'
  | 'choose_fonts' | 'change_presets' | 'put_style' | 'open_style' | 'save_style'
  | 'change_saber' | 'adjust_saber' | 'change_app';

export interface AppTool { name: AppToolName; description: string; parameters: Record<string, unknown> }

/** What a tool came to, for the model. */
export interface AppToolResult { ok: boolean; text: string }

const object = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const text = (description: string) => ({ type: 'string', description });
const maybe = (type: 'string' | 'integer' | 'number' | 'boolean', description: string) => ({ type: [type, 'null'], description });
const list = (items: object, description: string) => ({ type: 'array', items, description });
const WHERE = { type: 'string', enum: ['setup', 'saber'], description: '"setup" is the list for the next install, on this computer: the usual choice. "saber" changes the saber that is plugged in now, at once, and the owner is asked first.' };

export const LOOK_UPS = ['setup', 'saber', 'sabers', 'fonts', 'styles', 'check'] as const;
export type LookUp = (typeof LOOK_UPS)[number];
export const SABER_EFFECTS = ['on', 'off', 'clash', 'blast', 'force', 'stab'] as const;
export const PRESET_CHANGES = ['add', 'edit', 'move', 'copy', 'remove'] as const;

export const APP_TOOLS: readonly AppTool[] = [
  {
    name: 'go_to',
    description: 'Open a page of the app for the owner. To let them see one thing on it, use show or point_at, which open the page too.',
    parameters: object({ page: { type: 'string', enum: Object.keys(APP_PAGES) } }),
  },
  {
    name: 'show',
    description: 'Show the owner one thing: select it, scroll to it and ring it. It stays on the page that is open when that page has such things, and opens another only when it does not. In the demo room a style goes on the blade, which ignites, and moves when the style answers to movement; a font is played there. Use it whenever they ask to see, find, pick or be shown one, and never only name it. It finds the best match for their own words, so nothing has to be looked up first: a style by what it does or whose saber it is like, and a font by its name or by how it sounds, such as "deep and aggressive", which the app has measured.',
    parameters: object({
      what: { type: 'string', enum: Object.keys(SHOW_ON), description: '"layer" is a layer or an effect of the style that is open in the editor.' },
      name: text('Its name, id or number, or what the owner said they want, such as "tip glows when I swing".'),
      play: { type: 'boolean', description: 'True only when they are not in the demo room and ask to see a style on a lit blade or to hear a font: it opens the demo room. False otherwise.' },
      colour: maybe('string', 'For a style in the demo room: the base colour to try on it, as #rrggbb. Give it whenever a colour is wanted. Null leaves the style its own, which for most is blue.'),
    }),
  },
  {
    name: 'point_at',
    description: 'Open the right page and ring a part of it, or one button, tab, field or heading, so the owner sees where to click. A tab is opened as well. Use it for every step that is the owner\'s own to take.',
    parameters: object({
      part: { type: ['string', 'null'], enum: [...Object.keys(APP_PARTS), null], description: 'Null for the page that is open.' },
      label: maybe('string', 'The words on the one button, tab, field or heading to ring, as read_page gives them. Null to ring the whole part.'),
    }),
  },
  {
    name: 'read_page',
    description: 'Read the words, buttons and fields on the page as the owner sees it now, and what its drawings show, such as the pads of the board on Wiring. Use it when they ask about something in front of them, such as a warning, an error or a setting.',
    parameters: object({}),
  },
  {
    name: 'look_up',
    description: 'Read what the app holds. "setup": the saber\'s setup for the next install, with its wiring, the pads marked as soldered, and every preset\'s font and styles. "saber": the presets on the saber itself, as last read. "sabers": every saber the app knows. "fonts": the sound fonts on this computer, with how each was measured to sound. "styles": the styles that can go on a preset, with their ids and live settings. "check": what would stop a build, or is worth fixing first.',
    parameters: object({ what: { type: 'string', enum: [...LOOK_UPS] }, search: maybe('string', 'For fonts and styles: a word to narrow the list, and for fonts also words for a sound, such as "deep crackling". Null for all.') }),
  },
  {
    name: 'choose_fonts',
    description: 'Choose which sound fonts the saber gets with the next install, and the voice pack its menus speak in. Font names as "look_up fonts" lists them.',
    parameters: object({
      add: list({ type: 'string' }, 'Fonts to add. Empty for none.'),
      drop: list({ type: 'string' }, 'Fonts to take off the list. One a preset still uses stays.'),
      voice_pack: maybe('string', 'The name of a voice pack, or null to leave it.'),
    }),
  },
  {
    name: 'change_presets',
    description: 'Add, edit, move, copy or remove presets. The changes are made in order, and each number counts the list as the changes before it left it, from 1.',
    parameters: object({
      where: WHERE,
      changes: list(object({
        do: { type: 'string', enum: [...PRESET_CHANGES], description: '"add" makes a new preset at the end, and is for the setup only.' },
        preset: maybe('integer', 'The preset\'s number. Null for "add".'),
        name: maybe('string', 'For "add" and "edit": the name to give it. Null to leave it, or to name a new one after its font.'),
        font: maybe('string', 'For "add" and "edit": the font\'s folder name. Null to leave it.'),
        track: maybe('string', 'For "edit": the music track, such as "tracks/march.wav". Null to leave it.'),
        to: maybe('integer', 'For "move": the number it should have after.'),
      }), 'At most 40.'),
    }),
  },
  {
    name: 'put_style',
    description: 'Put a style on one blade of one or more presets. A style that is not in the saber\'s firmware yet can only go in the setup, and reaches the saber with the next install.',
    parameters: object({
      where: WHERE,
      presets: list({ type: 'integer' }, 'The presets\' numbers, from 1.'),
      blade: maybe('integer', 'The blade\'s number, from 1. Null for the main blade.'),
      style: maybe('string', 'The style\'s id, from "look_up styles". Null to keep the style that is there and change only its settings.'),
      settings: list(object({ setting: text('A live setting of the style by name, such as "Base colour".'), value: text('A colour as #rrggbb, or a number: milliseconds for a time.') }), 'Settings to change. Empty to keep the ones the blade has.'),
    }),
  },
  {
    name: 'open_style',
    description: 'Open one of the owner\'s own styles in the style editor, or a new one. To make or change a style, use propose_style, which opens the editor by itself.',
    parameters: object({ style: maybe('string', 'The style\'s id or name. Null for a new style.') }),
  },
  {
    name: 'save_style',
    description: 'Save the style that is open in the editor to the owner\'s Styles, so it can go on a preset. Use it when they ask to save, or when what they asked for needs the style saved. Returns its id.',
    parameters: object({}),
  },
  {
    name: 'change_saber',
    description: '"pick" chooses the saber to work on. "rename" gives the saber worked on a new name. "plan" starts a setup for a saber that is not here yet.',
    parameters: object({ do: { type: 'string', enum: ['pick', 'rename', 'plan'] }, name: text('For "pick", the saber\'s name. For "rename" and "plan", the new name.') }),
  },
  {
    name: 'adjust_saber',
    description: 'Change a setting of the saber that is plugged in, or play an effect on it. The owner is asked first, every time.',
    parameters: object({
      volume: maybe('integer', '0 to 3000. 1800 is usual, and above 2000 can distort a small speaker.'),
      brightness: maybe('integer', 'Blade brightness in percent, 10 to 100.'),
      clash: maybe('number', 'The force of a hit that counts as a clash, 1 to 8 g. Higher is less sensitive.'),
      effect: { type: ['string', 'null'], enum: [...SABER_EFFECTS, null], description: '"on" ignites the blade and "off" retracts it.' },
    }),
  },
  {
    name: 'change_app',
    description: 'Change a setting of the app: its theme, or whether favourite fonts come first in lists.',
    parameters: object({ theme: maybe('string', 'The theme\'s name, as Settings shows it. Null to leave it.'), favourites_first: maybe('boolean', 'Null to leave it.') }),
  },
];

/** What the owner reads while a tool runs. */
export const APP_TOOL_WORDS: Record<AppToolName, string> = {
  go_to: 'Opening the page', show: 'Finding it to show you', point_at: 'Finding it on the page', read_page: 'Reading the page', look_up: 'Looking at your setup',
  choose_fonts: 'Changing the fonts', change_presets: 'Changing the presets', put_style: 'Putting the style on', open_style: 'Opening the style editor', save_style: 'Saving the style',
  change_saber: 'Changing the saber', adjust_saber: 'Adjusting the saber', change_app: 'Changing the settings',
};
export const isAppTool = (v: unknown): v is AppToolName => typeof v === 'string' && Object.hasOwn(APP_TOOL_WORDS, v);
