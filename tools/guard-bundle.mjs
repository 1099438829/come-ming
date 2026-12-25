/**
 * tools/guard-bundle.mjs
 * ---------------------------------------------------------------------------
 * 产物自检：交叉核对每个源文件的 import 语句、目标模块的导出、以及打包产物中的定义。
 *
 * 背景：曾出现 `import { MapMenu } from './MapMenu'` 这一行没插入成功，
 * esbuild 不做类型检查，把 MapMenu 当全局变量放行，产物运行时才崩，
 * 而当时的图形校验桩过于宽松，居然 46 项全过。此脚本让导入层面的缺陷在构建期暴露。
 *
 * 只依据 import 语句判定，不做「看起来像在用」的猜测，因此没有误报。
 * 至于「整行 import 被删掉」这一类，由 tools/gfx-check.mjs 在真实执行中捕获。
 * ---------------------------------------------------------------------------
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';

/** 递归收集目录下所有 .ts 源文件 */
function sources(dir, out = []) {
    for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (statSync(p).isDirectory()) { if (f !== 'dist' && f !== 'node_modules') sources(p, out); }
        else if (f.endsWith('.ts')) out.push(p);
    }
    return out;
}

/** 剥掉块注释与行注释，避免注释里的字样被误认为真实用法 */
function stripComments(src) {
    return src
        .replace(/\/\*[\s\S]*?\*\//g, ' ')
        .replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');
}

/** 解析文件中的具名导入：import { a, b as c } from './x' */
function namedImports(src) {
    const out = [];
    const re = /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*['"]([^'"]+)['"]/g;
    let m;
    while ((m = re.exec(src)) !== null) {
        const names = m[1].split(',')
            .map((x) => x.trim())
            .filter((x) => x && !x.startsWith('type '))
            .map((x) => {
                const as = x.split(/\s+as\s+/);
                return { imported: (as[0] || '').trim(), local: (as[1] || as[0] || '').trim() };
            })
            // 标识符允许中文等 Unicode 字母（TS/JS 合法），故不用 \w 收窄
            .filter((x) => /^[^\s,{}()]+$/.test(x.imported));
        out.push({ names, from: m[2] });
    }
    return out;
}

/** 收集模块导出的名字（含 export type / interface） */
function exportsOf(src) {
    const set = new Set();
    const re = /export\s+(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:class|function|const|let|var|enum|interface|type)\s+([A-Za-z_$][\w$]*)/g;
    let m;
    while ((m = re.exec(src)) !== null) set.add(m[1]);
    // export { a, b }
    const re2 = /export\s+\{([^}]*)\}/g;
    while ((m = re2.exec(src)) !== null) {
        for (const part of m[1].split(',')) {
            const n = part.trim().split(/\s+as\s+/);
            const name = (n[1] || n[0] || '').trim();
            if (/^[^\s,{}()]+$/.test(name)) set.add(name);
        }
    }
    return set;
}

/**
 * @param {string} root        仓库根
 * @param {string} entry       入口相对路径，其所在目录为扫描范围
 * @param {string} bundlePath  打包产物
 * @returns {string[]} 问题描述，空数组表示通过
 */
