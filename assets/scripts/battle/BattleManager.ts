/**
 * battle/BattleManager.ts
 * ---------------------------------------------------------------------------
 * 即时战斗管理器：守城战的整体调度。
 *  - 我方：特战小队（5 人）+ 乡勇（按训练量生成）+ 参战 NPC；
 *  - 敌方：按 waves.json 组合从出兵点压向寨门；
 *  - 弓弩与陷阱优先，火器需玩家显式授权，开枪会引来更多敌人；
 *  - 胜负判定：全歼 / 寨门与内寨耐久归零 / 主动退守。
 * 战斗规则结算仍归 BattleSystem，本类只管 3D 表现与逐帧模拟。
 * ---------------------------------------------------------------------------
 */
import { Node, Vec3, isValid } from 'cc';
import { GameContext } from '../core/GameContext';
import { GameEvents } from '../core/GameEvents';
import { WaveDef } from '../data/ConfigTypes';
import { UnitAgent } from './UnitAgent';
import { UnitFactory } from './UnitFactory';
import { CombatResolver } from './CombatResolver';
import { ProjectileSystem } from './ProjectileSystem';
import { TrapSystem } from './TrapSystem';
import { FirearmSystem } from './FirearmSystem';
import { TacticsSystem } from './TacticsSystem';

export interface BattleSummary {
    active: boolean;
    waveName: string;
    allies: number;
    enemies: number;
    enemiesTotal: number;
    enemiesKilled: number;
    gateHp: number;
    gateMaxHp: number;
    campHp: number;
    campMaxHp: number;
    elapsed: number;
    firearmAuthorized: boolean;
    ammoLeft: number;
}

export class BattleManager {
    private _ctx = GameContext.I;
    public factory = new UnitFactory();
    public resolver = new CombatResolver();
    public projectiles = new ProjectileSystem();
    public traps = new TrapSystem();
    public firearms = new FirearmSystem();
    public tactics = new TacticsSystem();

    private _allies: UnitAgent[] = [];
    private _enemies: UnitAgent[] = [];
    private _squad: UnitAgent[] = [];
    private _root: Node | null = null;
    private _active = false;
    private _wave: WaveDef | null = null;
    private _spawnQueue: { enemy: string; delay: number }[] = [];
    private _spawned = 0;
    private _defeatedAllies = 0;
    private _ended = false;
    private _sallyMode = false;
    private _thinkAcc = 0;

    public init(): void {
        const bus = this._ctx.bus;
        bus.on(GameEvents.BATTLE_START, this._onBattleStart, this);
        bus.on(GameEvents.BATTLE_END, this._onBattleEnd, this);
        bus.on('battle_player_damage', this._onPlayerDamage, this);
        this.tactics.init();
    }

    public get enemies(): UnitAgent[] { return this._enemies; }
    public get allies(): UnitAgent[] { return this._allies; }
    public get squad(): UnitAgent[] { return this._squad; }
    public get active(): boolean { return this._active; }

    /* -------------------------------------------------------- 开始/结束 */

    private _onBattleStart(waveId: string, def: WaveDef): void {
        if (def) this.begin(def);
    }

    /** 开战：生成双方单位 */
    public begin(wave: WaveDef): void {
        const ctx = this._ctx;
        const world = ctx.systems.world;
        if (!world || !world.actorRoot) return;

        this._cleanup();
        this._root = new Node('BattleRoot');
        this._root.layer = 1 << 30;
        this._root.parent = world.actorRoot;
        this.projectiles.init(this._root);
        this.firearms.init(this.projectiles);
        this.tactics.init();

        this._wave = wave;
        this._active = true;
        this._ended = false;
        this._defeatedAllies = 0;
        this._spawned = 0;
        this._sallyMode = false;

        // 我方
        this._allies = this.factory.spawnAllies(this._root);
        this._squad = this.factory.spawnSquad(this._root);
        for (const s of this._squad) this._allies.push(s);

        this.traps.setup();

        // 敌方：分批压上，避免同帧生成过多
        this._spawnQueue = [];
        for (const c of wave.compose) {
            const n = Math.max(1, Math.round(c.count * ctx.systems.battle.scaleFactor()));
            for (let i = 0; i < n; i++) this._spawnQueue.push({ enemy: c.enemy, delay: 0.15 * i });
        }
        const maxEnemies = Math.min(ctx.cfg.balance.battle.maxConcurrentEnemies, world.quality.maxAgents);
        if (this._spawnQueue.length > maxEnemies) this._spawnQueue.length = maxEnemies;
        ctx.state.battle.enemiesTotal = this._spawnQueue.length;
        ctx.state.battle.gateHp = ctx.state.battle.gateMaxHp;
        ctx.state.battle.campHp = ctx.state.battle.campMaxHp;

        ctx.toast(`${wave.name} 攻来了！`, 'danger');
        ctx.bus.emit(GameEvents.UI_REFRESH);
    }

