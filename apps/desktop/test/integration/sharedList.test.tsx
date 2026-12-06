// @vitest-environment jsdom
// Integration: a page hook over the bridge. useSharedList(fontLibraryList) on a page whose window.hiltwright is the
// real preload's API, carried to the real handlers and the font library in a temporary data folder.

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fontLibraryList, useSharedList } from '../../src/renderer/src/sharedLists';
import { openBridge, wav, type Bridge } from './bridge';

let b: Bridge;
beforeAll(async () => {
  b = await openBridge();
  vi.stubGlobal('hiltwright', b.api);
});
afterEach(cleanup);
afterAll(async () => { await b?.close(); });

/** Add a font folder named `name` to the library through the folder dialog, as the Fonts page does. */
async function addFont(name: string, seed: number): Promise<void> {
  const dir = join(await b.tempDir('src'), name);
  await mkdir(dir, { recursive: true });
  for (const [n, s] of [['hum01.wav', 0], ['out01.wav', 1], ['in01.wav', 2], ['clsh01.wav', 3]] as const) await writeFile(join(dir, n), wav(10, seed + s));
  b.dialogs.open.push({ canceled: false, filePaths: [dir] });
  const r = await b.api.fontLibrary.addFolder();
  expect(r?.added).toEqual([name]);
}

function Library() {
  const { value, read, failed } = useSharedList(fontLibraryList, []);
  return (
    <div>
      <p>{read ? 'read' : 'loading'}</p>
      {failed && <p role="alert">{failed}</p>}
      <ul>{value.map((f) => <li key={f.folder}>{f.folder}</li>)}</ul>
    </div>
  );
}

describe('the font library list on a page, over the bridge', () => {
  it('shows what the real library holds', async () => {
    await addFont('Graflex', 10);
    render(<Library />);
    await waitFor(() => expect(screen.getByText('read')).toBeTruthy());
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Graflex']);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows a font added through the API once the list is refreshed', async () => {
    render(<Library />);
    await waitFor(() => expect(screen.getByText('Graflex')).toBeTruthy());
    await addFont('Obsidian', 20);
    await act(async () => { await fontLibraryList.refresh(); });
    await waitFor(() => expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Graflex', 'Obsidian']));
  });

  it('a second page opening later shows the list at once, without waiting for a load', async () => {
    render(<Library />);
    // The last list is there on the first render: no "loading" state.
    expect(screen.getByText('read')).toBeTruthy();
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Graflex', 'Obsidian']);
  });
});
