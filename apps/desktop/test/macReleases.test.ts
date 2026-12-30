// Updates on a Mac: a newer version is looked for in GitHub's list of releases (main/macReleases.ts), shown as on
// Windows, and got from the download page, which opens in the browser. Nothing here reaches the network.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { MacReleases, newestForMac } from '../src/main/macReleases';
import { Updates, type UpdatesSys } from '../src/main/updates';
import { TOUR_BLOCKED } from '../src/main/tourGuard';
import { BY_HAND_NOTE, actionLabel, actionsFor, chipText, downloadPage, initialState, isNewer, networkNote, nextState, pretendState, statusText, type UpdateState } from '../src/shared/updates';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const AT = '2026-12-30T10:00:00.000Z';
const SITE = 'https://www.hiltwright.com/download.html';
const API = 'https://api.github.com/repos/safwyls/hiltwright/releases';

/** A release as GitHub lists it, with every file unless told otherwise. */
const release = (version: string, over: Record<string, unknown> = {}) => ({
  tag_name: `v${version}`, draft: false, prerelease: version.includes('-'),
  assets: [`Hiltwright-${version}-setup.exe`, 'latest.yml', `Hiltwright-${version}-mac-arm64.dmg`, `Hiltwright-${version}-mac-x64.dmg`].map((name) => ({ name })),
  ...over,
});
const answer = (body: unknown, status = 200) => vi.fn(async (_url: string, _init: RequestInit) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));

function mac(fetch: ReturnType<typeof answer>, over: Partial<UpdatesSys> = {}, version = '0.4.1') {
  const lines: string[] = [];
  const open = vi.fn(async (_url: string) => undefined);
  const load = vi.fn(async () => new MacReleases({ version, arch: 'arm64', fetch }));
  const up = new Updates({ packaged: true, byHand: true, version, load, open, emit: () => undefined, workInMain: () => [], log: (l) => lines.push(l), now: () => new Date(AT), ...over });
  return { up, open, load, lines };
}

describe('which release is newer', () => {
  it.each([
    ['0.4.1', '0.4.0', true], ['0.4.0', '0.4.1', false], ['0.4.1', '0.4.1', false],
    ['0.10.0', '0.9.9', true], ['1.0.0', '0.99.99', true],
    // A full release is newer than its own betas, and a beta of the next version newer than this one.
    ['0.4.1', '0.4.1-beta.9', true], ['0.4.1-beta.9', '0.4.1', false], ['0.4.2-beta.1', '0.4.1', true],
    ['0.4.1-beta.10', '0.4.1-beta.9', true],
    // Not a release's version, so nothing is known about it.
    ['nightly', '0.4.1', false], ['0.4.1', 'nightly', false], ['0.4.1-rc.1', '0.4.0', false],
  ])('%s over %s: %s', (a, b, newer) => { expect(isNewer(a, b)).toBe(newer); });
});

describe('the newest release for this Mac', () => {
  it('is the highest version, wherever it stands in the list', () => {
    expect(newestForMac([release('0.4.0'), release('0.4.2-beta.1'), release('0.4.1'), release('0.4.1-beta.3')], 'arm64')).toBe('0.4.2-beta.1');
  });

  it('has a disk image for this kind of Mac, and is not a draft', () => {
    const windowsOnly = release('0.6.0', { assets: [{ name: 'Hiltwright-0.6.0-setup.exe' }] });
    const intelOnly = release('0.5.0', { assets: [{ name: 'Hiltwright-0.5.0-mac-x64.dmg' }] });
    const list = [release('0.7.0', { draft: true }), windowsOnly, intelOnly, release('0.4.1')];
    expect(newestForMac(list, 'arm64')).toBe('0.4.1');
    expect(newestForMac(list, 'x64')).toBe('0.5.0');
    expect(newestForMac([windowsOnly], 'arm64')).toBeNull();
  });

  it('copes with an answer that is not a list of releases', () => {
    expect(newestForMac([null, {}, 7, { tag_name: 'v0.9.0' }, { tag_name: 'v0.9.0', assets: [null] }, release('demo-hilts')], 'arm64')).toBeNull();
    expect(newestForMac([], 'arm64')).toBeNull();
  });

  it('looks for the name the build gives the disk image', () => {
    const pkg = JSON.parse(read('../package.json')) as { build: { mac: { artifactName: string; target: { target: string; arch: string[] }[] } } };
    expect(pkg.build.mac.artifactName).toBe('Hiltwright-${version}-mac-${arch}.${ext}');
    expect(pkg.build.mac.target[0]).toMatchObject({ target: 'dmg', arch: ['arm64', 'x64'] });
  });
});