    private _onBattleEnd(): void {
        this._ended = true;
        this._active = false;
        this.traps.restore(this._enemies);
        this._cleanup();
    }

    private _cleanup(): void {
        for (const u of this._allies) u.destroy();
        for (const u of this._enemies) u.destroy();
        this._allies = []; this._enemies = []; this._squad = [];
        this.traps.clear();
        this.projectiles.clear();
        if (this._root && isValid(this._root)) { this._root.destroy(); this._root = null; }
        this._spawnQueue = [];
        this._active = false;
        this._wave = null;
    }

    /* -------------------------------------------------------- 帧循环 */

    public update(dt: number): void {
        if (!this._ctx.worldReady) return;
        this.projectiles.update(dt);
        this.tactics.update(dt);
        if (!this._active || this._ended) return;

        const ctx = this._ctx;
        const b = ctx.state.battle;
        b.hoursElapsed += dt / Math.max(1, ctx.cfg.balance.time.secondsPerHour);

        this._spawnUpdate(dt);
        this.traps.update(dt, this._enemies);
        this._thinkAcc += dt;
        const doThink = this._thinkAcc >= ctx.cfg.balance.battle.unitThinkInterval;
        if (doThink) this._thinkAcc = 0;

        for (const u of this._allies) {
            if (u.alive) this._updateAlly(u, dt, doThink);
            u.updateVisual(dt);
        }
        for (const e of this._enemies) {
            if (e.alive) this._updateEnemy(e, dt, doThink);
            e.updateVisual(dt);
        }

        this._pruneDead();
        this._checkEnd();
    }

    private _spawnUpdate(dt: number): void {
        if (this._spawnQueue.length === 0 || !this._root) return;
        const ctx = this._ctx;
        const wave = this._wave;
        if (!wave) return;
        const spawnId = ctx.state.battle.spawnId || wave.spawn;
        const base = ctx.systems.world.layout.spawnPos(spawnId);
        let budget = 3;
        for (let i = this._spawnQueue.length - 1; i >= 0 && budget > 0; i--) {
            const q = this._spawnQueue[i];
            q.delay -= dt;
            if (q.delay > 0) continue;
            const jitter = new Vec3(base.x + (ctx.rng.next() - 0.5) * 5, base.y, base.z + (ctx.rng.next() - 0.5) * 5);
            const a = this.factory.spawnEnemyAt(q.enemy, jitter, this._root);
            if (a) { this._enemies.push(a); this._spawned++; }
            this._spawnQueue.splice(i, 1);
            budget--;
        }
    }

    /* ---------------------------------------------------------- 我方 AI */

    private _updateAlly(u: UnitAgent, dt: number, doThink: boolean): void {
        const ctx = this._ctx;
        u.attackCd -= dt;
        u.retargetCd -= dt;

        if (doThink || !u.target || !u.target.alive) {
            if (u.retargetCd <= 0) {
                u.target = this._nearestOf(u.pos, this._enemies, u.stats.range + 6);
                u.retargetCd = 0.8 + ctx.rng.next() * 0.6;
            }
        }

        const t = u.target;
        if (!t || !t.alive) {
            if (u.orderPos && !u.nav.isMoving && Vec3.distance(u.pos, u.orderPos) > 1.2) u.moveTo(u.orderPos);
            return;
        }

        const d = Vec3.distance(u.pos, t.pos);
        const range = u.stats.range;

        if (d <= range) {
            u.nav.stop();
            u.faceTo(t.pos);
            if (u.attackCd <= 0) {
                u.attackCd = u.stats.attackInterval;
                this._allyAttack(u, t);
            }
        } else if (!u.stats.ranged && (this._sallyMode || d < 4)) {
            if (!u.nav.isMoving || Vec3.distance(u.orderPos || u.pos, t.pos) > 1.5) u.moveTo(t.pos);
        }
    }

