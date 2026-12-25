/**
 * tools/preview-server.mjs
 * ---------------------------------------------------------------------------
 * 静态服务器：把 preview/ 目录暴露到 0.0.0.0，供沙箱预览代理与局域网设备访问。
 * 用法：npm run preview
 * ---------------------------------------------------------------------------
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, dirname, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'preview');
const PORT = Number(process.env.PORT || 5173);
const HOST = '0.0.0.0';

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.map': 'application/json; charset=utf-8',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

const server = createServer(async (req, res) => {
    try {
        const url = new URL(req.url || '/', 'http://localhost');
        let rel = decodeURIComponent(url.pathname);
        if (rel === '/' || rel === '') rel = '/index.html';
        const file = join(ROOT, normalize(rel).replace(/^(\.\.[/\\])+/, ''));
        if (!file.startsWith(ROOT)) { res.writeHead(403).end('Forbidden'); return; }
        const st = await stat(file);
        if (st.isDirectory()) { res.writeHead(403).end('Forbidden'); return; }
        const body = await readFile(file);
        res.writeHead(200, {
            'Content-Type': MIME[extname(file)] || 'application/octet-stream',
            'Cache-Control': 'no-cache',
            'Access-Control-Allow-Origin': '*',
        });
        res.end(body);
    } catch {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404 Not Found');
    }
});

server.listen(PORT, HOST, () => {
    console.log(`[preview] 持械入明 · 崇祯元年 · 图形化预览  http://localhost:${PORT}`);
    console.log('[preview] 竖屏斜俯视，点建筑/人物/空地弹环形操作盘；窄窗口即为手机形态');
});
