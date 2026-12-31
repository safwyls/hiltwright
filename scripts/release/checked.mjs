// Whether these files already passed every check on a pull request. The Checks workflow (.github/workflows/checks.yml)
// leaves an artifact named checked-<git tree> once its Windows and macOS jobs both passed; this asks GitHub for it.
// Used by plan.mjs in the Release workflow. Any doubt counts as not checked, and the release then runs the checks.

import { recordName, recordedRun } from './lib.mjs';

/** The address of the run that checked this tree, or null. `env`: a workflow's own environment, with a token. */
export async function checkedRunFor(tree, env = process.env, get = fetch) {
  const { GITHUB_REPOSITORY: repo, GH_TOKEN: token, GITHUB_API_URL: api = 'https://api.github.com', GITHUB_SERVER_URL: site = 'https://github.com' } = env;
  if (!repo || !token) return null; // not in a workflow: plan.mjs run on a PC to see what the next release would be
  try {
    const res = await get(`${api}/repos/${repo}/actions/artifacts?per_page=100&name=${encodeURIComponent(recordName(tree))}`, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const run = recordedRun((await res.json()).artifacts, tree);
    return run === null ? null : `${site}/${repo}/actions/runs/${run}`;
  } catch (err) {
    console.warn(`Could not look up earlier checks (${err.message}), so every check runs.`);
    return null;
  }
}