    private _allyAttack(u: UnitAgent, t: UnitAgent): void {
        const ctx = this._ctx;

        // 特战小队：火器需授权；未授权则以冷兵器/弓弩作战（不耗现代弹药）
        if (u.isSquad) {
            const member = ctx.state.squad.find((s) => s.id === u.squadId);
            const authorized = !!member && member.autoFire && this.tactics.firearmAuthorized;
            const opDef = ctx.idx.operator.get(u.squadId);
            const ammoLeft = opDef ? ctx.systems.ammo.left(opDef.ammoType) : 0;
            if (authorized || ammoLeft <= 0) {
                const r = this.firearms.fire(u, t, authorized);
                if (r.reason === 'ammo_empty_melee' || r.fired) return;
            }
            const dmg = u.stats.atk * 0.55 * (1 + ctx.systems.modifier.get('arrowDamage'));
            const from = u.pos.clone(); from.y += 1.4;
            const to = t.pos.clone(); to.y += 1.0;
            this.projectiles.fire(from, t, to, { damage: dmg, kind: 'arrow' });
            return;
        }

        // 乡勇 / 土炮
        if (u.stats.ranged) {
            const kind = u.stats.projectile || 'arrow';
            const dmg = this.resolver.computeDamage(u, t, kind);
            const from = u.pos.clone(); from.y += 1.5;
            const to = t.pos.clone(); to.y += 1.0;
            this.projectiles.fire(from, t, to, {
                damage: dmg,
                kind,
                splash: u.stats.splash,
                speed: kind === 'cannonball' ? 26 : undefined,
            });
            u.playAttack();
            if (kind === 'cannonball') ctx.systems.ammo.addNoise(2);
        } else {
            this.resolver.meleeAttack(u, t, this._allies, this._enemies);
        }
    }

    /* ---------------------------------------------------------- 敌方 AI */

    private _updateEnemy(e: UnitAgent, dt: number, doThink: boolean): void {
        const ctx = this._ctx;
        const b = ctx.state.battle;
        const layout = ctx.systems.world.layout;
        e.attackCd -= dt;
        e.retargetCd -= dt;

        if (doThink || !e.target || !e.target.alive) {
            if (e.retargetCd <= 0) {
                e.target = this._nearestOf(e.pos, this._allies, 18);
                e.retargetCd = 1 + ctx.rng.next() * 0.8;
            }
        }

        const gatePos = layout.gatePos();
        const hasGate = ctx.systems.building.hasGate();
        const gateBroken = b.gateHp <= 0;

        const t = e.target;
        if (t && t.alive) {
            const d = Vec3.distance(e.pos, t.pos);
            if (d <= e.stats.range) {
                e.nav.stop();
                e.faceTo(t.pos);
                if (e.attackCd <= 0) {
                    e.attackCd = e.stats.attackInterval;
                    this._enemyAttack(e, t);
                }
                return;
            }
            const insideWall = Vec3.distance(t.pos, new Vec3(0, 0, 0)) < ctx.cfg.map.camp.wallRadius;
            if (insideWall && hasGate && !gateBroken) {
                this._enemySiege(e, gatePos);
                return;
            }
            if (!e.nav.isMoving || Vec3.distance(e.orderPos || e.pos, t.pos) > 2) e.moveTo(t.pos);
            return;
        }

        if (hasGate && !gateBroken) {
            this._enemySiege(e, gatePos);
        } else {
            const center = layout.centerPos();
            const d = Vec3.distance(e.pos, center);
            if (d > 2.5) {
                if (!e.nav.isMoving) e.moveTo(center);
            } else if (e.attackCd <= 0) {
                e.attackCd = e.stats.attackInterval;
                const dmg = e.stats.atk * (e.defId === 'jin_shield' ? 1.4 : 1);
                this.resolver.damageCamp(dmg * 0.5);
                e.playAttack();
            }
        }
    }

    /** 敌军攻门 */
    private _enemySiege(e: UnitAgent, gatePos: Vec3): void {
        const d = Vec3.distance(e.pos, gatePos);
        if (d > 2.2) {
            if (!e.nav.isMoving) e.moveTo(gatePos);
            return;
        }
        e.nav.stop();
        e.faceTo(gatePos);
        if (e.attackCd <= 0) {
            e.attackCd = e.stats.attackInterval;
            const wave = this._wave;
            const ram = wave && wave.ramGate ? 1.8 : 1;
            const dmg = e.stats.atk * ram * (e.stats.ranged ? 0.5 : 1);
            this.resolver.damageGate(dmg);
            e.playAttack();
        }
    }

    private _enemyAttack(e: UnitAgent, t: UnitAgent): void {
        if (e.stats.ranged) {
            const dmg = this.resolver.computeDamage(e, t, 'arrow');
            const from = e.pos.clone(); from.y += 1.5;
            const to = t.pos.clone(); to.y += 1.0;
            this.projectiles.fire(from, t, to, { damage: dmg, kind: e.stats.projectile || 'arrow', splash: e.stats.splash });
            e.playAttack();
        } else {
            this.resolver.meleeAttack(e, t, this._allies, this._enemies);
        }
    }

