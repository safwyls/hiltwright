// Prints a Markdown table of test coverage, one row per workspace and per folder, from the coverage-summary.json
// files that npm run coverage writes. The Builds workflow adds it to the run's summary page.
//
//   npm run coverage && node scripts/coverage-summary.mjs

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WORKSPACES = [
  // name, folder, how many folder levels under src/ make a row
  ['core', 'packages/core', 0],
  ['desktop', 'apps/desktop', 2],
];
const pct = (c) => (c.total ? `${Math.round((100 * c.covered) / c.total)}%` : '–');
const add = (a, b) => { for (const k of ['lines', 'branches', 'functions']) { a[k].total += b[k].total; a[k].covered += b[k].covered; } };
const empty = () => ({ lines: { total: 0, covered: 0 }, branches: { total: 0, covered: 0 }, functions: { total: 0, covered: 0 } });

const rows = [];
for (const [name, folder, depth] of WORKSPACES) {
  const file = join(repo, folder, 'coverage/coverage-summary.json');
  if (!existsSync(file)) { rows.push(`| ${name} | no coverage run | | |`); continue; }
  const data = JSON.parse(readFileSync(file, 'utf8'));
  rows.push(`| **${name}** | **${pct(data.total.lines)}** | **${pct(data.total.branches)}** | **${pct(data.total.functions)}** |`);
  if (!depth) continue;
  const groups = {};
  for (const [path, s] of Object.entries(data)) {
    if (path === 'total') continue;
    // The path under the workspace's own src/ (the renderer has a src/ of its own inside it).
    const p = path.replace(/\\/g, '/');
    const at = p.indexOf(`${folder}/src/`);
    const parts = (at >= 0 ? p.slice(at + folder.length + 5) : p).split('/');
    const g = parts.slice(0, Math.min(depth, parts.length - 1)).join('/') || '(top)';
    add((groups[g] ??= empty()), s);
  }
  for (const [g, c] of Object.entries(groups).sort((a, b) => b[1].lines.total - a[1].lines.total)) rows.push(`| ${name} › ${g} (${c.lines.total} lines) | ${pct(c.lines)} | ${pct(c.branches)} | ${pct(c.functions)} |`);
}
console.log(['### Test coverage', '', '| | Lines | Branches | Functions |', '|---|---|---|---|', ...rows, '', 'Branches and functions count only the files a test loads; lines count every file.'].join('\n'));
