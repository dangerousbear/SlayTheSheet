import type { HeroPalette } from '../dungeon/classes';
import type { MonsterArt, MonsterPalette } from '../dungeon/monsters';

export interface MonsterAnim {
  t: number;
  windup: number;
  hurt: number;
  dying: number;
  lunge?: number;
  crown?: boolean;
}

export interface HeroAnim {
  t: number;
  lunge: number;
  hurt: number;
  fury: boolean;
  dying?: number;
  celebrate?: number;
  palette?: HeroPalette;
}

const DEFAULT_HERO_PALETTE: HeroPalette = {
  tunic: '#3b82f6',
  cape: '#dc2626',
  plume: '#22d3ee',
  visor: '#38bdf8',
  trim: '#94a3b8',
  blade: '#e2e8f0',
};

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.replace(/./g, (c) => c + c) : clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixColor(hex: string, target: [number, number, number], amount: number): string {
  if (amount <= 0.01) return hex;
  const a = Math.min(1, Math.max(0, amount));
  const [r, g, b] = parseHex(hex);
  const nr = Math.round(r + (target[0] - r) * a);
  const ng = Math.round(g + (target[1] - g) * a);
  const nb = Math.round(b + (target[2] - b) * a);
  return `rgb(${nr},${ng},${nb})`;
}

