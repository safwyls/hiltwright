// What the next release is called and what its notes say, worked out from the repository's tags and commits.
// Pure functions: scripts/release/plan.mjs gathers the tags and commits with git, and site/build.mjs uses the same
// rules for the website. Tests: node --test "scripts/release/*.test.mjs"
//
// Versions: a full release is tagged vX.Y.Z by the owner. Every push to main is a beta of the next patch after the
// newest full release, numbered on from the betas already tagged: after v0.3.0 and v0.3.1-beta.2 comes 0.3.1-beta.3.
// To aim the betas at a bigger version, set the root package.json's version to it (0.4.0): betas are then 0.4.0-beta.N
// until v0.4.0 is tagged.

const TAG = /^v(\d+)\.(\d+)\.(\d+)(?:-beta\.(\d+))?$/;
const PLAIN = /^(\d+)\.(\d+)\.(\d+)$/;

/** A release tag (v1.2.3 or v1.2.3-beta.4) as numbers, or null for any other tag (voicepacks-1, v1.2.3-alpha). */
export function parseTag(tag) {
  const m = TAG.exec(tag.trim());
  if (!m) return null;
  return { tag: tag.trim(), major: +m[1], minor: +m[2], patch: +m[3], beta: m[4] === undefined ? null : +m[4] };
}

/** Semver order: by number, and a beta before the full release of the same number. */
export function compare(a, b) {
  return a.major - b.major || a.minor - b.minor || a.patch - b.patch
    || (a.beta === b.beta ? 0 : a.beta === null ? 1 : b.beta === null ? -1 : a.beta - b.beta);
}

const base = (v) => `${v.major}.${v.minor}.${v.patch}`;
export const versionOf = (v) => (v.beta === null ? base(v) : `${base(v)}-beta.${v.beta}`);
const releases = (tags) => tags.map(parseTag).filter(Boolean).sort(compare);

/** The newest full release's tag (v0.3.0), or null before the first. */
export function latestFull(tags) {
  const full = releases(tags).filter((v) => v.beta === null);
  return full.length ? full[full.length - 1] : null;
}

/** The release just before this version, beta or full, or null. */
export function previousRelease(tags, version) {
  const me = parseTag(`v${version}`);
  const before = releases(tags).filter((v) => compare(v, me) < 0);
  return before.length ? before[before.length - 1] : null;
}

/** The full release before this one, or null. */
export function previousFull(tags, version) {
  const me = parseTag(`v${version}`);
  const before = releases(tags).filter((v) => v.beta === null && compare(v, me) < 0);
  return before.length ? before[before.length - 1] : null;
}

/**
 * The next beta's version: the patch after the newest full release, or the root package.json's version when that is
 * a plain X.Y.Z above the newest full release, numbered one past the betas of that version already tagged.
 */
export function nextBeta(tags, planned) {
  const full = latestFull(tags);
  let target = full ? { major: full.major, minor: full.minor, patch: full.patch + 1, beta: null } : { major: 0, minor: 0, patch: 1, beta: null };
  const p = PLAIN.exec(String(planned ?? '').trim());
  if (p) {
    const want = { major: +p[1], minor: +p[2], patch: +p[3], beta: null };
    if (compare(want, target) > 0) target = want;
  }
  const n = releases(tags).filter((v) => v.beta !== null && base(v) === base(target)).reduce((max, v) => Math.max(max, v.beta), 0);
  return `${base(target)}-beta.${n + 1}`;
}

/** Why this tag can't be a full release, or null when it can: vX.Y.Z, newer than every full release before it. */
export function fullTagProblem(tag, tags) {
  const v = parseTag(tag);
  if (!v || v.beta !== null) return `${tag} is not a full release tag: a full release is tagged vX.Y.Z, such as v0.4.0.`;
  const full = latestFull(tags.filter((t) => t.trim() !== tag.trim()));
  if (full && compare(v, full) <= 0) return `${tag} is not newer than ${full.tag}, the newest full release.`;
  return null;
}

