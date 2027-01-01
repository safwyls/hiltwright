// @vitest-environment jsdom
// The display's pages in the workshop on the website: the app's real Visualizers page and Visualizer editor in the
// website's frame (web/WebApp.tsx), over the website's real stand-in for the app (web/webApi.ts). The blade pages are
// stubs, as in webApp.test.tsx. jsdom draws nothing, so what a screen shows is checked in core.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { STARTER_VISUALIZERS, readVisualizerShare } from '@hiltwright/core';

vi.mock('../../src/renderer/src/Looks', async () => ({ Looks: (await import('./mShellFakes')).webLooksStub() }));
vi.mock('../../src/renderer/src/StyleEditor', async () => ({ StyleEditor: (await import('./mShellFakes')).stub('StyleEditor') }));
vi.mock('../../src/renderer/src/Demo', async () => ({ Demo: (await import('./mShellFakes')).stub('Demo') }));

// First, as in web/main.tsx: the pages read window.hiltwright as they load.
import { webApi } from '../../src/renderer/web/webApi';
import { WebApp } from '../../src/renderer/web/WebApp';
import { visualizerList } from '../../src/renderer/src/sharedLists';

const OURS = STARTER_VISUALIZERS[0];
const downloads: { name: string; blob: Blob }[] = [];
let lastBlob: Blob;

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
  if (typeof PointerEvent === 'undefined') (window as unknown as { PointerEvent: unknown }).PointerEvent = class extends MouseEvent {};
  (window as unknown as { matchMedia: unknown }).matchMedia = (q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined });
  Object.assign(URL, { createObjectURL: (b: Blob) => { lastBlob = b; return 'blob:test'; }, revokeObjectURL: () => undefined });
});
beforeEach(async () => {
  downloads.length = 0;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { if (this.download) downloads.push({ name: this.download, blob: lastBlob }); });
  for (const v of await webApi.visualizers.list()) await webApi.visualizers.remove(v.id);
  for (const key of ['style', 'visualizer']) await webApi.drafts.clear(key);
  await visualizerList.refresh();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const settle = async () => { await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function open(hash: string) {
  history.replaceState(null, '', `/workshop/${hash}`);
  const user = userEvent.setup({ delay: null });
  render(<WebApp />);
  await settle();
  return user;
}
const heading = () => screen.getByRole('heading', { level: 1 }).textContent;
const nav = (name: string) => within(screen.getByRole('navigation')).getByRole('link', { name });
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const main = () => screen.getByRole('main');

describe('Visualizers on the website', () => {
  it('opens at its own address, with help for these pages', async () => {
    const user = await open('#visualizers');
    expect(heading()).toBe('Visualizers');
    expect(nav('Visualizers').getAttribute('aria-current')).toBe('page');
    expect(nav('Help').getAttribute('href')).toBe('../docs/visualizers.html');
    await user.click(nav('Visualizer editor')); await settle();
    expect(heading()).toBe('Visualizer editor');
    expect(location.hash).toBe('#visualizer-editor');
    expect(nav('Help').getAttribute('href')).toBe('../docs/visualizers.html');
    await user.click(nav('Styles')); await settle();
    expect(nav('Help').getAttribute('href')).toBe('../docs/styles.html');
  });

  it('says ours come with the app, and never offers a saber', async () => {
    await open('#visualizers');
    const detail = screen.getByRole('region', { name: OURS.name });
    expect(detail.textContent).toContain(`${OURS.name} comes with the Hiltwright app`);
    expect(within(detail).getByRole('link', { name: 'Get the app' }).getAttribute('href')).toBe('../download.html');
    expect(within(detail).queryByRole('button', { name: 'Save for the app' })).toBeNull();
    expect(within(detail).queryByRole('button', { name: 'Use it' })).toBeNull();
    expect(within(detail).getByRole('button', { name: 'Export' })).toBeTruthy();
  });

  it('takes a copy of ours from the editor to a file for the app', async () => {
    const user = await open('#visualizers');
    await user.click(button('Edit a copy')); await settle();
    expect(heading()).toBe('Visualizer editor');
    const name = screen.getByRole('textbox', { name: 'Name' });
    await user.clear(name); await user.type(name, 'Night watch');
    await user.click(button('Save')); await settle();
    expect(main().textContent).toContain('last until this tab is closed');
    expect(main().textContent).not.toContain('Install, Display');

    await user.click(nav('Visualizers')); await settle();
    const detail = screen.getByRole('region', { name: 'Night watch' });
    expect(detail.textContent).toContain('last until this tab is closed');
    await user.click(within(detail).getByRole('button', { name: 'Save for the app' })); await settle();
    expect(downloads.map((d) => d.name)).toEqual(['Night watch.hwviz']);
    const share = readVisualizerShare(JSON.parse(await downloads[0].blob.text()));
    expect(share.refused).toBe(0);
    expect(share.visualizers.map((v) => v.name)).toEqual(['Night watch']);
    expect(share.visualizers[0].elements.length).toBe(OURS.elements.length);
  });

  it('asks before leaving the editor with something unsaved', async () => {
    const user = await open('#visualizer-editor');
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Half done');
    await user.click(nav('Demo room')); await settle();
    expect(heading()).toBe('Visualizer editor');
    await user.click(button('Leave without saving')); await settle();
    expect(heading()).toBe('Demo room');
  });

  it('offers back what the tab lost, without speaking of the app', async () => {
    await webApi.drafts.put('visualizer', { ...OURS, id: 'viz_lost', name: 'Lost one' });
    await open('#visualizer-editor');
    expect(main().textContent).toContain('“Lost one” was not saved when this page last closed.');
  });
});
