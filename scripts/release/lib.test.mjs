// node --test "scripts/release/*.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkedRunFor } from './checked.mjs';
import { changeList, checkedAs, composeNotes, fullTagProblem, latestFull, nextBeta, parseTag, previousFull, previousRelease, recordedRun } from './lib.mjs';

const TAGS = ['voicepacks-1', 'v0.2.0-beta.17', 'v0.2.0', 'v0.3.0', 'v0.3.1-beta.1', 'v0.3.1-beta.2', 'v0.3.1-alpha.1'];

test('reads release tags and ignores the rest', () => {
  assert.deepEqual(parseTag('v0.3.1-beta.2'), { tag: 'v0.3.1-beta.2', major: 0, minor: 3, patch: 1, beta: 2 });
  assert.equal(parseTag('v1.10.0').beta, null);
  for (const t of ['voicepacks-1', 'v0.3.1-alpha.1', '0.3.0', 'v0.3']) assert.equal(parseTag(t), null);
});

test('the newest full release, by semver not by text', () => {
  assert.equal(latestFull(TAGS).tag, 'v0.3.0');
  assert.equal(latestFull([...TAGS, 'v0.10.0', 'v0.9.0']).tag, 'v0.10.0');
  assert.equal(latestFull(['v0.1.0-beta.1']), null);
});

test('the next beta numbers on from the betas already tagged', () => {
  assert.equal(nextBeta(TAGS, '0.3.0'), '0.3.1-beta.3');
  assert.equal(nextBeta([...TAGS, 'v0.3.1'], '0.3.0'), '0.3.2-beta.1');
  assert.equal(nextBeta(['v0.3.1-beta.2', 'v0.3.1-beta.10', 'v0.3.0'], '0.3.0'), '0.3.1-beta.11');
  assert.equal(nextBeta([], undefined), '0.0.1-beta.1');
});

test('a bigger planned version in package.json moves the betas to it', () => {
  assert.equal(nextBeta(TAGS, '0.4.0'), '0.4.0-beta.1');
  assert.equal(nextBeta([...TAGS, 'v0.4.0-beta.1'], '0.4.0'), '0.4.0-beta.2');
  // A planned version that is not above the newest full release, or not plain, changes nothing.
  assert.equal(nextBeta(TAGS, '0.2.5'), '0.3.1-beta.3');
  assert.equal(nextBeta(TAGS, '0.4.0-beta.1'), '0.3.1-beta.3');
});

test('a full release tag must be vX.Y.Z and newer than every full release', () => {
  assert.equal(fullTagProblem('v0.3.1', [...TAGS, 'v0.3.1']), null);
  assert.equal(fullTagProblem('v1.0.0', TAGS), null);
  // The newest full release's own tag passes, so a release run can be run again.
  assert.equal(fullTagProblem('v0.3.0', TAGS), null);
  assert.match(fullTagProblem('v0.2.9', [...TAGS, 'v0.2.9']), /not newer than v0.3.0/);
  assert.match(fullTagProblem('v0.3.1-beta.3', TAGS), /not a full release tag/);
});

test('a commit is already checked only when it is a beta', () => {
  assert.equal(checkedAs(['v0.4.1', 'v0.4.1-beta.4']), 'v0.4.1-beta.4');
  // The version may differ: the checks are about the commit.
  assert.equal(checkedAs(['v0.5.0', 'v0.4.1-beta.4']), 'v0.4.1-beta.4');
  assert.equal(checkedAs(['v0.4.2-beta.9', 'v0.4.2-beta.10']), 'v0.4.2-beta.10');
  // Only the full release's own tag, other tags, or none: every check runs.
  assert.equal(checkedAs(['v0.4.1']), null);
  assert.equal(checkedAs(['v0.4.1', 'voicepacks-1', 'v0.4.1-alpha.1', 'pre-beta-squash-backup']), null);
  assert.equal(checkedAs([]), null);
});

const TREE = 'a'.repeat(40);
const record = (id, over = {}, run = {}) => ({ name: `checked-${TREE}`, expired: false, workflow_run: { id, repository_id: 7, head_repository_id: 7, ...run }, ...over });

