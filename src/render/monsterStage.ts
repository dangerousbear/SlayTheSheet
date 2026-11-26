import type { MonsterArt, MonsterDef } from '../dungeon/monsters';
import type { Rng } from '../music/rng';

export type MonsterStageKind =
  | 'web'
  | 'pipeOrgan'
  | 'swamp'
  | 'crypt'
  | 'belfry'
  | 'inferno'
  | 'haunt'
  | 'cosmos'
  | 'carnival'
  | 'cavern'
  | 'citadel';

export type AmbientParticleShape = 'orb' | 'bubble' | 'spark' | 'diamond' | 'note' | 'wisp' | 'wing';

export interface MonsterStageProfile {
  kind: MonsterStageKind;
  seed: number;
  accent: string;
  body: string;
  eye: string;
  tier: MonsterDef['tier'];
  particleShape: AmbientParticleShape;
  particleDrift: 'rise' | 'fall' | 'float' | 'swirl';
  particleCount: number;
}

export interface StageLayoutRect {
  w: number;
  h: number;
  horizonY: number;
  heroX: number;
  monsterX: number;
  leftFlankW: number;
  rightFlankW: number;
  topBandH: number;
}

export interface StageAnimState {
  phase2: boolean;
  finishing: boolean;
  windingUp: boolean;
  castFlash: number;
}

const ART_STAGE_KIND: Record<MonsterArt, MonsterStageKind> = {
  slime: 'swamp',
  toad: 'swamp',
  spider: 'web',
  bat: 'cavern',
  swarm: 'cavern',
  hydra: 'cavern',
  skeleton: 'crypt',
  gargoyle: 'crypt',
  ogre: 'crypt',
  goblin: 'carnival',
  jester: 'carnival',
  ghost: 'haunt',
  siren: 'haunt',
  mirage: 'haunt',
  golem: 'citadel',
  knight: 'citadel',
  monk: 'citadel',
  imp: 'inferno',
  dragon: 'inferno',
  phoenix: 'inferno',
  wyrm: 'inferno',
  conductor: 'pipeOrgan',
  glacier: 'pipeOrgan',
  harpsichord: 'pipeOrgan',
  automaton: 'belfry',
  bell: 'belfry',
  celestial: 'cosmos',
  aberration: 'cosmos',
  crystal: 'cosmos',
};

const STAGE_PARTICLE_STYLE: Record<
  MonsterStageKind,
  { shape: AmbientParticleShape; drift: MonsterStageProfile['particleDrift']; baseCount: number }
> = {
  web: { shape: 'orb', drift: 'float', baseCount: 24 },
  pipeOrgan: { shape: 'note', drift: 'rise', baseCount: 28 },
  swamp: { shape: 'bubble', drift: 'rise', baseCount: 28 },
  crypt: { shape: 'wisp', drift: 'float', baseCount: 24 },
  belfry: { shape: 'spark', drift: 'fall', baseCount: 28 },
  inferno: { shape: 'spark', drift: 'rise', baseCount: 32 },
  haunt: { shape: 'wisp', drift: 'swirl', baseCount: 28 },
  cosmos: { shape: 'diamond', drift: 'swirl', baseCount: 32 },
  carnival: { shape: 'diamond', drift: 'float', baseCount: 30 },
  cavern: { shape: 'wing', drift: 'swirl', baseCount: 26 },
  citadel: { shape: 'orb', drift: 'rise', baseCount: 26 },
};

