/**
 * preview/gfx/Effects.ts
 * ---------------------------------------------------------------------------
 * 动效：炊烟、火把与篝火、箭矢弹道、枪口焰与硝烟、尘土、伤亡飘字、行军虚线。
 * 全部按真实游戏事件驱动，不做纯装饰性动画。
 * ---------------------------------------------------------------------------
 */
import { DrawCtx } from './IsoDraw';

export interface Particle {
    kind: 'smoke' | 'dust' | 'spark' | 'blood' | 'flash' | 'text';
    x: number; y: number; z: number;
    vx: number; vy: number; vz: number;
    life: number; maxLife: number;
    size: number;
    color: string;
    text?: string;
}

export interface ProjectileArt {
    x1: number; y1: number; z1: number;
    x2: number; y2: number; z2: number;
    t: number;              // 0~1
    kind: 'arrow' | 'bolt' | 'shot' | 'cannon';
}

export interface MarchArt {
    pts: [number, number][];
    progress: number;
    color: string;
    dashed: boolean;
}

export class EffectsRenderer {
    public particles: Particle[] = [];
    public projectiles: ProjectileArt[] = [];
    public marches: MarchArt[] = [];

    public spawnSmoke(x: number, y: number, z: number, dark = false): void {
        this.particles.push({
            kind: 'smoke', x, y, z,
            vx: (Math.random() - 0.5) * 0.25, vy: 0.9 + Math.random() * 0.5, vz: (Math.random() - 0.5) * 0.25,
            life: 0, maxLife: 3.2 + Math.random() * 1.6,
            size: 0.4 + Math.random() * 0.3,
            color: dark ? 'rgba(40,36,32,ALPHA)' : 'rgba(196,186,172,ALPHA)',
        });
    }

