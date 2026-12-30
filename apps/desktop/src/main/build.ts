// Build engine: config.h from the model into a private ProffieOS copy, arduino-cli compile, size and error
// reporting in plain language. Cache key is the config hash + OS tag + FQBN. Electron-free.

import { cp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, join, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { customPropFileName, generateConfig, validateModel, type GeneratedConfig, type SaberConfigModel, type SlotLines } from '@hiltwright/core';
import { bundledProp } from './bundledProps';
import { readCustomProp } from './customProps';
import { addDfuSuffix } from './dfuSuffix';
import { saberBuildDir } from './firmwareColours';
import { PROFFIEOS_TAG, SOURCE_STAMP, cliEnv, run, toolchainPaths, type Progress, type ToolchainPaths, ensureBuildRoot, userBuildRoot } from './toolchain';

export const FQBN: Record<'V2' | 'V3', string> = {
  V2: 'proffieboard:stm32l4:ProffieboardV2-L433CC:usb=cdc_msc_webusb,dosfs=sdspi,speed=80,opt=os',
  V3: 'proffieboard:stm32l4:ProffieboardV3-L452RE:usb=cdc_msc_webusb,dosfs=sdmmc1,speed=80,opt=os',
};
/**
 * Flash capacity per board, as the board support (core 4.6, pinned) declares it in boards.txt
 * (`upload.maximum_size`). A build uses the size arduino-cli reports for it when there is one.
 */
export const FLASH_BYTES: Record<'V2' | 'V3', number> = { V2: 262144, V3: 507904 };

export interface BuildResult {
  ok: boolean;
  cached: boolean;
  ms: number;
  configPath: string;
  configHash: string;
  dfuPath: string | null;
  textBytes: number | null;
  flashBytes: number;
  flashPct: number | null;
  /** Plain-language problems, first is the headline. */
  problems: string[];
  /** Raw compiler output, for "Show output". */
  output: string;
  warnings: string[];
  /** Which look went into which preset slot; stored on the saber once installed. */
  manifest: GeneratedConfig['manifest'] | null;
  /** ProffieOS tag the build used. */
  os: string;
  /** The board this firmware was built for; the install checks it against the bootloader's flash size. */
  board: 'V2' | 'V3';
}

/** What translateErrors needs to say which preset slot an error comes from. */
export interface ErrorContext { configFile: string; slotLines: SlotLines[]; presetNames: string[] }

/** The preset slot a compiler error in the config falls in, as the owner would say it. */
function slotOf(stderr: string, ctx: ErrorContext | undefined): string | null {
  if (!ctx) return null;
  const file = ctx.configFile.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:^|[\\\\/])${file}:(\\d+):\\d+:\\s*(?:fatal )?(?:error|note)`, 'gm');
  for (const m of stderr.matchAll(re)) {
    const line = Number(m[1]);
    const slot = ctx.slotLines.find((s) => line >= s.line && line <= s.endLine);
    if (slot) return `In preset "${(ctx.presetNames[slot.preset] ?? `${slot.preset + 1}`).replace(/[\r\n]+/g, ' ')}", blade ${slot.blade + 1}, style "${slot.lookName}"`;
  }
  return null;
}

/** Turn compiler output into something a saber owner can act on. */
export function translateErrors(stderr: string, ctx?: ErrorContext): string[] {
  const out: string[] = [];
  if (/will not fit in region ['`]FLASH['`]|region ['`]FLASH['`] overflowed/i.test(stderr)) out.push('The firmware is too big for this board. Remove a style or two, or reuse styles with different colours instead of adding new ones.');
  if (/Please select Proffieboard V(\d)/i.test(stderr)) out.push(`This config is for a Proffieboard V${/Please select Proffieboard V(\d)/i.exec(stderr)![1]}. Check the board type in the saber's setup.`);
  const conflict = /#error (\S+) cannot be combined with (\S+)/i.exec(stderr);
  if (conflict) out.push(`Two button options conflict: ${conflict[1]} and ${conflict[2]}.`);
  if (/cannot convert 'const char\*' to 'StyleFactory\*'/i.test(stderr)) out.push('A preset has fewer styles than the saber has blades. Every preset needs one style per blade.');
  if (/cannot convert 'Preset\*' to 'BladeBase\*'/i.test(stderr) && !out.length) out.push('The blade table and the presets do not line up. Check the blade count.');
  // The compiler failing to open one of its own files is an install problem, not a config problem.
  if (/(arm-none-eabi-gcc|arduino-data)[^\n]*fatal error: [^\n:]+: No such file or directory/i.test(stderr) || /cannot execute '[^']+'/i.test(stderr)) {
    out.push('The compiler could not open one of its own files. On Windows this means the toolchain folder path is too long, or the download was incomplete. Reinstall the toolchain from Build & Flash.');
  }
  const parse = /(?:parse error|error: .*(?:was not declared|expected))[^\n]*/i.exec(stderr);
  if (!out.length && parse) out.push(`The compiler did not understand part of the config: ${parse[0].trim().slice(0, 160)}`);
  if (!out.length) {
    const first = stderr.split('\n').find((l) => /error/i.test(l));
    if (first) out.push(first.trim().slice(0, 200));
  }
  // An error inside a preset's style: say which preset, blade and style it is.
  const where = slotOf(stderr, ctx);
  if (where) {
    if (out.length) out[0] = `${where}: ${out[0]}`;
    else out.push(`${where}: the compiler did not accept this style.`);
  }
  return out;
}