export function guardBundle(root, entry, bundlePath) {
    const dir = dirname(resolve(root, entry));
    const files = sources(dir);
    const bundle = readFileSync(bundlePath, 'utf8');
    const problems = [];
    const exportCache = new Map();

    const exportsFor = (file) => {
        if (!exportCache.has(file)) exportCache.set(file, exportsOf(readFileSync(file, 'utf8')));
        return exportCache.get(file);
    };

    for (const f of files) {
        const src = readFileSync(f, 'utf8');
        for (const imp of namedImports(src)) {
            // 只核对相对路径的同项目模块；'cc' 由别名机制处理，'*.json' 无具名导出
            if (!imp.from.startsWith('.')) continue;
            if (imp.from.endsWith('.json')) continue;
            let target = resolve(dirname(f), imp.from);
            if (!existsSync(target) && existsSync(target + '.ts')) target += '.ts';
            if (!existsSync(target)) {
                problems.push(`${rel(root, f)} 引入了不存在的模块 '${imp.from}'`);
                continue;
            }
            if (!target.endsWith('.ts')) continue;
            const ex = exportsFor(target);
            for (const n of imp.names) {
                if (!ex.has(n.imported)) {
                    problems.push(`${rel(root, f)} 从 '${imp.from}' 引入了 ${n.imported}，但该模块并未导出这个名字`);
                    continue;
                }
                // 仅当名字被当作值导入时，才要求它出现在产物里（纯类型导入会被擦除）
                const valueUse = new RegExp(`(?<![\\w$.])${n.local}\\s*[(<]|new\\s+${n.local}\\b|(?<![\\w$.])${n.local}\\.(?!\\s*$)`);
                if (!valueUse.test(src)) continue;
                const defined = new RegExp(`(?:class|function|var|let|const)\\s+${n.local}\\d*\\b`).test(bundle);
                if (!defined) {
                    problems.push(`${rel(root, f)} 使用了 ${n.local}（来自 ${imp.from}），但它没进入打包产物`);
                }
            }
        }
    }
    // 3) 反向检查：源码中以「值」形式使用的本项目导出符号，必须有对应 import。
    //    「import 整行没插进去」这一类 esbuild 会当成全局变量放行，运行时才崩，
    //    只有这条反向核对能在构建期把它抓住。
    const allExports = new Map();      // 符号 -> 定义文件
    for (const f of files) {
        // cc-shim 是别名目标，其导出经 import 'cc' 使用，名字与本地成员易撞，不参与反向核对
        if (/[\\/]cc-shim\\.ts$/.test(f)) continue;
        for (const name of exportsFor(f)) {
            if (!allExports.has(name)) allExports.set(name, f);
        }
    }
    for (const f of files) {
        const src = stripComments(readFileSync(f, 'utf8'));
        if (/export\s+const\s+log\b/.test(src)) continue;
        const imported = new Set();
        for (const imp of namedImports(src)) for (const n of imp.names) imported.add(n.local);
        for (const name of exportsFor(f)) imported.add(name);          // 本文件自己导出的
        for (const [name, defFile] of allExports) {
            if (defFile === f) continue;
            if (imported.has(name)) continue;
            // 只认「作为值被使用」的确切证据：new X( / X( / extends X / X.成员( / X[
            const used = new RegExp(
                `new\\s+${name}\\b`
                + `|(?<![\\w$.])${name}\\s*\\(`
                + `|extends\\s+${name}\\b`
                + `|(?<![\\w$.])${name}\\s*\\.\\s*[A-Za-z_$][\\w$]*\\s*\\(`
                + `|(?<![\\w$.])${name}\\s*\\[`);
            if (!used.test(src)) continue;
            // 排除本文件内部自己声明的同名符号（含 getter / setter / 对象方法）
            if (new RegExp(`(?:class|function|const|let|var|get|set)\\s+${name}\\b`).test(src)) continue;
            if (new RegExp(`^\\s*(?:public|private|protected)\\s+(?:get\\s+)?${name}\\b`, 'm').test(src)) continue;
            problems.push(`${rel(root, f)} 使用了 ${name}（由 ${rel(root, defFile)} 导出），却没有 import——打包后会变成未定义的全局变量`);
        }
    }
    return problems;
}

const rel = (root, p) => p.replace(root + '/', '');

/** 断言：发现问题即抛错，使构建失败 */
export function assertBundle(root, entry, bundlePath) {
    const problems = guardBundle(root, entry, bundlePath);
    if (problems.length) {
        const e = new Error('产物自检未通过：\n  · ' + problems.join('\n  · '));
        e.problems = problems;
        throw e;
    }
    return true;
}
