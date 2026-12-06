// The git side of a release: the tags, the commits between two points, a tag's own message, and the notes put
// together from them. Used by scripts/release/plan.mjs (in the Release workflow) and site/build.mjs (the website's
// version and release notes). The rules themselves are in lib.mjs.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { changeList, composeNotes, latestFull, previousFull, previousRelease } from './lib.mjs';

export function git(repo, args) {
  return execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

export const tagsIn = (repo) => git(repo, ['tag', '--list', 'v*']).split('\n').filter(Boolean);

/** Commit subjects in from..to (merges left out), oldest first; every commit up to `to` when from is null. */
export function subjects(repo, from, to) {
  const out = git(repo, ['log', '--no-merges', '--reverse', '--format=%s', from ? `${from}..${to}` : to]);
  return changeList(out.split('\n'));
}

/** An annotated tag's own message (git tag -a), or '' for a lightweight tag. */
export function tagMessage(repo, tag) {
  if (git(repo, ['cat-file', '-t', tag]) !== 'tag') return '';
  return git(repo, ['tag', '--list', '--format=%(contents)', tag]).replace(/-----BEGIN [A-Z ]*SIGNATURE-----[\s\S]*$/, '').trim();
}

const template = (repo) => readFileSync(join(repo, 'docs/release-notes-template.md'), 'utf8');

/** Notes for a beta built from `to` (a commit or HEAD). */
export function betaNotes(repo, version, to, tags = tagsIn(repo)) {
  const prev = previousRelease(tags, version);
  const full = latestFull(tags);
  const earlier = prev && full && prev.tag !== full.tag ? subjects(repo, full.tag, prev.tag) : [];
  return composeNotes(template(repo), { version, beta: true, changes: subjects(repo, prev?.tag ?? null, to), earlier, since: prev?.tag ?? null, sinceFull: full?.tag ?? null });
}

/** Notes for a full release tagged v<version>. */
export function fullNotes(repo, version, tags = tagsIn(repo)) {
  const tag = `v${version}`;
  const prev = previousFull(tags, version);
  return composeNotes(template(repo), { version, beta: false, intro: tagMessage(repo, tag), changes: subjects(repo, prev?.tag ?? null, tag), since: prev?.tag ?? null });
}