    private _nearestOf(pos: Vec3, list: UnitAgent[], radius: number): UnitAgent | null {
        let best: UnitAgent | null = null;
        let bestD = radius;
        for (const u of list) {
            if (!u.alive) continue;
            const d = Vec3.distance(pos, u.pos);
            if (d < bestD) { bestD = d; best = u; }
        }
        return best;
    }

    private _pruneDead(): void {
        for (let i = this._enemies.length - 1; i >= 0; i--) {
            if (!this._enemies[i].alive) { this._enemies[i].destroy(); this._enemies.splice(i, 1); }
        }
        for (let i = this._allies.length - 1; i >= 0; i--) {
            const u = this._allies[i];
            if (!u.alive) {
                if (u.isSquad) {
                    const m = this._ctx.state.squad.find((s) => s.id === u.squadId);
                    if (m) { m.alive = false; m.hp = 0; }
                    this._ctx.log(`${u.stats.name} 阵亡了。`, 'danger');
                } else {
                    this._defeatedAllies++;
                }
                u.destroy();
                this._allies.splice(i, 1);
                const si = this._squad.indexOf(u);
                if (si >= 0) this._squad.splice(si, 1);
            }
        }
    }

    /* -------------------------------------------------------- 胜负判定 */

    private _checkEnd(): void {
        if (this._ended) return;
        const ctx = this._ctx;
        const b = ctx.state.battle;
        const allDead = this._enemies.length === 0 && this._spawnQueue.length === 0;
        const campDown = b.campHp <= 0;
        const allAlliesDead = this._allies.length === 0;
        const tooLong = b.hoursElapsed > 6;

        if (campDown) { this.finish('defeat'); return; }
        if (allDead) { this.finish('victory'); return; }
        if (allAlliesDead) {
            if (b.campHp < b.campMaxHp * 0.15) this.finish('defeat');
            return;
        }
        if (tooLong && this._enemies.length <= Math.max(1, this._spawned * 0.2)) this.finish('victory');
    }

    /** 结束战斗 */
    public finish(result: 'victory' | 'defeat' | 'retreat'): void {
        if (this._ended) return;
        const ctx = this._ctx;

        this._writeBackCasualties();
        ctx.systems.npc.applyBattleCasualties(this._lossRatio());
        ctx.state.stats.ammoUsed = ctx.systems.ammo.totalCarried() - ctx.systems.ammo.totalLeft();

        this._ended = true;
        this._active = false;
        this.traps.restore(this._enemies);
        ctx.systems.battle.finishBattle(result);
        this._cleanup();
        ctx.bus.emit(GameEvents.UI_REFRESH);
    }

    private _lossRatio(): number {
        const total = Math.max(1, this._allies.length + this._defeatedAllies);
        return this._defeatedAllies / total;
    }

    /** 乡勇与小队伤亡回写状态 */
    private _writeBackCasualties(): void {
        const ctx = this._ctx;
        const aliveByType: { [id: string]: number } = {};
        for (const u of this._allies) {
            if (u.isSquad) continue;
            aliveByType[u.defId] = (aliveByType[u.defId] || 0) + 1;
        }
        const composition = ctx.systems.military.composition();
        let aliveTotal = 0, confTotal = 0;
        for (const c of composition) { aliveTotal += aliveByType[c.def.id] || 0; confTotal += c.count; }
        const spawned = Math.max(1, aliveTotal + this._defeatedAllies);
        const ratio = this._defeatedAllies / spawned;
        let lost = Math.round(confTotal * Math.min(0.85, ratio));
        if (lost > 0) {
            const order = composition.slice().sort((a, b) => a.def.trainHours - b.def.trainHours);
            for (const c of order) {
                if (lost <= 0) break;
                const take = Math.min(c.count, lost);
                ctx.systems.military.loseUnits(c.def.id, take);
                lost -= take;
            }
        }
        for (const u of this._squad) {
            const m = ctx.state.squad.find((s) => s.id === u.squadId);
            if (m) m.hp = Math.max(0, Math.round(u.hp));
        }
        ctx.bus.emit(GameEvents.UNITS_CHANGED);
    }

    /* -------------------------------------------------------- 战术指令 */