function fnv1a(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function hexToRgba(hex: string, alpha: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return `rgba(255, 255, 255, ${alpha})`;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Resolves a deterministic per-monster stage profile from the monster definition. */
export function monsterStageProfile(def: MonsterDef): MonsterStageProfile {
  const kind = ART_STAGE_KIND[def.art];
  const pStyle = STAGE_PARTICLE_STYLE[kind];
  const tierBonus = def.tier === 'boss' ? 8 : def.tier === 'elite' ? 4 : 0;
  return {
    kind,
    seed: fnv1a(def.id),
    accent: def.palette.accent,
    body: def.palette.body,
    eye: def.palette.eye,
    tier: def.tier,
    particleShape: pStyle.shape,
    particleDrift: pStyle.drift,
    particleCount: pStyle.baseCount + tierBonus,
  };
}

/** Draws monster-specific static architectural props and atmospheric tinting onto the backdrop cache. */
export function drawMonsterBackdropStatic(
  ctx: CanvasRenderingContext2D,
  layout: StageLayoutRect,
  profile: MonsterStageProfile,
  rng: Rng,
): void {
  const { w, h, horizonY, monsterX, heroX, leftFlankW, rightFlankW, topBandH } = layout;
  const intensity = profile.tier === 'boss' ? 1.25 : profile.tier === 'elite' ? 1.1 : 0.95;

  // Monster domain atmospheric mood wash centered near monster's right flank
  const washR = Math.max(w * 0.34, rightFlankW * 1.5);
  const wash = ctx.createRadialGradient(monsterX, horizonY * 0.72, 12, monsterX, horizonY * 0.72, washR);
  wash.addColorStop(0, hexToRgba(profile.accent, 0.2 * intensity));
  wash.addColorStop(0.5, hexToRgba(profile.body, 0.14 * intensity));
  wash.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, w, h);

  // Subtle top vignette contrast
  const topVig = ctx.createLinearGradient(0, 0, 0, Math.max(40, topBandH * 1.4));
  topVig.addColorStop(0, hexToRgba(profile.body, 0.18));
  topVig.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = topVig;
  ctx.fillRect(0, 0, w, Math.max(40, topBandH * 1.4));

  switch (profile.kind) {
    case 'web': {
      drawCornerWeb(ctx, w, 0, Math.min(w * 0.34, rightFlankW * 1.15), -1, 1, profile.accent);
      drawCornerWeb(ctx, 0, 0, Math.min(w * 0.24, leftFlankW * 1.05), 1, 1, profile.accent);
      // Trailing silk threads down right flank
      ctx.save();
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.16)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 4; i++) {
        const sx = w - rightFlankW * (0.15 + i * 0.22);
        const sy = horizonY * (0.28 + rng.next() * 0.22);
        ctx.beginPath();
        ctx.moveTo(sx, 0);
        ctx.lineTo(sx, sy);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }
    case 'pipeOrgan': {
      const pipeBaseY = horizonY;
      const pipeSpan = Math.max(80, rightFlankW * 0.86);
      const startX = monsterX - pipeSpan * 0.5;
      const count = 9;
      ctx.save();
      for (let i = 0; i < count; i++) {
        const t = i / (count - 1);
        const distCenter = Math.abs(t - 0.5) * 2;
        const pipeH = horizonY * (0.42 + (1 - distCenter * 0.55) * 0.42);
        const px = startX + t * pipeSpan;
        const pw = Math.max(4, pipeSpan / (count * 1.6));
        ctx.fillStyle = i % 2 === 0 ? hexToRgba(profile.accent, 0.24) : 'rgba(226, 232, 240, 0.18)';
        ctx.fillRect(px - pw / 2, pipeBaseY - pipeH, pw, pipeH);
        ctx.fillStyle = hexToRgba(profile.accent, 0.35);
        ctx.fillRect(px - pw / 2 - 1, pipeBaseY - pipeH, pw + 2, 3);
      }
      // Left flank cathedral echo pipes
      for (let i = 0; i < 5; i++) {
        const px = leftFlankW * (0.18 + i * 0.14);
        const pipeH = horizonY * (0.35 + (i % 2) * 0.18);
        ctx.fillStyle = 'rgba(226, 232, 240, 0.12)';
        ctx.fillRect(px - 3, pipeBaseY - pipeH, 6, pipeH);
      }
      ctx.restore();
      break;
    }
    case 'swamp': {
      ctx.save();
      // Glowing mire/ooze pools on floor
      for (const [px, rx, ry] of [
        [monsterX, Math.max(36, rightFlankW * 0.44), Math.max(8, (h - horizonY) * 0.22)],
        [heroX + leftFlankW * 0.12, Math.max(24, leftFlankW * 0.34), Math.max(6, (h - horizonY) * 0.16)],
      ]) {
        const py = horizonY + (h - horizonY) * 0.56;
        ctx.fillStyle = hexToRgba(profile.accent, 0.22);
        ctx.beginPath();
        ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = hexToRgba(profile.eye, 0.25);
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      // Marsh reeds & cattails framing flanks
      ctx.strokeStyle = 'rgba(15, 36, 30, 0.72)';
      ctx.lineWidth = 2.2;
      for (const rx of [w * 0.03, w * 0.06, w * 0.94, w * 0.97]) {
        const rh = horizonY * (0.32 + rng.next() * 0.2);
        const lean = (rx < w * 0.5 ? 1 : -1) * 8;
        ctx.beginPath();
        ctx.moveTo(rx, horizonY + 8);
        ctx.quadraticCurveTo(rx + lean * 0.5, horizonY - rh * 0.5, rx + lean, horizonY - rh);
        ctx.stroke();
        ctx.fillStyle = hexToRgba(profile.body, 0.7);
        ctx.beginPath();
        ctx.ellipse(rx + lean * 0.85, horizonY - rh * 0.82, 3.2, 8, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      break;
    }
    case 'crypt': {
      ctx.save();
      // Arched stone alcoves behind hero and monster flanks
      ctx.fillStyle = 'rgba(5, 5, 12, 0.42)';
      for (const [ax, aw] of [
        [heroX, Math.min(84, leftFlankW * 0.72)],
        [monsterX, Math.min(104, rightFlankW * 0.78)],
      ]) {
        ctx.beginPath();
        ctx.moveTo(ax - aw * 0.5, horizonY);
        ctx.lineTo(ax - aw * 0.5, horizonY * 0.36);
        ctx.arc(ax, horizonY * 0.36, aw * 0.5, Math.PI, 0);
        ctx.lineTo(ax + aw * 0.5, horizonY);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = hexToRgba(profile.accent, 0.22);
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      // Cracked flagstones on monster floor
      ctx.strokeStyle = hexToRgba(profile.accent, 0.22);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(monsterX - rightFlankW * 0.3, horizonY + 8);
      ctx.lineTo(monsterX - rightFlankW * 0.1, horizonY + (h - horizonY) * 0.45);
      ctx.lineTo(monsterX + rightFlankW * 0.22, h - 8);
      ctx.stroke();
      ctx.restore();
      break;
    }
    case 'belfry': {
      ctx.save();
      const cx = monsterX;
      const cy = horizonY * 0.46;
      const r = Math.min(rightFlankW * 0.42, horizonY * 0.36);
      ctx.strokeStyle = hexToRgba(profile.accent, 0.24);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r * 0.82, cy + Math.sin(a) * r * 0.82);
        ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        ctx.stroke();
      }
      // Brass chime tubes on left flank
      for (let i = 0; i < 4; i++) {
        const tx = leftFlankW * (0.2 + i * 0.14);
        const th = horizonY * (0.34 - i * 0.04);
        ctx.fillStyle = hexToRgba(profile.accent, 0.2);
        ctx.fillRect(tx - 2.5, 0, 5, th);
      }
      ctx.restore();
      break;
    }
    case 'inferno': {
      ctx.save();
      // Dark obsidian spires framing outer edges
      ctx.fillStyle = 'rgba(12, 4, 8, 0.65)';
      for (const [sx, sw, sh] of [
        [w * 0.04, 18, horizonY * 0.58],
        [w * 0.96, 20, horizonY * 0.68],
        [monsterX + rightFlankW * 0.34, 14, horizonY * 0.44],
      ]) {
        ctx.beginPath();
        ctx.moveTo(sx - sw, horizonY);
        ctx.lineTo(sx, horizonY - sh);
        ctx.lineTo(sx + sw, horizonY);
        ctx.closePath();
        ctx.fill();
      }
      // Jagged glowing magma fissures cracking the floor under the monster
      ctx.strokeStyle = hexToRgba(profile.accent, 0.55);
      ctx.lineWidth = 2.4;
      for (let f = 0; f < 3; f++) {
        const startX = monsterX + (f - 1) * (rightFlankW * 0.24);
        ctx.beginPath();
        ctx.moveTo(startX, horizonY + 3);
        ctx.lineTo(startX + (f % 2 === 0 ? 14 : -14), horizonY + (h - horizonY) * 0.48);
        ctx.lineTo(startX + (f % 2 === 0 ? -8 : 10), h - 6);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }
    case 'haunt': {
      ctx.save();
      // Gothic iron fence silhouettes along the horizon on both flanks
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.lineWidth = 2;
      const barTop = horizonY - 26;
      for (let x = 8; x < leftFlankW; x += 14) {
        ctx.beginPath();
        ctx.moveTo(x, horizonY);
        ctx.lineTo(x, barTop);
        ctx.stroke();
      }
      for (let x = w - rightFlankW; x < w - 6; x += 14) {
        ctx.beginPath();
        ctx.moveTo(x, horizonY);
        ctx.lineTo(x, barTop);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(0, barTop + 6);
      ctx.lineTo(leftFlankW, barTop + 6);
      ctx.moveTo(w - rightFlankW, barTop + 6);
      ctx.lineTo(w, barTop + 6);
      ctx.stroke();
      // Lantern posts
      for (const lx of [w * 0.06, w * 0.94]) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.fillRect(lx - 2, horizonY * 0.34, 4, horizonY * 0.66);
        ctx.fillStyle = hexToRgba(profile.accent, 0.55);
        ctx.fillRect(lx - 5, horizonY * 0.32, 10, 12);
      }
      ctx.restore();
      break;
    }
    case 'cosmos': {
      ctx.save();
      // Geometric star-chart arcs & crystalline obelisk silhouettes
      ctx.strokeStyle = hexToRgba(profile.accent, 0.22);
      ctx.lineWidth = 1.2;
      const r1 = Math.min(w * 0.22, rightFlankW * 0.8);
      ctx.beginPath();
      ctx.arc(monsterX, horizonY * 0.48, r1, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(heroX, horizonY * 0.5, r1 * 0.65, 0, Math.PI * 2);
      ctx.stroke();

      // Crystal obelisks framing flanks
      for (const [cx, ch] of [
        [w * 0.05, horizonY * 0.42],
        [w * 0.95, horizonY * 0.48],
      ]) {
        ctx.fillStyle = hexToRgba(profile.body, 0.45);
        ctx.beginPath();
        ctx.moveTo(cx - 9, horizonY);
        ctx.lineTo(cx - 6, horizonY - ch * 0.72);
        ctx.lineTo(cx, horizonY - ch);
        ctx.lineTo(cx + 6, horizonY - ch * 0.72);
        ctx.lineTo(cx + 9, horizonY);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = hexToRgba(profile.accent, 0.38);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }
    case 'carnival': {
      ctx.save();
      // Draped festival pennant bunting across top strip
      const flagW = 22;
      const flagH = 15;
      const sagY = Math.min(24, Math.max(12, topBandH * 0.28));
      for (let i = 0; i * flagW < w; i++) {
        const fx = i * flagW;
        const drop = Math.sin((fx / w) * Math.PI) * sagY * 0.5;
        ctx.fillStyle = i % 2 === 0 ? hexToRgba(profile.accent, 0.42) : hexToRgba(profile.body, 0.45);
        ctx.beginPath();
        ctx.moveTo(fx, drop);
        ctx.lineTo(fx + flagW, drop);
        ctx.lineTo(fx + flagW * 0.5, drop + flagH);
        ctx.closePath();
        ctx.fill();
      }
      // Harlequin diamonds on the monster floor
      const fy = horizonY + (h - horizonY) * 0.52;
      for (let i = -2; i <= 2; i++) {
        const dx = monsterX + i * 24;
        ctx.fillStyle = i % 2 === 0 ? hexToRgba(profile.accent, 0.2) : hexToRgba(profile.body, 0.2);
        ctx.beginPath();
        ctx.moveTo(dx, fy - 7);
        ctx.lineTo(dx + 10, fy);
        ctx.lineTo(dx, fy + 7);
        ctx.lineTo(dx - 10, fy);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      break;
    }
    case 'cavern': {
      ctx.save();
      // Jagged ceiling stalactites & clustered cave stalagmites on flanks
      ctx.fillStyle = 'rgba(8, 12, 20, 0.62)';
      for (let x = 18; x < w; x += 38) {
        const len = 14 + rng.next() * 28;
        ctx.beginPath();
        ctx.moveTo(x - 8, 0);
        ctx.lineTo(x + 8, 0);
        ctx.lineTo(x + (rng.next() - 0.5) * 4, len);
        ctx.closePath();
        ctx.fill();
      }
      for (const [sx, sh] of [
        [w * 0.04, horizonY * 0.34],
        [w * 0.1, horizonY * 0.22],
        [w * 0.9, horizonY * 0.24],
        [w * 0.96, horizonY * 0.38],
      ]) {
        ctx.beginPath();
        ctx.moveTo(sx - 12, horizonY);
        ctx.lineTo(sx, horizonY - sh);
        ctx.lineTo(sx + 12, horizonY);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      break;
    }
    case 'citadel': {
      ctx.save();
      // Rune-carved stone monolith pillars on both flanks + subtle light shafts
      for (const px of [w * 0.06, w * 0.94]) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
        ctx.fillRect(px - 11, horizonY * 0.12, 22, horizonY * 0.88);
        ctx.strokeStyle = hexToRgba(profile.accent, 0.35);
        ctx.lineWidth = 1.4;
        ctx.strokeRect(px - 11, horizonY * 0.12, 22, horizonY * 0.88);
      }
      const shaft = ctx.createLinearGradient(monsterX - 40, 0, monsterX + 20, horizonY);
      shaft.addColorStop(0, hexToRgba(profile.accent, 0.14));
      shaft.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = shaft;
      ctx.beginPath();
      ctx.moveTo(monsterX - 24, 0);
      ctx.lineTo(monsterX + 18, 0);
      ctx.lineTo(monsterX + 54, horizonY);
      ctx.lineTo(monsterX - 58, horizonY);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      break;
    }
  }
}

function drawCornerWeb(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  radius: number,
  dirX: 1 | -1,
  dirY: 1 | -1,
  accent: string,
): void {
  if (radius < 20) return;
  ctx.save();
  ctx.strokeStyle = hexToRgba(accent, 0.22);
  ctx.lineWidth = 1;
  const spokes = 6;
  for (let i = 0; i <= spokes; i++) {
    const angle = (i / spokes) * (Math.PI * 0.5);
    const x = ox + dirX * Math.cos(angle) * radius;
    const y = oy + dirY * Math.sin(angle) * radius;
    ctx.beginPath();
    ctx.moveTo(ox, oy);
    ctx.lineTo(x, y);
    ctx.stroke();
  }
  for (const frac of [0.28, 0.52, 0.76, 0.96]) {
    const r = radius * frac;
    ctx.beginPath();
    for (let i = 0; i <= spokes; i++) {
      const angle = (i / spokes) * (Math.PI * 0.5);
      const x = ox + dirX * Math.cos(angle) * r;
      const y = oy + dirY * Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** Draws animated per-monster atmospheric details and dynamic Phase 2 / Finisher spotlights. */
export function drawMonsterAtmosphereAnimated(
  ctx: CanvasRenderingContext2D,
  layout: StageLayoutRect,
  profile: MonsterStageProfile,
  clock: number,
  state: StageAnimState,
): void {
  const { w, h, horizonY, monsterX, heroX, leftFlankW, rightFlankW } = layout;

  // Dynamic Phase 2 & Finisher monster spotlight aura
  if (state.finishing || state.phase2) {
    const pulse = 0.72 + 0.28 * Math.sin(clock * 0.008);
    const spotR = Math.max(70, Math.min(w * 0.25, rightFlankW * 0.95));
    const auraColor = state.finishing ? '#fbbf24' : '#ef4444';
    const spot = ctx.createRadialGradient(monsterX, horizonY * 0.65, 6, monsterX, horizonY * 0.65, spotR * pulse);
    spot.addColorStop(0, hexToRgba(auraColor, state.finishing ? 0.34 : 0.28));
    spot.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = spot;
    ctx.beginPath();
    ctx.arc(monsterX, horizonY * 0.65, spotR * pulse, 0, Math.PI * 2);
    ctx.fill();
  }

  switch (profile.kind) {
    case 'web': {
      // Swaying silk drop & glowing spider-eye pair in shadow
      const sway = Math.sin(clock * 0.002) * 5;
      const sx = monsterX + rightFlankW * 0.28;
      ctx.save();
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.28)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.quadraticCurveTo(sx + sway * 0.5, horizonY * 0.16, sx + sway, horizonY * 0.3);
      ctx.stroke();
      const blink = Math.sin(clock * 0.004) > -0.7 ? 0.7 : 0.1;
      ctx.fillStyle = hexToRgba(profile.eye, blink);
      ctx.beginPath();
      ctx.arc(w * 0.08, horizonY * 0.18, 2, 0, Math.PI * 2);
      ctx.arc(w * 0.08 + 7, horizonY * 0.18, 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      break;
    }
    case 'pipeOrgan': {
      // Expanding harmonic resonance waves from behind the organ pipes
      ctx.save();
      for (let i = 0; i < 2; i++) {
        const phase = ((clock * 0.00055 + i * 0.5) % 1);
        const r = 18 + phase * Math.min(80, rightFlankW * 0.65);
        ctx.strokeStyle = hexToRgba(profile.accent, (1 - phase) * 0.32);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(monsterX, horizonY * 0.45, r, Math.PI * 1.1, Math.PI * 1.9);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }
    case 'swamp': {
      // Concentric expanding ooze ripples
      const py = horizonY + (h - horizonY) * 0.56;
      ctx.save();
      for (let i = 0; i < 2; i++) {
        const phase = ((clock * 0.0006 + i * 0.5) % 1);
        const rx = (12 + phase * 34) * Math.max(0.7, rightFlankW / 180);
        const ry = rx * 0.28;
        ctx.strokeStyle = hexToRgba(profile.eye, (1 - phase) * 0.38);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.ellipse(monsterX, py, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }
    case 'crypt': {
      // Swaying hanging iron chains on flanks
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
      ctx.lineWidth = 2;
      for (const [cx, len, phase] of [
        [w * 0.14, horizonY * 0.32, 0],
        [w * 0.84, horizonY * 0.36, 1.8],
      ]) {
        const sway = Math.sin(clock * 0.0018 + phase) * 6;
        ctx.beginPath();
        ctx.moveTo(cx, 0);
        ctx.quadraticCurveTo(cx + sway * 0.5, len * 0.5, cx + sway, len);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }
    case 'belfry': {
      // Rotating monster-tinted toothed gear & swinging bell shadow
      const gx = monsterX;
      const gy = horizonY * 0.46;
      const gr = Math.min(rightFlankW * 0.28, horizonY * 0.24);
      const angle = clock * 0.0007 * (state.windingUp ? 2 : 1);
      ctx.save();
      ctx.translate(gx, gy);
      ctx.rotate(angle);
      ctx.strokeStyle = hexToRgba(profile.accent, 0.32);
      ctx.lineWidth = 2;
      ctx.beginPath();
      const teeth = 10;
      for (let i = 0; i < teeth; i++) {
        const a = (i * Math.PI * 2) / teeth;
        const da = Math.PI / teeth;
        ctx.lineTo(Math.cos(a) * gr, Math.sin(a) * gr);
        ctx.lineTo(Math.cos(a + da * 0.6) * (gr * 0.78), Math.sin(a + da * 0.6) * (gr * 0.78));
      }
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
      break;
    }
    case 'inferno': {
      // Pulsing ember glow rising along the magma floor fissures
      const flicker = 0.65 + 0.35 * Math.sin(clock * 0.011);
      const glow = ctx.createRadialGradient(monsterX, horizonY + 8, 4, monsterX, horizonY + 8, Math.max(55, rightFlankW * 0.6));
      glow.addColorStop(0, hexToRgba(profile.accent, 0.34 * flicker));
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(monsterX - rightFlankW * 0.7, horizonY * 0.6, rightFlankW * 1.4, h - horizonY * 0.6);
      break;
    }
    case 'haunt': {
      // Drifting spectral mist & pulsing lantern halos
      ctx.save();
      for (const lx of [w * 0.06, w * 0.94]) {
        const pulse = 0.75 + 0.25 * Math.sin(clock * 0.003 + lx);
        const halo = ctx.createRadialGradient(lx, horizonY * 0.34, 2, lx, horizonY * 0.34, 34 * pulse);
        halo.addColorStop(0, hexToRgba(profile.accent, 0.35));
        halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(lx, horizonY * 0.34, 34 * pulse, 0, Math.PI * 2);
        ctx.fill();
      }
      const mistShift = Math.sin(clock * 0.0012) * 18;
      ctx.fillStyle = hexToRgba(profile.accent, 0.08);
      ctx.beginPath();
      ctx.ellipse(monsterX + mistShift, horizonY + 6, rightFlankW * 0.55, 12, 0, 0, Math.PI * 2);
      ctx.ellipse(heroX - mistShift * 0.7, horizonY + 8, leftFlankW * 0.45, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      break;
    }
    case 'cosmos': {
      // Rotating celestial ring behind monster
      const cx = monsterX;
      const cy = horizonY * 0.48;
      const r = Math.min(rightFlankW * 0.38, horizonY * 0.34);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(clock * 0.0005);
      ctx.strokeStyle = hexToRgba(profile.accent, 0.35);
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        ctx.fillStyle = hexToRgba(profile.eye, 0.65);
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r, Math.sin(a) * r, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      break;
    }
    case 'carnival': {
      // Sweeping stage spotlight cone behind monster
      const sweep = Math.sin(clock * 0.0016) * 26;
      ctx.save();
      const cone = ctx.createLinearGradient(monsterX, 0, monsterX + sweep, horizonY);
      cone.addColorStop(0, hexToRgba(profile.accent, 0.22));
      cone.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = cone;
      ctx.beginPath();
      ctx.moveTo(monsterX - 10, 0);
      ctx.lineTo(monsterX + 10, 0);
      ctx.lineTo(monsterX + sweep + 52, horizonY);
      ctx.lineTo(monsterX + sweep - 52, horizonY);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      break;
    }
    case 'cavern': {
      // Tiny fluttering V-shaped silhouette critters in the upper cave eaves
      ctx.save();
      ctx.strokeStyle = hexToRgba(profile.accent, 0.42);
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 3; i++) {
        const bx = ((clock * 0.025 + i * (w * 0.33)) % (w + 30)) - 15;
        const by = horizonY * (0.14 + (i % 2) * 0.1) + Math.sin(clock * 0.005 + i) * 5;
        const flap = Math.sin(clock * 0.022 + i * 2) * 4;
        ctx.beginPath();
        ctx.moveTo(bx - 6, by + flap);
        ctx.lineTo(bx, by);
        ctx.lineTo(bx + 6, by + flap);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }
    case 'citadel': {
      // Pulsing engraved runes on both flank monoliths
      const pulse = 0.4 + 0.45 * Math.sin(clock * 0.003);
      ctx.save();
      ctx.fillStyle = hexToRgba(profile.accent, pulse);
      for (const px of [w * 0.06, w * 0.94]) {
        for (let r = 0; r < 3; r++) {
          const ry = horizonY * (0.3 + r * 0.2);
          ctx.fillRect(px - 4, ry, 8, 3);
        }
      }
      ctx.restore();
      break;
    }
  }
}

/** Draws one styled ambient mote matching the monster's stage profile. */
export function drawAmbientMote(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  shape: AmbientParticleShape,
  color: string,
  alpha: number,
  phase: number,
  clock: number,
): void {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.fillStyle = color;
  ctx.strokeStyle = color;

  switch (shape) {
    case 'bubble': {
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(x, y, size * 1.15, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha *= 0.25;
      ctx.fill();
      break;
    }
    case 'spark': {
      ctx.beginPath();
      ctx.ellipse(x, y, size * 0.65, size * 1.5, Math.sin(phase) * 0.4, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'diamond': {
      const r = size * 1.25;
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r * 0.75, y);
      ctx.lineTo(x, y + r);
      ctx.lineTo(x - r * 0.75, y);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'note': {
      const rx = size * 0.95;
      ctx.beginPath();
      ctx.ellipse(x, y, rx, rx * 0.72, -0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = Math.max(1, size * 0.35);
      ctx.beginPath();
      ctx.moveTo(x + rx * 0.75, y);
      ctx.lineTo(x + rx * 0.75, y - size * 2.6);
      ctx.stroke();
      break;
    }
    case 'wisp': {
      ctx.beginPath();
      ctx.arc(x, y, size * 0.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha *= 0.35;
      ctx.beginPath();
      ctx.arc(x, y, size * 1.9, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'wing': {
      const flap = Math.sin(clock * 0.014 + phase) * size * 0.8;
      ctx.lineWidth = Math.max(1, size * 0.45);
      ctx.beginPath();
      ctx.moveTo(x - size * 1.5, y + flap);
      ctx.lineTo(x, y);
      ctx.lineTo(x + size * 1.5, y + flap);
      ctx.stroke();
      break;
    }
    case 'orb':
    default: {
      ctx.beginPath();
      ctx.arc(x, y, size, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }
  ctx.restore();
}
