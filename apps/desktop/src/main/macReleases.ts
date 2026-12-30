// Newer versions on a Mac. macOS lets only a signed app update itself, and Hiltwright is not signed, so here a newer
// version is only looked for: getting it opens the download page in the browser (Updates.openPage).
//
// It stands in for electron-updater, whose own check would ask each release for an update file the Mac builds do not
// have (latest-mac.yml). GitHub's list of releases is asked instead, and the choice is the same as on Windows: with
// betas on the newest release, beta or full; with them off the one marked Latest.

import type { OutgoingHttpHeaders } from 'node:http';
import { isNewer } from '../shared/updates';
import type { UpdaterLike } from './updates';

const RELEASES = 'https://api.github.com/repos/safwyls/hiltwright/releases';
const TIMEOUT_MS = 30_000;

/**
 * The newest version in GitHub's answer with a disk image for this kind of Mac, or null. One whose files are not there,
 * or a draft, is passed over, so nobody is sent to a page with nothing for them.
 */
export function newestForMac(releases: readonly unknown[], arch: string): string | null {
  let newest: string | null = null;
  for (const r of releases as { tag_name?: unknown; draft?: unknown; assets?: unknown }[]) {
    if (typeof r?.tag_name !== 'string' || r.draft === true || !Array.isArray(r.assets)) continue;
    const version = r.tag_name.replace(/^v/, '');
    // The name electron-builder gives the disk image (package.json, build.mac.artifactName).
    const image = `Hiltwright-${version}-mac-${arch}.dmg`;
    if (!r.assets.some((a: { name?: unknown } | null) => a?.name === image)) continue;
    // A tag that is not a release's version is newer than nothing, so it never counts.
    if (isNewer(version, newest ?? '0.0.0-beta.0')) newest = version;
  }
  return newest;
}

export interface MacReleasesOptions {
  /** This copy's version. */
  version: string;
  /** arm64 or x64, as this copy was built. */
  arch: string;
  /** Electron's own fetch, which goes through the system's proxy. */
  fetch: (url: string, init: RequestInit) => Promise<Response>;
}

export class MacReleases implements UpdaterLike {
  // Set by configure(), as on electron-updater. Only the choice of betas means anything here.
  allowPrerelease = false;
  autoDownload = false;
  autoInstallOnAppQuit = false;
  allowDowngrade = false;
  requestHeaders: OutgoingHttpHeaders | null = null;
  logger: unknown = null;

  constructor(private readonly o: MacReleasesOptions) {}

  async checkForUpdates(): Promise<{ isUpdateAvailable: boolean; updateInfo: { version: string } }> {
    const answer = await this.ask(this.allowPrerelease ? `${RELEASES}?per_page=30` : `${RELEASES}/latest`);
    const newest = newestForMac(Array.isArray(answer) ? answer : [answer], this.o.arch);
    return { isUpdateAvailable: !!newest && isNewer(newest, this.o.version), updateInfo: { version: newest ?? this.o.version } };
  }

  /** Failures are worded as electron-updater's are, so the page says them the same way (plainReason). */
  private async ask(url: string): Promise<unknown> {
    let r: Response;
    try {
      // GitHub wants a name for the program asking. No cookies, and nothing about this copy.
      r = await this.o.fetch(url, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'Hiltwright' }, credentials: 'omit', signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (err) {
      throw (err as { name?: string } | null)?.name === 'TimeoutError' ? new Error('ETIMEDOUT: GitHub did not answer in time') : err;
    }
    if (!r.ok) throw new Error(`HttpError: ${r.status}`);
    try { return await r.json(); } catch (err) { throw new Error(`Cannot parse releases feed: ${err instanceof Error ? err.message : String(err)}`); }
  }

  /** Never reached: a Mac's state offers no download (byHand, in shared/updates.ts). */
  async downloadUpdate(): Promise<never> { throw new Error('A Mac copy does not download updates'); }
  quitAndInstall(): void { throw new Error('A Mac copy does not install updates'); }
  on(): this { return this; }
}