    /** 齐射：所有远程单位立即射击一轮 */
    public orderVolley(): void {
        for (const u of this._allies) {
            if (!u.alive || !u.stats.ranged || u.isSquad) continue;
            if (!u.target || !u.target.alive) u.target = this._nearestOf(u.pos, this._enemies, u.stats.range + 4);
            if (!u.target) continue;
            u.attackCd = 0;
            const t = u.target;
            const dmg = this.resolver.computeDamage(u, t, 'arrow') * 1.25;
            const from = u.pos.clone(); from.y += 1.5;
            const to = t.pos.clone(); to.y += 1.0;
            this.projectiles.fire(from, t, to, { damage: dmg, kind: u.stats.projectile || 'arrow', splash: u.stats.splash });
        }
        this._ctx.log('寨墙上一轮齐射。', 'battle');
    }

    /** 点燃全部陷阱（立即对敌军造成一次伤害） */
    public triggerAllTraps(): void {
        const ctx = this._ctx;
        if (this._enemies.length === 0) return;
        const bonus = 1 + ctx.systems.modifier.get('trapPower');
        for (const e of this._enemies.slice()) {
            if (!e.alive) continue;
            const died = this.resolver.applyDamage(e, 14 * bonus, 'trap', null);
            if (died) this.resolver.grantLoot(e);
        }
        ctx.log('壕沟前的干草点燃了。', 'battle');
    }

    /** 出寨反击：近战单位压出去 */
    public orderSally(): void {
        this._sallyMode = true;
        const layout = this._ctx.systems.world.layout;
        const p = layout.gatePos();
        for (const u of this._allies) {
            if (!u.alive || u.isSquad || u.stats.ranged) continue;
            const t = this._nearestOf(p, this._enemies, 60);
            if (t) u.moveTo(t.pos);
        }
        this._ctx.log('开寨门，杀出去一阵！', 'battle');
    }

    /** 坚守：全部回岗位 */
    public orderHold(): void {
        this._sallyMode = false;
        const layout = this._ctx.systems.world.layout;
        this._allies.forEach((u, i) => {
            if (!u.alive) return;
            const p = u.isSquad ? layout.squadSlot(i) : layout.defenseSlot(i, Math.max(6, this._allies.length));
            u.moveTo(p);
        });
        this._ctx.log('所有人各就各位，守住墙。', 'battle');
    }

    /** 授权/取消火器 */
    public authorizeFirearms(on: boolean): void {
        for (const u of this._squad) {
            const m = this._ctx.state.squad.find((s) => s.id === u.squadId);
            if (m) m.autoFire = on;
        }
        if (on) this._ctx.log('陈峥下令：准许开火。', 'danger');
    }

    /** 退守 */
    public orderRetreat(): void {
        this.finish('retreat');
    }

    /** 事件效果：对敌方全体造成伤害 */
    private _onPlayerDamage(damage: number): void {
        if (!this._active) return;
        for (const e of this._enemies.slice()) {
            if (!e.alive) continue;
            const died = this.resolver.applyDamage(e, damage, 'event', null);
            if (died) this.resolver.grantLoot(e);
        }
    }

    /** 对指定敌军节点造成伤害（NPC 战斗用） */
    public damageEnemyAt(node: Node, damage: number, kind: string): void {
        for (const e of this._enemies) {
            if (!e.alive || e.node !== node) continue;
            const died = this.resolver.applyDamage(e, damage, kind, null);
            if (died) this.resolver.grantLoot(e);
            return;
        }
    }

    /* -------------------------------------------------------- 查询 */

    public anyEnemyWithin(pos: Vec3, radius: number): boolean {
        return this._nearestOf(pos, this._enemies, radius) !== null;
    }

    public nearestEnemy(pos: Vec3, radius: number): UnitAgent | null {
        return this._nearestOf(pos, this._enemies, radius);
    }

    public summary(): BattleSummary {
        const b = this._ctx.state.battle;
        return {
            active: this._active,
            waveName: b.waveName,
            allies: this._allies.filter((u) => u.alive).length,
            enemies: this._enemies.filter((u) => u.alive).length + this._spawnQueue.length,
            enemiesTotal: b.enemiesTotal,
            enemiesKilled: b.enemiesKilled,
            gateHp: Math.round(b.gateHp),
            gateMaxHp: Math.round(b.gateMaxHp),
            campHp: Math.round(b.campHp),
            campMaxHp: Math.round(b.campMaxHp),
            elapsed: b.hoursElapsed,
            firearmAuthorized: this.tactics.firearmAuthorized,
            ammoLeft: this._ctx.systems.ammo.totalLeft(),
        };
    }

    public dispose(): void {
        this._cleanup();
        this.tactics.reset();
    }
}
