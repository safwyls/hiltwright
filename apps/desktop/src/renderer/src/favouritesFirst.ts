// Favourites first: a setting (Settings › Font pickers) that puts the fonts the owner has hearted in the Font library
// at the top wherever a font is chosen: the Presets font picker, the library list on Install › Fonts, and the demo
// room's font list. Kept in localStorage with the page's other small settings, so the guided tour puts it back as it
// was. Off unless the owner turns it on, so a list keeps the order it had before.

import type { LibraryFont } from '../../shared/api';

export const FAVOURITES_FIRST_KEY = 'hiltwright.fonts.favouritesFirst';

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const storage = (): Store | null => { try { return localStorage; } catch { return null; } };

/** Whether favourites come first. Only '1' turns it on; anything else, or no storage, is off. */
export function favouritesFirst(store: Store | null = storage()): boolean {
  try { return store?.getItem(FAVOURITES_FIRST_KEY) === '1'; } catch { return false; }
}

export function setFavouritesFirst(on: boolean, store: Store | null = storage()): void {
  try { store?.setItem(FAVOURITES_FIRST_KEY, on ? '1' : '0'); } catch { /* private mode: it lasts for this run */ }
}

/** The fonts with the favourites moved to the top when `on`; each part keeps the order it had. A new list either way. */
export function favouritesOnTop<T extends Pick<LibraryFont, 'meta'>>(fonts: readonly T[], on: boolean): T[] {
  return on ? [...fonts.filter((f) => f.meta.favourite), ...fonts.filter((f) => !f.meta.favourite)] : [...fonts];
}
