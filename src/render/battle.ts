import { type HeroClassId, heroClassById } from '../dungeon/classes';
import { type Combat, type CombatEvent } from '../dungeon/combat';
import {
  type BiomeBackdrop,
  type FloorTheme,
  type IntentKind,
  type MonsterInstance,
  type MonsterTrait,
  monsterThemeBadge,
} from '../dungeon/monsters';
import { createRng } from '../music/rng';
import { drawHero, drawMonster } from './monsterArt';
import {
  drawAmbientMote,
  drawMonsterAtmosphereAnimated,
  drawMonsterBackdropStatic,
  monsterStageProfile,
  type MonsterStageProfile,
  type StageLayoutRect,
} from './monsterStage';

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

interface AmbientMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  phase: number;
  alpha: number;
  useAccent: boolean;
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

interface Ring {
  x: number;
  y: number;
  r: number;
  vr: number;
  life: number;
  maxLife: number;
  color: string;
}

const TRAIT_BADGE: Record<MonsterTrait, string> = {
  armored: '🛡️ Armored',
  swift: '⚡ Swift',
  regenerating: '♻️ Regen',
};

const INTENT_STYLE: Record<IntentKind, { icon: string; stroke: string; fill: string; text: string; bar: string }> = {
  attack: {
    icon: '⚔️',
    stroke: '#f87171',
    fill: 'rgba(239, 68, 68, 0.22)',
    text: '#fecaca',
    bar: '#f59e0b',
  },
  heavy: {
    icon: '💥',
    stroke: '#ef4444',
    fill: 'rgba(220, 38, 38, 0.34)',
    text: '#fde68a',
    bar: '#ef4444',
  },
  multiHit: {
    icon: '💀',
    stroke: '#fb923c',
    fill: 'rgba(249, 115, 22, 0.28)',
    text: '#fed7aa',
    bar: '#f97316',
  },
  fortify: {
    icon: '🛡️',
    stroke: '#38bdf8',
    fill: 'rgba(56, 189, 248, 0.22)',
    text: '#bae6fd',
    bar: '#38bdf8',
  },
  buff: {
    icon: '🔥',
    stroke: '#c084fc',
    fill: 'rgba(168, 85, 247, 0.24)',
    text: '#e9d5ff',
    bar: '#c084fc',
  },
  charge: {
    icon: '🌀',
    stroke: '#a78bfa',
    fill: 'rgba(139, 92, 246, 0.26)',
    text: '#ddd6fe',
    bar: '#a78bfa',
  },
  drain: {
    icon: '♻️',
    stroke: '#34d399',
    fill: 'rgba(16, 185, 129, 0.22)',
    text: '#a7f3d0',
    bar: '#34d399',
  },
};

export interface BattleStageInsets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

function compactAlive<T extends { life: number }>(items: T[]): void {
  let write = 0;
  for (let i = 0; i < items.length; i++) {
    if (items[i].life > 0) items[write++] = items[i];
  }
  items.length = write;
}

