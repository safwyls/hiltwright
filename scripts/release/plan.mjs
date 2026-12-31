// Works out the release a workflow run makes, and writes its notes. Run by .github/workflows/release.yml:
//
//   node scripts/release/plan.mjs --notes <file>            a beta of the commit checked out (a push to main)
//   node scripts/release/plan.mjs --notes <file> --tag v0.4.0   a full release (a pushed vX.Y.Z tag)
//
// In a workflow the tag comes from GITHUB_REF_TYPE / GITHUB_REF_NAME, and the answers go to GITHUB_OUTPUT:
//   version     0.3.1-beta.3 or 0.4.0
//   tag         v<version>
//   prerelease  true for a beta
//   skip        true when this commit is already a release (a re-run of a finished beta): nothing is made
//   checked     where these files already passed every check, so they do not run again: "on <the pull request's run>",
//               or "as v0.4.0-beta.3" for a full release of a commit that is already a beta. Empty when nothing
//               proves it, and the release then runs the checks before it publishes
// Run it locally to see what the next release would be; it changes nothing.

import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkedRunFor } from './checked.mjs';
import { checkedAs, fullTagProblem, nextBeta, parseTag } from './lib.mjs';
import { betaNotes, fullNotes, git, tagsIn } from './git.mjs';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const notesFile = arg('--notes');
if (!notesFile) { console.error('Usage: node scripts/release/plan.mjs --notes <file> [--tag vX.Y.Z]'); process.exit(2); }
const tag = arg('--tag') ?? (process.env.GITHUB_REF_TYPE === 'tag' ? process.env.GITHUB_REF_NAME : undefined);

const out = {};
/** The pull request's checks of exactly these files: the same git tree, whatever the commit. */
const checkedBefore = async (commit) => { const run = await checkedRunFor(git(repo, ['rev-parse', `${commit}^{tree}`])); return run ? `on ${run}` : ''; };
const tags = tagsIn(repo);
if (tag) {
  const problem = fullTagProblem(tag, tags);
  if (problem) { console.error(problem); process.exit(1); }
  // A full release is made from main's history only, so it carries only what was merged.
  let onMain = true;
  try { git(repo, ['merge-base', '--is-ancestor', tag, 'origin/main']); } catch (err) {
    if (err.status === 1) onMain = false; else console.warn('Could not check that the tag is on main (no origin/main here).');
  }
  if (!onMain) { console.error(`${tag} is not on main. Tag a commit that is on main.`); process.exit(1); }
  out.version = tag.replace(/^v/, '');
  out.prerelease = 'false';
  out.skip = 'false';
  // ^{commit}: an annotated tag is an object of its own, and no other tag points at that.
  const beta = checkedAs(git(repo, ['tag', '--points-at', `${tag}^{commit}`]).split('\n'));
  out.checked = beta ? `as ${beta}` : await checkedBefore(tag);
  writeFileSync(notesFile, fullNotes(repo, out.version, tags));
} else {
  const sha = process.env.GITHUB_SHA || git(repo, ['rev-parse', 'HEAD']);
  // Already a release (a re-run, or a full release tagged on this commit before its beta's run started): none made.
  const already = git(repo, ['tag', '--points-at', sha]).split('\n').filter((t) => parseTag(t));
  const planned = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')).version;
  out.version = nextBeta(tags, planned);
  out.prerelease = 'true';
  out.skip = already.length ? 'true' : 'false';
  out.checked = already.length ? '' : await checkedBefore(sha);
  if (already.length) console.log(`This commit is already ${already.join(', ')}: no new beta.`);
  writeFileSync(notesFile, betaNotes(repo, out.version, sha, tags));
}
out.tag = `v${out.version}`;

const checks = out.skip === 'true' ? '' : out.checked ? `These files passed every check ${out.checked}, so they are only packaged.` : 'Nothing shows that these files were checked before, so the checks run now.';
console.log(`Release: ${out.tag} (${out.prerelease === 'true' ? 'beta' : 'full release'})${out.skip === 'true' ? ', skipped' : ''}. Notes in ${notesFile}.${checks ? ` ${checks}` : ''}`);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(out).map(([k, v]) => `${k}=${v}\n`).join(''));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### ${out.tag}${out.skip === 'true' ? ' (already released, skipped)' : ''}\n\n${checks ? `${checks}\n\n` : ''}${readFileSync(notesFile, 'utf8')}\n`);
