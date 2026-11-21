import { type HeroClassId, heroClassById } from '../dungeon/classes';
import { type Combat, type CombatEvent } from '../dungeon/combat';
import type { FloorTheme, MonsterInstance, MonsterTrait } from '../dungeon/monsters';
import { createRng } from '../music/rng';
import { drawHero, drawMonster } from './monsterArt';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

interface FloatingText {
  text: string;
  x: number;
  y: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
  banner: boolean;
}

interface Slash {
  x: number;
  y: number;
  r: number;
  life: number;
  maxLife: number;
  color: string;
}

const TRAIT_BADGE: Record<MonsterTrait, string> = {
  armored: '🛡️ Armored',
  swift: '⚡ Swift',
  regenerating: '♻️ Regen',
};

export class BattleRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private width = 0;
  private height = 0;
  private dpr = 1;
  private clock = 0;
  private bricks: HTMLCanvasElement | null = null;
  private lagHp: number;
  private heroLunge = 0;
  private heroHurt = 0;
  private monsterLunge = 0;
  private monsterHurt = 0;
  private monsterDying = 0;
  private shake = 0;
  private vignette = 0;
  private furyActive = false;
  private particles: Particle[] = [];
  private texts: FloatingText[] = [];
  private slashes: Slash[] = [];
  private readonly resizeObserver: ResizeObserver;
  private readonly unsubscribe: () => void;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly combat: Combat,
    private readonly monster: MonsterInstance,
    private readonly theme: FloorTheme,
    private readonly heroClassId: HeroClassId = 'bard',
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
    this.lagHp = monster.maxHp;

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();
    this.unsubscribe = combat.on((event) => this.onCombatEvent(event));
  }

  destroy(): void {
    this.resizeObserver.disconnect();
    this.unsubscribe();
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.width = Math.max(1, rect.width);
    this.height = Math.max(1, rect.height);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.bricks = this.buildBricks();
  }

  intro(title: string, subtitle: string): void {
    this.texts.push({
      text: title,
      x: this.width / 2,
      y: this.height * 0.42,
      vy: 0,
      life: 2100,
      maxLife: 2100,
      color: '#fde68a',
      size: Math.max(18, Math.min(30, this.height * 0.11)),
      banner: true,
    });
    if (subtitle) {
      this.texts.push({
        text: subtitle,
        x: this.width / 2,
        y: this.height * 0.56,
        vy: 0,
        life: 2100,
        maxLife: 2100,
        color: '#e2e8f0',
        size: Math.max(12, Math.min(16, this.height * 0.06)),
        banner: true,
      });
    }
  }

  showHeal(amount: number): void {
    const hx = this.width * 0.24;
    const hy = this.height * 0.52;
    this.texts.push(this.float(`+${amount} HP`, hx, hy, '#34d399', 18));
    this.burst(hx, hy, '#34d399', 14);
  }

  showShield(amount: number): void {
    const hx = this.width * 0.24;
    const hy = this.height * 0.46;
    this.texts.push(this.float(`+${amount} 🛡️`, hx, hy, '#38bdf8', 17));
    this.burst(hx, hy, '#38bdf8', 12);
  }

  setFury(active: boolean): void {
    this.furyActive = active;
  }

  frame(dtMs: number): void {
    this.clock += dtMs;
    this.updateEffects(dtMs);

    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    ctx.save();
    if (this.shake > 0.2) ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);

    this.drawBackground();

    const w = this.width;
    const h = this.height;
    const baseY = h * 0.82;
    const heroX = w * 0.24;
    const monsterX = w * 0.72;
    const baseSize = Math.min(h * 0.34, w * 0.14);

    // Monster panel sits below the top HUD bar and above the monster; clamp monster height so it never overlaps.
    const panelW = Math.min(280, Math.max(180, w * 0.28));
    const panelX = Math.min(w - panelW - 14, Math.max(w * 0.5, monsterX - panelW / 2));
    const panelY = 50;
    const panelH = this.drawMonsterPanel(panelX, panelY, panelW);

    const maxArtH = Math.max(48, baseY - (panelY + panelH + 6));
    const monsterSize = Math.min(maxArtH, baseSize * (this.monster.def.scale ?? 1));

    drawHero(ctx, heroX, baseY, baseSize, {
      t: this.clock,
      lunge: this.heroLunge,
      hurt: this.heroHurt,
      fury: this.combat.hero.hp > 0 && this.furyActive,
      palette: heroClassById(this.heroClassId).palette,
    });

    drawMonster(ctx, this.monster.def.art, this.monster.def.palette, monsterX, baseY, monsterSize, {
      t: this.clock,
      windup: this.combat.windingUp ? 1 : 0,
      hurt: this.monsterHurt,
      dying: this.monsterDying,
      lunge: this.monsterLunge,
      crown: this.monster.def.crown,
    });

    this.drawHeroPanel(heroX, baseY + 6, Math.min(210, Math.max(150, w * 0.2)));
    this.drawEffects();
    this.drawBanners();

    if (this.vignette > 0.01) {
      ctx.fillStyle = `rgba(220, 38, 38, ${this.vignette * 0.38})`;
      ctx.fillRect(0, 0, w, h);
    }

    ctx.restore();
  }

  private onCombatEvent(event: CombatEvent): void {
    const mx = this.width * 0.72;
    const my = this.height * 0.52;
    const hx = this.width * 0.24;
    const hy = this.height * 0.54;

    switch (event.type) {
      case 'heroStrike': {
        this.heroLunge = 1;
        this.monsterHurt = 1;
        const color = event.crit ? '#fbbf24' : '#ffffff';
        this.slashes.push({ x: mx, y: my, r: Math.min(54, this.height * 0.22), life: 240, maxLife: 240, color });
        this.burst(mx, my, event.crit ? '#fbbf24' : '#38bdf8', event.crit ? 18 : 10);
        const label = event.crit ? `CRIT! -${event.damage}` : `-${event.damage}`;
        this.texts.push(this.float(label, mx + (Math.random() - 0.5) * 26, my - 18, color, event.crit ? 22 : 16));
        break;
      }
      case 'fury': {
        this.heroLunge = 1;
        this.monsterHurt = 1;
        this.shake = 7;
        this.slashes.push({ x: mx, y: my, r: Math.min(72, this.height * 0.28), life: 360, maxLife: 360, color: '#f59e0b' });
        this.burst(mx, my, '#fbbf24', 30);
        this.texts.push(this.float(`FURY! -${event.damage}`, mx, my - 28, '#fbbf24', 25));
        break;
      }
      case 'monsterAttack': {
        this.monsterLunge = 1;
        this.heroHurt = event.damage > 0 ? 1 : 0.25;
        this.shake = event.damage > 0 ? 9 : 4;
        if (event.damage > 0) this.vignette = 0.85;
        this.burst(hx, hy, event.damage > 0 ? '#ef4444' : '#38bdf8', 16);
        let tag: string;
        if (event.blocked > 0 && event.damage === 0) {
          tag = `BLOCKED! (-${event.blocked} 🛡️)`;
        } else if (event.blocked > 0) {
          tag = `-${event.damage} (${event.blocked} blocked)`;
        } else {
          tag = event.enraged > 0 ? `-${event.damage} (ENRAGED!)` : `-${event.damage}`;
        }
        const color = event.damage === 0 ? '#38bdf8' : '#f87171';
        this.texts.push(this.float(tag, hx, hy - 18, color, event.enraged > 0 || event.damage === 0 ? 19 : 17));
        break;
      }
      case 'shield': {
        this.showShield(event.amount);
        break;
      }
      case 'enrage': {
        this.burst(mx, my - 24, '#f97316', 10);
        this.texts.push(this.float(`ENRAGE ×${event.stacks}`, mx, my - 36, '#fb923c', 15));
        break;
      }
      case 'heal': {
        this.showHeal(event.amount);
        break;
      }
      case 'monsterHeal': {
        this.texts.push(this.float(`+${event.amount}`, mx, my - 26, '#a3e635', 15));
        break;
      }
      case 'revive': {
        this.burst(hx, hy, '#fbbf24', 32);
        this.texts.push(this.banner('REVIVED!', '#fbbf24'));
        break;
      }
      case 'phase2': {
        this.shake = 8;
        this.texts.push(this.banner('PHASE 2!', '#ef4444'));
        break;
      }
      case 'end': {
        if (event.outcome === 'victory') {
          this.burst(mx, my, '#fbbf24', 34);
        }
        break;
      }
      default:
        break;
    }
  }

  private float(text: string, x: number, y: number, color: string, size: number): FloatingText {
    return { text, x, y, vy: -0.045, life: 850, maxLife: 850, color, size, banner: false };
  }

  private banner(text: string, color: string): FloatingText {
    return {
      text,
      x: this.width / 2,
      y: this.height * 0.45,
      vy: 0,
      life: 1400,
      maxLife: 1400,
      color,
      size: Math.max(24, this.height * 0.14),
      banner: true,
    };
  }

  private burst(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.05 + Math.random() * 0.22;
      const life = 350 + Math.random() * 380;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 0.04,
        life,
        maxLife: life,
        color,
        size: 2 + Math.random() * 3.5,
      });
    }
  }

  private updateEffects(dt: number): void {
    this.lagHp += (this.combat.monsterHp - this.lagHp) * Math.min(1, dt / 240);
    if (Math.abs(this.lagHp - this.combat.monsterHp) < 0.4) this.lagHp = this.combat.monsterHp;

    this.heroLunge = Math.max(0, this.heroLunge - dt / 240);
    this.heroHurt = Math.max(0, this.heroHurt - dt / 280);
    this.monsterLunge = Math.max(0, this.monsterLunge - dt / 260);
    this.monsterHurt = Math.max(0, this.monsterHurt - dt / 240);
    if (this.combat.outcome === 'victory') {
      this.monsterDying = Math.min(1, this.monsterDying + dt / 1000);
    }

    this.shake *= Math.pow(0.002, dt / 1000);
    this.vignette *= Math.pow(0.01, dt / 1000);

    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 0.0003 * dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const t of this.texts) {
      t.life -= dt;
      t.y += t.vy * dt;
    }
    this.texts = this.texts.filter((t) => t.life > 0);
    for (const s of this.slashes) s.life -= dt;
    this.slashes = this.slashes.filter((s) => s.life > 0);
  }

  private buildBricks(): HTMLCanvasElement {
    const off = document.createElement('canvas');
    off.width = Math.max(1, Math.round(this.width));
    off.height = Math.max(1, Math.round(this.height));
    const ctx = off.getContext('2d')!;
    const rng = createRng(1337);
    const bh = 24;
    const bw = 56;

    const grad = ctx.createLinearGradient(0, 0, 0, off.height);
    grad.addColorStop(0, this.theme.wallDark);
    grad.addColorStop(0.75, this.theme.wall);
    grad.addColorStop(1, this.theme.wallDark);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, off.width, off.height);

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.lineWidth = 1.5;
    for (let row = 0; row * bh < off.height * 0.78; row++) {
      const y = row * bh;
      const offset = (row % 2) * (bw / 2);
      for (let x = -bw + offset; x < off.width; x += bw) {
        if (rng.chance(0.35)) {
          ctx.fillStyle = `rgba(255, 255, 255, ${0.015 + rng.next() * 0.025})`;
          ctx.fillRect(x + 2, y + 2, bw - 4, bh - 4);
        }
        ctx.strokeRect(x, y, bw, bh);
      }
    }
    return off;
  }

  private drawBackground(): void {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    if (this.bricks) ctx.drawImage(this.bricks, 0, 0, w, h);

    const floorY = h * 0.75;
    ctx.fillStyle = this.theme.floor;
    ctx.fillRect(0, floorY, w, h - floorY);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, floorY);
    ctx.lineTo(w, floorY);
    ctx.stroke();

    // Subtle stone perspective seams on floor
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.lineWidth = 1.5;
    for (let i = 1; i < 8; i++) {
      const topX = (w * i) / 8;
      const botX = w / 2 + (topX - w / 2) * 1.4;
      ctx.beginPath();
      ctx.moveTo(topX, floorY);
      ctx.lineTo(botX, h);
      ctx.stroke();
    }

    for (const tx of [w * 0.12, w * 0.88]) {
      this.drawTorch(tx, h * 0.42);
    }
  }

  private drawTorch(x: number, y: number): void {
    const ctx = this.ctx;
    const flicker = 0.85 + 0.15 * Math.sin(this.clock * 0.013 + x) * Math.cos(this.clock * 0.029);

    const glow = ctx.createRadialGradient(x, y - 8, 4, x, y - 8, 95 * flicker);
    glow.addColorStop(0, `${this.theme.torch}44`);
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y - 8, 95 * flicker, 0, Math.PI * 2);
    ctx.fill();

    // Bracket
    ctx.fillStyle = '#573b26';
    ctx.fillRect(x - 3, y, 6, 26);
    ctx.fillStyle = '#475569';
    ctx.fillRect(x - 6, y - 2, 12, 5);

    // Flame
    ctx.fillStyle = this.theme.torch;
    ctx.beginPath();
    ctx.ellipse(x, y - 11, 7 * flicker, 12 * flicker, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.ellipse(x, y - 9, 3.5 * flicker, 6 * flicker, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawMonsterPanel(x: number, y: number, w: number): number {
    const ctx = this.ctx;
    const pad = 8;
    const traits = this.monster.def.traits;
    const lineH = traits.length ? 52 : 38;

    ctx.save();
    ctx.fillStyle = 'rgba(13, 10, 30, 0.72)';
    ctx.strokeStyle = this.combat.windingUp ? 'rgba(239, 68, 68, 0.8)' : 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x, y, w, lineH + pad, 10);
    ctx.fill();
    ctx.stroke();

    // Name & Enrage pips
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(this.monster.def.name, x + pad, y + 6);

    if (this.combat.enrage > 0) {
      ctx.textAlign = 'right';
      ctx.fillStyle = '#fb923c';
      ctx.font = '700 12px system-ui, sans-serif';
      ctx.fillText(`🔥×${this.combat.enrage}`, x + w - pad, y + 6);
    }

    let barY = y + 23;
    if (traits.length) {
      ctx.textAlign = 'left';
      ctx.font = '600 11px system-ui, sans-serif';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(traits.map((t) => TRAIT_BADGE[t]).join(' · '), x + pad, barY);
      barY += 15;
    }

    // HP bar with lag bar
    const bw = w - pad * 2;
    const hpFrac = Math.max(0, this.combat.monsterHp / this.monster.maxHp);
    const lagFrac = Math.max(0, this.lagHp / this.monster.maxHp);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.beginPath();
    ctx.roundRect(x + pad, barY, bw, 9, 4);
    ctx.fill();
    if (lagFrac > hpFrac) {
      ctx.fillStyle = '#fca5a5';
      ctx.beginPath();
      ctx.roundRect(x + pad, barY, bw * lagFrac, 9, 4);
      ctx.fill();
    }
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.roundRect(x + pad, barY, bw * hpFrac, 9, 4);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 9px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${this.combat.monsterHp} / ${this.monster.maxHp}`, x + w / 2, barY + 4.5);

    // Attack timer bar directly underneath
    const timerY = barY + 12;
    const prog = this.combat.attackProgress;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.beginPath();
    ctx.roundRect(x + pad, timerY, bw, 5, 2.5);
    ctx.fill();
    ctx.fillStyle = this.combat.windingUp ? '#ef4444' : '#f59e0b';
    ctx.beginPath();
    ctx.roundRect(x + pad, timerY, bw * prog, 5, 2.5);
    ctx.fill();

    ctx.restore();
    return lineH + pad;
  }

  private drawHeroPanel(cx: number, y: number, w: number): void {
    const ctx = this.ctx;
    const hero = this.combat.hero;
    const x = Math.max(12, cx - w / 2);
    const barH = 12;
    const frac = Math.max(0, Math.min(1, hero.hp / hero.maxHp));

    ctx.save();
    ctx.fillStyle = 'rgba(13, 10, 30, 0.72)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, w, barH + 10, 8);
    ctx.fill();
    ctx.stroke();

    const bx = x + 6;
    const bw = w - 12;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.beginPath();
    ctx.roundRect(bx, y + 5, bw, barH, 5);
    ctx.fill();

    ctx.fillStyle = frac < 0.3 ? '#ef4444' : '#22c55e';
    ctx.beginPath();
    ctx.roundRect(bx, y + 5, bw * frac, barH, 5);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const shield = hero.shield ?? 0;
    const shieldText = shield > 0 ? ` · 🛡️${shield}` : '';
    const furyText = this.furyActive ? ' · FURY ×2' : '';
    const label = `HP ${hero.hp}/${hero.maxHp}${shieldText}${furyText}`;
    ctx.fillText(label, x + w / 2, y + 5 + barH / 2);
    ctx.restore();
  }

  private drawEffects(): void {
    const ctx = this.ctx;
    for (const s of this.slashes) {
      const k = s.life / s.maxLife;
      ctx.save();
      ctx.globalAlpha = k;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2 + 5 * k;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, -Math.PI * 0.75, Math.PI * 0.25);
      ctx.stroke();
      ctx.restore();
    }

    for (const p of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const t of this.texts) {
      if (t.banner) continue;
      ctx.save();
      ctx.globalAlpha = Math.min(1, (t.life / t.maxLife) * 2.2);
      ctx.font = `900 ${Math.round(t.size)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
      ctx.restore();
    }
  }

  private drawBanners(): void {
    const ctx = this.ctx;
    for (const t of this.texts) {
      if (!t.banner) continue;
      const age = t.maxLife - t.life;
      const pop = age < 160 ? 0.7 + (age / 160) * 0.38 : 1.08 - Math.min(0.08, (age - 160) / 800);
      ctx.save();
      ctx.globalAlpha = Math.min(1, (t.life / t.maxLife) * 3);
      ctx.translate(t.x, t.y);
      ctx.scale(pop, pop);
      ctx.font = `900 ${Math.round(t.size)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = Math.max(3, t.size * 0.14);
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(t.text, 0, 0);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, 0, 0);
      ctx.restore();
    }
  }
}