/**
 * The beta that already passed every check on a commit, from the tags on that commit, or null. The Release workflow
 * tags a beta only as it publishes it, after the checks passed on Windows and on a Mac, so a full release of the same
 * commit need not run them again.
 */
export function checkedAs(tagsOnCommit) {
  const betas = releases(tagsOnCommit).filter((v) => v.beta !== null);
  return betas.length ? betas[betas.length - 1].tag : null;
}

/** What the Checks workflow calls its record that the files of a git tree passed (checks.yml, the record job). */
export const recordName = (tree) => `checked-${tree}`;

/**
 * The run that checked a tree, from GitHub's list of artifacts, or null. Only a record that is still there and was made
 * in this repository counts: a pull request from a fork runs the workflow as the fork wrote it, so its record proves
 * nothing, and the release checks those files itself.
 */
export function recordedRun(artifacts, tree) {
  const mine = (artifacts ?? []).filter((a) => a.name === recordName(tree) && a.expired === false
    && a.workflow_run?.id && a.workflow_run.repository_id && a.workflow_run.head_repository_id === a.workflow_run.repository_id);
  return mine.length ? Math.max(...mine.map((a) => a.workflow_run.id)) : null;
}

// Commits that say nothing about the app: the hand-made releases' version bumps, and commits whose subject starts
// with CI:, Site: or Docs: (the release machinery, the website, the docs).
const NOT_THE_APP = /^(Release \d|(CI|Site|Docs):)/i;

/** Commit subjects worth listing in an app's release notes: not about the app's surroundings, no blanks, no repeats. */
export function changeList(subjects) {
  const out = [];
  for (const s of subjects.map((x) => x.trim())) if (s && !NOT_THE_APP.test(s) && !out.includes(s)) out.push(s);
  return out;
}

const bullets = (list) => list.map((s) => `- ${s}`).join('\n');

/**
 * A release's notes, from the template (docs/release-notes-template.md). The template's {{version}} is the version,
 * a block between <!-- beta --> and <!-- /beta --> is kept only for a beta, and one between <!-- full --> and
 * <!-- /full --> only for a full release. {{changes}} becomes the lists of changes below.
 *   intro      the tag's own message for a full release (git tag -a), set above the changes; may be empty
 *   changes    for a beta: what is new since the release before it; for a full release: since the last full release
 *   earlier    for a beta: what the earlier betas since the last full release brought; may be empty
 *   since      the tag the changes are counted from (v0.3.1-beta.2), or null for the first release
 *   sinceFull  for a beta: the last full release's tag, or null
 */
export function composeNotes(template, { version, beta, intro = '', changes, earlier = [], since, sinceFull = null }) {
  const parts = [];
  if (intro.trim()) parts.push(intro.trim());
  if (beta) {
    parts.push(`## New in this beta\n\n${changes.length ? bullets(changes) : `- Nothing new to list since ${since}: this beta is rebuilt from the same changes.`}`);
    if (earlier.length && sinceFull) parts.push(`## Also new since ${sinceFull.replace(/^v/, '')}, from the betas before this one\n\n${bullets(earlier)}`);
  } else {
    parts.push(`## New since ${since ? since.replace(/^v/, '') : 'the start'}\n\n${changes.length ? bullets(changes) : '- No changes listed.'}`);
  }
  const keep = beta ? 'beta' : 'full';
  const drop = beta ? 'full' : 'beta';
  return template.replace(/\r\n/g, '\n')
    .replace(new RegExp(`<!-- ${drop} -->[\\s\\S]*?<!-- /${drop} -->\\n?`, 'g'), '')
    .replace(new RegExp(`<!-- /?${keep} -->\\n?`, 'g'), '')
    .replace(/\{\{changes\}\}/g, () => parts.join('\n\n'))
    .replace(/\{\{version\}\}/g, version)
    .replace(/\n{3,}/g, '\n\n');
}