/**
 * The prop's own rules for options that do not go together: `#if <condition>` directly followed by `#error <text>`,
 * where the condition is only `defined(X)`, `!defined(X)` and `NUM_BUTTONS <op> n` joined by `&&`. A term is true when
 * the config defines it, unknown when ProffieOS or the prop could define it themselves (`maybe`), false otherwise; a rule
 * counts only when every term is known to be true, so it never refuses a build the compiler would accept. Anything
 * else is left to the compiler.
 */
export function propRuleProblems(propText: string, defines: Set<string>, numButtons: number, maybe: Set<string> = new Set()): string[] {
  const out: string[] = [];
  const lines = propText.split(/\r?\n/);
  for (let i = 0; i < lines.length - 1; i++) {
    const cond = /^\s*#if\s+(.+?)\s*$/.exec(lines[i])?.[1];
    if (!cond || /\|\|/.test(cond)) continue;
    let j = i + 1;
    while (j < lines.length && !lines[j].trim()) j++;
    const msg = /^\s*#error\s+(.+?)\s*$/.exec(lines[j] ?? '')?.[1];
    if (!msg) continue;
    let all = true;
    for (const raw of cond.split('&&').map((t) => t.trim())) {
      const neg = /^!\s*defined\s*\(?\s*(\w+)\s*\)?$/.exec(raw);
      const pos = /^defined\s*\(?\s*(\w+)\s*\)?$/.exec(raw);
      const btn = /^NUM_BUTTONS\s*(==|!=|<=|>=|<|>)\s*(\d+)$/.exec(raw);
      let v: boolean | null = null;
      if (pos) v = defines.has(pos[1]) ? true : maybe.has(pos[1]) ? null : false;
      else if (neg) v = defines.has(neg[1]) ? false : maybe.has(neg[1]) ? null : true;
      else if (btn) { const n = Number(btn[2]); v = { '==': numButtons === n, '!=': numButtons !== n, '<=': numButtons <= n, '>=': numButtons >= n, '<': numButtons < n, '>': numButtons > n }[btn[1]]!; }
      if (v !== true) { all = false; break; }
    }
    if (all) out.push(`These options cannot be used together on this prop: ${msg.replace(/^\/?props\/\S+\.h\s+/, 'the prop ')}`);
  }
  return out;
}