describe('asking GitHub', () => {
  it('with betas off, asks for the release marked Latest; with them on, for the list', async () => {
    const latest = answer(release('0.4.2'));
    expect((await mac(latest, { beta: false }).up.check(true)).version).toBe('0.4.2');
    expect(latest.mock.calls.map(([url]) => url)).toEqual([`${API}/latest`]);

    const list = answer([release('0.4.3-beta.1'), release('0.4.2')]);
    expect((await mac(list, { beta: true }).up.check(true)).version).toBe('0.4.3-beta.1');
    expect(list.mock.calls.map(([url]) => url)).toEqual([`${API}?per_page=30`]);
  });

  it('turning betas on reaches the next check', async () => {
    const fetch = answer(release('0.4.1'));
    const { up } = mac(fetch, { beta: false });
    expect((await up.check(false)).phase).toBe('latest');
    fetch.mockResolvedValue(new Response(JSON.stringify([release('0.4.2-beta.1'), release('0.4.1')])));
    expect((await up.setBeta(true)).phase).toBe('idle');
    expect(await up.check(false)).toMatchObject({ phase: 'available', version: '0.4.2-beta.1' });
  });

  it('says nothing about this copy or its owner', async () => {
    const fetch = answer(release('0.4.1'));
    await mac(fetch).up.check(false);
    const init = fetch.mock.calls[0][1];
    expect(init.headers).toEqual({ accept: 'application/vnd.github+json', 'user-agent': 'Hiltwright' });
    expect(init.credentials).toBe('omit');
    expect(init.body).toBeUndefined();
  });

  it('never offers an older version, or this one again', async () => {
    expect((await mac(answer(release('0.4.1'))).up.check(true)).phase).toBe('latest');
    // A beta copy with betas off waits for a full release newer than itself.
    expect((await mac(answer(release('0.4.1')), { beta: false }, '0.4.2-beta.1').up.check(true)).phase).toBe('latest');
    expect(await mac(answer(release('0.4.2')), { beta: false }, '0.4.2-beta.1').up.check(true)).toMatchObject({ phase: 'available', version: '0.4.2' });
  });

  it.each([
    ['refuses for now', () => answer({ message: 'rate limit' }, 403), 'GitHub refused the request for now. Try again later.'],
    ['is asked too often', () => answer({}, 429), 'GitHub refused the request for now. Try again later.'],
    ['has a problem', () => answer('oops', 502), 'GitHub had a problem answering. Try again later.'],
    ['has no release', () => answer({ message: 'Not Found' }, 404), 'the file was not found on GitHub.'],
    ['answers with a web page', () => answer('<html>sign in to the wifi</html>'), "GitHub's list of releases could not be read."],
  ])('GitHub %s: said plainly when asked for, and quiet when not', async (_what, fetch, words) => {
    const { up } = mac(fetch());
    expect((await up.check(false)).phase).toBe('idle');
    expect(await up.check(true)).toMatchObject({ phase: 'failed', failedAt: 'check', error: words });
  });

  it.each([
    ['offline', new Error('net::ERR_INTERNET_DISCONNECTED')],
    ['no answer in time', Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' })],
  ])('%s is not an error', async (_what, err) => {
    const { up } = mac(vi.fn(async () => { throw err; }));
    expect((await up.check(true)).phase).toBe('offline');
  });

  it('a development run asks nothing', async () => {
    const { up, load } = mac(answer(release('0.4.2')), { packaged: false });
    expect((await up.check(true)).phase).toBe('off');
    expect(load).not.toHaveBeenCalled();
  });
});

describe('the notice and the download page', () => {
  const found = (version = '0.4.2'): UpdateState => nextState(nextState(initialState('0.4.1', true, true), { type: 'check', asked: false }), { type: 'found', version, at: AT });

  it('says a version is available as on Windows, with the download page in place of a download', () => {
    const s = found();
    expect(statusText(s)).toBe('Version 0.4.2 is available.');
    expect(chipText(s)).toBe('Version 0.4.2 is available');
    expect(actionsFor(s)).toEqual(['page', 'check']);
    expect(actionLabel('page', s)).toBe('Open the download page');
    // It stays available: there is nothing here to download or restart.
    expect(nextState(s, { type: 'download' })).toBe(s);
    // On Windows nothing changes.
    expect(actionsFor({ ...s, byHand: false })).toEqual(['download', 'check']);
  });

  it('a full release is on the site; a beta is only on GitHub', () => {
    expect(downloadPage('0.4.2')).toBe(SITE);
    expect(downloadPage('0.4.2-beta.1')).toBe('https://github.com/safwyls/hiltwright/releases/tag/v0.4.2-beta.1');
    for (const v of ['', 'latest', '0.4.2/../../evil', '0.4.2-beta.1?x=1', 'https://example.com']) expect(downloadPage(v), v).toBeNull();
  });

  it('opens the page of the version found, and stays ready to open it again', async () => {
    const { up, open } = mac(answer(release('0.4.2')));
    expect(await up.openPage()).toEqual({ ok: false, text: 'No newer version has been found yet.' });
    await up.check(false);
    expect(await up.openPage()).toEqual({ ok: true, text: '' });
    expect(open.mock.calls).toEqual([[SITE]]);
    expect(up.state().phase).toBe('available');
    // A download asked for anyway changes nothing.
    expect((await up.download()).phase).toBe('available');
  });

  it('gives the address when the browser does not open', async () => {
    const { up } = mac(answer(release('0.4.2')), { open: async () => { throw new Error('no browser'); } });
    await up.check(false);
    expect(await up.openPage()).toEqual({ ok: false, text: `The download page did not open. In your browser, go to ${SITE}` });
  });

  it('is not for a copy that updates itself', async () => {
    const { up, open } = mac(answer(release('0.4.2')), { byHand: false });
    expect(await up.check(false)).toMatchObject({ phase: 'available', byHand: false });
    expect((await up.openPage()).ok).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });

  it('says what a check sends, and what to do with the download', () => {
    expect(networkNote(true)).toMatch(/sends nothing about your sabers or you/);
    expect(networkNote(true)).toMatch(/you get one from the download page\.$/);
    expect(networkNote(false)).toMatch(/downloaded only when you press Download\.$/);
    expect(BY_HAND_NOTE).toMatch(/drag the new app to Applications over the old one/);
    for (const text of [networkNote(true), networkNote(false), BY_HAND_NOTE]) expect(text).not.toMatch(/—|(^|\. )Its? /);
  });

  it('can be photographed in a development run, where no browser opens', async () => {
    expect(pretendState('available:mac', '0.4.1')).toMatchObject({ phase: 'available', byHand: true });
    expect(pretendState('available', '0.4.1')).toMatchObject({ phase: 'available', byHand: false });
    const { up, open, load } = mac(answer({}), { packaged: false, pretend: 'available:mac' });
    expect((await up.openPage()).ok).toBe(true);
    expect(open).not.toHaveBeenCalled();
    expect(load).not.toHaveBeenCalled();
  });

  it('main gives a Mac its own check, and the tour cannot open the page', () => {
    const ipc = read('../src/main/ipc.ts');
    expect(ipc).toMatch(/const mac = process\.platform === 'darwin';/);
    expect(ipc).toMatch(/packaged: app\.isPackaged && \(process\.platform === 'win32' \|\| mac\), version: app\.getVersion\(\), byHand: mac,/);
    expect(ipc).toMatch(/mac \? new MacReleases\(/);
    expect(TOUR_BLOCKED.has('updates:openPage')).toBe(true);
  });
});
