import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cliEnv, downloadEnv, run, toolchainPaths } from '../src/main/toolchain';

// #38 with the real arduino-cli: a compiler that takes longer than a minute to arrive. The board package here is made
// up and comes from a server on this computer, into a folder of the test's own, so nothing is downloaded and the
// toolchain is only read. Needs HILTWRIGHT_TOOLCHAIN_DIR (a minute and a quarter, the cases side by side).
const root = process.env.HILTWRIGHT_TOOLCHAIN_DIR;
const SECONDS = 70;

describe.skipIf(!root)('a slow connection, with the real arduino-cli', () => {
  let work: string;
  let server: Server;
  const file: Record<string, Buffer> = {};
  const at = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  beforeAll(async () => {
    work = await mkdtemp(join(tmpdir(), 'hw-slow-'));
    await mkdir(join(work, 'slowtool')); await writeFile(join(work, 'slowtool', 'data.bin'), randomBytes(4 * 1024 * 1024));
    await mkdir(join(work, 'slowcore')); await writeFile(join(work, 'slowcore', 'boards.txt'), ''); await writeFile(join(work, 'slowcore', 'platform.txt'), 'name=Slow\nversion=1.0.0\n');
    // Windows has its own tar; a tar from Git Bash would read "C:" as the name of a computer.
    const tar = process.platform === 'win32' ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
    for (const n of ['slowtool', 'slowcore']) {
      const r = spawnSync(tar, ['-czf', `${n}.tar.gz`, n], { cwd: work });
      if (r.status !== 0) throw new Error(String(r.stderr));
      file[n] = await readFile(join(work, `${n}.tar.gz`));
    }
    server = createServer((req, res) => {
      const [, how, name] = (req.url ?? '').split('/');
      const part = (n: string) => ({ url: `${at()}/${how}/${n}.tar.gz`, archiveFileName: `${n}.tar.gz`, checksum: `SHA-256:${createHash('sha256').update(file[n]).digest('hex')}`, size: String(file[n].length) });
      if (name === 'package_slow_index.json') {
        const hosts = ['i686-mingw32', 'x86_64-apple-darwin', 'arm64-apple-darwin', 'x86_64-pc-linux-gnu', 'aarch64-linux-gnu'];
        res.end(JSON.stringify({ packages: [{ name: 'slowtest', maintainer: 'test', websiteURL: at(), email: 'test@example.com', help: { online: at() },
          platforms: [{ name: 'Slow', architecture: 'avr', version: '1.0.0', category: 'Contributed', help: { online: at() }, ...part('slowcore'), boards: [], toolsDependencies: [{ packager: 'slowtest', name: 'slowtool', version: '1.0.0' }] }],
          tools: [{ name: 'slowtool', version: '1.0.0', systems: hosts.map((host) => ({ host, ...part('slowtool') })) }] }] }));
        return;
      }
      const b = file[(name ?? '').replace('.tar.gz', '')];
      if (!b) { res.statusCode = 404; res.end(); return; }
      res.setHeader('content-length', b.length);
      if (name === 'slowcore.tar.gz') { res.end(b); return; }
      const step = Math.ceil(b.length / (SECONDS * 5));
      let sent = 0;
      const t = setInterval(() => {
        if (how === 'silent' && sent > b.length / 20) return; // nothing more, and the connection stays open
        res.write(b.subarray(sent, sent + step)); sent += step;
        if (sent >= b.length) { clearInterval(t); res.end(); }
      }, 200);
      res.on('close', () => clearInterval(t));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  });
  afterAll(async () => { server?.closeAllConnections(); server?.close(); if (work) await rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); });

  const install = async (how: string, dir: string, limits: 'hiltwright' | 'arduino') => {
    const cli = toolchainPaths(root!).cli;
    const p = { ...toolchainPaths(root!), data: join(work, dir, 'data'), downloads: join(work, dir, 'dl'), user: join(work, dir, 'user') };
    const env = { ...(limits === 'hiltwright' ? downloadEnv(p) : cliEnv(p)), ARDUINO_BOARD_MANAGER_ADDITIONAL_URLS: `${at()}/${how}/package_slow_index.json` };
    const index = await run(cli, ['core', 'update-index'], { env });
    expect(index.code, index.stderr).toBe(0);
    return run(cli, ['core', 'install', 'slowtest:avr@1.0.0'], { env, quiet: { downloadMs: 8000, otherMs: 120000 } });
  };

  it('a download longer than a minute finishes, a silent one stops, and without our setting arduino-cli gives up', async () => {
    const [slow, silent, before] = await Promise.all([install('slow', 'a', 'hiltwright'), install('silent', 'b', 'hiltwright'), install('slow', 'c', 'arduino')]);
    expect(slow.code, slow.stderr).toBe(0);
    expect(slow.ms).toBeGreaterThan(SECONDS * 1000 - 5000);
    expect(silent.stalled).toBe(true);
    expect(silent.ms).toBeLessThan(40000);
    // The fault itself. When a newer arduino-cli passes this, the setting may no longer be needed.
    expect(before.code).not.toBe(0);
    expect(before.stderr).toMatch(/Client\.Timeout/);
    expect(before.ms).toBeLessThan(SECONDS * 1000);
  }, 180000);
});