/** The names a config defines in CONFIG_TOP (`#define NAME ...`). */
export function configDefines(text: string): Set<string> {
  const top = /#ifdef CONFIG_TOP([\s\S]*?)#endif/.exec(text)?.[1] ?? '';
  return new Set([...top.matchAll(/^\s*#define\s+(\w+)/gm)].map((m) => m[1]));
}

async function exists(p: string): Promise<boolean> {
  try { await stat(p); return true; } catch { return false; }
}

/**
 * Written into a saber's ProffieOS copy once the whole tree is there: the source stamp of the tree it was copied from
 * (the toolchain's SOURCE_STAMP), or null for a toolchain that has none.
 */
const COPY_STAMP = '.hiltwright-copy.json';

/**
 * Copy the pinned OS tree once per saber (no .git), then only the config and the .ino change between builds. The copy
 * is made again when it was taken from other source (a new pinned ProffieOS), or never finished (issue #19): a copy
 * without its own stamp, written last, counts as cut short. It is made beside the old one and renamed into place.
 */
export async function prepareSketch(p: Pick<ToolchainPaths, 'osDir'>, saberDir: string, onLine: Progress): Promise<string> {
  const sketch = join(saberDir, 'ProffieOS');
  const source = await readFile(join(p.osDir, SOURCE_STAMP), 'utf8').catch(() => null);
  const want = JSON.stringify({ source });
  const have = await readFile(join(sketch, COPY_STAMP), 'utf8').catch(() => null);
  if (have === want && (await exists(join(sketch, 'ProffieOS.ino')))) return sketch;
  onLine(have ? 'ProffieOS has changed: preparing a new private copy of it' : 'preparing a private copy of ProffieOS');
  const tmp = `${sketch}.tmp`;
  await rm(tmp, { recursive: true, force: true });
  await cp(p.osDir, tmp, { recursive: true, filter: (src) => !/[\\/]\.git([\\/]|$)/.test(src) });
  await writeFile(join(tmp, COPY_STAMP), want, 'utf8');
  await rm(sketch, { recursive: true, force: true });
  await rename(tmp, sketch);
  return sketch;
}

/** Marks the CONFIG_FILE line a build puts in the sketch's .ino, so the next build can find it and take it out. */
const CONFIG_TAG = '// hiltwright';

/**
 * The saber's ProffieOS.ino set up to build `configName`. A copy is kept between builds (prepareSketch), so the line
 * this adds is tagged and the tagged line from the last build is removed first (#34): otherwise each build commented
 * out the last one's line and added another, and the .ino grew a dead line per build. Any other CONFIG_FILE define is
 * commented out, as before; one already commented out is left alone.
 */
export function sketchIno(ino: string, configName: string): string {
  const tagged = new RegExp(`^#define CONFIG_FILE [^\\n]*${CONFIG_TAG.replace(/\//g, '\\/')}[ \\t]*\\r?\\n`, 'gm');
  let out = ino.replace(tagged, '');
  // Within one line: the line break, CRLF or LF, is kept as it was.
  out = out.replace(/^[ \t]*#define CONFIG_FILE\b[^\r\n]*/gm, (m) => `// ${m.trim()}`);
  const eol = /\r\n/.test(out) ? '\r\n' : '\n';
  const line = `#define CONFIG_FILE "config/${configName}.h" ${CONFIG_TAG}${eol}`;
  out = /#ifndef CONFIG_FILE\s*\n/.test(out) ? out.replace(/(#ifndef CONFIG_FILE\s*\n)/, `${line}$1`) : line + out;
  // The release zip's version string is a git keyword ("$Id: <sha> $"), which is what `version` then prints.
  // Stamp the tag we downloaded so the board reports something an owner (and parseVersion) can read. Once stamped the
  // keyword is gone, so a later build leaves the line as it is.
  return out.replace(/^const char version\[\] = "\$Id:\s*([0-9a-f]{7})[0-9a-f]*\s*\$";/m, (_m, sha: string) => `const char version[] = "${PROFFIEOS_TAG} hiltwright ${sha}";`);
}

const CACHED_DFU = 'ProffieOS.ino.dfu';
const CACHED_RESULT = 'result.json';
interface CachedResult { textBytes: number | null; maxSize?: number; fqbn?: string; hash?: string; at?: string }

/**
 * A cached build, or null for a miss. Both files must be there and the result must read as one (#34): a .dfu whose
 * result.json is missing, cut short or unreadable is built again rather than failing the build.
 */
export async function readCachedBuild(cacheDir: string): Promise<CachedResult | null> {
  if (!(await exists(join(cacheDir, CACHED_DFU)))) return null;
  try {
    const meta = JSON.parse(await readFile(join(cacheDir, CACHED_RESULT), 'utf8')) as Partial<CachedResult> | null;
    if (!meta || typeof meta !== 'object') return null;
    const textBytes = typeof meta.textBytes === 'number' && Number.isFinite(meta.textBytes) ? meta.textBytes : meta.textBytes === null ? null : undefined;
    if (textBytes === undefined) return null;
    return { ...meta, textBytes, maxSize: typeof meta.maxSize === 'number' && meta.maxSize > 0 ? meta.maxSize : undefined };
  } catch { return null; }
}

/**
 * Keep a finished build in the cache. result.json goes first and the .dfu is copied under a temporary name and renamed
 * into place last (#34), so a .dfu under its real name always has its result beside it, however the copy is cut short.
 */
export async function storeCachedBuild(cacheDir: string, dfu: string, meta: CachedResult): Promise<void> {
  await mkdir(cacheDir, { recursive: true });
  const target = join(cacheDir, CACHED_DFU);
  const tmp = `${target}.tmp`;
  await rm(target, { force: true });
  await writeFile(join(cacheDir, CACHED_RESULT), JSON.stringify(meta), 'utf8');
  await cp(dfu, tmp);
  await rename(tmp, target);
}

/**
 * On macOS the board support's last build step runs its own dfu-suffix, which is Intel-only: on Apple silicon it needs
 * Rosetta, and macOS warns about it. There the step is replaced with `/usr/bin/true` (part of macOS, built for both)
 * and the build adds the suffix itself (dfuSuffix.ts). The .iap file the second step makes is not used.
 */
const SKIP_CORE_SUFFIX = process.platform === 'darwin';
export const SUFFIX_STEPS = ['recipe.hooks.objcopy.postobjcopy.1.pattern', 'recipe.hooks.objcopy.postobjcopy.2.pattern'];

/** arduino-cli's compile arguments. `skipCoreSuffix` swaps the board support's dfu-suffix steps for a no-op. */
export function compileArgs(fqbn: string, buildPath: string, sketch: string, skipCoreSuffix = SKIP_CORE_SUFFIX): string[] {
  const skip = skipCoreSuffix ? SUFFIX_STEPS.flatMap((k) => ['--build-property', `${k}=/usr/bin/true`]) : [];
  return ['compile', '--fqbn', fqbn, '--build-path', buildPath, '--warnings', 'none', '--format', 'json', ...skip, sketch];
}

/**
 * Build a saber's firmware. Each saber builds in `<buildRoot>/<saberId>`, by default a folder of the Windows user's own
 * (userBuildRoot): never the shared toolchain folder, so another run's files cannot block it.
 */
export async function buildFirmware(opts: { toolchainRoot: string; buildRoot?: string; saberId: string; model: SaberConfigModel; onLine?: Progress; force?: boolean; customPropsDir?: string }): Promise<BuildResult> {
  const onLine = opts.onLine ?? (() => {});
  const t0 = Date.now();
  const p = toolchainPaths(opts.toolchainRoot);
  const fqbn = FQBN[opts.model.board];
  const flashBytes = FLASH_BYTES[opts.model.board];
  // The model is checked before anything is written (FW16): a bad config name never reaches a path.
  const errors = validateModel(opts.model);
  if (errors.length) return { ok: false, cached: false, ms: Date.now() - t0, configPath: '', configHash: '', flashBytes, warnings: [], manifest: null, os: PROFFIEOS_TAG, board: opts.model.board, dfuPath: null, textBytes: null, flashPct: null, problems: errors, output: '' };
  const gen = generateConfig(opts.model);
  const buildRoot = opts.buildRoot ?? userBuildRoot();
  const saberDir = saberBuildDir(buildRoot, opts.saberId);
  // Every file the build writes stays inside the saber's own build folder.
  const inside = (path: string) => { if (!resolve(path).startsWith(resolve(saberDir) + sep)) throw new Error(`Refusing to write outside the build folder: ${path}`); return path; };
  // The whole text, colours compiled in included: `hash` leaves them out, and a build must not be reused with other colours.
  const cacheKey = createHash('sha256').update(`${gen.textHash}|${PROFFIEOS_TAG}|${fqbn}`).digest('hex').slice(0, 16);
  const cacheDir = inside(join(saberDir, 'cache', cacheKey));
  const configPath = inside(join(saberDir, `${opts.model.name}.h`));
  await ensureBuildRoot(buildRoot);
  await mkdir(saberDir, { recursive: true });
  await writeFile(configPath, gen.text, 'utf8');
  const base = { configPath, configHash: gen.hash, flashBytes, warnings: gen.warnings, manifest: gen.manifest, os: PROFFIEOS_TAG, board: opts.model.board };

  // A prop ProffieOS does not have: one that comes with Hiltwright, or a custom file, which is the version the owner
  // chose, from the app's own copy, checked against its hash.
  let addedProp = bundledProp(opts.model.prop);
  if (opts.model.prop === 'custom' && opts.model.customProp) {
    try {
      if (!opts.customPropsDir) throw new Error('Custom prop files are not available here.');
      addedProp = { name: customPropFileName(opts.model.customProp), text: await readCustomProp(opts.customPropsDir, opts.model.customProp) };
    } catch (err) {
      const problem = err instanceof Error ? err.message : String(err);
      onLine(`build stopped before compiling: ${problem}`);
      return { ...base, ok: false, cached: false, ms: Date.now() - t0, dfuPath: null, textBytes: null, flashPct: null, problems: [problem], output: '' };
    }
  }

  // Options the chosen prop refuses together, caught from its own rules before the compiler runs (FW14).
  const propFile = /#ifdef CONFIG_PROP\s*\n#include "([^"]+)"/.exec(gen.text)?.[1];
  if (propFile) {
    let propText: string | null = addedProp?.text ?? null;
    if (!addedProp) { try { propText = await readFile(join(p.osDir, 'props', basename(propFile)), 'utf8'); } catch { /* not readable: the compiler still checks */ } }
    if (propText) {
      let ino = '';
      try { ino = await readFile(join(p.osDir, 'ProffieOS.ino'), 'utf8'); } catch { /* unknown */ }
      const maybe = new Set([...`${ino}\n${propText}`.matchAll(/^\s*#define\s+(\w+)/gm)].map((m) => m[1]));
      const defines = configDefines(gen.text);
      for (const d of defines) maybe.delete(d);
      const conflicts = propRuleProblems(propText, defines, opts.model.buttons, maybe);
      if (conflicts.length) {
        onLine(`build stopped before compiling: ${conflicts[0]}`);
        return { ...base, ok: false, cached: false, ms: Date.now() - t0, dfuPath: null, textBytes: null, flashPct: null, problems: conflicts, output: '' };
      }
    }
  }

  const cachedDfu = join(cacheDir, CACHED_DFU);
  const hit = opts.force ? null : await readCachedBuild(cacheDir);
  if (hit) {
    const cap = hit.maxSize ?? flashBytes;
    onLine(`using the cached build ${cacheKey}`);
    return { ...base, flashBytes: cap, ok: true, cached: true, ms: Date.now() - t0, dfuPath: cachedDfu, textBytes: hit.textBytes, flashPct: hit.textBytes ? Math.round((hit.textBytes / cap) * 100) : null, problems: [], output: '' };
  }

  const sketch = await prepareSketch(p, saberDir, onLine);
  await writeFile(inside(join(sketch, 'config', `${opts.model.name}.h`)), gen.text, 'utf8');
  // Beside ProffieOS's own props, so its own #includes of them work; under a name of its own, so none is replaced.
  if (addedProp) {
    await writeFile(inside(join(sketch, 'props', addedProp.name)), addedProp.text, 'utf8');
    onLine(opts.model.prop === 'custom' ? `using the custom prop file ${opts.model.customProp?.file} as props/${addedProp.name}` : `using props/${addedProp.name}, which comes with Hiltwright`);
  }
  const inoPath = join(sketch, 'ProffieOS.ino');
  await writeFile(inoPath, sketchIno(await readFile(inoPath, 'utf8'), opts.model.name), 'utf8');

  const buildPath = join(saberDir, 'build');
  onLine(`compiling ${opts.model.name}.h for Proffieboard ${opts.model.board}`);
  const r = await run(p.cli, compileArgs(fqbn, buildPath, sketch), { env: cliEnv(p), timeoutMs: 20 * 60 * 1000, quietStdout: true, onLine: (l) => { if (!/lto-wrapper|ld\.exe:|warning: (memory region|start of section)/.test(l)) onLine(l.trim()); } });
  let json: { success?: boolean; compiler_err?: string; compiler_out?: string; builder_result?: { executable_sections_size?: { name: string; size: number; max_size?: number }[] } } | null = null;
  try { json = JSON.parse(r.stdout); } catch { /* hard failure prints no json */ }
  const stderr = (json?.compiler_err ?? '') + r.stderr;
  const ok = r.code === 0 && json?.success !== false;
  const textSection = json?.builder_result?.executable_sections_size?.find((s) => s.name === '.text' || s.name === 'text');
  const text = textSection?.size ?? null;
  // The board's real capacity, as arduino-cli reports it for this build; else the declared table (FW13).
  const cap = textSection?.max_size && textSection.max_size > 0 ? textSection.max_size : flashBytes;
  const output = ((json?.compiler_out ?? '') + '\n' + stderr).trim();
  for (const l of (json?.compiler_out ?? '').split(/\r?\n/)) if (l.trim()) onLine(l.trim());
  if (!ok) {
    const problems = translateErrors(stderr, { configFile: `${opts.model.name}.h`, slotLines: gen.slotLines, presetNames: opts.model.presets.map((x) => x.name) });
    onLine(`build failed: ${problems[0] ?? 'unknown error'}`);
    return { ...base, flashBytes: cap, ok: false, cached: false, ms: r.ms, dfuPath: null, textBytes: text, flashPct: null, problems, output };
  }
  const dfu = join(buildPath, 'ProffieOS.ino.dfu');
  if (!(await exists(dfu))) return { ...base, ok: false, cached: false, ms: r.ms, dfuPath: null, textBytes: text, flashPct: null, problems: ['The build finished but produced no firmware file.'], output };
  if (SKIP_CORE_SUFFIX) {
    try {
      if ((await addDfuSuffix(dfu)) === 'added') onLine('added the DFU suffix to the firmware file');
    } catch (err) {
      return { ...base, ok: false, cached: false, ms: r.ms, dfuPath: null, textBytes: text, flashPct: null, problems: [`The build finished but the firmware file could not be completed: ${String(err)}`], output };
    }
  }
  await storeCachedBuild(cacheDir, dfu, { textBytes: text, maxSize: cap, fqbn, hash: gen.hash, at: new Date().toISOString() });
  // Keep only a handful of cached builds per saber.
  try {
    const entries = (await readdir(join(saberDir, 'cache'))).filter((n) => n !== cacheKey);
    if (entries.length > 4) for (const old of entries.slice(0, entries.length - 4)) await rm(join(saberDir, 'cache', old), { recursive: true, force: true });
  } catch { /* ignore */ }
  onLine(`build ok in ${(r.ms / 1000).toFixed(1)} s · .text ${text ?? '?'} of ${cap} bytes (capacity ${textSection?.max_size ? 'reported by arduino-cli' : 'from the board table'})`);
  return { ...base, flashBytes: cap, ok: true, cached: false, ms: r.ms, dfuPath: cachedDfu, textBytes: text, flashPct: text ? Math.round((text / cap) * 100) : null, problems: [], output };
}