    public spawnDust(x: number, z: number, n = 4): void {
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2;
            this.particles.push({
                kind: 'dust', x, y: 0.1, z,
                vx: Math.cos(a) * (0.4 + Math.random()), vy: 0.3 + Math.random() * 0.4, vz: Math.sin(a) * (0.4 + Math.random()),
                life: 0, maxLife: 0.7 + Math.random() * 0.5,
                size: 0.3 + Math.random() * 0.3,
                color: 'rgba(178,152,118,ALPHA)',
            });
        }
    }

    public spawnHit(x: number, y: number, z: number, blood: boolean): void {
        for (let i = 0; i < 6; i++) {
            const a = Math.random() * Math.PI * 2;
            this.particles.push({
                kind: blood ? 'blood' : 'spark', x, y, z,
                vx: Math.cos(a) * (1 + Math.random() * 2), vy: 1 + Math.random() * 2.2, vz: Math.sin(a) * (1 + Math.random() * 2),
                life: 0, maxLife: 0.4 + Math.random() * 0.4,
                size: 0.16 + Math.random() * 0.16,
                color: blood ? 'rgba(150,44,34,ALPHA)' : 'rgba(255,196,120,ALPHA)',
            });
        }
    }

    public spawnMuzzleFlash(x: number, y: number, z: number): void {
        this.particles.push({
            kind: 'flash', x, y, z, vx: 0, vy: 0, vz: 0,
            life: 0, maxLife: 0.16, size: 1.5, color: 'rgba(255,214,140,ALPHA)',
        });
        for (let i = 0; i < 3; i++) {
            this.particles.push({
                kind: 'smoke', x, y, z,
                vx: (Math.random() - 0.5) * 0.6, vy: 0.8 + Math.random() * 0.6, vz: (Math.random() - 0.5) * 0.6,
                life: 0, maxLife: 1.6, size: 0.3,
                color: 'rgba(190,184,176,ALPHA)',
            });
        }
    }

    public spawnText(x: number, y: number, z: number, text: string, color: string): void {
        this.particles.push({
            kind: 'text', x, y, z, vx: 0, vy: 1.2, vz: 0,
            life: 0, maxLife: 1.2, size: 1, color, text,
        });
    }

    public addProjectile(p: ProjectileArt): void { this.projectiles.push(p); }

    public update(dt: number): void {
        const s = dt / 1000;
        for (let i = this.particles.length - 1; i >= 0; i--) {
            const p = this.particles[i];
            p.life += s;
            if (p.life >= p.maxLife) { this.particles.splice(i, 1); continue; }
            p.x += p.vx * s; p.y += p.vy * s; p.z += p.vz * s;
            if (p.kind === 'spark' || p.kind === 'blood') p.vy -= 6 * s;
            if (p.kind === 'dust') { p.vx *= 0.94; p.vz *= 0.94; }
        }
        for (let i = this.projectiles.length - 1; i >= 0; i--) {
            this.projectiles[i].t += s * (this.projectiles[i].kind === 'cannon' ? 1.2 : 2.4);
            if (this.projectiles[i].t >= 1) this.projectiles.splice(i, 1);
        }
        if (this.particles.length > 420) this.particles.splice(0, this.particles.length - 420);
    }

    public draw(d: DrawCtx): void {
        const { g, proj } = d;
        // 行军线
        for (const m of this.marches) this._drawMarch(d, m);
        // 弹道
        for (const p of this.projectiles) this._drawProjectile(d, p);
        // 粒子
        for (const p of this.particles) {
            const c = proj.project(p.x, p.y, p.z);
            const u = proj.unit;
            const k = p.life / p.maxLife;
            const alpha = p.kind === 'flash' ? (1 - k) : Math.max(0, 1 - k);
            const col = p.color.replace('ALPHA', (alpha * (p.kind === 'smoke' ? 0.5 : 0.95)).toFixed(3));
            if (p.kind === 'text') {
                g.font = `700 ${Math.max(11, Math.round(u * 0.72))}px system-ui, sans-serif`;
                g.textAlign = 'center';
                g.fillStyle = 'rgba(10,6,4,0.8)';
                g.fillText(p.text || '', c[0] + 1, c[1] + 1);
                g.fillStyle = p.color;
                g.fillText(p.text || '', c[0], c[1]);
                continue;
            }
            const r = p.size * u * (p.kind === 'smoke' ? (0.6 + k * 1.8) : 1);
            g.fillStyle = col;
            g.beginPath();
            g.arc(c[0], c[1], Math.max(0.6, r), 0, Math.PI * 2);
            g.fill();
        }
    }

    private _drawProjectile(d: DrawCtx, p: ProjectileArt): void {
        const { g, proj } = d;
        const t = p.t;
        const x = p.x1 + (p.x2 - p.x1) * t;
        const z = p.z1 + (p.z2 - p.z1) * t;
        const arc = p.kind === 'cannon' ? 5.5 : (p.kind === 'shot' ? 0 : 2.6);
        const y = p.y1 + (p.y2 - p.y1) * t + Math.sin(t * Math.PI) * arc;
        const c = proj.project(x, y, z);
        const prevT = Math.max(0, t - 0.08);
        const px = p.x1 + (p.x2 - p.x1) * prevT;
        const pz = p.z1 + (p.z2 - p.z1) * prevT;
        const py = p.y1 + (p.y2 - p.y1) * prevT + Math.sin(prevT * Math.PI) * arc;
        const pc = proj.project(px, py, pz);
        g.save();
        if (p.kind === 'shot') {
            g.strokeStyle = 'rgba(255,206,140,0.95)';
            g.lineWidth = 2;
        } else if (p.kind === 'cannon') {
            g.strokeStyle = 'rgba(40,36,32,0.95)';
            g.lineWidth = 3.2;
        } else {
            g.strokeStyle = 'rgba(226,206,168,0.95)';
            g.lineWidth = 1.6;
        }
        g.beginPath(); g.moveTo(pc[0], pc[1]); g.lineTo(c[0], c[1]); g.stroke();
        g.restore();
    }

    private _drawMarch(d: DrawCtx, m: MarchArt): void {
        const { g, proj } = d;
        if (m.pts.length < 2) return;
        g.save();
        g.strokeStyle = m.color;
        g.lineWidth = 2;
        if (m.dashed) g.setLineDash([6, 5]);
        g.beginPath();
        for (let i = 0; i < m.pts.length; i++) {
            const p = proj.project(m.pts[i][0], 0.15, m.pts[i][1]);
            if (i === 0) g.moveTo(p[0], p[1]); else g.lineTo(p[0], p[1]);
        }
        g.stroke();
        g.setLineDash([]);
        // 箭头
        const n = m.pts.length;
        const a = proj.project(m.pts[n - 2][0], 0.15, m.pts[n - 2][1]);
        const b = proj.project(m.pts[n - 1][0], 0.15, m.pts[n - 1][1]);
        const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
        const u = proj.unit;
        g.beginPath();
        g.moveTo(b[0], b[1]);
        g.lineTo(b[0] - Math.cos(ang - 0.4) * u * 0.9, b[1] - Math.sin(ang - 0.4) * u * 0.9);
        g.lineTo(b[0] - Math.cos(ang + 0.4) * u * 0.9, b[1] - Math.sin(ang + 0.4) * u * 0.9);
        g.closePath();
        g.fillStyle = m.color;
        g.fill();
        g.restore();
    }

    public clear(): void { this.particles.length = 0; this.projectiles.length = 0; this.marches.length = 0; }
}
