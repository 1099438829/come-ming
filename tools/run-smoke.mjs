/**
 * tools/run-smoke.mjs —— 把 preview/smoke.ts 打成 Node 可直接执行的文件并运行。
 * 期间把 `cc` 指向 preview/cc-shim.ts（逻辑层只用到 localStorage / resources / Vec3 等）。
 */
import { build } from 'esbuild';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(mkdtempSync(join(tmpdir(), 'cm-smoke-')), 'smoke.cjs');

await build({
    entryPoints: [join(ROOT, 'preview/smoke.ts')],
    bundle: true, platform: 'node', format: 'cjs', target: ['node18'],
    outfile: out,
    alias: { cc: join(ROOT, 'preview/cc-shim.ts') },
    loader: { '.json': 'json' },
    logLevel: 'warning',
    define: { 'process.env.NODE_ENV': '"test"' },
});

const r = spawnSync(process.execPath, [out], { stdio: 'inherit' });
process.exit(r.status ?? 1);
