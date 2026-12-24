/**
 * battle/TacticsSystem.ts
 * ---------------------------------------------------------------------------
 * 战术系统：齐射 / 陷阱火 / 出寨反击 / 火器授权 / 撤退。
 * 全部由 config/squad.json 的 tactics 表驱动，数值不写死在代码里。
 * ---------------------------------------------------------------------------
 */
import { GameContext } from '../core/GameContext';
export class TacticsSystem {
    constructor() {
        this._ctx = GameContext.I;
        this._cd = new Map();
        this._firearmAuthorized = false;
    }
    init() {
        this._cd.clear();
        this._firearmAuthorized = !!this._ctx.cfg.squad.rules.autoFireDefault;
    }
    list() {
        const ctx = this._ctx;
        return ctx.cfg.squad.tactics.map((def) => {
            const cd = this._cd.get(def.id) || 0;
            let reason = '';
            let ok = true;
            if (!ctx.state.battle.active) {
                ok = false;
                reason = '非战斗状态';
            }
            else if (cd > 0) {
                ok = false;
                reason = `冷却 ${Math.ceil(cd)}s`;
            }
            else if (def.arrowCost && ctx.systems.military.arrowStock() < def.arrowCost) {
                ok = false;
                reason = '箭矢不足';
            }
            else if (def.cost && !ctx.systems.resource.canAfford(def.cost)) {
                ok = false;
                reason = '物资不足';
            }
            else if (def.id === 'firearm' && ctx.systems.ammo.allEmpty) {
                ok = false;
                reason = '弹药已尽';
            }
            return { def, available: ok, reason };
        });
    }
    /** 执行战术 */
    execute(id) {
        const ctx = this._ctx;
        const def = ctx.idx.tactic.get(id);
        if (!def)
            return false;
        const view = this.list().find((v) => v.def.id === id);
        if (!view || !view.available) {
            ctx.toast(view ? view.reason : '不可用', 'warn');
            return false;
        }
        if (def.arrowCost) {
            if (ctx.systems.military.arrowStock() < def.arrowCost) {
                ctx.toast('箭矢不足', 'warn');
                return false;
            }
            ctx.systems.resource.spend({ wood: def.arrowCost }, 1, 'volley');
        }
        if (def.cost && !ctx.systems.resource.spend(def.cost, 1, `tactic:${id}`)) {
            ctx.toast('物资不足', 'warn');
            return false;
        }
        if (def.warnNoise) {
            ctx.systems.ammo.addNoise(typeof def.warnNoise === 'number' ? def.warnNoise : 6);
            ctx.log('铳炮声震动了整个山谷……', 'danger');
        }
        if (def.cooldownSec)
            this._cd.set(id, def.cooldownSec);
        const mgr = ctx.systems.battleMgr;
        if (!mgr)
            return false;
        switch (id) {
            case 'volley':
                mgr.orderVolley();
                break;
            case 'trap_fire':
                mgr.triggerAllTraps();
                break;
            case 'sally':
                mgr.orderSally();
                break;
            case 'hold':
                mgr.orderHold();
                break;
            case 'firearm':
                this._firearmAuthorized = true;
                mgr.authorizeFirearms(true);
                break;
            case 'retreat':
                mgr.orderRetreat();
                break;
            default: break;
        }
        ctx.toast(`已执行：${def.name}`, 'info');
        ctx.bus.emit('ui_refresh');
        return true;
    }
    /** 关闭火器授权 */
    revokeFirearms() {
        this._firearmAuthorized = false;
        const mgr = this._ctx.systems.battleMgr;
        if (mgr)
            mgr.authorizeFirearms(false);
    }
    get firearmAuthorized() { return this._firearmAuthorized; }
    update(dt) {
        const keys = [];
        this._cd.forEach((v, k) => keys.push(k));
        for (const k of keys)
            this._cd.set(k, Math.max(0, (this._cd.get(k) || 0) - dt));
    }
    reset() {
        this._cd.clear();
    }
    /** 战术对战斗的修饰（配置表 modifiers 字段） */
    modifierOf(key) {
        const ctx = this._ctx;
        let v = 0;
        for (const def of ctx.cfg.squad.tactics) {
            const m = def.modifiers;
            if (!m)
                continue;
            if ((this._cd.get(def.id) || 0) > 0 && m[key])
                v += m[key];
        }
        return v;
    }
}