test('files are already checked only when a run in this repository recorded exactly them', () => {
  assert.equal(recordedRun([record(11), record(12)], TREE), 12);
  // Other files, a record GitHub no longer keeps, or one from a fork, whose own copy of the workflow made it.
  assert.equal(recordedRun([record(11, { name: `checked-${'b'.repeat(40)}` })], TREE), null);
  assert.equal(recordedRun([record(11, { expired: true })], TREE), null);
  assert.equal(recordedRun([record(11, {}, { head_repository_id: 8 })], TREE), null);
  assert.equal(recordedRun([record(11, {}, { head_repository_id: null, repository_id: null })], TREE), null);
  assert.equal(recordedRun([], TREE), null);
  assert.equal(recordedRun(undefined, TREE), null);
});

test('looking up the checks: the run is named, and any doubt means checking again', async () => {
  const env = { GITHUB_REPOSITORY: 'me/app', GH_TOKEN: 'made-up' };
  const asked = [];
  const answer = (body, ok = true) => async (url) => { asked.push(url); return { ok, status: ok ? 200 : 403, json: async () => body }; };
  assert.equal(await checkedRunFor(TREE, env, answer({ artifacts: [record(12)] })), 'https://github.com/me/app/actions/runs/12');
  assert.equal(asked[0], `https://api.github.com/repos/me/app/actions/artifacts?per_page=100&name=checked-${TREE}`);
  assert.equal(await checkedRunFor(TREE, env, answer({ artifacts: [] })), null);
  assert.equal(await checkedRunFor(TREE, env, answer({}, false)), null);
  assert.equal(await checkedRunFor(TREE, env, async () => { throw new Error('no network'); }), null);
  // On a PC there is no token: nothing is asked.
  assert.equal(await checkedRunFor(TREE, {}, async () => { throw new Error('asked'); }), null);
});

test('the release before a version', () => {
  assert.equal(previousRelease(TAGS, '0.3.1-beta.3').tag, 'v0.3.1-beta.2');
  assert.equal(previousRelease(TAGS, '0.3.1').tag, 'v0.3.1-beta.2');
  assert.equal(previousFull(TAGS, '0.3.1').tag, 'v0.3.0');
  assert.equal(previousFull(TAGS, '0.2.0'), null);
});

test('the change list leaves out release, CI, site and docs commits, blanks and repeats', () => {
  assert.deepEqual(changeList(['Presets: a preset for each font', 'Release 0.3.1-beta.2', '', 'Presets: a preset for each font', 'CI: betas from main', 'Site: new hero', 'docs: typo', 'Wiring: say which is addressable', 'Released fonts: one more pack']), ['Presets: a preset for each font', 'Wiring: say which is addressable', 'Released fonts: one more pack']);
});

const TEMPLATE = '# Hiltwright {{version}}\n\n<!-- beta -->\nA beta.\n<!-- /beta -->\n<!-- full -->\nA full release.\n<!-- /full -->\n\n{{changes}}\n\nSource: tree/v{{version}} and $& stays.\n';

test('beta notes: new in this beta, then what the earlier betas brought', () => {
  const md = composeNotes(TEMPLATE, { version: '0.3.1-beta.3', beta: true, changes: ['Presets: one per font'], earlier: ['Card: borrow it'], since: 'v0.3.1-beta.2', sinceFull: 'v0.3.0' });
  assert.equal(md, '# Hiltwright 0.3.1-beta.3\n\nA beta.\n\n## New in this beta\n\n- Presets: one per font\n\n## Also new since 0.3.0, from the betas before this one\n\n- Card: borrow it\n\nSource: tree/v0.3.1-beta.3 and $& stays.\n');
});

test('full notes: the tag message first, then everything since the last full release', () => {
  const md = composeNotes(TEMPLATE, { version: '0.3.1', beta: false, intro: 'Presets for a batch of fonts.', changes: ['Presets: one per font', 'Card: borrow it'], since: 'v0.3.0' });
  assert.equal(md, '# Hiltwright 0.3.1\n\nA full release.\n\nPresets for a batch of fonts.\n\n## New since 0.3.0\n\n- Presets: one per font\n- Card: borrow it\n\nSource: tree/v0.3.1 and $& stays.\n');
});

test('a beta with nothing new says so', () => {
  assert.match(composeNotes(TEMPLATE, { version: '0.3.1-beta.4', beta: true, changes: [], since: 'v0.3.1-beta.3' }), /Nothing new to list since v0.3.1-beta.3/);
});