export class BattleRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private width = 0;
  private height = 0;
  private dpr = 1;
  private clock = 0;
  private backdropCache: HTMLCanvasElement | null = null;
  private lagHp: number;
  private heroLunge = 0;
  private heroHurt = 0;
  private heroDying = 0;
  private heroCelebrate = 0;
  private monsterLunge = 0;
  private monsterCast = 0;
  private monsterHurt = 0;
  private monsterDying = 0;
  private shake = 0;
  private vignette = 0;
  private furyActive = false;
  private particles: Particle[] = [];
  private ambient: AmbientMote[] = [];
  private texts: FloatingText[] = [];
  private slashes: Slash[] = [];
  private rings: Ring[] = [];
  private readonly resizeObserver: ResizeObserver;
  private readonly unsubscribe: () => void;
  private readonly stageProfile: MonsterStageProfile;
  private readonly heroPalette: ReturnType<typeof heroClassById>['palette'];
  private readonly themeBadge: ReturnType<typeof monsterThemeBadge>;
  private cachedStagePos: ReturnType<BattleRenderer['computeStagePositions']> | null = null;
  private cachedStageRect: StageLayoutRect | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly combat: Combat,
    private readonly monster: MonsterInstance,
    private readonly theme: FloorTheme,
    private readonly heroClassId: HeroClassId = 'bard',
    private stageInsets?: BattleStageInsets,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
    this.lagHp = monster.maxHp;
    this.stageProfile = monsterStageProfile(monster.def);
    this.heroPalette = heroClassById(this.heroClassId).palette;
    this.themeBadge = monsterThemeBadge(this.monster.def);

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
    this.cachedStagePos = null;
    this.cachedStageRect = null;
    this.backdropCache = this.buildBackdrop();
    this.initAmbient();
  }

  private get backdropKind(): BiomeBackdrop {
    return this.theme.backdrop ?? 'catacombs';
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
    const pos = this.stagePositions();
    this.texts.push(this.float(`+${amount} HP`, pos.heroX, pos.heroY - 12, '#34d399', 18));
    this.burst(pos.heroX, pos.heroY, '#34d399', 14);
  }

  showShield(amount: number): void {
    const pos = this.stagePositions();
    this.texts.push(this.float(`+${amount} 🛡️`, pos.heroX, pos.heroY - 28, '#38bdf8', 17));
    this.burst(pos.heroX, pos.heroY, '#38bdf8', 12);
  }

  setFury(active: boolean): void {
    this.furyActive = active;
  }

  setStageInsets(insets: BattleStageInsets): void {
    this.stageInsets = insets;
    this.cachedStagePos = null;
    this.cachedStageRect = null;
    if (this.width > 1 && this.height > 1) {
      this.backdropCache = this.buildBackdrop();
    }
  }

  private stageLayoutRect(): StageLayoutRect {
    if (this.cachedStageRect) return this.cachedStageRect;
    const pos = this.stagePositions();
    const insets = this.stageInsets;
    const rect: StageLayoutRect = {
      w: this.width,
      h: this.height,
      horizonY: this.height * 0.75,
      heroX: pos.heroX,
      monsterX: pos.monsterX,
      leftFlankW: insets ? insets.left : this.width * 0.36,
      rightFlankW: insets ? insets.right : this.width * 0.42,
      topBandH: insets ? insets.top : 58,
    };
    this.cachedStageRect = rect;
    return rect;
  }

  /** Animates the monster casting an incoming note/chord onto the right edge of the sheet. */
  pulseCast(yNorm = 0.5): void {
    this.monsterCast = 1;
    const pos = this.stagePositions();
    const clampedNorm = Math.max(0.22, Math.min(0.78, yNorm));
    const castY = pos.stageTop + pos.stageH * clampedNorm;
    const startX = Math.max(pos.sheetRightX + 6, pos.monsterX - 18);
    const count = 6;
    for (let i = 0; i < count; i++) {
      const life = 220 + Math.random() * 140;
      const dist = Math.max(24, startX - pos.sheetRightX);
      const vx = -(dist / life) * (0.9 + Math.random() * 0.25);
      const vy = (castY - pos.monsterY) / life - 0.045 + (Math.random() - 0.5) * 0.05;
      this.particles.push({
        x: startX + (Math.random() - 0.5) * 8,
        y: pos.monsterY + (Math.random() - 0.5) * 14,
        vx,
        vy,
        life,
        maxLife: life,
        color: i % 2 === 0 ? this.monster.def.palette.accent : '#fde68a',
        size: 2.5 + Math.random() * 2.5,
      });
    }
  }

  private stagePositions() {
    return (this.cachedStagePos ??= this.computeStagePositions());
  }

  private computeStagePositions() {
    const w = this.width;
    const h = this.height;
    const insets = this.stageInsets;
    if (!insets) {
      const baseY = h * 0.82;
      const baseSize = Math.min(h * 0.34, w * 0.14);
      const panelW = Math.min(290, Math.max(195, w * 0.29));
      const monsterX = w * 0.72;
      return {
        unified: false,
        stageTop: 58,
        stageBottom: baseY,
        stageH: Math.max(80, h - 58),
        heroX: w * 0.24,
        heroY: h * 0.54,
        monsterX,
        monsterY: h * 0.52,
        baseY,
        baseSize,
        heroPanelW: Math.min(210, Math.max(150, w * 0.2)),
        panelW,
        panelX: Math.min(w - panelW - 14, Math.max(w * 0.5, monsterX - panelW / 2)),
        panelY: 58,
        sheetRightX: w * 0.5,
      };
    }

    const stageTop = insets.top;
    const stageBottom = Math.max(stageTop + 180, h - insets.bottom);
    const stageH = stageBottom - stageTop;
    const heroX = Math.max(48, insets.left * 0.5);
    const monsterX = w - Math.max(70, insets.right * 0.5);
    const panelW = Math.min(234, Math.max(154, insets.right - 14));
    const panelX = w - insets.right + (insets.right - panelW) / 2;
    const panelY = stageTop + 8;
    const baseY = Math.min(stageBottom - 36, stageTop + stageH * 0.68);
    const baseSize = Math.min(stageH * 0.34, insets.left * 0.72, 128);
    return {
      unified: true,
      stageTop,
      stageBottom,
      stageH,
      heroX,
      heroY: baseY - baseSize * 0.45,
      monsterX,
      monsterY: baseY - baseSize * 0.45,
      baseY,
      baseSize,
      heroPanelW: Math.max(92, Math.min(insets.left - 12, 148)),
      panelW,
      panelX,
      panelY,
      sheetRightX: w - insets.right,
    };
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

    const pos = this.stagePositions();
    if (pos.unified) {
      const glowW = 36 + this.monsterCast * 26;
      const aura = ctx.createLinearGradient(pos.sheetRightX, 0, pos.sheetRightX + glowW, 0);
      aura.addColorStop(0, this.monster.def.palette.accent);
      aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.save();
      ctx.globalAlpha = 0.14 + this.monsterCast * 0.34;
      ctx.fillStyle = aura;
      ctx.fillRect(pos.sheetRightX, pos.stageTop + 12, glowW, Math.max(80, pos.stageH - 24));
      ctx.restore();
    }

    const panelH = this.drawMonsterPanel(pos.panelX, pos.panelY, pos.panelW);
    const maxArtH = Math.max(48, pos.baseY - (pos.panelY + panelH + 8));
    const maxArtW = pos.unified ? this.stageInsets!.right * 0.68 : pos.baseSize;
    const monsterSize = Math.min(maxArtH, Math.min(pos.baseSize, maxArtW) * (this.monster.def.scale ?? 1));

    drawHero(ctx, pos.heroX, pos.baseY, pos.baseSize, {
      t: this.clock,
      lunge: this.heroLunge,
      hurt: this.heroHurt,
      fury: this.combat.hero.hp > 0 && this.furyActive,
      dying: this.heroDying,
      celebrate: this.heroCelebrate,
      palette: this.heroPalette,
    });

    drawMonster(ctx, this.monster.def.art, this.monster.def.palette, pos.monsterX, pos.baseY, monsterSize, {
      t: this.clock,
      windup: this.combat.outcome ? 0 : this.combat.windingUp ? 1 : 0,
      hurt: this.monsterHurt,
      dying: this.monsterDying,
      lunge: Math.max(this.monsterLunge, this.monsterCast * 0.45),
      crown: this.monster.def.crown,
    });

    this.drawHeroPanel(pos.heroX, pos.baseY + 8, pos.heroPanelW);
    this.drawEffects();
    this.drawBanners();

    if (this.vignette > 0.01) {
      ctx.fillStyle = `rgba(220, 38, 38, ${this.vignette * 0.38})`;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    ctx.restore();
  }

  private onCombatEvent(event: CombatEvent): void {
    const pos = this.stagePositions();
    const mx = pos.monsterX;
    const my = pos.monsterY;
    const hx = pos.heroX;
    const hy = pos.heroY;

    switch (event.type) {
      case 'heroStrike': {
        this.heroLunge = 1;
        this.monsterHurt = 1;
        const color = event.crit ? '#fbbf24' : '#ffffff';
        this.slashes.push({ x: mx, y: my, r: Math.min(54, pos.stageH * 0.18), life: 240, maxLife: 240, color });
        this.burst(mx, my, event.crit ? '#fbbf24' : '#38bdf8', event.crit ? 18 : 10);
        if (event.crit) {
          this.rings.push({ x: mx, y: my, r: 12, vr: 0.24, life: 360, maxLife: 360, color: '#fbbf24' });
        }
        if (pos.unified) {
          for (let i = 0; i < (event.crit ? 7 : 4); i++) {
            const life = 180 + Math.random() * 110;
            this.particles.push({
              x: pos.sheetRightX + 4,
              y: my + (Math.random() - 0.5) * 28,
              vx: Math.max(0.24, (mx - pos.sheetRightX) / life),
              vy: (Math.random() - 0.5) * 0.08,
              life,
              maxLife: life,
              color: event.crit ? '#fbbf24' : '#38bdf8',
              size: event.crit ? 3.8 : 2.6,
            });
          }
        }
        const label = event.crit ? `CRIT! -${event.damage}` : `-${event.damage}`;
        this.texts.push(this.float(label, mx + (Math.random() - 0.5) * 22, my - 18, color, event.crit ? 20 : 15));
        if (event.shieldGained && event.shieldGained > 0) {
          this.burst(hx, hy, '#38bdf8', 4);
          this.texts.push(
            this.float(`+${event.shieldGained} 🛡️`, hx + (Math.random() - 0.5) * 18, hy - 22, '#7dd3fc', 13),
          );
        }
        break;
      }
      case 'fury': {
        this.heroLunge = 1;
        this.monsterHurt = 1;
        this.shake = 7;
        this.slashes.push({ x: mx, y: my, r: Math.min(72, pos.stageH * 0.24), life: 360, maxLife: 360, color: '#f59e0b' });
        this.rings.push({ x: mx, y: my, r: 14, vr: 0.3, life: 420, maxLife: 420, color: '#fbbf24' });
        this.burst(mx, my, '#fbbf24', 30);
        this.texts.push(this.float(`FURY! -${event.damage}`, mx, my - 28, '#fbbf24', 22));
        break;
      }
      case 'monsterAttack': {
        this.monsterLunge = 1;
        this.heroHurt = event.damage > 0 ? 1 : 0.25;
        this.shake = event.damage > 0 ? 9 : 4;
        if (event.damage > 0) {
          this.vignette = 0.85;
          this.rings.push({ x: hx, y: hy, r: 10, vr: 0.22, life: 340, maxLife: 340, color: '#ef4444' });
        }
        this.burst(hx, hy, event.damage > 0 ? '#ef4444' : '#38bdf8', 16);
        const hitSuffix = event.hits && event.hits > 1 ? ` (×${event.hits})` : '';
        let tag: string;
        if (event.blocked > 0 && event.damage === 0) {
          tag = `BLOCKED! (-${event.blocked} 🛡️)${hitSuffix}`;
        } else if (event.blocked > 0) {
          tag = `-${event.damage} (${event.blocked} blocked)${hitSuffix}`;
        } else {
          tag = event.enraged > 0 ? `-${event.damage} (ENRAGED!)${hitSuffix}` : `-${event.damage}${hitSuffix}`;
        }
        const color = event.damage === 0 ? '#38bdf8' : '#f87171';
        this.texts.push(this.float(tag, hx, hy - 18, color, event.enraged > 0 || event.damage === 0 ? 19 : 17));
        break;
      }
      case 'monsterShield': {
        this.burst(mx, my - 12, '#38bdf8', 16);
        this.texts.push(this.float(`+${event.amount} 🛡️`, mx, my - 26, '#38bdf8', 17));
        break;
      }
      case 'monsterBuff': {
        this.burst(mx, my - 16, '#c084fc', 16);
        this.texts.push(this.float(`+${event.strength} 💪`, mx, my - 30, '#e879f9', 18));
        break;
      }
      case 'monsterCharge': {
        this.burst(mx, my - 18, '#a78bfa', 18);
        this.texts.push(this.float(`🌀 ${event.intentName}`, mx, my - 36, '#ddd6fe', 16));
        break;
      }
      case 'shieldBreak': {
        this.shake = 5;
        this.burst(mx, my - 12, '#67e8f9', 24);
        this.texts.push(this.float('SHIELD BREAK!', mx, my - 38, '#38bdf8', 20));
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
      case 'missPenalty': {
        this.heroHurt = 1;
        this.shake = Math.max(this.shake, 5);
        this.vignette = Math.max(this.vignette, 0.55);
        this.burst(hx, hy, '#f87171', 12);
        this.texts.push(this.float(`-${event.damage} HP`, hx, hy - 14, '#f87171', 18));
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
        this.heroDying = 0;
        this.rings.push({ x: hx, y: hy, r: 12, vr: 0.28, life: 520, maxLife: 520, color: '#fbbf24' });
        this.burst(hx, hy, '#fbbf24', 32);
        this.texts.push(this.banner('REVIVED!', '#fbbf24'));
        break;
      }
      case 'phase2': {
        this.shake = 9;
        this.rings.push({ x: mx, y: my, r: 16, vr: 0.32, life: 480, maxLife: 480, color: '#ef4444' });
        this.burst(mx, my, '#ef4444', 30);
        this.texts.push(this.banner(event.title ?? 'PHASE 2!', '#ef4444'));
        break;
      }
      case 'finishingStart': {
        this.shake = 6;
        this.rings.push({ x: mx, y: my, r: 14, vr: 0.28, life: 520, maxLife: 520, color: '#fbbf24' });
        this.burst(mx, my, '#fbbf24', 22);
        this.texts.push(this.banner('⚡ FINISHING BLOW!', '#fbbf24'));
        break;
      }
      case 'finishingSent': {
        this.pulseCast(0.48);
        this.rings.push({ x: mx, y: my, r: 10, vr: 0.22, life: 420, maxLife: 420, color: '#f59e0b' });
        this.burst(mx, my, '#fde68a', 12);
        this.texts.push(this.float('⚡ FINISHER!', mx, my - 26, '#fbbf24', 18));
        break;
      }
      case 'finishingHit': {
        this.heroLunge = 1;
        this.monsterHurt = 1;
        this.shake = 12;
        this.rings.push(
          { x: mx, y: my, r: 18, vr: 0.38, life: 560, maxLife: 560, color: '#fbbf24' },
          { x: mx, y: my, r: 10, vr: 0.24, life: 640, maxLife: 640, color: '#f97316' },
        );
        this.burst(mx, my, '#fbbf24', 36);
        this.texts.push(this.float('FINISHER!', mx, my - 28, '#fde047', 24));
        break;
      }
      case 'end': {
        if (event.outcome === 'victory') {
          this.shake = 10;
          this.rings.push(
            { x: mx, y: my, r: 14, vr: 0.28, life: 560, maxLife: 560, color: '#fbbf24' },
            { x: mx, y: my, r: 8, vr: 0.18, life: 680, maxLife: 680, color: this.monster.def.palette.accent },
          );
          this.burst(mx, my, '#fbbf24', 24);
          this.burst(mx, my, this.monster.def.palette.accent, 22);
          this.texts.push(this.banner('SLAIN!', '#fbbf24'));
        } else {
          this.shake = 12;
          this.vignette = 1;
          this.rings.push({ x: hx, y: hy, r: 12, vr: 0.24, life: 640, maxLife: 640, color: '#ef4444' });
          this.burst(hx, hy, '#ef4444', 26);
          this.burst(hx, hy, '#94a3b8', 16);
          this.texts.push(this.banner('FALLEN!', '#ef4444'));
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

  private initAmbient(): void {
    const rng = createRng(9001 ^ this.stageProfile.seed);
    const kind = this.backdropKind;
    const drift = kind === 'conservatory' ? 'fall' : this.stageProfile.particleDrift;
    const count = this.stageProfile.particleCount;
    this.ambient = [];
    for (let i = 0; i < count; i++) {
      const falling = drift === 'fall';
      const floating = drift === 'float';
      const swirl = drift === 'swirl';
      this.ambient.push({
        x: rng.next() * this.width,
        y: rng.next() * this.height * 0.85,
        vx: (rng.next() - 0.5) * (swirl ? 0.024 : falling ? 0.015 : 0.012),
        vy: falling
          ? 0.018 + rng.next() * 0.024
          : floating || swirl
            ? (rng.next() - 0.5) * 0.01
            : -(0.012 + rng.next() * 0.022),
        size: kind === 'conservatory' ? 1.5 + rng.next() * 2.5 : 1.4 + rng.next() * 2.4,
        phase: rng.next() * Math.PI * 2,
        alpha: 0.28 + rng.next() * 0.5,
        useAccent: rng.chance(0.55),
      });
    }
  }

  private updateEffects(dt: number): void {
    this.lagHp += (this.combat.monsterHp - this.lagHp) * Math.min(1, dt / 240);
    if (Math.abs(this.lagHp - this.combat.monsterHp) < 0.4) this.lagHp = this.combat.monsterHp;

    this.heroLunge = Math.max(0, this.heroLunge - dt / 240);
    this.heroHurt = Math.max(0, this.heroHurt - dt / 280);
    this.monsterLunge = Math.max(0, this.monsterLunge - dt / 260);
    this.monsterCast = Math.max(0, this.monsterCast - dt / 220);
    this.monsterHurt = Math.max(0, this.monsterHurt - dt / 240);
    if (this.combat.outcome === 'victory') {
      this.monsterDying = Math.min(1, this.monsterDying + dt / 950);
      this.heroCelebrate = Math.min(1, this.heroCelebrate + dt / 1100);
      if (this.monsterDying < 0.85 && Math.random() < 0.45) {
        const pos = this.stagePositions();
        this.particles.push({
          x: pos.monsterX + (Math.random() - 0.5) * pos.baseSize * 0.55,
          y: pos.monsterY + (Math.random() - 0.3) * pos.baseSize * 0.35,
          vx: (Math.random() - 0.5) * 0.04,
          vy: -(0.06 + Math.random() * 0.1),
          life: 450 + Math.random() * 350,
          maxLife: 800,
          color: Math.random() < 0.5 ? this.monster.def.palette.accent : '#fde68a',
          size: 2.2 + Math.random() * 2.8,
        });
      }
    } else if (this.combat.outcome === 'defeat') {
      this.heroDying = Math.min(1, this.heroDying + dt / 1050);
      if (this.heroDying < 0.85 && Math.random() < 0.35) {
        const pos = this.stagePositions();
        this.particles.push({
          x: pos.heroX + (Math.random() - 0.5) * pos.baseSize * 0.45,
          y: pos.heroY + (Math.random() - 0.5) * pos.baseSize * 0.3,
          vx: (Math.random() - 0.5) * 0.04,
          vy: -(0.03 + Math.random() * 0.07),
          life: 400 + Math.random() * 300,
          maxLife: 700,
          color: Math.random() < 0.65 ? '#ef4444' : '#94a3b8',
          size: 2 + Math.random() * 2.5,
        });
      }
    }

    this.shake *= Math.pow(0.002, dt / 1000);
    this.vignette *= Math.pow(0.01, dt / 1000);

    const maxY = this.height * 0.86;
    for (const m of this.ambient) {
      m.x += m.vx * dt + Math.sin(this.clock * 0.002 + m.phase) * 0.006 * dt;
      m.y += m.vy * dt;
      if (m.y < -8) m.y = maxY;
      else if (m.y > maxY) m.y = -4;
      if (m.x < -8) m.x = this.width + 4;
      else if (m.x > this.width + 8) m.x = -4;
    }

    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 0.0003 * dt;
    }
    compactAlive(this.particles);
    for (const t of this.texts) {
      t.life -= dt;
      t.y += t.vy * dt;
    }
    compactAlive(this.texts);
    for (const s of this.slashes) s.life -= dt;
    compactAlive(this.slashes);
    for (const r of this.rings) {
      r.life -= dt;
      r.r += r.vr * dt;
    }
    compactAlive(this.rings);
  }

  private buildBackdrop(): HTMLCanvasElement {
    const off = document.createElement('canvas');
    off.width = Math.max(1, Math.round(this.width));
    off.height = Math.max(1, Math.round(this.height));
    const ctx = off.getContext('2d')!;
    const w = off.width;
    const h = off.height;
    const rng = createRng(1337 ^ this.stageProfile.seed);
    const kind = this.backdropKind;

    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, this.theme.wallDark);
    grad.addColorStop(0.75, this.theme.wall);
    grad.addColorStop(1, this.theme.wallDark);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    const horizonY = h * 0.75;

    if (kind === 'catacombs') {
      const bh = 24;
      const bw = 56;
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.lineWidth = 1.5;
      for (let row = 0; row * bh < horizonY; row++) {
        const y = row * bh;
        const offset = (row % 2) * (bw / 2);
        for (let x = -bw + offset; x < w; x += bw) {
          if (rng.chance(0.35)) {
            ctx.fillStyle = `rgba(255, 255, 255, ${0.015 + rng.next() * 0.025})`;
            ctx.fillRect(x + 2, y + 2, bw - 4, bh - 4);
          }
          ctx.strokeRect(x, y, bw, bh);
        }
      }
      // Pointed gothic crypt arches
      ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
      const archCount = 4;
      for (let i = 0; i < archCount; i++) {
        const ax = (w * (i + 0.5)) / archCount;
        const aw = w * 0.14;
        ctx.beginPath();
        ctx.moveTo(ax - aw * 0.5, horizonY);
        ctx.lineTo(ax - aw * 0.5, horizonY * 0.45);
        ctx.quadraticCurveTo(ax - aw * 0.45, horizonY * 0.2, ax, horizonY * 0.15);
        ctx.quadraticCurveTo(ax + aw * 0.45, horizonY * 0.2, ax + aw * 0.5, horizonY * 0.45);
        ctx.lineTo(ax + aw * 0.5, horizonY);
        ctx.closePath();
        ctx.fill();
      }
    } else if (kind === 'conservatory') {
      // Frosted cathedral glasshouse windows & hanging icicles
      const panCount = 5;
      for (let i = 0; i < panCount; i++) {
        const px = (w * (i + 0.5)) / panCount;
        const pw = w * 0.13;
        const g = ctx.createLinearGradient(px, 0, px, horizonY);
        g.addColorStop(0, 'rgba(125, 211, 252, 0.22)');
        g.addColorStop(1, 'rgba(56, 189, 248, 0.04)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(px - pw / 2, horizonY);
        ctx.lineTo(px - pw / 2, horizonY * 0.26);
        ctx.arc(px, horizonY * 0.26, pw / 2, Math.PI, 0);
        ctx.lineTo(px + pw / 2, horizonY);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(186, 230, 253, 0.24)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(px, horizonY * 0.14);
        ctx.lineTo(px, horizonY);
        ctx.stroke();
      }
      // Icicles hanging across ceiling
      ctx.fillStyle = 'rgba(224, 242, 254, 0.34)';
      for (let x = 14; x < w; x += 26) {
        const len = 12 + rng.next() * 24;
        ctx.beginPath();
        ctx.moveTo(x - 5, 0);
        ctx.lineTo(x + 5, 0);
        ctx.lineTo(x, len);
        ctx.closePath();
        ctx.fill();
      }
    } else if (kind === 'fungal') {
      // Cavern walls, stalactites & giant mushroom silhouettes
      ctx.fillStyle = 'rgba(6, 20, 24, 0.55)';
      for (let x = 20; x < w; x += 48) {
        const len = 18 + rng.next() * 34;
        ctx.beginPath();
        ctx.moveTo(x - 10, 0);
        ctx.lineTo(x + 10, 0);
        ctx.lineTo(x + (rng.next() - 0.5) * 6, len);
        ctx.closePath();
        ctx.fill();
      }
      for (const [mx, scale] of [
        [w * 0.09, 1.0],
        [w * 0.9, 1.15],
        [w * 0.48, 0.72],
      ]) {
        const sh = h * 0.32 * scale;
        ctx.fillStyle = 'rgba(15, 36, 44, 0.85)';
        ctx.fillRect(mx - 6 * scale, horizonY - sh, 12 * scale, sh);
        ctx.fillStyle = '#0f766e';
        ctx.beginPath();
        ctx.ellipse(mx, horizonY - sh, 36 * scale, 16 * scale, 0, Math.PI, 0);
        ctx.fill();
        ctx.fillStyle = 'rgba(163, 230, 53, 0.45)';
        ctx.beginPath();
        ctx.arc(mx - 12 * scale, horizonY - sh - 6 * scale, 3 * scale, 0, Math.PI * 2);
        ctx.arc(mx + 8 * scale, horizonY - sh - 8 * scale, 4 * scale, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (kind === 'clockwork') {
      // Brass girders, cathedral rose frame & vertical chimes
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.16)';
      ctx.lineWidth = 3;
      const cx = w * 0.5;
      const cy = h * 0.34;
      const r = Math.min(w, h) * 0.25;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.65, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r * 0.3, cy + Math.sin(a) * r * 0.3);
        ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(180, 83, 9, 0.25)';
      for (const bx of [w * 0.07, w * 0.91]) ctx.fillRect(bx - 10, 0, 20, horizonY);
    } else if (kind === 'volcano') {
      // Jagged volcanic basalt columns & distant caldera glow
      const magmaGlow = ctx.createRadialGradient(w * 0.5, horizonY, 10, w * 0.5, horizonY, w * 0.48);
      magmaGlow.addColorStop(0, 'rgba(239, 68, 68, 0.28)');
      magmaGlow.addColorStop(1, 'transparent');
      ctx.fillStyle = magmaGlow;
      ctx.fillRect(0, 0, w, horizonY);

      ctx.fillStyle = 'rgba(18, 6, 10, 0.65)';
      for (const bx of [0.06, 0.16, 0.84, 0.94]) {
        const bw = 26;
        const x = w * bx;
        ctx.beginPath();
        ctx.moveTo(x - bw / 2, horizonY);
        ctx.lineTo(x - bw * 0.35, 0);
        ctx.lineTo(x + bw * 0.35, 0);
        ctx.lineTo(x + bw / 2, horizonY);
        ctx.closePath();
        ctx.fill();
      }
    } else if (kind === 'astral') {
      // Deep nebula clouds, constellation lines & faint celestial musical staff
      const neb = ctx.createRadialGradient(w * 0.52, h * 0.3, 12, w * 0.52, h * 0.3, w * 0.45);
      neb.addColorStop(0, 'rgba(192, 132, 252, 0.22)');
      neb.addColorStop(0.6, 'rgba(79, 70, 229, 0.12)');
      neb.addColorStop(1, 'transparent');
      ctx.fillStyle = neb;
      ctx.fillRect(0, 0, w, horizonY);

      // Swooping cosmic 5-line musical staff
      ctx.strokeStyle = 'rgba(233, 213, 255, 0.13)';
      ctx.lineWidth = 1;
      for (let s = 0; s < 5; s++) {
        const y0 = h * 0.18 + s * 6;
        ctx.beginPath();
        ctx.moveTo(0, y0);
        ctx.bezierCurveTo(w * 0.3, y0 - 24, w * 0.7, y0 + 26, w, y0 - 8);
        ctx.stroke();
      }

      // Flanking starlit temple pillars
      ctx.fillStyle = 'rgba(30, 27, 75, 0.65)';
      for (const px of [w * 0.08, w * 0.92]) ctx.fillRect(px - 10, 14, 20, horizonY - 14);
    }

    // Arena Floor
    ctx.fillStyle = this.theme.floor;
    ctx.fillRect(0, horizonY, w, h - horizonY);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, horizonY);
    ctx.lineTo(w, horizonY);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.lineWidth = 1.5;
    for (let i = 1; i < 8; i++) {
      const topX = (w * i) / 8;
      const botX = w / 2 + (topX - w / 2) * 1.4;
      ctx.beginPath();
      ctx.moveTo(topX, horizonY);
      ctx.lineTo(botX, h);
      ctx.stroke();
    }

    drawMonsterBackdropStatic(ctx, this.stageLayoutRect(), this.stageProfile, createRng(this.stageProfile.seed));

    return off;
  }

  private drawBackground(): void {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    if (this.backdropCache) ctx.drawImage(this.backdropCache, 0, 0, w, h);

    const kind = this.backdropKind;

    if (kind === 'catacombs') {
      for (const tx of [w * 0.12, w * 0.88]) this.drawTorch(tx, h * 0.42);
    } else if (kind === 'conservatory') {
      const shift = Math.sin(this.clock * 0.001) * w * 0.08;
      const aurora = ctx.createLinearGradient(w * 0.2 + shift, 0, w * 0.8 + shift, h * 0.4);
      aurora.addColorStop(0, 'rgba(56, 189, 248, 0)');
      aurora.addColorStop(0.5, 'rgba(103, 232, 249, 0.12)');
      aurora.addColorStop(1, 'rgba(167, 139, 250, 0)');
      ctx.fillStyle = aurora;
      ctx.fillRect(0, 0, w, h * 0.48);
    } else if (kind === 'fungal') {
      const pulse = 0.7 + 0.3 * Math.sin(this.clock * 0.003);
      for (const [mx, my] of [
        [w * 0.09, h * 0.46],
        [w * 0.9, h * 0.44],
      ]) {
        const g = ctx.createRadialGradient(mx, my, 4, mx, my, 68 * pulse);
        g.addColorStop(0, 'rgba(34, 211, 238, 0.22)');
        g.addColorStop(1, 'transparent');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(mx, my, 68 * pulse, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (kind === 'clockwork') {
      this.drawBgGear(w * 0.13, h * 0.28, 30, 10, this.clock / 1800, 'rgba(245, 158, 11, 0.24)');
      this.drawBgGear(w * 0.87, h * 0.28, 34, 12, -this.clock / 2100, 'rgba(245, 158, 11, 0.24)');
      // Slow background pendulum at center gap
      const swing = Math.sin(this.clock / 650) * 0.24;
      ctx.save();
      ctx.translate(w * 0.5, 0);
      ctx.rotate(swing);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.22)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, h * 0.56);
      ctx.stroke();
      ctx.fillStyle = 'rgba(251, 191, 36, 0.24)';
      ctx.beginPath();
      ctx.arc(0, h * 0.56, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (kind === 'volcano') {
      const pulse = 0.65 + 0.35 * Math.sin(this.clock * 0.004);
      const lava = ctx.createLinearGradient(0, h * 0.66, 0, h * 0.78);
      lava.addColorStop(0, 'transparent');
      lava.addColorStop(1, `rgba(249, 115, 22, ${0.26 * pulse})`);
      ctx.fillStyle = lava;
      ctx.fillRect(0, h * 0.66, w, h * 0.12);
    } else if (kind === 'astral') {
      const shimmer = 0.6 + 0.4 * Math.sin(this.clock * 0.003);
      for (const [sx, sy] of [
        [0.18, 0.18],
        [0.34, 0.12],
        [0.62, 0.16],
        [0.82, 0.22],
      ]) {
        ctx.fillStyle = `rgba(254, 240, 138, ${0.55 * shimmer})`;
        ctx.beginPath();
        ctx.arc(w * sx, h * sy, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    drawMonsterAtmosphereAnimated(ctx, this.stageLayoutRect(), this.stageProfile, this.clock, {
      phase2: this.combat.phase2,
      finishing: this.combat.finishing,
      windingUp: this.combat.windingUp,
      castFlash: this.monsterCast,
    });

    // Ambient particles tinted with biome & monster accent
    const fallbackMote = this.theme.particle ?? '#fde68a';
    for (const m of this.ambient) {
      const twinkle = 0.6 + 0.4 * Math.sin(this.clock * 0.004 + m.phase);
      const moteColor = m.useAccent ? this.stageProfile.accent : fallbackMote;
      drawAmbientMote(
        ctx,
        m.x,
        m.y,
        m.size,
        this.stageProfile.particleShape,
        moteColor,
        m.alpha * twinkle,
        m.phase,
        this.clock,
      );
    }
  }

  private drawBgGear(cx: number, cy: number, r: number, teeth: number, angle: number, color: string): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < teeth; i++) {
      const a = (i * Math.PI * 2) / teeth;
      const da = Math.PI / teeth;
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      ctx.lineTo(Math.cos(a + da * 0.6) * (r * 0.78), Math.sin(a + da * 0.6) * (r * 0.78));
    }
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.35, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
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

  private intentBadgeText(): string {
    const intent = this.combat.currentIntent;
    const { perHit, hits } = this.combat.projectedIntentDamage;
    switch (intent.kind) {
      case 'attack':
        return `${intent.name} · ${perHit}`;
      case 'heavy':
        return `${intent.name} · ${perHit}`;
      case 'multiHit':
        return `${intent.name} · ${hits}×${perHit}`;
      case 'fortify':
        return `${intent.name} · +${intent.shield ?? 0}🛡️${intent.strength ? ` +${intent.strength}💪` : ''}`;
      case 'buff':
        return `${intent.name}${intent.strength ? ` · +${intent.strength}💪` : ''}${intent.heal ? ` +${intent.heal}💚` : ''}`;
      case 'charge':
        return `${intent.name}${intent.strength ? ` · +${intent.strength}💪` : ' · Charging'}`;
      case 'drain':
        return `${intent.name} · ${perHit} + ${intent.heal ?? 0}💚`;
    }
  }

  private drawMonsterPanel(x: number, y: number, w: number): number {
    const ctx = this.ctx;
    const pad = 7;
    const traits = this.monster.def.traits;
    const themeBadge = this.themeBadge;
    const intent = this.combat.currentIntent;
    const style = INTENT_STYLE[intent.kind];
    const subtitleParts = [`${themeBadge.icon} ${themeBadge.label}`, ...traits.map((t) => TRAIT_BADGE[t])];
    const hasTraits = subtitleParts.length > 0;
    const panelH = (hasTraits ? 71 : 58) + pad;

    ctx.save();
    ctx.fillStyle = 'rgba(13, 10, 30, 0.78)';
    ctx.strokeStyle = this.combat.windingUp ? 'rgba(239, 68, 68, 0.85)' : 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x, y, w, panelH, 10);
    ctx.fill();
    ctx.stroke();

    // Name (left) + Strength & Enrage badges (right)
    ctx.fillStyle = '#f8fafc';
    ctx.font = '700 12.5px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const statusTags: string[] = [];
    if (this.combat.monsterStrength > 0) statusTags.push(`💪+${this.combat.monsterStrength}`);
    if (this.combat.enrage > 0) statusTags.push(`🔥×${this.combat.enrage}`);
    const nameMaxW = statusTags.length > 0 ? w - pad * 2 - 74 : w - pad * 2;
    ctx.fillText(this.monster.def.name, x + pad, y + 6, Math.max(60, nameMaxW));

    if (statusTags.length > 0) {
      ctx.textAlign = 'right';
      ctx.fillStyle = '#fb923c';
      ctx.font = '700 11px system-ui, sans-serif';
      ctx.fillText(statusTags.join(' '), x + w - pad, y + 7);
    }

    // Telegraphed Intent Pill
    const bw = w - pad * 2;
    const pillY = y + 22;
    const pillH = 17;
    const windupPulse = this.combat.windingUp ? 0.55 + 0.45 * Math.sin(this.clock / 90) : 0.75;
    ctx.fillStyle = style.fill;
    ctx.strokeStyle = style.stroke;
    ctx.lineWidth = this.combat.windingUp ? 1.5 : 1;
    ctx.globalAlpha = 0.75 + 0.25 * windupPulse;
    ctx.beginPath();
    ctx.roundRect(x + pad, pillY, bw, pillH, 6);
    ctx.fill();
    ctx.stroke();
    ctx.globalAlpha = 1;

    ctx.fillStyle = style.text;
    ctx.font = '700 10.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${style.icon} ${this.intentBadgeText()}`, x + w / 2, pillY + pillH / 2 + 0.5, bw - 10);

    let barY = pillY + pillH + 5;
    if (hasTraits) {
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = '600 10px system-ui, sans-serif';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(subtitleParts.join(' · '), x + pad, barY, bw);
      barY += 13;
    }

    // HP bar with lag bar & optional Monster Shield overlay
    const hpFrac = Math.max(0, this.combat.monsterHp / this.monster.maxHp);
    const lagFrac = Math.max(0, this.lagHp / this.monster.maxHp);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.beginPath();
    ctx.roundRect(x + pad, barY, bw, 10, 4);
    ctx.fill();
    if (lagFrac > hpFrac) {
      ctx.fillStyle = '#fca5a5';
      ctx.beginPath();
      ctx.roundRect(x + pad, barY, bw * lagFrac, 10, 4);
      ctx.fill();
    }
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.roundRect(x + pad, barY, bw * hpFrac, 10, 4);
    ctx.fill();

    const mShield = this.combat.monsterShield;
    if (mShield > 0) {
      const shieldFrac = Math.min(1, mShield / Math.max(25, Math.round(this.monster.maxHp * 0.25)));
      ctx.fillStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.beginPath();
      ctx.roundRect(x + pad, barY + 7, bw * shieldFrac, 3, 2);
      ctx.fill();
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(x + pad, barY, bw, 10, 4);
      ctx.stroke();
    }

    ctx.fillStyle = '#ffffff';
    ctx.font = '700 9px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const hpText =
      mShield > 0 ? `${this.combat.monsterHp} / ${this.monster.maxHp} · 🛡️${mShield}` : `${this.combat.monsterHp} / ${this.monster.maxHp}`;
    ctx.fillText(hpText, x + w / 2, barY + 5);

    // Action countdown timer bar
    const timerY = barY + 13;
    const prog = this.combat.attackProgress;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.beginPath();
    ctx.roundRect(x + pad, timerY, bw, 4.5, 2.5);
    ctx.fill();
    ctx.fillStyle = this.combat.windingUp ? '#ef4444' : style.bar;
    ctx.beginPath();
    ctx.roundRect(x + pad, timerY, bw * prog, 4.5, 2.5);
    ctx.fill();

    ctx.restore();
    return panelH;
  }

  private drawHeroPanel(cx: number, y: number, w: number): void {
    const ctx = this.ctx;
    const hero = this.combat.hero;
    const leftEdge = this.stageInsets ? Math.max(6, this.stageInsets.left - w - 6) : 12;
    const x = Math.max(6, Math.min(leftEdge, cx - w / 2));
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
    ctx.fillText(label, x + w / 2, y + 5 + barH / 2, w - 12);
    ctx.restore();
  }

  private drawEffects(): void {
    const ctx = this.ctx;
    for (const r of this.rings) {
      const k = Math.max(0, r.life / r.maxLife);
      ctx.save();
      ctx.globalAlpha = k * 0.85;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 1.5 + 3.5 * k;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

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