function shadow(ctx: CanvasRenderingContext2D, cx: number, baseY: number, rx: number): void {
  ctx.save();
  ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
  ctx.beginPath();
  ctx.ellipse(cx, baseY, rx, rx * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCrown(ctx: CanvasRenderingContext2D, cx: number, topY: number, w: number, h: number): void {
  ctx.save();
  ctx.fillStyle = '#fbbf24';
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = Math.max(1.5, w * 0.05);
  ctx.beginPath();
  ctx.moveTo(cx - w * 0.5, topY);
  ctx.lineTo(cx - w * 0.55, topY - h * 0.9);
  ctx.lineTo(cx - w * 0.22, topY - h * 0.4);
  ctx.lineTo(cx, topY - h * 1.15);
  ctx.lineTo(cx + w * 0.22, topY - h * 0.4);
  ctx.lineTo(cx + w * 0.55, topY - h * 0.9);
  ctx.lineTo(cx + w * 0.5, topY);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.arc(cx, topY - h * 0.35, w * 0.09, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawHero(
  ctx: CanvasRenderingContext2D,
  cx: number,
  baseY: number,
  size: number,
  anim: HeroAnim,
): void {
  const { t, lunge, hurt, fury, dying = 0, celebrate = 0, palette = DEFAULT_HERO_PALETTE } = anim;
  const fall = dying > 0 ? 1 - Math.pow(1 - Math.min(1, dying * 1.35), 2) : 0;
  const bounce = celebrate > 0 ? Math.abs(Math.sin(celebrate * Math.PI * 2)) * size * 0.14 : 0;
  const bob = dying > 0 ? 0 : Math.sin(t / 280) * size * 0.025 - bounce;
  const shiftX = Math.sin(lunge * Math.PI) * size * 0.58 - hurt * size * 0.14 - fall * size * 0.18;
  const x = cx + shiftX;
  const y = baseY + bob + fall * size * 0.1;

  const hurtAmt = Math.max(hurt, dying > 0 && dying < 0.35 ? 0.85 : 0);
  const tint = (hex: string) => mixColor(hex, [248, 80, 80], hurtAmt * 0.72);

  shadow(ctx, x, baseY, size * (0.34 + fall * 0.18));
  ctx.save();
  if (dying > 0) {
    ctx.globalAlpha *= Math.max(0.18, 1 - dying * 0.82);
    const pivotY = baseY - size * 0.06;
    ctx.translate(x, pivotY);
    ctx.rotate(-fall * 1.45);
    ctx.translate(-x, -pivotY);
  }

  if (fury && dying === 0) {
    const pulse = 0.7 + 0.3 * Math.sin(t / 90);
    const aura = ctx.createRadialGradient(x, y - size * 0.48, size * 0.08, x, y - size * 0.48, size * 0.75);
    aura.addColorStop(0, `rgba(251, 191, 36, ${0.42 * pulse})`);
    aura.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(x, y - size * 0.48, size * 0.75, 0, Math.PI * 2);
    ctx.fill();
  }

  // Lute on back
  ctx.save();
  ctx.translate(x - size * 0.16, y - size * 0.46);
  ctx.rotate(-0.55);
  ctx.fillStyle = tint('#92400e');
  ctx.strokeStyle = '#451a03';
  ctx.lineWidth = Math.max(1.5, size * 0.02);
  ctx.fillRect(-size * 0.03, -size * 0.42, size * 0.06, size * 0.32);
  ctx.beginPath();
  ctx.ellipse(0, 0, size * 0.15, size * 0.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fde68a';
  ctx.beginPath();
  ctx.arc(0, -size * 0.02, size * 0.05, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Flowing cape
  const flutter = Math.sin(t / 190) * size * 0.05;
  ctx.fillStyle = tint(fury ? '#d97706' : palette.cape);
  ctx.beginPath();
  ctx.moveTo(x - size * 0.08, y - size * 0.62);
  ctx.quadraticCurveTo(x - size * 0.42, y - size * 0.35 + flutter, x - size * 0.38, y - size * 0.06 + flutter);
  ctx.lineTo(x - size * 0.08, y - size * 0.12);
  ctx.closePath();
  ctx.fill();

  // Legs / boots
  ctx.fillStyle = tint('#1e293b');
  ctx.fillRect(x - size * 0.14, y - size * 0.24, size * 0.11, size * 0.24);
  ctx.fillRect(x + size * 0.03, y - size * 0.24, size * 0.11, size * 0.24);

  // Armored tunic
  ctx.fillStyle = tint(palette.tunic);
  ctx.strokeStyle = '#1e1b4b';
  ctx.lineWidth = Math.max(1.5, size * 0.024);
  ctx.beginPath();
  ctx.roundRect(x - size * 0.18, y - size * 0.62, size * 0.36, size * 0.4, size * 0.07);
  ctx.fill();
  ctx.stroke();

  // Chest trim & belt
  ctx.fillStyle = tint(palette.trim);
  ctx.fillRect(x - size * 0.18, y - size * 0.36, size * 0.36, size * 0.06);
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(x - size * 0.04, y - size * 0.36, size * 0.08, size * 0.06);

  // Helmet & plume
  ctx.fillStyle = tint('#cbd5e1');
  ctx.beginPath();
  ctx.arc(x, y - size * 0.77, size * 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Plume
  ctx.fillStyle = tint(fury ? '#fef08a' : palette.plume);
  ctx.beginPath();
  ctx.moveTo(x - size * 0.05, y - size * 0.95);
  ctx.quadraticCurveTo(x - size * 0.28, y - size * 1.12 + flutter * 0.5, x - size * 0.3, y - size * 0.85);
  ctx.quadraticCurveTo(x - size * 0.16, y - size * 0.9, x - size * 0.02, y - size * 0.92);
  ctx.fill();

  // Visor slit & determined eyes
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.roundRect(x - size * 0.02, y - size * 0.81, size * 0.2, size * 0.08, size * 0.03);
  ctx.fill();
  ctx.fillStyle = fury ? '#fde047' : palette.visor;
  ctx.beginPath();
  ctx.arc(x + size * 0.08, y - size * 0.77, size * 0.028, 0, Math.PI * 2);
  ctx.arc(x + size * 0.14, y - size * 0.77, size * 0.025, 0, Math.PI * 2);
  ctx.fill();

  // Sword (treble-clef hilt!)
  ctx.save();
  const swing =
    celebrate > 0
      ? -0.85 - Math.sin(celebrate * Math.PI * 2) * 0.25
      : lunge > 0
        ? Math.sin(lunge * Math.PI) * 1.05
        : Math.sin(t / 340) * 0.04;
  ctx.translate(x + size * 0.18, y - size * 0.44);
  ctx.rotate(-0.45 + swing);
  // Blade
  ctx.fillStyle = fury ? '#fef08a' : palette.blade;
  ctx.strokeStyle = fury ? '#f59e0b' : '#475569';
  ctx.lineWidth = Math.max(1.2, size * 0.018);
  ctx.beginPath();
  ctx.moveTo(0, -size * 0.04);
  ctx.lineTo(size * 0.5, -size * 0.03);
  ctx.lineTo(size * 0.58, 0);
  ctx.lineTo(size * 0.5, size * 0.03);
  ctx.lineTo(0, size * 0.04);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Crossguard
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = Math.max(2, size * 0.036);
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.08, -Math.PI * 0.7, Math.PI * 0.7);
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

export function drawMonster(
  ctx: CanvasRenderingContext2D,
  art: MonsterArt,
  palette: MonsterPalette,
  cx: number,
  baseY: number,
  size: number,
  anim: MonsterAnim,
): void {
  const { t, windup, hurt, dying, lunge = 0, crown = false } = anim;
  const collapse = dying > 0 ? Math.pow(dying, 1.15) : 0;
  const deathWobble = dying > 0 ? Math.sin(dying * 34) * (1 - dying) * size * 0.08 : 0;
  const effSize = size * (1 - dying * 0.12);
  const jitter = windup > 0 && dying === 0 ? Math.sin(t * 0.08) * size * 0.04 * windup : 0;
  const shiftX = jitter + deathWobble - Math.sin(lunge * Math.PI) * size * 0.6 + hurt * size * 0.14;
  const x = cx + shiftX;
  const y = baseY;

  const flashAmt = Math.max(hurt, dying > 0 && dying < 0.3 ? (1 - dying / 0.3) * 0.85 : 0);
  const body = mixColor(palette.body, [255, 255, 255], flashAmt * 0.78);
  const accent = mixColor(palette.accent, [255, 255, 255], flashAmt * 0.7);
  const eye = mixColor(palette.eye, [255, 255, 255], flashAmt * 0.5);

  ctx.save();
  ctx.globalAlpha *= Math.max(0, 1 - Math.pow(dying, 1.35));

  shadow(ctx, x, baseY, effSize * (0.42 + collapse * 0.18));

  const breathY = dying > 0 ? Math.max(0.16, 1 - collapse * 0.82) : 1 + Math.sin(t / 340) * 0.02 + windup * 0.05;
  const breathX = dying > 0 ? 1 + collapse * 0.22 : 1 - Math.sin(t / 340) * 0.015 + windup * 0.04;
  const tilt = dying > 0 ? collapse * 0.38 : -Math.sin(lunge * Math.PI) * 0.16;
  ctx.translate(x, baseY);
  ctx.rotate(tilt);
  ctx.scale(breathX, breathY);
  ctx.translate(-x, -baseY);

  if (windup > 0 && dying === 0) {
    const pulse = 0.55 + 0.45 * Math.sin(t / 70);
    const glow = ctx.createRadialGradient(x, y - effSize * 0.45, effSize * 0.1, x, y - effSize * 0.45, effSize * 0.85);
    glow.addColorStop(0, `rgba(239, 68, 68, ${0.42 * windup * pulse})`);
    glow.addColorStop(1, 'rgba(239, 68, 68, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y - effSize * 0.45, effSize * 0.85, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.lineWidth = Math.max(1.5, effSize * 0.025);
  ctx.strokeStyle = windup > 0.2 ? '#ef4444' : '#0f0a1a';

  switch (art) {
    case 'slime':
      drawSlime(ctx, x, y, effSize, t, body, accent, eye, crown);
      break;
    case 'bat':
      drawBat(ctx, x, y, effSize, t, body, accent, eye);
      break;
    case 'skeleton':
      drawSkeleton(ctx, x, y, effSize, t, body, accent, eye, crown);
      break;
    case 'goblin':
      drawGoblin(ctx, x, y, effSize, t, body, accent, eye);
      break;
    case 'spider':
      drawSpider(ctx, x, y, effSize, t, body, accent, eye);
      break;
    case 'ghost':
      drawGhost(ctx, x, y, effSize, t, body, accent, eye, crown);
      break;
    case 'golem':
      drawGolem(ctx, x, y, effSize, t, body, accent, eye);
      break;
    case 'imp':
      drawImp(ctx, x, y, effSize, t, body, accent, eye);
      break;
    case 'dragon':
      drawDragon(ctx, x, y, effSize, t, body, accent, eye, crown);
      break;
    case 'conductor':
      drawConductor(ctx, x, y, effSize, t, body, accent, eye, crown);
      break;
    case 'glacier':
      drawGlacier(ctx, x, y, effSize, t, body, accent, eye, crown);
      break;
    case 'hydra':
      drawHydra(ctx, x, y, effSize, t, body, accent, eye, crown);
      break;
    case 'automaton':
      drawAutomaton(ctx, x, y, effSize, t, body, accent, eye, crown);
      break;
    case 'bell':
      drawBell(ctx, x, y, effSize, t, body, accent, eye, crown);
      break;
    case 'celestial':
      drawCelestial(ctx, x, y, effSize, t, body, accent, eye, crown);
      break;
    case 'harpsichord':
      drawHarpsichord(ctx, x, y, effSize, t, body, accent, eye, crown);
      break;
    case 'jester':
      drawJester(ctx, x, y, effSize, t, body, accent, eye, crown);
      break;
    case 'knight':
      drawKnight(ctx, x, y, effSize, t, body, accent, eye, crown);
      break;
    case 'siren':
      drawSiren(ctx, x, y, effSize, t, body, accent, eye, crown);
      break;
    case 'toad':
      drawToad(ctx, x, y, effSize, t, body, accent, eye, crown);
      break;
    case 'phoenix':
      drawPhoenix(ctx, x, y, effSize, t, body, accent, eye, crown);
      break;
    case 'swarm':
      drawSwarm(ctx, x, y, effSize, t, body, accent, eye);
      break;
    case 'wyrm':
      drawWyrm(ctx, x, y, effSize, t, body, accent, eye, crown);
      break;
    case 'monk':
      drawMonk(ctx, x, y, effSize, t, body, accent, eye);
      break;
    case 'mirage':
      drawMirage(ctx, x, y, effSize, t, body, accent, eye);
      break;
    case 'aberration':
      drawAberration(ctx, x, y, effSize, t, body, accent, eye);
      break;
    case 'crystal':
      drawCrystal(ctx, x, y, effSize, t, body, accent, eye);
      break;
    case 'ogre':
      drawOgre(ctx, x, y, effSize, t, body, accent, eye);
      break;
    case 'gargoyle':
      drawGargoyle(ctx, x, y, effSize, t, body, accent, eye);
      break;
  }

  ctx.restore();
}

function drawSlime(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
  crown: boolean,
): void {
  const squash = 1 + Math.sin(t / 240) * 0.08;
  const w = s * 0.5 * squash;
  const h = (s * 0.68) / squash;
  const grad = ctx.createLinearGradient(x, y - h, x, y);
  grad.addColorStop(0, body);
  grad.addColorStop(1, accent);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(x - w, y - s * 0.04);
  ctx.bezierCurveTo(x - w * 1.05, y - h * 1.15, x + w * 1.05, y - h * 1.15, x + w, y - s * 0.04);
  ctx.quadraticCurveTo(x, y + s * 0.03, x - w, y - s * 0.04);
  ctx.fill();
  ctx.stroke();

  // Glossy highlight & bubbles
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.beginPath();
  ctx.ellipse(x - w * 0.38, y - h * 0.66, w * 0.18, h * 0.1, -0.5, 0, Math.PI * 2);
  ctx.fill();

  // Eyes facing left
  for (const dx of [-0.26, 0.06]) {
    ctx.fillStyle = eye;
    ctx.beginPath();
    ctx.arc(x + w * dx, y - h * 0.42, s * 0.065, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f0a1a';
    ctx.beginPath();
    ctx.arc(x + w * dx - s * 0.018, y - h * 0.42, s * 0.03, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = '#0f0a1a';
  ctx.beginPath();
  ctx.arc(x - w * 0.1, y - h * 0.22, s * 0.08, 0.15, Math.PI - 0.15);
  ctx.stroke();

  if (crown) drawCrown(ctx, x, y - h * 0.9, s * 0.3, s * 0.16);
}

function drawBat(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
): void {
  const cy = y - s * 0.56 + Math.sin(t / 200) * s * 0.08;
  const flap = Math.sin(t / 110) * 0.45;

  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.translate(x + dir * s * 0.12, cy);
    ctx.rotate(dir * flap);
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(dir * s * 0.35, -s * 0.32, dir * s * 0.56, -s * 0.06);
    ctx.quadraticCurveTo(dir * s * 0.42, s * 0.14, dir * s * 0.3, s * 0.06);
    ctx.quadraticCurveTo(dir * s * 0.18, s * 0.16, 0, s * 0.08);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Ears & body
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(x - s * 0.14, cy - s * 0.12);
  ctx.lineTo(x - s * 0.2, cy - s * 0.36);
  ctx.lineTo(x - s * 0.04, cy - s * 0.18);
  ctx.lineTo(x + s * 0.04, cy - s * 0.18);
  ctx.lineTo(x + s * 0.2, cy - s * 0.36);
  ctx.lineTo(x + s * 0.14, cy - s * 0.12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(x, cy, s * 0.22, s * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Eyes & fangs
  for (const dx of [-0.09, 0.05]) {
    ctx.fillStyle = eye;
    ctx.beginPath();
    ctx.arc(x + s * dx, cy - s * 0.04, s * 0.045, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#ffffff';
  for (const dx of [-0.07, 0.03]) {
    ctx.beginPath();
    ctx.moveTo(x + s * dx - s * 0.02, cy + s * 0.06);
    ctx.lineTo(x + s * dx, cy + s * 0.13);
    ctx.lineTo(x + s * dx + s * 0.02, cy + s * 0.06);
    ctx.fill();
  }
}

function drawSkeleton(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
  crown: boolean,
): void {
  const bob = Math.sin(t / 240) * s * 0.025;
  const cy = y + bob;

  // Legs & spine
  ctx.strokeStyle = body;
  ctx.lineWidth = Math.max(2, s * 0.055);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - s * 0.1, cy - s * 0.26);
  ctx.lineTo(x - s * 0.13, cy);
  ctx.moveTo(x + s * 0.1, cy - s * 0.26);
  ctx.lineTo(x + s * 0.13, cy);
  ctx.moveTo(x, cy - s * 0.62);
  ctx.lineTo(x, cy - s * 0.26);
  ctx.stroke();

  // Ribs
  ctx.strokeStyle = accent;
  ctx.lineWidth = Math.max(2, s * 0.038);
  for (let i = 0; i < 3; i++) {
    const ry = cy - s * (0.52 - i * 0.075);
    ctx.beginPath();
    ctx.moveTo(x - s * 0.15, ry);
    ctx.lineTo(x + s * 0.15, ry);
    ctx.stroke();
  }

  // Baton or drumstick arm
  const wave = Math.sin(t / 190) * 0.25;
  ctx.save();
  ctx.translate(x - s * 0.16, cy - s * 0.52);
  ctx.rotate(-0.4 + wave);
  ctx.strokeStyle = body;
  ctx.lineWidth = Math.max(2, s * 0.04);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-s * 0.22, s * 0.08);
  ctx.stroke();
  ctx.strokeStyle = crown ? '#fbbf24' : '#d97706';
  ctx.lineWidth = Math.max(1.5, s * 0.025);
  ctx.beginPath();
  ctx.moveTo(-s * 0.22, s * 0.08);
  ctx.lineTo(-s * 0.44, -s * 0.16);
  ctx.stroke();
  ctx.fillStyle = crown ? '#fef08a' : '#f5f5f4';
  ctx.beginPath();
  ctx.arc(-s * 0.44, -s * 0.16, s * 0.04, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Skull
  ctx.strokeStyle = '#0f0a1a';
  ctx.lineWidth = Math.max(1.5, s * 0.025);
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(x, cy - s * 0.76, s * 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillRect(x - s * 0.11, cy - s * 0.64, s * 0.22, s * 0.09);
  ctx.strokeRect(x - s * 0.11, cy - s * 0.64, s * 0.22, s * 0.09);

  // Eye sockets & glowing pupils
  for (const dx of [-0.08, 0.04]) {
    ctx.fillStyle = '#0f0a1a';
    ctx.beginPath();
    ctx.arc(x + s * dx, cy - s * 0.76, s * 0.052, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = eye;
    ctx.beginPath();
    ctx.arc(x + s * dx - s * 0.01, cy - s * 0.76, s * 0.024, 0, Math.PI * 2);
    ctx.fill();
  }

  if (crown) drawCrown(ctx, x, cy - s * 0.94, s * 0.3, s * 0.18);
}

function drawGoblin(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
): void {
  const bob = Math.sin(t / 220) * s * 0.03;
  const cy = y + bob;

  // Feet
  ctx.fillStyle = body;
  ctx.fillRect(x - s * 0.15, cy - s * 0.16, s * 0.11, s * 0.16);
  ctx.fillRect(x + s * 0.04, cy - s * 0.16, s * 0.11, s * 0.16);

  // Tunic body
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(x - s * 0.22, cy - s * 0.56, s * 0.44, s * 0.42, s * 0.08);
  ctx.fill();
  ctx.stroke();

  // Pointy ears
  ctx.fillStyle = body;
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(x + dir * s * 0.16, cy - s * 0.74);
    ctx.lineTo(x + dir * s * 0.44, cy - s * 0.84);
    ctx.lineTo(x + dir * s * 0.16, cy - s * 0.64);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Head
  ctx.beginPath();
  ctx.ellipse(x, cy - s * 0.72, s * 0.22, s * 0.19, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Eyes
  for (const dx of [-0.09, 0.05]) {
    ctx.fillStyle = eye;
    ctx.beginPath();
    ctx.arc(x + s * dx, cy - s * 0.74, s * 0.045, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f0a1a';
    ctx.beginPath();
    ctx.arc(x + s * dx - s * 0.012, cy - s * 0.74, s * 0.02, 0, Math.PI * 2);
    ctx.fill();
  }

  // Brass horn pointed left
  ctx.fillStyle = '#fbbf24';
  ctx.beginPath();
  ctx.moveTo(x - s * 0.14, cy - s * 0.58);
  ctx.lineTo(x - s * 0.46, cy - s * 0.72);
  ctx.lineTo(x - s * 0.48, cy - s * 0.52);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

function drawSpider(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
): void {
  const cy = y - s * 0.34 + Math.sin(t / 210) * s * 0.03;

  // 8 animated legs
  ctx.strokeStyle = body;
  ctx.lineWidth = Math.max(2, s * 0.036);
  for (let i = 0; i < 4; i++) {
    const phase = Math.sin(t / 140 + i * 1.4) * s * 0.04;
    for (const dir of [-1, 1]) {
      const kneeX = x + dir * s * (0.28 + i * 0.05);
      const kneeY = cy - s * (0.14 - i * 0.04) + phase * dir;
      const footX = x + dir * s * (0.44 + (i % 2) * 0.08);
      const footY = y - s * 0.02;
      ctx.beginPath();
      ctx.moveTo(x + dir * s * 0.1, cy);
      ctx.lineTo(kneeX, kneeY);
      ctx.lineTo(footX, footY);
      ctx.stroke();
    }
  }

  // Abdomen (right/back)
  ctx.strokeStyle = '#0f0a1a';
  ctx.lineWidth = Math.max(1.5, s * 0.024);
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.ellipse(x + s * 0.14, cy - s * 0.08, s * 0.26, s * 0.22, 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Spore spots
  ctx.fillStyle = accent;
  for (const [dx, dy, r] of [
    [0.12, -0.14, 0.06],
    [0.24, -0.05, 0.045],
    [0.06, -0.02, 0.04],
  ]) {
    ctx.beginPath();
    ctx.arc(x + s * dx, cy + s * dy, s * r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Head (left/front)
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(x - s * 0.14, cy + s * 0.02, s * 0.16, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Cluster of glowing eyes
  ctx.fillStyle = eye;
  for (const [dx, dy, r] of [
    [-0.22, -0.02, 0.036],
    [-0.14, -0.03, 0.032],
    [-0.24, 0.05, 0.024],
    [-0.16, 0.05, 0.024],
  ]) {
    ctx.beginPath();
    ctx.arc(x + s * dx, cy + s * dy, s * r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawGhost(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
  crown: boolean,
): void {
  const cy = y - s * 0.08 + Math.sin(t / 300) * s * 0.06;
  ctx.save();
  ctx.globalAlpha *= 0.88;

  const grad = ctx.createLinearGradient(x, cy - s * 0.85, x, cy);
  grad.addColorStop(0, body);
  grad.addColorStop(1, accent);
  ctx.fillStyle = grad;

  const wave = (i: number) => Math.sin(t / 200 + i * 1.5) * s * 0.04;
  ctx.beginPath();
  ctx.moveTo(x - s * 0.3, cy - s * 0.06 + wave(0));
  ctx.bezierCurveTo(x - s * 0.34, cy - s * 0.92, x + s * 0.34, cy - s * 0.92, x + s * 0.3, cy - s * 0.06 + wave(3));
  ctx.quadraticCurveTo(x + s * 0.18, cy + s * 0.06 + wave(2), x + s * 0.08, cy - s * 0.05 + wave(2));
  ctx.quadraticCurveTo(x, cy + s * 0.07 + wave(1), x - s * 0.1, cy - s * 0.05 + wave(1));
  ctx.quadraticCurveTo(x - s * 0.2, cy + s * 0.06 + wave(0), x - s * 0.3, cy - s * 0.06 + wave(0));
  ctx.fill();
  ctx.stroke();

  // Eyes & singing mouth
  for (const dx of [-0.11, 0.05]) {
    ctx.fillStyle = eye;
    ctx.beginPath();
    ctx.ellipse(x + s * dx, cy - s * 0.54, s * 0.05, s * 0.07, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#0f0a1a';
  ctx.beginPath();
  ctx.ellipse(x - s * 0.03, cy - s * 0.38, s * 0.055, s * 0.075, 0, 0, Math.PI * 2);
  ctx.fill();

  if (crown) drawCrown(ctx, x, cy - s * 0.78, s * 0.26, s * 0.15);
  ctx.restore();
}

function drawGolem(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
): void {
  const breathe = Math.sin(t / 420) * s * 0.02;
  const cy = y + breathe;

  // Thick stone legs
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.roundRect(x - s * 0.22, cy - s * 0.28, s * 0.16, s * 0.28, s * 0.04);
  ctx.roundRect(x + s * 0.06, cy - s * 0.28, s * 0.16, s * 0.28, s * 0.04);
  ctx.fill();
  ctx.stroke();

  // Heavy torso block
  ctx.beginPath();
  ctx.roundRect(x - s * 0.32, cy - s * 0.74, s * 0.64, s * 0.48, s * 0.08);
  ctx.fill();
  ctx.stroke();

  // Stone arms/fists
  ctx.beginPath();
  ctx.roundRect(x - s * 0.48, cy - s * 0.66, s * 0.16, s * 0.4, s * 0.05);
  ctx.roundRect(x + s * 0.32, cy - s * 0.66, s * 0.16, s * 0.4, s * 0.05);
  ctx.fill();
  ctx.stroke();

  // Head slab
  ctx.beginPath();
  ctx.roundRect(x - s * 0.18, cy - s * 0.92, s * 0.36, s * 0.22, s * 0.06);
  ctx.fill();
  ctx.stroke();

  // Glowing rune cracks
  ctx.strokeStyle = accent;
  ctx.lineWidth = Math.max(2, s * 0.03);
  ctx.beginPath();
  ctx.moveTo(x - s * 0.18, cy - s * 0.62);
  ctx.lineTo(x - s * 0.04, cy - s * 0.5);
  ctx.lineTo(x + s * 0.14, cy - s * 0.56);
  ctx.moveTo(x - s * 0.04, cy - s * 0.5);
  ctx.lineTo(x + s * 0.02, cy - s * 0.34);
  ctx.stroke();

  // Visor eyes
  ctx.fillStyle = eye;
  ctx.fillRect(x - s * 0.12, cy - s * 0.84, s * 0.09, s * 0.05);
  ctx.fillRect(x + s * 0.01, cy - s * 0.84, s * 0.09, s * 0.05);
}

function drawImp(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
): void {
  const hop = Math.abs(Math.sin(t / 240)) * s * 0.05;
  const cy = y - hop;

  // Tail
  ctx.strokeStyle = body;
  ctx.lineWidth = Math.max(2, s * 0.035);
  ctx.beginPath();
  ctx.moveTo(x + s * 0.14, cy - s * 0.22);
  ctx.quadraticCurveTo(x + s * 0.42, cy - s * 0.18 + Math.sin(t / 150) * s * 0.08, x + s * 0.38, cy - s * 0.42);
  ctx.stroke();

  // Mini wings
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(x + s * 0.08, cy - s * 0.48);
  ctx.lineTo(x + s * 0.38, cy - s * 0.68);
  ctx.lineTo(x + s * 0.26, cy - s * 0.36);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Body & head
  ctx.strokeStyle = '#0f0a1a';
  ctx.lineWidth = Math.max(1.5, s * 0.025);
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.ellipse(x, cy - s * 0.34, s * 0.18, s * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, cy - s * 0.66, s * 0.17, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Horns
  ctx.fillStyle = '#fde68a';
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(x + dir * s * 0.08, cy - s * 0.78);
    ctx.lineTo(x + dir * s * 0.2, cy - s * 0.98);
    ctx.lineTo(x + dir * s * 0.15, cy - s * 0.73);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Eyes
  for (const dx of [-0.08, 0.04]) {
    ctx.fillStyle = eye;
    ctx.beginPath();
    ctx.arc(x + s * dx, cy - s * 0.67, s * 0.04, 0, Math.PI * 2);
    ctx.fill();
  }

  // Pitchfork with flame
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = Math.max(2, s * 0.03);
  ctx.beginPath();
  ctx.moveTo(x - s * 0.22, cy - s * 0.12);
  ctx.lineTo(x - s * 0.34, cy - s * 0.72);
  ctx.stroke();
  const flicker = Math.sin(t / 80) * s * 0.03;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(x - s * 0.34, cy - s * 0.76 + flicker, s * 0.075, 0, Math.PI * 2);
  ctx.fill();
}

function drawDragon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
  crown: boolean,
): void {
  const breathe = Math.sin(t / 320) * s * 0.03;
  const wingFlap = Math.sin(t / 240) * 0.14;

  // Large back wing
  ctx.save();
  ctx.translate(x + s * 0.06, y - s * 0.56);
  ctx.rotate(wingFlap);
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(s * 0.42, -s * 0.44);
  ctx.lineTo(s * 0.54, -s * 0.05);
  ctx.quadraticCurveTo(s * 0.3, s * 0.14, 0, s * 0.16);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Tail
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(x + s * 0.16, y - s * 0.16);
  ctx.quadraticCurveTo(x + s * 0.54, y - s * 0.12, x + s * 0.5, y - s * 0.42);
  ctx.lineTo(x + s * 0.42, y - s * 0.38);
  ctx.quadraticCurveTo(x + s * 0.42, y - s * 0.2, x + s * 0.12, y - s * 0.28);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Body & belly plates
  ctx.beginPath();
  ctx.ellipse(x + s * 0.06, y - s * 0.32, s * 0.28, s * 0.26, -0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fde68a';
  ctx.beginPath();
  ctx.ellipse(x - s * 0.02, y - s * 0.3, s * 0.14, s * 0.2, -0.15, 0, Math.PI * 2);
  ctx.fill();

  // Neck & head facing left
  const hy = y - s * 0.72 + breathe;
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(x - s * 0.08, y - s * 0.44);
  ctx.quadraticCurveTo(x - s * 0.18, hy + s * 0.16, x - s * 0.12, hy);
  ctx.lineTo(x + s * 0.08, hy - s * 0.04);
  ctx.quadraticCurveTo(x + s * 0.14, y - s * 0.48, x + s * 0.12, y - s * 0.38);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Snout & jaw
  ctx.beginPath();
  ctx.roundRect(x - s * 0.42, hy - s * 0.12, s * 0.46, s * 0.22, s * 0.07);
  ctx.fill();
  ctx.stroke();

  // Horns
  ctx.fillStyle = '#fbbf24';
  for (const dx of [-0.02, 0.08]) {
    ctx.beginPath();
    ctx.moveTo(x + s * dx, hy - s * 0.1);
    ctx.lineTo(x + s * (dx + 0.14), hy - s * 0.3);
    ctx.lineTo(x + s * (dx + 0.06), hy - s * 0.06);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Eye & fangs
  ctx.fillStyle = eye;
  ctx.beginPath();
  ctx.arc(x - s * 0.16, hy - s * 0.03, s * 0.045, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  for (const fx of [-0.36, -0.28]) {
    ctx.beginPath();
    ctx.moveTo(x + s * fx, hy + s * 0.08);
    ctx.lineTo(x + s * fx + s * 0.02, hy + s * 0.15);
    ctx.lineTo(x + s * fx + s * 0.04, hy + s * 0.08);
    ctx.fill();
  }

  if (crown) drawCrown(ctx, x - s * 0.1, hy - s * 0.12, s * 0.22, s * 0.12);
}

function drawConductor(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
  crown: boolean,
): void {
  const bob = Math.sin(t / 260) * s * 0.025;
  const cy = y + bob;
  const flutter = Math.sin(t / 210) * s * 0.04;

  // Flowing velvet maestro cape
  ctx.fillStyle = '#4c1d95';
  ctx.beginPath();
  ctx.moveTo(x - s * 0.12, cy - s * 0.62);
  ctx.quadraticCurveTo(x + s * 0.42, cy - s * 0.48, x + s * 0.44 + flutter, cy - s * 0.06);
  ctx.lineTo(x + s * 0.08, cy - s * 0.14);
  ctx.lineTo(x - s * 0.14, cy - s * 0.08);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Legs
  ctx.strokeStyle = body;
  ctx.lineWidth = Math.max(2, s * 0.048);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x - s * 0.1, cy - s * 0.24);
  ctx.lineTo(x - s * 0.12, cy);
  ctx.moveTo(x + s * 0.1, cy - s * 0.24);
  ctx.lineTo(x + s * 0.12, cy);
  ctx.stroke();

  // Tuxedo / rib waistcoat
  ctx.strokeStyle = '#0f0a1a';
  ctx.lineWidth = Math.max(1.5, s * 0.024);
  ctx.fillStyle = '#1e1b4b';
  ctx.beginPath();
  ctx.roundRect(x - s * 0.19, cy - s * 0.62, s * 0.38, s * 0.4, s * 0.07);
  ctx.fill();
  ctx.stroke();

  // Gold lapel & bone ribs
  ctx.strokeStyle = accent;
  ctx.lineWidth = Math.max(1.8, s * 0.026);
  for (let i = 0; i < 3; i++) {
    const ry = cy - s * (0.5 - i * 0.07);
    ctx.beginPath();
    ctx.moveTo(x - s * 0.1, ry);
    ctx.lineTo(x + s * 0.1, ry);
    ctx.stroke();
  }

  // Conducting baton arm (left) with glowing baton arc
  const wave = Math.sin(t / 170) * 0.36;
  ctx.save();
  ctx.translate(x - s * 0.18, cy - s * 0.52);
  ctx.rotate(-0.35 + wave);
  ctx.strokeStyle = body;
  ctx.lineWidth = Math.max(2, s * 0.042);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-s * 0.24, s * 0.06);
  ctx.stroke();
  ctx.strokeStyle = '#fde68a';
  ctx.lineWidth = Math.max(1.5, s * 0.024);
  ctx.beginPath();
  ctx.moveTo(-s * 0.24, s * 0.06);
  ctx.lineTo(-s * 0.48, -s * 0.18);
  ctx.stroke();
  ctx.fillStyle = eye;
  ctx.beginPath();
  ctx.arc(-s * 0.48, -s * 0.18, s * 0.045, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Orbiting glowing eighth notes
  for (let i = 0; i < 2; i++) {
    const ny = cy - s * (0.58 + i * 0.2) + Math.sin(t / 280 + i * 2) * s * 0.05;
    const nx = x + (i === 0 ? -0.44 : 0.36) * s;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.ellipse(nx, ny, s * 0.036, s * 0.026, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(nx + s * 0.022, ny - s * 0.1, s * 0.016, s * 0.1);
  }

  // Skull
  ctx.strokeStyle = '#0f0a1a';
  ctx.lineWidth = Math.max(1.5, s * 0.024);
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(x, cy - s * 0.76, s * 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillRect(x - s * 0.11, cy - s * 0.64, s * 0.22, s * 0.09);
  ctx.strokeRect(x - s * 0.11, cy - s * 0.64, s * 0.22, s * 0.09);

  for (const dx of [-0.08, 0.04]) {
    ctx.fillStyle = '#0f0a1a';
    ctx.beginPath();
    ctx.arc(x + s * dx, cy - s * 0.76, s * 0.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = eye;
    ctx.beginPath();
    ctx.arc(x + s * dx - s * 0.01, cy - s * 0.76, s * 0.024, 0, Math.PI * 2);
    ctx.fill();
  }

  if (crown) drawCrown(ctx, x, cy - s * 0.94, s * 0.3, s * 0.17);
}

function drawGlacier(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
  crown: boolean,
): void {
  const bob = Math.sin(t / 340) * s * 0.022;
  const cy = y + bob;

  // Towering ice organ pipes rising behind shoulders
  const pipeHeights = [0.28, 0.42, 0.5, 0.4, 0.26];
  for (let i = 0; i < pipeHeights.length; i++) {
    const px = x + (i - 2) * s * 0.11;
    const ph = s * pipeHeights[i];
    ctx.fillStyle = i % 2 === 0 ? accent : body;
    ctx.beginPath();
    ctx.moveTo(px - s * 0.04, cy - s * 0.56);
    ctx.lineTo(px - s * 0.035, cy - s * 0.56 - ph);
    ctx.lineTo(px, cy - s * 0.61 - ph);
    ctx.lineTo(px + s * 0.035, cy - s * 0.56 - ph);
    ctx.lineTo(px + s * 0.04, cy - s * 0.56);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Faceted crystal body
  const grad = ctx.createLinearGradient(x, cy - s * 0.78, x, cy);
  grad.addColorStop(0, body);
  grad.addColorStop(1, accent);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(x - s * 0.3, cy - s * 0.58);
  ctx.lineTo(x, cy - s * 0.74);
  ctx.lineTo(x + s * 0.3, cy - s * 0.58);
  ctx.lineTo(x + s * 0.24, cy - s * 0.12);
  ctx.lineTo(x, cy - s * 0.02);
  ctx.lineTo(x - s * 0.24, cy - s * 0.12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Glowing frost core
  const pulse = 0.7 + 0.3 * Math.sin(t / 240);
  ctx.fillStyle = eye;
  ctx.globalAlpha *= pulse;
  ctx.beginPath();
  ctx.moveTo(x, cy - s * 0.52);
  ctx.lineTo(x + s * 0.1, cy - s * 0.38);
  ctx.lineTo(x, cy - s * 0.24);
  ctx.lineTo(x - s * 0.1, cy - s * 0.38);
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha /= pulse;

  // Floating icy fists
  for (const dir of [-1, 1]) {
    const fy = cy - s * 0.34 + Math.sin(t / 260 + dir) * s * 0.035;
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(x + dir * s * 0.32, fy - s * 0.12);
    ctx.lineTo(x + dir * s * 0.48, fy);
    ctx.lineTo(x + dir * s * 0.38, fy + s * 0.16);
    ctx.lineTo(x + dir * s * 0.26, fy + s * 0.06);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Head & piercing ice eyes
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(x - s * 0.16, cy - s * 0.78);
  ctx.lineTo(x, cy - s * 0.94);
  ctx.lineTo(x + s * 0.16, cy - s * 0.78);
  ctx.lineTo(x + s * 0.12, cy - s * 0.64);
  ctx.lineTo(x - s * 0.12, cy - s * 0.64);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#0c4a6e';
  ctx.fillRect(x - s * 0.11, cy - s * 0.78, s * 0.2, s * 0.06);
  ctx.fillStyle = eye;
  ctx.fillRect(x - s * 0.09, cy - s * 0.77, s * 0.06, s * 0.04);
  ctx.fillRect(x + s * 0.01, cy - s * 0.77, s * 0.06, s * 0.04);

  if (crown) drawCrown(ctx, x, cy - s * 0.93, s * 0.24, s * 0.14);
}

function drawHydra(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
  crown: boolean,
): void {
  const breathe = Math.sin(t / 300) * s * 0.025;
  const cy = y + breathe;

  // Bulbous mycelial trunk base
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.ellipse(x + s * 0.06, cy - s * 0.22, s * 0.32, s * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Spore spots on base
  ctx.fillStyle = accent;
  for (const [dx, dy, r] of [
    [-0.08, -0.2, 0.05],
    [0.14, -0.26, 0.045],
    [0.24, -0.14, 0.04],
  ]) {
    ctx.beginPath();
    ctx.arc(x + s * dx, cy + s * dy, s * r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3 serpentine necks & snapping heads
  const heads: Array<{ ox: number; hx: number; hy: number; phase: number; size: number }> = [
    { ox: 0.14, hx: 0.22, hy: 0.74, phase: 2.1, size: 0.13 },
    { ox: -0.08, hx: -0.3, hy: 0.62, phase: 0.9, size: 0.13 },
    { ox: 0.02, hx: -0.05, hy: 0.84, phase: 0, size: 0.16 },
  ];

  for (const h of heads) {
    const sway = Math.sin(t / 230 + h.phase) * s * 0.04;
    const headX = x + s * h.hx + sway;
    const headY = cy - s * h.hy + Math.cos(t / 260 + h.phase) * s * 0.025;

    ctx.strokeStyle = body;
    ctx.lineWidth = Math.max(3, s * 0.11);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x + s * h.ox, cy - s * 0.32);
    ctx.quadraticCurveTo(x + s * h.hx * 0.4, cy - s * h.hy * 0.68, headX, headY);
    ctx.stroke();

    // Fungal frill collar
    ctx.strokeStyle = '#0f0a1a';
    ctx.lineWidth = Math.max(1.5, s * 0.022);
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.ellipse(headX + s * 0.04, headY + s * 0.03, s * h.size * 1.1, s * h.size * 0.7, -0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Snapping head facing left
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.roundRect(headX - s * h.size * 1.1, headY - s * h.size * 0.65, s * h.size * 1.8, s * h.size * 1.1, s * 0.04);
    ctx.fill();
    ctx.stroke();

    // Glowing eye & fangs
    ctx.fillStyle = eye;
    ctx.beginPath();
    ctx.arc(headX - s * h.size * 0.35, headY - s * h.size * 0.2, s * h.size * 0.24, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(headX - s * h.size * 0.9, headY + s * h.size * 0.42);
    ctx.lineTo(headX - s * h.size * 0.75, headY + s * h.size * 0.75);
    ctx.lineTo(headX - s * h.size * 0.6, headY + s * h.size * 0.42);
    ctx.fill();
  }

  if (crown) drawCrown(ctx, x - s * 0.05, cy - s * 0.94, s * 0.26, s * 0.14);
}

function drawAutomaton(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
  crown: boolean,
): void {
  const cy = y + Math.sin(t / 320) * s * 0.015;

  // Rotating shoulder cogwheels behind torso
  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.translate(x + dir * s * 0.32, cy - s * 0.62);
    ctx.rotate((dir * t) / 480);
    ctx.fillStyle = '#78350f';
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const rOuter = s * 0.16;
      const rInner = s * 0.11;
      ctx.lineTo(Math.cos(a) * rOuter, Math.sin(a) * rOuter);
      ctx.lineTo(Math.cos(a + 0.18) * rInner, Math.sin(a + 0.18) * rInner);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Heavy brass legs
  ctx.fillStyle = '#78350f';
  ctx.fillRect(x - s * 0.2, cy - s * 0.22, s * 0.14, s * 0.22);
  ctx.strokeRect(x - s * 0.2, cy - s * 0.22, s * 0.14, s * 0.22);
  ctx.fillRect(x + s * 0.06, cy - s * 0.22, s * 0.14, s * 0.22);
  ctx.strokeRect(x + s * 0.06, cy - s * 0.22, s * 0.14, s * 0.22);

  // Brass chassis torso
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.roundRect(x - s * 0.28, cy - s * 0.72, s * 0.56, s * 0.52, s * 0.08);
  ctx.fill();
  ctx.stroke();

  // Metronome chest window + swinging pendulum
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.roundRect(x - s * 0.15, cy - s * 0.62, s * 0.3, s * 0.32, s * 0.05);
  ctx.fill();
  ctx.stroke();

  const swing = Math.sin(t / 240) * 0.55;
  ctx.save();
  ctx.translate(x, cy - s * 0.34);
  ctx.rotate(swing);
  ctx.strokeStyle = accent;
  ctx.lineWidth = Math.max(2, s * 0.028);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -s * 0.22);
  ctx.stroke();
  ctx.fillStyle = eye;
  ctx.beginPath();
  ctx.arc(0, -s * 0.16, s * 0.04, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Heavy piston forearms
  ctx.strokeStyle = '#0f0a1a';
  ctx.lineWidth = Math.max(1.5, s * 0.024);
  for (const dir of [-1, 1]) {
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.roundRect(x + dir * s * 0.3, cy - s * 0.56, s * 0.14 * dir, s * 0.3, s * 0.04);
    ctx.fill();
    ctx.stroke();
  }

  // Helmet & glowing amber visor
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.roundRect(x - s * 0.16, cy - s * 0.9, s * 0.32, s * 0.2, s * 0.06);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(x - s * 0.12, cy - s * 0.83, s * 0.22, s * 0.07);
  ctx.fillStyle = eye;
  ctx.beginPath();
  ctx.arc(x - s * 0.03, cy - s * 0.795, s * 0.032, 0, Math.PI * 2);
  ctx.fill();

  if (crown) drawCrown(ctx, x, cy - s * 0.9, s * 0.26, s * 0.14);
}

function drawBell(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
  crown: boolean,
): void {
  const hover = Math.sin(t / 280) * s * 0.045;
  const tilt = Math.sin(t / 360) * 0.06;
  const cy = y - s * 0.08 + hover;

  ctx.save();
  ctx.translate(x, cy - s * 0.52);
  ctx.rotate(tilt);

  // Halo ring behind bell
  ctx.strokeStyle = accent;
  ctx.lineWidth = Math.max(1.8, s * 0.025);
  ctx.beginPath();
  ctx.arc(0, 0, s * 0.36, Math.PI * 0.85, Math.PI * 2.15);
  ctx.stroke();

  // Swinging iron clapper below bell mouth
  const clapperAngle = Math.sin(t / 200) * 0.25;
  ctx.save();
  ctx.rotate(clapperAngle);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = Math.max(2, s * 0.04);
  ctx.beginPath();
  ctx.moveTo(0, s * 0.22);
  ctx.lineTo(0, s * 0.42);
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(0, s * 0.42, s * 0.07, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Cathedral bronze bell body
  const grad = ctx.createLinearGradient(-s * 0.34, 0, s * 0.34, 0);
  grad.addColorStop(0, body);
  grad.addColorStop(0.45, '#b45309');
  grad.addColorStop(1, body);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(-s * 0.18, -s * 0.28);
  ctx.quadraticCurveTo(-s * 0.26, -s * 0.02, -s * 0.36, s * 0.28);
  ctx.lineTo(s * 0.36, s * 0.28);
  ctx.quadraticCurveTo(s * 0.26, -s * 0.02, s * 0.18, -s * 0.28);
  ctx.arc(0, -s * 0.28, s * 0.18, 0, Math.PI, true);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Cracked glowing rune & glaring bell eyes
  ctx.strokeStyle = accent;
  ctx.lineWidth = Math.max(1.8, s * 0.026);
  ctx.beginPath();
  ctx.moveTo(-s * 0.04, -s * 0.26);
  ctx.lineTo(-s * 0.1, -s * 0.08);
  ctx.lineTo(-s * 0.02, s * 0.08);
  ctx.stroke();

  for (const dx of [-0.1, 0.06]) {
    ctx.fillStyle = eye;
    ctx.beginPath();
    ctx.ellipse(s * dx, -s * 0.08, s * 0.045, s * 0.055, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  if (crown) drawCrown(ctx, 0, -s * 0.44, s * 0.24, s * 0.14);
  ctx.restore();
}

function drawCelestial(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
  crown: boolean,
): void {
  const hover = Math.sin(t / 300) * s * 0.05;
  const cx = x;
  const cy = y - s * 0.5 + hover;

  // Rotating orbital harmonic rings
  for (const [rx, ry, tilt] of [
    [0.46, 0.16, t / 900],
    [0.42, 0.15, -t / 700 + 1.1],
  ]) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(tilt);
    ctx.strokeStyle = accent;
    ctx.lineWidth = Math.max(1.5, s * 0.022);
    ctx.beginPath();
    ctx.ellipse(0, 0, s * rx, s * ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 4 luminous cosmic wings
  const beat = Math.sin(t / 240) * 0.12;
  for (const dir of [-1, 1]) {
    for (const row of [-1, 1]) {
      ctx.save();
      ctx.translate(cx + dir * s * 0.1, cy + row * s * 0.06);
      ctx.rotate(dir * (row * -0.25 + beat));
      ctx.fillStyle = row < 0 ? body : accent;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(dir * s * 0.36, -s * 0.22, dir * s * 0.46, s * 0.02);
      ctx.quadraticCurveTo(dir * s * 0.24, s * 0.1, 0, s * 0.04);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  // Diamond seraph core
  const grad = ctx.createRadialGradient(cx, cy, s * 0.02, cx, cy, s * 0.22);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.5, body);
  grad.addColorStop(1, accent);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(cx, cy - s * 0.28);
  ctx.lineTo(cx + s * 0.18, cy);
  ctx.lineTo(cx, cy + s * 0.32);
  ctx.lineTo(cx - s * 0.18, cy);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Radiant central eye
  ctx.fillStyle = '#0f0a1a';
  ctx.beginPath();
  ctx.ellipse(cx - s * 0.02, cy - s * 0.02, s * 0.085, s * 0.055, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = eye;
  ctx.beginPath();
  ctx.arc(cx - s * 0.03, cy - s * 0.02, s * 0.038, 0, Math.PI * 2);
  ctx.fill();

  if (crown) drawCrown(ctx, cx, cy - s * 0.3, s * 0.24, s * 0.14);
}

function drawHarpsichord(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
  crown: boolean,
): void {
  const chatter = Math.abs(Math.sin(t / 130)) * s * 0.04;
  ctx.save();
  ctx.translate(x, y - s * 0.42);

  // Tapered carved legs
  ctx.fillStyle = accent;
  for (const lx of [-0.3, -0.02, 0.28]) {
    ctx.beginPath();
    ctx.roundRect(s * lx - s * 0.03, s * 0.14, s * 0.06, s * 0.28, s * 0.02);
    ctx.fill();
    ctx.stroke();
  }

  // Open wing lid + internal golden strings
  ctx.save();
  ctx.translate(-s * 0.32, -s * 0.02);
  ctx.rotate(-0.34 - chatter * 0.01);
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(s * 0.68, -s * 0.16);
  ctx.quadraticCurveTo(s * 0.56, -s * 0.34, s * 0.24, -s * 0.26);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = Math.max(1, s * 0.014);
  for (let i = 1; i <= 5; i++) {
    ctx.beginPath();
    ctx.moveTo(s * 0.08 * i, -s * 0.03);
    ctx.lineTo(s * (0.06 + i * 0.08), -s * (0.12 + (5 - i) * 0.02));
    ctx.stroke();
  }
  ctx.restore();

  // Case body
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.roundRect(-s * 0.38, -s * 0.06, s * 0.76, s * 0.24, s * 0.04);
  ctx.fill();
  ctx.stroke();

  // Ivory & ebony keyboard teeth snapping open
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.roundRect(-s * 0.32, s * 0.02 + chatter, s * 0.56, s * 0.11, s * 0.02);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#0f172a';
  for (let i = 0; i < 6; i++) {
    if (i === 2) continue;
    ctx.fillRect(-s * 0.28 + i * s * 0.08, s * 0.02 + chatter, s * 0.045, s * 0.065);
  }

  // Glowing eyes inside open mouth
  ctx.fillStyle = eye;
  for (const dx of [-0.14, 0.06]) {
    ctx.beginPath();
    ctx.arc(s * dx, -s * 0.12, s * 0.048, 0, Math.PI * 2);
    ctx.fill();
  }

  if (crown) drawCrown(ctx, 0, -s * 0.36, s * 0.24, s * 0.14);
  ctx.restore();
}

function drawJester(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
  crown: boolean,
): void {
  const hop = Math.abs(Math.sin(t / 190)) * s * 0.08;
  const tilt = Math.sin(t / 240) * 0.09;
  ctx.save();
  ctx.translate(x, y - s * 0.36 - hop);
  ctx.rotate(tilt);

  // Motley cape & body
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-s * 0.28, s * 0.34);
  ctx.lineTo(-s * 0.14, -s * 0.08);
  ctx.lineTo(s * 0.14, -s * 0.08);
  ctx.lineTo(s * 0.28, s * 0.34);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Ruffled collar triangles
  ctx.fillStyle = accent;
  for (const dx of [-0.18, -0.06, 0.06, 0.18]) {
    ctx.beginPath();
    ctx.moveTo(s * (dx - 0.06), -s * 0.04);
    ctx.lineTo(s * dx, s * 0.06);
    ctx.lineTo(s * (dx + 0.06), -s * 0.04);
    ctx.closePath();
    ctx.fill();
  }

  // Head
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, -s * 0.2, s * 0.17, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Three-pronged jester cap with golden bells
  const horns: [number, number, number][] = [
    [-0.28, -0.42, -0.5],
    [0, -0.52, 0],
    [0.28, -0.4, 0.5],
  ];
  for (const [hx, hy, c] of horns) {
    ctx.fillStyle = c === 0 ? accent : body;
    ctx.beginPath();
    ctx.moveTo(-s * 0.08, -s * 0.28);
    ctx.quadraticCurveTo(s * c * 0.45, -s * 0.45, s * hx, s * hy);
    ctx.quadraticCurveTo(s * (hx * 0.4), -s * 0.3, s * 0.08, -s * 0.28);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(s * hx, s * hy, s * 0.045, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Mischievous glowing eyes & wide grin
  ctx.fillStyle = eye;
  for (const dx of [-0.07, 0.05]) {
    ctx.beginPath();
    ctx.ellipse(s * dx, -s * 0.21, s * 0.036, s * 0.046, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = eye;
  ctx.lineWidth = Math.max(1.5, s * 0.02);
  ctx.beginPath();
  ctx.arc(-s * 0.01, -s * 0.15, s * 0.075, 0.2, Math.PI - 0.2);
  ctx.stroke();

  if (crown) drawCrown(ctx, 0, -s * 0.48, s * 0.2, s * 0.12);
  ctx.restore();
}

function drawKnight(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
  crown: boolean,
): void {
  const breathe = Math.sin(t / 300) * s * 0.018;
  ctx.save();
  ctx.translate(x, y - s * 0.46 + breathe);

  // Tall tuning-fork halberd
  ctx.strokeStyle = accent;
  ctx.lineWidth = Math.max(2, s * 0.04);
  ctx.beginPath();
  ctx.moveTo(s * 0.34, s * 0.42);
  ctx.lineTo(s * 0.34, -s * 0.42);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(s * 0.34, -s * 0.38, s * 0.08, Math.PI, 0, true);
  ctx.stroke();

  // Plumed pauldrons & breastplate
  ctx.fillStyle = body;
  ctx.strokeStyle = '#0f172a';
  ctx.beginPath();
  ctx.roundRect(-s * 0.26, -s * 0.14, s * 0.52, s * 0.52, s * 0.12);
  ctx.fill();
  ctx.stroke();

  // Sharp-emblem tower shield
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(-s * 0.42, -s * 0.08);
  ctx.lineTo(-s * 0.1, -s * 0.08);
  ctx.lineTo(-s * 0.12, s * 0.26);
  ctx.lineTo(-s * 0.26, s * 0.4);
  ctx.lineTo(-s * 0.4, s * 0.26);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Greathelm & crest plume
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(-s * 0.04, -s * 0.38);
  ctx.quadraticCurveTo(s * 0.2, -s * 0.54, s * 0.26, -s * 0.3);
  ctx.lineTo(0, -s * 0.24);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.roundRect(-s * 0.16, -s * 0.36, s * 0.32, s * 0.26, s * 0.09);
  ctx.fill();
  ctx.stroke();

  // Narrow visor slit + ember eyes
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(-s * 0.13, -s * 0.25, s * 0.2, s * 0.05);
  ctx.fillStyle = eye;
  ctx.fillRect(-s * 0.1, -s * 0.24, s * 0.05, s * 0.03);
  ctx.fillRect(0, -s * 0.24, s * 0.05, s * 0.03);

  if (crown) drawCrown(ctx, 0, -s * 0.42, s * 0.22, s * 0.13);
  ctx.restore();
}

function drawSiren(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
  crown: boolean,
): void {
  const hover = Math.sin(t / 280) * s * 0.055;
  ctx.save();
  ctx.translate(x, y - s * 0.46 + hover);

  // Flowing aquatic / astral veil fins
  const wave = Math.sin(t / 220) * s * 0.06;
  for (const dir of [-1, 1]) {
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(dir * s * 0.06, -s * 0.1);
    ctx.quadraticCurveTo(dir * s * 0.46, -s * 0.16 + wave, dir * s * 0.42, s * 0.18);
    ctx.quadraticCurveTo(dir * s * 0.2, s * 0.26, dir * s * 0.04, s * 0.14);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Gown/tail curling like a treble clef scroll
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(-s * 0.15, -s * 0.12);
  ctx.quadraticCurveTo(-s * 0.24, s * 0.22, 0, s * 0.4);
  ctx.quadraticCurveTo(s * 0.26, s * 0.28, s * 0.15, -s * 0.12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Head & swept hair crest
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(s * 0.03, -s * 0.24, s * 0.19, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(0, -s * 0.22, s * 0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Luminous singing eyes
  ctx.fillStyle = eye;
  for (const dx of [-0.07, 0.04]) {
    ctx.beginPath();
    ctx.ellipse(s * dx, -s * 0.23, s * 0.035, s * 0.045, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  if (crown) drawCrown(ctx, 0, -s * 0.4, s * 0.22, s * 0.13);
  ctx.restore();
}

function drawToad(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
  crown: boolean,
): void {
  const croak = 0.5 + 0.5 * Math.sin(t / 230);
  ctx.save();
  ctx.translate(x, y - s * 0.28);

  // Heavy back & haunches
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.04, s * 0.42, s * 0.25, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Inflating vocal sac
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.ellipse(-s * 0.14, s * (0.1 + croak * 0.03), s * (0.19 + croak * 0.06), s * (0.12 + croak * 0.05), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Spots on back
  for (const [sx, sy, sr] of [
    [0.14, -0.05, 0.065],
    [0.24, 0.06, 0.05],
    [0.05, -0.09, 0.045],
  ]) {
    ctx.beginPath();
    ctx.arc(s * sx, s * sy, s * sr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Perched eye domes
  for (const dx of [-0.22, -0.02]) {
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(s * dx, -s * 0.16, s * 0.095, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = eye;
    ctx.beginPath();
    ctx.arc(s * dx, -s * 0.16, s * 0.06, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(s * (dx - 0.04), -s * 0.175, s * 0.075, s * 0.028);
  }

  if (crown) drawCrown(ctx, -s * 0.1, -s * 0.26, s * 0.22, s * 0.13);
  ctx.restore();
}

function drawPhoenix(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
  crown: boolean,
): void {
  const hover = Math.sin(t / 200) * s * 0.06;
  const flap = Math.sin(t / 130) * 0.35;
  ctx.save();
  ctx.translate(x, y - s * 0.48 + hover);

  // Sweeping flame wings
  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.rotate(dir * flap);
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.04);
    ctx.quadraticCurveTo(dir * s * 0.35, -s * 0.34, dir * s * 0.56, -s * 0.08);
    ctx.quadraticCurveTo(dir * s * 0.38, s * 0.08, dir * s * 0.16, s * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(dir * s * 0.14, -s * 0.02);
    ctx.quadraticCurveTo(dir * s * 0.34, -s * 0.2, dir * s * 0.46, -s * 0.05);
    ctx.quadraticCurveTo(dir * s * 0.28, s * 0.04, dir * s * 0.14, s * 0.05);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Flame tail plumes
  ctx.fillStyle = accent;
  for (const [tx, ty] of [
    [-0.08, 0.42],
    [0.06, 0.46],
    [0.18, 0.36],
  ]) {
    ctx.beginPath();
    ctx.moveTo(0, s * 0.14);
    ctx.quadraticCurveTo(s * tx * 0.7, s * 0.28, s * tx, s * ty);
    ctx.quadraticCurveTo(s * (tx + 0.06), s * 0.26, s * 0.04, s * 0.14);
    ctx.fill();
  }

  // Torso & head
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.ellipse(0, s * 0.02, s * 0.15, s * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Crown feather plumes
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(-s * 0.04, -s * 0.26);
  ctx.lineTo(s * 0.12, -s * 0.46);
  ctx.lineTo(s * 0.08, -s * 0.24);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Head & sharp beak
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(-s * 0.02, -s * 0.2, s * 0.13, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#fbbf24';
  ctx.beginPath();
  ctx.moveTo(-s * 0.12, -s * 0.22);
  ctx.lineTo(-s * 0.26, -s * 0.16);
  ctx.lineTo(-s * 0.11, -s * 0.13);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = eye;
  ctx.beginPath();
  ctx.arc(-s * 0.06, -s * 0.21, s * 0.036, 0, Math.PI * 2);
  ctx.fill();

  if (crown) drawCrown(ctx, 0, -s * 0.36, s * 0.2, s * 0.12);
  ctx.restore();
}

function drawSwarm(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
): void {
  const bugs = [
    [0, -0.5, 0.11, 0],
    [-0.22, -0.62, 0.08, 1.3],
    [0.24, -0.56, 0.085, 2.4],
    [-0.16, -0.34, 0.075, 3.5],
    [0.18, -0.32, 0.08, 4.7],
    [0.02, -0.72, 0.07, 5.6],
  ] as const;
  for (const [bx, by, r, phase] of bugs) {
    const px = x + s * bx + Math.sin(t * 0.008 + phase) * s * 0.05;
    const py = y + s * by + Math.cos(t * 0.01 + phase) * s * 0.05;
    const wing = Math.sin(t * 0.045 + phase) * s * 0.06;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.ellipse(px - s * 0.04, py - s * 0.05 + wing * 0.4, s * 0.06, s * 0.03, -0.5, 0, Math.PI * 2);
    ctx.ellipse(px + s * 0.05, py - s * 0.05 - wing * 0.4, s * 0.06, s * 0.03, 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.ellipse(px, py, s * r, s * r * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = eye;
    ctx.beginPath();
    ctx.arc(px - s * r * 0.4, py - s * 0.01, s * r * 0.24, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawWyrm(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
  crown: boolean,
): void {
  const sway = Math.sin(t / 240) * s * 0.04;
  // Coiled serpentine body segments
  for (let i = 4; i >= 0; i--) {
    const segX = x + (i - 2) * s * 0.12 + Math.sin(t / 210 + i * 0.9) * s * 0.05;
    const segY = y - s * 0.14 - i * s * 0.14;
    const r = s * (0.11 + (4 - i) * 0.016);
    ctx.fillStyle = i % 2 === 0 ? body : accent;
    ctx.beginPath();
    ctx.arc(segX, segY, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  const hx = x - s * 0.06 + sway;
  const hy = y - s * 0.76;
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.ellipse(hx, hy, s * 0.16, s * 0.12, -0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Horns & whiskers
  ctx.strokeStyle = accent;
  ctx.beginPath();
  ctx.moveTo(hx + s * 0.04, hy - s * 0.1);
  ctx.lineTo(hx + s * 0.16, hy - s * 0.24);
  ctx.moveTo(hx - s * 0.14, hy + s * 0.04);
  ctx.quadraticCurveTo(hx - s * 0.28, hy + s * 0.1, hx - s * 0.34, hy + s * 0.02);
  ctx.stroke();
  ctx.fillStyle = eye;
  ctx.beginPath();
  ctx.arc(hx - s * 0.06, hy - s * 0.02, s * 0.036, 0, Math.PI * 2);
  ctx.fill();
  if (crown) drawCrown(ctx, hx, hy - s * 0.14, s * 0.22, s * 0.13);
}

function drawMonk(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
): void {
  const hover = Math.sin(t / 320) * s * 0.045;
  const cy = y - s * 0.42 + hover;
  // Floating prayer beads aura
  for (let i = 0; i < 5; i++) {
    const ang = t * 0.002 + (i * Math.PI * 2) / 5;
    const bx = x + Math.cos(ang) * s * 0.34;
    const by = cy - s * 0.06 + Math.sin(ang) * s * 0.12;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(bx, by, s * 0.038, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  // Robe
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(x - s * 0.28, cy + s * 0.28);
  ctx.quadraticCurveTo(x, cy + s * 0.36, x + s * 0.28, cy + s * 0.28);
  ctx.lineTo(x + s * 0.14, cy - s * 0.14);
  ctx.lineTo(x - s * 0.14, cy - s * 0.14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Hood & glowing eyes
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(x, cy - s * 0.22, s * 0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#0f0a1a';
  ctx.beginPath();
  ctx.arc(x - s * 0.02, cy - s * 0.22, s * 0.095, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = eye;
  ctx.beginPath();
  ctx.arc(x - s * 0.055, cy - s * 0.22, s * 0.024, 0, Math.PI * 2);
  ctx.arc(x + s * 0.015, cy - s * 0.22, s * 0.024, 0, Math.PI * 2);
  ctx.fill();
}

function drawMirage(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
): void {
  const wave = Math.sin(t / 220) * s * 0.05;
  // Swirling sand funnel
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(x - s * 0.04, y - s * 0.04);
  ctx.quadraticCurveTo(x - s * 0.26 + wave, y - s * 0.36, x - s * 0.22, y - s * 0.68);
  ctx.lineTo(x + s * 0.22, y - s * 0.68);
  ctx.quadraticCurveTo(x + s * 0.26 - wave, y - s * 0.36, x + s * 0.04, y - s * 0.04);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Crescent crown & shimmering rings
  ctx.strokeStyle = accent;
  ctx.beginPath();
  ctx.ellipse(x + wave * 0.5, y - s * 0.34, s * 0.24, s * 0.06, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(x, y - s * 0.72, s * 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = eye;
  ctx.beginPath();
  ctx.arc(x - s * 0.05, y - s * 0.72, s * 0.032, 0, Math.PI * 2);
  ctx.arc(x + s * 0.04, y - s * 0.72, s * 0.032, 0, Math.PI * 2);
  ctx.fill();
}

function drawAberration(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
): void {
  const hover = Math.sin(t / 250) * s * 0.04;
  const cy = y - s * 0.5 + hover;
  // Writhing void tentacles
  ctx.strokeStyle = body;
  ctx.lineWidth = Math.max(2, s * 0.05);
  for (let i = -2; i <= 2; i++) {
    const sway = Math.sin(t / 190 + i * 1.1) * s * 0.08;
    ctx.beginPath();
    ctx.moveTo(x + i * s * 0.07, cy + s * 0.12);
    ctx.quadraticCurveTo(x + i * s * 0.12 + sway, cy + s * 0.28, x + i * s * 0.15 - sway, y - s * 0.04);
    ctx.stroke();
  }
  ctx.lineWidth = Math.max(1.5, s * 0.025);
  ctx.strokeStyle = accent;
  // Central eldritch eye-orb
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(x, cy, s * 0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = eye;
  ctx.beginPath();
  ctx.ellipse(x, cy, s * 0.11, s * 0.075, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0f0a1a';
  ctx.beginPath();
  ctx.ellipse(x, cy, s * 0.03, s * 0.065, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawCrystal(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
): void {
  const hover = Math.sin(t / 280) * s * 0.04;
  const cy = y - s * 0.48 + hover;
  // Symmetrical twin floating prisms
  for (const dir of [-1, 1]) {
    const px = x + dir * s * 0.16;
    const py = cy + dir * Math.sin(t / 350) * s * 0.03;
    ctx.fillStyle = dir < 0 ? body : accent;
    ctx.beginPath();
    ctx.moveTo(px, py - s * 0.28);
    ctx.lineTo(px + s * 0.12, py);
    ctx.lineTo(px, py + s * 0.28);
    ctx.lineTo(px - s * 0.12, py);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = eye;
    ctx.beginPath();
    ctx.arc(px, py - s * 0.04, s * 0.035, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawOgre(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
): void {
  const breathe = Math.sin(t / 300) * s * 0.02;
  // Giant brute torso
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.roundRect(x - s * 0.28, y - s * 0.64 + breathe, s * 0.56, s * 0.54, s * 0.14);
  ctx.fill();
  ctx.stroke();
  // Keyboard-studded club
  ctx.save();
  ctx.translate(x - s * 0.28, y - s * 0.36);
  ctx.rotate(-0.4 + Math.sin(t / 280) * 0.08);
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.roundRect(-s * 0.08, -s * 0.34, s * 0.16, s * 0.38, s * 0.05);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  // Head & tusks
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(x, y - s * 0.72 + breathe, s * 0.17, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fef3c7';
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(x + dir * s * 0.06, y - s * 0.64 + breathe);
    ctx.lineTo(x + dir * s * 0.1, y - s * 0.71 + breathe);
    ctx.lineTo(x + dir * s * 0.13, y - s * 0.64 + breathe);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = eye;
  ctx.beginPath();
  ctx.arc(x - s * 0.06, y - s * 0.74 + breathe, s * 0.032, 0, Math.PI * 2);
  ctx.arc(x + s * 0.05, y - s * 0.74 + breathe, s * 0.032, 0, Math.PI * 2);
  ctx.fill();
}

function drawGargoyle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  t: number,
  body: string,
  accent: string,
  eye: string,
): void {
  const flap = Math.sin(t / 240) * 0.12;
  // Stone wings
  for (const dir of [-1, 1]) {
    ctx.save();
    ctx.translate(x + dir * s * 0.14, y - s * 0.48);
    ctx.rotate(dir * flap);
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(dir * s * 0.34, -s * 0.22);
    ctx.lineTo(dir * s * 0.26, s * 0.08);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  // Crouching stone body & horned head
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.roundRect(x - s * 0.2, y - s * 0.56, s * 0.4, s * 0.48, s * 0.1);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y - s * 0.64, s * 0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Horns
  ctx.fillStyle = accent;
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(x + dir * s * 0.08, y - s * 0.74);
    ctx.lineTo(x + dir * s * 0.18, y - s * 0.9);
    ctx.lineTo(x + dir * s * 0.14, y - s * 0.7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = eye;
  ctx.beginPath();
  ctx.arc(x - s * 0.055, y - s * 0.65, s * 0.032, 0, Math.PI * 2);
  ctx.arc(x + s * 0.055, y - s * 0.65, s * 0.032, 0, Math.PI * 2);
  ctx.fill();
}
