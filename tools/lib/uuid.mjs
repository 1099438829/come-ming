/**
 * tools/lib/uuid.mjs
 * ---------------------------------------------------------------------------
 * 确定性 UUID 工具：由资源路径推导 uuid，保证多次执行 gen-project 生成的
 * .meta / 场景引用完全一致（Cocos 场景里自定义组件的 __type__ 由脚本 uuid
 * 压缩而来，uuid 必须稳定，否则编辑器重新导入后引用会断）。
 * ---------------------------------------------------------------------------
 */
import { createHash } from 'node:crypto';

const BASE64_KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** 由路径推导 v4 形态 uuid（固定 8-4-4-4-12 分段与 version/variant 位）。 */
export function uuidFromPath(path) {
    const hex = createHash('md5').update('come-ming::' + path.replace(/\\/g, '/')).digest('hex').split('');
    hex[12] = '4';                                   // version 4
    hex[16] = '89ab'[parseInt(hex[16], 16) % 4];     // variant
    const s = hex.join('');
    return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20, 32)}`;
}

/**
 * 与 Cocos Creator EditorExtends.UuidUtils.compressUuid(uuid, min = false) 完全一致：
 * 保留前 5 位十六进制，其后每 3 位十六进制压缩为 2 位 base64，结果 23 字符。
 * 场景文件中自定义组件的 __type__ 用的就是这个压缩 id。
 * （已用 cocos-example-ball、oops-framework 两个 3.8.x 工程逐字节验证）
 */
export function compressUuid(uuid, min = false) {
    const hex = uuid.replace(/-/g, '');
    let i = min ? 2 : 5;
    let out = hex.slice(0, i);
    while (i < hex.length) {
        const h0 = parseInt(hex[i], 16);
        const h1 = parseInt(hex[i + 1], 16);
        const h2 = parseInt(hex[i + 2], 16);
        out += BASE64_KEYS[(h0 << 2) | (h1 >> 2)];
        out += BASE64_KEYS[((h1 & 3) << 4) | h2];
        i += 3;
    }
    return out;
}

/** 场景内对象 _id（22 字符 base64），同样由路径+后缀确定性推导。 */
export function objectIdFromPath(path, suffix) {
    const hex = createHash('md5').update('obj::' + path + '::' + suffix).digest('hex');
    return compressUuid(hex, true);
}
