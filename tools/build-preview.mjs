/**
 * tools/build-preview.mjs
 * ---------------------------------------------------------------------------
 * 用 esbuild 把「真实的 core/ + systems/ + data/」与预览界面打包成单文件，
 * 并把 preview/cc-shim.ts 别名成 `cc`，使浏览器里能直接跑游戏本体逻辑。
 *
 * 用法：npm run preview:build
 * ---------------------------------------------------------------------------
 */
import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
mkdirSync(join(ROOT, 'preview/dist'), { recursive: true });

await build({
    entryPoints: [join(ROOT, 'preview/main.ts')],
    bundle: true,
    format: 'iife',
    target: ['es2019'],
    outfile: join(ROOT, 'preview/dist/app.js'),
    alias: { cc: join(ROOT, 'preview/cc-shim.ts') },
    loader: { '.json': 'json' },
    sourcemap: false,
    minify: false,
    logLevel: 'info',
    define: { 'process.env.NODE_ENV': '"preview"' },
});
console.log('[preview] 构建完成：preview/dist/app.js');
