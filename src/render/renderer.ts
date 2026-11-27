import type { DifficultySettings } from '../music/difficulty';
import { BEATS_PER_BAR, type StaffNote } from '../music/generator';
import {
  type Alter,
  type Clef,
  describeKeySignature,
  diatonicIndex,
  isBlackKey,
  keySignaturePositions,
  ledgerLines,
  midiLabel,
  pitchFromDiatonic,
  pitchLabel,
  pitchToMidi,
  spellMidi,
  staffPosition,
} from '../music/theory';
import type { IntentKind } from '../dungeon/monsters';
import type { EventState, GameSession, Judgment, SessionEvent } from '../game/session';
import type { InputHub } from '../input/inputHub';
import { GLYPH, drawGlyph } from './glyphs';
import { noteheadXOffsets } from './miniStaff';

export interface CombatHudSnapshot {
  heroHp: number;
  heroMaxHp: number;
  heroShield: number;
  monsterName: string;
  monsterHp: number;
  monsterMaxHp: number;
  monsterShield: number;
  intentKind: IntentKind;
  intentName: string;
  intentDamage: number;
  intentHits: number;
  intentAmount: number;
  attackProgress: number;
  windingUp: boolean;
  enrage: number;
  adaptation: number;
  missPenalty: number;
}

export interface RenderOptions {
  noteNames: 'never' | 'mistakes' | 'always';
  keyHints: boolean;
  showPiano: boolean;
  zoom: number;
  pianoRange: [number, number];
  /** Height reserved at the top for the DOM HUD. */
  hudHeight: number;
  /** Horizontal margin on the left side of the score (e.g. for the Hero on a unified battle canvas). */
  leftInset?: number;
  /** Horizontal margin on the right side of the score (e.g. for the Monster throwing notes). */
  rightInset?: number;
  /** Optional accent color drawn along the right edge of the parchment where notes spawn from the monster. */
  monsterAccent?: string;
  /** Suppresses the default floating beat numbers on the score (e.g. when Battle countdown owns it). */
  hideCanvasCountIn?: boolean;
  /** Keeps upcoming notes hidden behind atmospheric fog until staging completes. */
  fogNotes?: boolean;
  /** Live combat metrics drawn directly around the play zone for effortless focus. */
  combatHud?: () => CombatHudSnapshot;
}

const COLOR = {
  paper: '#fbf7ee',
  staff: '#4d4963',
  ink: '#1f1c2e',
  target: '#2563eb',
  perfect: '#0f9f6e',
  great: '#1d8fb0',
  good: '#7d8f2a',
  miss: '#d93b30',
  gold: '#f5b301',
} as const;

const JUDGMENT_COLOR: Record<Judgment, string> = {
  perfect: COLOR.perfect,
  great: COLOR.great,
  good: COLOR.good,
  miss: COLOR.miss,
};

const JUDGMENT_TEXT: Record<Judgment, string> = { perfect: 'PERFECT', great: 'GREAT', good: 'GOOD', miss: 'MISS' };

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface StaffGeometry {
  clef: Clef;
  top: number;
  bottom: number;
}

interface PianoKey {
  midi: number;
  rect: Rect;
  black: boolean;
}

interface Layout {
  paper: Rect;
  /** Staff space (distance between two staff lines) in CSS px. */
  s: number;
  staves: StaffGeometry[];
  clefX: number;
  keySigX: number;
  timeSigX: number;
  headerRight: number;
  hitX: number;
  pxPerBeat: number;
  piano: Rect | null;
  keys: PianoKey[];
  rightFadeGrad: CanvasGradient;
  hitLineGrad: CanvasGradient;
  flowHitLineGrad: CanvasGradient;
}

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
  /** Big centered banner with a pop-in scale animation. */
  banner: boolean;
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

interface Ghost {
  midi: number;
  clef: Clef;
  beat: number;
  life: number;
  maxLife: number;
}

type BeamRole = { role: 'none' | 'flag' } | { role: 'first' | 'second'; partner: EventState };

/** Keyboard range to draw: covers the difficulty's notes, at least three octaves, whole octaves from C. */
export function pianoRangeFor(settings: DifficultySettings): [number, number] {
  const [minMidi, maxMidi] = settings.keyboardRange ?? [21, 108];
  const ranges =
    settings.clefMode === 'grand'
      ? [settings.trebleRange, settings.bassRange]
      : [settings.clefMode === 'treble' ? settings.trebleRange : settings.bassRange];
  const lowest = Math.min(...ranges.map((r) => pitchToMidi(pitchFromDiatonic(r[0])))) - 1;
  const highest = Math.max(...ranges.map((r) => pitchToMidi(pitchFromDiatonic(r[1])))) + 1;
  const center = (lowest + highest) / 2;
  let low = Math.max(minMidi, Math.floor(lowest / 12) * 12);
  let high = Math.min(maxMidi, Math.ceil(highest / 12) * 12);
  // Grow on whichever side keeps the music closest to the middle of the keyboard.
  while (high - low < 36 && (low > minMidi || high < maxMidi)) {
    if (low > minMidi && (center - low < high - center || high >= maxMidi)) low = Math.max(minMidi, low - 12);
    else if (high < maxMidi) high = Math.min(maxMidi, high + 12);
    else break;
  }
  return [Math.max(minMidi, low), Math.min(maxMidi, high)];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Draws the scrolling score, hit line, effects and on-screen piano onto a canvas. */
export class GameRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private width = 0;
  private height = 0;
  private dpr = 1;
  private layout!: Layout;
  private particles: Particle[] = [];
  private texts: FloatingText[] = [];
  private rings: Ring[] = [];
  private ghosts: Ghost[] = [];
  private shake = 0;
  private hitPulse = 0;
  private beatPulse = 0;
  private clock = 0;
  private fogAlpha = 0;
  private fogClearedAt: number | null = null;
  private readonly keyFlash = new Map<number, { color: string; time: number }>();
  private readonly pointerKeys = new Map<number, number>();
  private readonly resizeObserver: ResizeObserver;
  private readonly unsubscribe: () => void;
  private readonly unsubscribeHub: () => void;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly session: GameSession,
    private readonly hub: InputHub,
    private readonly options: RenderOptions,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available');
    this.ctx = ctx;
    this.fogAlpha = options.fogNotes ? 1 : 0;
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();
    this.unsubscribe = session.on((event) => this.onSessionEvent(event));
    // Subscribed before the game controller, so a fresh press clears the old colour before it is judged.
    this.unsubscribeHub = hub.subscribe({ noteOn: (e) => this.keyFlash.delete(e.midi) });
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerUp);
  }

  destroy(): void {
    this.resizeObserver.disconnect();
    this.unsubscribe();
    this.unsubscribeHub();
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerUp);
    for (const midi of this.pointerKeys.values()) this.hub.noteOff(midi, 'pointer');
    this.pointerKeys.clear();
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.width = Math.max(1, rect.width);
    this.height = Math.max(1, rect.height);
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.layout = this.computeLayout();
  }

  get paperRect(): Rect {
    return this.layout.paper;
  }

  get rightEdgeBeat(): number {
    return this.session.beat + (this.layout.paper.x + this.layout.paper.w - this.layout.hitX) / this.layout.pxPerBeat;
  }

  private computeLayout(): Layout {
    const grand = this.session.source.clefs.length === 2;
    const margin = 12;
    const pianoH = this.options.showPiano ? clamp(this.height * 0.17, 56, 120) : 0;
    const top = this.options.hudHeight;
    const available = Math.max(80, this.height - top - pianoH - margin - (pianoH ? 10 : 0));
    const units = grand ? 25 : 15;
    const s = clamp(available / units, 6, grand ? 22 : 26);
    // Trim the paper to the music so the staff isn't lost in a sea of cream on tall screens.
    const paperH = Math.min(available, s * (units + 2));
    const leftX = this.options.leftInset ?? margin;
    const rightPad = this.options.rightInset ?? margin;
    const paper: Rect = {
      x: leftX,
      y: top + (available - paperH) / 2,
      w: Math.max(240, this.width - leftX - rightPad),
      h: paperH,
    };
    const mid = paper.y + paper.h / 2;
    const staves: StaffGeometry[] = grand
      ? [
          { clef: 'treble', top: mid - 7.5 * s, bottom: mid - 3.5 * s },
          { clef: 'bass', top: mid + 3.5 * s, bottom: mid + 7.5 * s },
        ]
      : [{ clef: this.session.source.clefs[0], top: mid - 2 * s, bottom: mid + 2 * s }];
    const clefX = paper.x + 1.4 * s;
    const keySigX = clefX + 3.4 * s;
    const keyCount = Math.abs(this.session.source.key.fifths);
    const timeSigX = keySigX + keyCount * 1.05 * s + (keyCount ? 0.7 * s : 0);
    const headerRight = timeSigX + 2.4 * s;
    const hitX = headerRight + 3.6 * s;
    const pxPerBeat = clamp(s * 7, 48, 160) * this.options.zoom;
    const piano: Rect | null = pianoH
      ? { x: margin, y: this.height - pianoH - margin / 2, w: this.width - margin * 2, h: pianoH }
      : null;
    const right = paper.x + paper.w;
    const rightFadeGrad = this.ctx.createLinearGradient(right - 4 * s, 0, right, 0);
    rightFadeGrad.addColorStop(0, 'rgba(251, 247, 238, 0)');
    rightFadeGrad.addColorStop(1, 'rgba(251, 247, 238, 1)');

    const hitSpan = s * 1.15;
    const makeHitGrad = (rgb: string) => {
      const grad = this.ctx.createLinearGradient(hitX - hitSpan, 0, hitX + hitSpan, 0);
      grad.addColorStop(0, `rgba(${rgb}, 0)`);
      grad.addColorStop(0.5, `rgba(${rgb}, 1)`);
      grad.addColorStop(1, `rgba(${rgb}, 0)`);
      return grad;
    };
    return {
      paper,
      s,
      staves,
      clefX,
      keySigX,
      timeSigX,
      headerRight,
      hitX,
      pxPerBeat,
      piano,
      keys: piano ? this.layoutKeys(piano) : [],
      rightFadeGrad,
      hitLineGrad: makeHitGrad('37, 99, 235'),
      flowHitLineGrad: makeHitGrad('245, 179, 1'),
    };
  }

  private layoutKeys(piano: Rect): PianoKey[] {
    const [low, high] = this.options.pianoRange;
    const whites: number[] = [];
    for (let m = low; m <= high; m++) if (!isBlackKey(m)) whites.push(m);
    const kw = piano.w / whites.length;
    const keys: PianoKey[] = whites.map((midi, i) => ({
      midi,
      black: false,
      rect: { x: piano.x + i * kw, y: piano.y, w: kw, h: piano.h },
    }));
    const bw = kw * 0.6;
    for (let m = low; m <= high; m++) {
      if (!isBlackKey(m)) continue;
      const leftWhite = whites.indexOf(m - 1);
      if (leftWhite < 0) continue;
      keys.push({ midi: m, black: true, rect: { x: piano.x + (leftWhite + 1) * kw - bw / 2, y: piano.y, w: bw, h: piano.h * 0.62 } });
    }
    return keys;
  }

  // ---------------------------------------------------------------------------
  // Geometry helpers
  // ---------------------------------------------------------------------------

  private staff(clef: Clef): StaffGeometry {
    return this.layout.staves.find((st) => st.clef === clef) ?? this.layout.staves[0];
  }

  private yOf(clef: Clef, position: number): number {
    return this.staff(clef).bottom - (position * this.layout.s) / 2;
  }

  private xOf(beat: number): number {
    return this.layout.hitX + (beat - this.session.beat) * this.layout.pxPerBeat;
  }

  private positionOf(note: StaffNote): number {
    return staffPosition(diatonicIndex(note.pitch), note.clef);
  }

  private get systemTop(): number {
    return this.layout.staves[0].top;
  }

  private get systemBottom(): number {
    return this.layout.staves[this.layout.staves.length - 1].bottom;
  }

  // ---------------------------------------------------------------------------
  // Session feedback -> effects
  // ---------------------------------------------------------------------------

  private onSessionEvent(event: SessionEvent): void {
    const L = this.layout;
    const s = L.s;
    switch (event.type) {
      case 'hit': {
        const x = this.xOf(event.state.event.beat);
        const color = event.smallError ? '#d97706' : JUDGMENT_COLOR[event.judgment];
        const particleCount = event.smallError ? 6 : event.judgment === 'perfect' ? 16 : 10;
        for (const note of event.state.event.notes) {
          const y = this.yOf(note.clef, this.positionOf(note));
          this.burst(x, y, color, particleCount);
          this.rings.push({ x, y, r: s * 0.6, vr: s * 9, life: 380, maxLife: 380, color });
          this.keyFlash.set(note.midi, { color, time: this.clock });
        }
        let label = event.smallError
          ? event.smallError === 'accidental'
            ? 'ACCIDENTAL'
            : 'OCTAVE'
          : JUDGMENT_TEXT[event.judgment];
        if (!event.smallError && this.session.config.mode === 'tempo' && event.judgment !== 'perfect' && event.state.offsets.length > 0) {
          const mean = event.state.offsets.reduce((sum, o) => sum + o, 0) / event.state.offsets.length;
          if (Math.abs(mean) > this.session.windows.perfect) {
            label += mean < 0 ? ' · EARLY' : ' · LATE';
          }
        }
        this.texts.push(this.floatText(label, L.hitX, this.systemTop - 2.6 * s, color, s * 1.25));
        this.texts.push(this.floatText(`+${event.points}`, L.hitX + 4.2 * s, this.systemTop - 2.4 * s, '#6b5cff', s * 0.95));
        this.hitPulse = 1;
        break;
      }
      case 'partial': {
        const note = event.state.event.notes.find((n) => n.midi === event.midi) ?? event.state.event.notes[0];
        const x = this.xOf(event.state.event.beat);
        const y = this.yOf(note.clef, this.positionOf(note));
        this.rings.push({ x, y, r: s * 0.5, vr: s * 6, life: 260, maxLife: 260, color: COLOR.perfect });
        this.keyFlash.set(event.midi, { color: COLOR.perfect, time: this.clock });
        break;
      }
      case 'miss': {
        this.texts.push(this.floatText('MISS', L.hitX, this.systemTop - 2.6 * s, COLOR.miss, s * 1.25));
        this.shake = 7;
        break;
      }
      case 'wrong': {
        this.keyFlash.set(event.midi, { color: COLOR.miss, time: this.clock });
        this.shake = Math.max(this.shake, 4);
        const preferFlats = this.session.source.key.fifths < 0;
        this.texts.push(
          this.floatText(`✗ ${pitchLabel(spellMidi(event.midi, preferFlats))}`, L.hitX, this.systemBottom + 3.4 * s, COLOR.miss, s * 1.05),
        );
        const target = event.target;
        let clef: Clef = this.session.source.clefs.length === 2 ? (event.midi >= 60 ? 'treble' : 'bass') : this.session.source.clefs[0];
        if (target && target.event.notes.length) {
          const closest = target.event.notes.reduce((a, b) => (Math.abs(a.midi - event.midi) <= Math.abs(b.midi - event.midi) ? a : b));
          clef = closest.clef;
        }
        const beat = target ? target.event.beat : this.session.beat;
        this.ghosts.push({ midi: event.midi, clef, beat, life: 900, maxLife: 900 });
        break;
      }
      case 'combo': {
        this.texts.push(this.banner(`${event.combo} COMBO!`, '#7c3aed'));
        break;
      }
      case 'flowReady': {
        this.texts.push(this.floatText('FLOW READY — press the pedal!', L.hitX + 10 * s, this.systemTop - 2.6 * s, '#b7791f', s * 1.0));
        break;
      }
      case 'flowStart': {
        this.texts.push(this.banner('FLOW ×2', '#d97706'));
        const cy = (this.systemTop + this.systemBottom) / 2;
        for (let i = 0; i < 3; i++) {
          this.rings.push({ x: L.hitX, y: cy, r: s * (1 + i), vr: s * (30 + i * 12), life: 700, maxLife: 700, color: COLOR.gold });
        }
        this.burst(L.hitX, cy, COLOR.gold, 40);
        break;
      }
      case 'tempo': {
        this.texts.push(this.banner(`TEMPO UP · ${event.bpm} BPM`, '#dc2626'));
        break;
      }
      case 'tick': {
        this.beatPulse = event.beat % BEATS_PER_BAR === 0 ? 1 : 0.6;
        break;
      }
      default:
        break;
    }
  }

  private floatText(text: string, x: number, y: number, color: string, size: number): FloatingText {
    return { text, x, y, vy: -0.03, life: 800, maxLife: 800, color, size, banner: false };
  }

  private banner(text: string, color: string): FloatingText {
    const L = this.layout;
    return {
      text,
      x: L.paper.x + L.paper.w / 2,
      y: (this.systemTop + this.systemBottom) / 2,
      vy: 0,
      life: 1300,
      maxLife: 1300,
      color,
      size: L.s * 3,
      banner: true,
    };
  }

  private burst(x: number, y: number, color: string, count: number): void {
    const s = this.layout.s;
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = (0.05 + Math.random() * 0.25) * s * 0.1;
      const life = 350 + Math.random() * 400;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 0.05 * s * 0.1,
        life,
        maxLife: life,
        color,
        size: s * (0.12 + Math.random() * 0.22),
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Frame
  // ---------------------------------------------------------------------------

  frame(dtMs: number): void {
    this.clock += dtMs;
    if (this.options.fogNotes) {
      this.fogAlpha = 1;
      this.fogClearedAt = null;
    } else if (this.fogAlpha > 0) {
      if (this.fogClearedAt === null) this.fogClearedAt = this.clock;
      this.fogAlpha = Math.max(0, this.fogAlpha - dtMs / 480);
    }
    this.updateEffects(dtMs);
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.save();
    if (this.shake > 0.2) ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    this.drawPaper();
    ctx.save();
    this.paperPath();
    ctx.clip();
    this.drawStaffLines(this.layout.paper.x, this.layout.paper.x + this.layout.paper.w);
    this.drawHitLine();
    this.drawMonsterCastEdge();
    const neededAhead = Math.ceil(this.rightEdgeBeat - this.session.beat + 2);
    if (neededAhead > 8) this.session.ensureLookahead(neededAhead);
    this.drawMusic();
    if (this.fogAlpha > 0.005) this.drawFog();
    this.drawHeader();
    this.drawCombatFocusHud();
    this.drawEffects();
    this.drawCountIn();
    ctx.restore();
    ctx.restore();
    this.drawBanners();
    if (this.layout.piano) this.drawPiano(this.layout.piano);
  }

  private compactAlive<T extends { life: number }>(items: T[]): void {
    let write = 0;
    for (let i = 0; i < items.length; i++) {
      if (items[i].life > 0) items[write++] = items[i];
    }
    items.length = write;
  }

  private updateEffects(dt: number): void {
    const gravity = this.layout.s * 0.0009;
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += gravity * dt;
    }
    this.compactAlive(this.particles);
    for (const t of this.texts) {
      t.life -= dt;
      t.y += t.vy * dt;
    }
    this.compactAlive(this.texts);
    for (const r of this.rings) {
      r.life -= dt;
      r.r += (r.vr * dt) / 1000;
    }
    this.compactAlive(this.rings);
    for (const g of this.ghosts) g.life -= dt;
    this.compactAlive(this.ghosts);
    this.shake *= Math.pow(0.0025, dt / 1000);
    this.hitPulse *= Math.pow(0.004, dt / 1000);
    this.beatPulse *= Math.pow(0.002, dt / 1000);
  }

  private paperPath(): void {
    const { x, y, w, h } = this.layout.paper;
    this.ctx.beginPath();
    this.ctx.roundRect(x, y, w, h, 14);
  }

  private drawPaper(): void {
    const ctx = this.ctx;
    ctx.save();
    if (this.session.flowActive) {
      ctx.shadowColor = `rgba(245, 179, 1, ${0.55 + 0.25 * Math.sin(this.clock / 120)})`;
      ctx.shadowBlur = 34;
    } else {
      ctx.shadowColor = 'rgba(0,0,0,0.35)';
      ctx.shadowBlur = 24;
    }
    ctx.shadowOffsetY = 6;
    this.paperPath();
    ctx.fillStyle = COLOR.paper;
    ctx.fill();
    ctx.restore();
    if (this.session.flowActive) {
      ctx.save();
      this.paperPath();
      ctx.lineWidth = 3;
      ctx.strokeStyle = COLOR.gold;
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawMonsterCastEdge(): void {
    const accent = this.options.monsterAccent;
    if (!accent || this.options.fogNotes) return;
    const { x, y, w, h } = this.layout.paper;
    const s = this.layout.s;
    const edgeW = Math.min(2.6 * s, w * 0.25);
    const startX = x + w - edgeW;
    const ctx = this.ctx;
    ctx.save();
    const grad = ctx.createLinearGradient(startX, 0, x + w, 0);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    grad.addColorStop(1, accent);
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = grad;
    ctx.fillRect(startX, y, edgeW, h);
    ctx.restore();
  }

  private drawStaffLines(fromX: number, toX: number): void {
    const ctx = this.ctx;
    const s = this.layout.s;
    ctx.strokeStyle = COLOR.staff;
    ctx.lineWidth = Math.max(1, s * 0.08);
    ctx.beginPath();
    for (const staff of this.layout.staves) {
      for (let i = 0; i < 5; i++) {
        const y = Math.round(staff.top + i * s) + 0.5;
        ctx.moveTo(Math.max(fromX, this.layout.paper.x + 0.8 * s), y);
        ctx.lineTo(Math.min(toX, this.layout.paper.x + this.layout.paper.w - 0.8 * s), y);
      }
    }
    ctx.stroke();
  }

  private drawHitLine(): void {
    const ctx = this.ctx;
    const L = this.layout;
    const s = L.s;
    const top = this.systemTop - 3.2 * s;
    const bottom = this.systemBottom + 3.2 * s;
    const flow = this.session.flowActive;
    const pulse = Math.max(this.hitPulse, this.beatPulse * 0.6);
    const rgb = flow ? '245, 179, 1' : '37, 99, 235';
    const halfWidth = s * (0.9 + pulse * 0.35);
    ctx.save();
    ctx.globalAlpha = 0.12 + pulse * 0.2;
    ctx.fillStyle = flow ? L.flowHitLineGrad : L.hitLineGrad;
    ctx.fillRect(L.hitX - halfWidth, top, halfWidth * 2, bottom - top);
    ctx.restore();
    ctx.strokeStyle = `rgba(${rgb}, ${0.45 + pulse * 0.4})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(L.hitX, top);
    ctx.lineTo(L.hitX, bottom);
    ctx.stroke();
  }

  private drawMusic(): void {
    const ctx = this.ctx;
    const L = this.layout;
    const s = L.s;
    const left = L.headerRight;
    const right = L.paper.x + L.paper.w;
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, L.paper.y, right - left, L.paper.h);
    ctx.clip();

    // Barlines
    const beatAtLeft = this.session.beat - (L.hitX - left) / L.pxPerBeat;
    const beatAtRight = this.session.beat + (right - L.hitX) / L.pxPerBeat;
    const totalBars = this.session.config.bars;
    const barOffset = Math.min(0.36 * L.pxPerBeat, 2.6 * s);
    ctx.strokeStyle = COLOR.staff;
    for (let bar = Math.max(1, Math.floor(beatAtLeft / BEATS_PER_BAR)); bar * BEATS_PER_BAR <= beatAtRight + 1; bar++) {
      if (totalBars !== null && bar > totalBars) break;
      const final = totalBars !== null && bar === totalBars;
      const x = this.xOf(bar * BEATS_PER_BAR) - (final ? 0 : barOffset);
      ctx.lineWidth = Math.max(1, s * 0.1);
      ctx.beginPath();
      ctx.moveTo(x, this.systemTop);
      ctx.lineTo(x, this.systemBottom);
      ctx.stroke();
      if (final) {
        ctx.lineWidth = s * 0.45;
        ctx.beginPath();
        ctx.moveTo(x + s * 0.6, this.systemTop);
        ctx.lineTo(x + s * 0.6, this.systemBottom);
        ctx.stroke();
      }
    }

    // Notes
    const events = this.session.events;
    for (let i = Math.max(0, this.session.firstPendingIndex - 48); i < events.length; i++) {
      const x = this.xOf(events[i].event.beat);
      if (x > right + 3 * s) break;
      if (x < left - L.pxPerBeat) continue;
      this.drawEvent(events[i], i, x);
    }
    this.drawGhosts();
    ctx.restore();

    // Fade notes in at the right edge.
    ctx.fillStyle = L.rightFadeGrad;
    ctx.fillRect(right - 4 * s, L.paper.y, 4 * s, L.paper.h);
  }

  private noteColor(state: EventState, note: StaffNote, isTarget: boolean): string {
    if (state.status === 'hit' && state.judgment) return JUDGMENT_COLOR[state.judgment];
    if (state.status === 'missed') return COLOR.miss;
    if (state.matched.has(note.midi)) return COLOR.perfect;
    if (state.lastMistakeMs !== null && this.session.timeMs - state.lastMistakeMs < 350) return COLOR.miss;
    if (state.event.finishing) return isTarget ? '#f59e0b' : '#d97706';
    return isTarget ? COLOR.target : COLOR.ink;
  }

  private eventColor(state: EventState, isTarget: boolean): string {
    if (state.status === 'hit' && state.judgment) return JUDGMENT_COLOR[state.judgment];
    if (state.status === 'missed') return COLOR.miss;
    if (state.event.finishing) return isTarget ? '#f59e0b' : '#d97706';
    return isTarget ? COLOR.target : COLOR.ink;
  }

  private beamRole(index: number, clef: Clef): BeamRole {
    const events = this.session.events;
    const event = events[index].event;
    if (event.grace || event.duration !== 0.5) return { role: 'none' };
    const hasClef = (state: EventState) => state.event.notes.some((n) => n.clef === clef);
    if (event.beat % 1 === 0) {
      const next = events[index + 1];
      if (next && next.event.duration === 0.5 && next.event.beat === event.beat + 0.5 && hasClef(next)) {
        return { role: 'first', partner: next };
      }
    } else {
      const previous = events[index - 1];
      if (previous && previous.event.duration === 0.5 && previous.event.beat === event.beat - 0.5 && hasClef(previous)) {
        return { role: 'second', partner: previous };
      }
    }
    return { role: 'flag' };
  }

  private stemUp(positions: number[]): boolean {
    return 4 - Math.min(...positions) > Math.max(...positions) - 4;
  }

  private eventStemUp(index: number, clef: Clef, positions: number[]): boolean {
    const beam = this.beamRole(index, clef);
    if (beam.role === 'first' || beam.role === 'second') {
      const partnerPositions = beam.partner.event.notes.filter((n) => n.clef === clef).map((n) => this.positionOf(n));
      return this.stemUp([...positions, ...partnerPositions]);
    }
    return this.stemUp(positions);
  }

  /** Natural stem end (y) for a chord: 3.5 spaces from the outermost note, reaching at least the middle line. */
  private stemEnd(clef: Clef, positions: number[], up: boolean): number {
    const s = this.layout.s;
    const middle = this.yOf(clef, 4);
    return up
      ? Math.min(this.yOf(clef, Math.max(...positions)) - 3.5 * s, middle)
      : Math.max(this.yOf(clef, Math.min(...positions)) + 3.5 * s, middle);
  }

  private drawEvent(state: EventState, index: number, x: number): void {
    const ctx = this.ctx;
    const s = this.layout.s;
    const event = state.event;
    const isTarget =
      index === this.session.firstPendingIndex &&
      (this.session.config.mode === 'wait' || Math.abs(event.beat - this.session.beat) <= 1.25);
    if (event.grace) {
      this.drawGraceEvent(state, index, x, isTarget);
      return;
    }
    const headRx = event.duration >= 4 ? 0.78 * s : 0.62 * s;
    const showNames =
      state.status !== 'hit' &&
      (this.options.noteNames === 'always' || (this.options.noteNames === 'mistakes' && state.hadMistake));

    for (const clef of this.session.source.clefs) {
      const notes = event.notes.filter((n) => n.clef === clef);
      if (notes.length === 0) continue;
      const positions = notes.map((n) => this.positionOf(n));
      const up = event.duration >= 4 ? true : this.eventStemUp(index, clef, positions);
      const offsetAmount = 2 * headRx * 0.92;
      const headOffsets = noteheadXOffsets(positions, up, offsetAmount);
      const minOffset = Math.min(0, ...headOffsets);
      const maxOffset = Math.max(0, ...headOffsets);

      if (event.finishing && state.status === 'pending') {
        const pulse = 0.5 + 0.5 * Math.sin(this.clock / 120);
        const yTop = this.yOf(clef, Math.max(...positions));
        const yBottom = this.yOf(clef, Math.min(...positions));
        const boxX = x + minOffset - 2.1 * s;
        const boxW = maxOffset - minOffset + 4.2 * s;
        const boxY = yTop - 1.9 * s;
        const boxH = yBottom - yTop + 3.8 * s;
        ctx.save();

        // Comet trail streaking from the monster on the right toward the player
        const trailW = 4.2 * s;
        const trailGrad = ctx.createLinearGradient(boxX + boxW * 0.5, 0, boxX + boxW + trailW, 0);
        trailGrad.addColorStop(0, `rgba(245, 158, 11, ${0.26 + pulse * 0.12})`);
        trailGrad.addColorStop(1, 'rgba(245, 158, 11, 0)');
        ctx.fillStyle = trailGrad;
        ctx.fillRect(boxX + boxW * 0.5, boxY + 0.3 * s, boxW * 0.5 + trailW, boxH - 0.6 * s);

        // Outer golden-crimson glow halo
        ctx.fillStyle = `rgba(245, 158, 11, ${0.22 + pulse * 0.16})`;
        ctx.strokeStyle = `rgba(217, 119, 6, ${0.82 + pulse * 0.18})`;
        ctx.lineWidth = Math.max(1.8, s * 0.2);
        ctx.beginPath();
        ctx.roundRect(boxX, boxY, boxW, boxH, 1.15 * s);
        ctx.fill();
        ctx.stroke();

        // Crisp dark-backed gold badge above the finishing chord
        const badgeFont = Math.max(9, Math.round(s * 1.05));
        ctx.font = `800 ${badgeFont}px system-ui, sans-serif`;
        const badgeText = '⚡ FINISHER';
        const badgeW = ctx.measureText(badgeText).width + 1.2 * s;
        const badgeH = badgeFont + 0.55 * s;
        const badgeY = boxY - badgeH - 0.25 * s;
        ctx.fillStyle = 'rgba(120, 53, 15, 0.92)';
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(x - badgeW / 2, badgeY, badgeW, badgeH, badgeH / 2);
        ctx.fill();
        ctx.stroke();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#fef08a';
        ctx.fillText(badgeText, x, badgeY + badgeH / 2 + 0.5);
        ctx.restore();
      } else if (isTarget) {
        const pulse = 0.5 + 0.5 * Math.sin(this.clock / 180);
        ctx.fillStyle = `rgba(37, 99, 235, ${0.08 + pulse * 0.08})`;
        const yTop = this.yOf(clef, Math.max(...positions));
        const yBottom = this.yOf(clef, Math.min(...positions));
        ctx.beginPath();
        ctx.roundRect(x - 1.6 * s, yTop - 1.4 * s, 3.2 * s, yBottom - yTop + 2.8 * s, s);
        ctx.fill();
      }

      // Ledger lines
      const ledgers = new Set(positions.flatMap((p) => ledgerLines(p)));
      ctx.strokeStyle = this.eventColor(state, isTarget) === COLOR.ink ? COLOR.staff : this.eventColor(state, isTarget);
      ctx.lineWidth = Math.max(1, s * 0.1);
      ctx.beginPath();
      for (const p of ledgers) {
        const y = Math.round(this.yOf(clef, p)) + 0.5;
        ctx.moveTo(x + minOffset - headRx - 0.42 * s, y);
        ctx.lineTo(x + maxOffset + headRx + 0.42 * s, y);
      }
      ctx.stroke();

      this.drawAccidentals(notes, positions, x + minOffset - headRx - 0.3 * s, (n) => this.noteColor(state, n, isTarget));

      notes.forEach((note, i) => {
        const nx = x + headOffsets[i];
        const y = this.yOf(clef, positions[i]);
        ctx.fillStyle = this.noteColor(state, note, isTarget);
        this.drawNotehead(nx, y, event.duration);
        if (event.duration === 1.5 || event.duration === 3) {
          const dotY = positions[i] % 2 === 0 ? y - s / 2 : y;
          ctx.beginPath();
          ctx.arc(x + maxOffset + headRx + 0.5 * s, dotY, 0.2 * s, 0, Math.PI * 2);
          ctx.fill();
        }
      });

      if (event.duration < 4) this.drawStem(state, index, clef, positions, x, isTarget);
      if (showNames) this.drawNoteNames(notes, clef, positions, x);
    }
  }

  private drawGraceEvent(state: EventState, index: number, x: number, isTarget: boolean): void {
    const note = state.event.notes[0];
    if (!note) return;
    const ctx = this.ctx;
    const s = this.layout.s;
    const pos = this.positionOf(note);
    const y = this.yOf(note.clef, pos);
    const rx = 0.62 * s * 0.65;
    const ry = 0.43 * s * 0.65;
    const color = this.noteColor(state, note, isTarget);

    if (isTarget) {
      const pulse = 0.5 + 0.5 * Math.sin(this.clock / 180);
      ctx.fillStyle = `rgba(37, 99, 235, ${0.1 + pulse * 0.08})`;
      ctx.beginPath();
      ctx.roundRect(x - 1.15 * s, y - 1.1 * s, 2.3 * s, 2.2 * s, 0.8 * s);
      ctx.fill();
    }

    ctx.strokeStyle = color === COLOR.ink ? COLOR.staff : color;
    ctx.lineWidth = Math.max(1, s * 0.085);
    ctx.beginPath();
    for (const p of ledgerLines(pos)) {
      const ly = Math.round(this.yOf(note.clef, p)) + 0.5;
      ctx.moveTo(x - rx - 0.28 * s, ly);
      ctx.lineTo(x + rx + 0.28 * s, ly);
    }
    ctx.stroke();

    if (note.accidental !== null) {
      ctx.save();
      ctx.translate(x - rx - 0.2 * s, y);
      ctx.scale(0.72, 0.72);
      ctx.fillStyle = color;
      this.drawAccidental(note.accidental, 0, 0);
      ctx.restore();
    }

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, -0.36, 0, Math.PI * 2);
    ctx.fill();

    const sx = x + rx * 0.88;
    const stemTop = y - 2.3 * s;
    const stemW = Math.max(1, s * 0.09);
    ctx.strokeStyle = color;
    ctx.lineWidth = stemW;
    ctx.beginPath();
    ctx.moveTo(sx, y);
    ctx.lineTo(sx, stemTop);
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(sx - stemW / 2, stemTop);
    ctx.bezierCurveTo(
      sx + 0.12 * s,
      stemTop + 0.75 * s,
      sx + 0.85 * s,
      stemTop + 0.95 * s,
      sx + 0.62 * s,
      stemTop + 1.9 * s,
    );
    ctx.bezierCurveTo(
      sx + 0.68 * s,
      stemTop + 1.2 * s,
      sx + 0.22 * s,
      stemTop + 0.98 * s,
      sx - stemW / 2,
      stemTop + 0.85 * s,
    );
    ctx.closePath();
    ctx.fill();

    // Diagonal acciaccatura slash
    ctx.beginPath();
    ctx.moveTo(sx - 0.45 * s, stemTop + 0.95 * s);
    ctx.lineTo(sx + 0.78 * s, stemTop + 0.12 * s);
    ctx.stroke();

    // Slur into the principal note
    const next = this.session.events[index + 1];
    const targetNote = next?.event.notes.find((n) => n.clef === note.clef);
    if (next && targetNote) {
      const nx = this.xOf(next.event.beat) - 0.52 * s;
      const ny = this.yOf(note.clef, this.positionOf(targetNote));
      if (nx > x + 0.2 * s) {
        const cx = (x + nx) / 2;
        const cy = Math.max(y, ny) + 1.15 * s;
        ctx.strokeStyle = color === COLOR.ink ? COLOR.staff : color;
        ctx.lineWidth = Math.max(1, s * 0.08);
        ctx.beginPath();
        ctx.moveTo(x + 0.1 * s, y + 0.55 * s);
        ctx.quadraticCurveTo(cx, cy, nx, ny + 0.55 * s);
        ctx.stroke();
      }
    }

    const showNames =
      state.status !== 'hit' &&
      (this.options.noteNames === 'always' || (this.options.noteNames === 'mistakes' && state.hadMistake));
    if (showNames) this.drawNoteNames([note], note.clef, [pos], x);
  }

  private drawStem(state: EventState, index: number, clef: Clef, positions: number[], x: number, isTarget: boolean): void {
    const ctx = this.ctx;
    const s = this.layout.s;
    const stemOffset = 0.62 * s * 0.92;
    const stemWidth = Math.max(1.2, s * 0.12);
    const color = this.eventColor(state, isTarget);
    const beam = this.beamRole(index, clef);
    if (beam.role === 'second') return; // drawn together with the first note of the pair

    if (beam.role === 'first') {
      const partner = beam.partner;
      const partnerPositions = partner.event.notes.filter((n) => n.clef === clef).map((n) => this.positionOf(n));
      const up = this.stemUp([...positions, ...partnerPositions]);
      const x2 = this.xOf(partner.event.beat);
      const sx1 = x + (up ? stemOffset : -stemOffset);
      const sx2 = x2 + (up ? stemOffset : -stemOffset);
      const end1 = this.stemEnd(clef, positions, up);
      const end2 = this.stemEnd(clef, partnerPositions, up);
      const outer1 = this.yOf(clef, up ? Math.max(...positions) : Math.min(...positions));
      const outer2 = this.yOf(clef, up ? Math.max(...partnerPositions) : Math.min(...partnerPositions));
      const slant = clamp((outer2 - outer1) * 0.5, -s, s);
      const c = up ? Math.min(end1, end2 - slant) : Math.max(end1, end2 - slant);
      const start1 = this.yOf(clef, up ? Math.min(...positions) : Math.max(...positions));
      const start2 = this.yOf(clef, up ? Math.min(...partnerPositions) : Math.max(...partnerPositions));
      ctx.strokeStyle = color;
      ctx.lineWidth = stemWidth;
      ctx.beginPath();
      ctx.moveTo(sx1, start1);
      ctx.lineTo(sx1, c);
      ctx.stroke();
      ctx.strokeStyle = this.eventColor(partner, false);
      ctx.beginPath();
      ctx.moveTo(sx2, start2);
      ctx.lineTo(sx2, c + slant);
      ctx.stroke();
      const thickness = 0.5 * s * (up ? 1 : -1);
      ctx.fillStyle = COLOR.ink;
      ctx.beginPath();
      ctx.moveTo(sx1 - stemWidth / 2, c);
      ctx.lineTo(sx2 + stemWidth / 2, c + slant);
      ctx.lineTo(sx2 + stemWidth / 2, c + slant + thickness);
      ctx.lineTo(sx1 - stemWidth / 2, c + thickness);
      ctx.closePath();
      ctx.fill();
      return;
    }

    const up = this.stemUp(positions);
    const sx = x + (up ? stemOffset : -stemOffset);
    const start = this.yOf(clef, up ? Math.min(...positions) : Math.max(...positions));
    const end = this.stemEnd(clef, positions, up);
    ctx.strokeStyle = color;
    ctx.lineWidth = stemWidth;
    ctx.beginPath();
    ctx.moveTo(sx, start);
    ctx.lineTo(sx, end);
    ctx.stroke();
    if (beam.role === 'flag') {
      const dir = up ? 1 : -1;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(sx - stemWidth / 2, end);
      ctx.bezierCurveTo(sx + 0.15 * s, end + dir * 1.2 * s, sx + 1.25 * s, end + dir * 1.5 * s, sx + 0.9 * s, end + dir * 3.0 * s);
      ctx.bezierCurveTo(sx + 1.0 * s, end + dir * 1.9 * s, sx + 0.3 * s, end + dir * 1.55 * s, sx - stemWidth / 2, end + dir * 1.3 * s);
      ctx.closePath();
      ctx.fill();
    }
  }

  private drawNotehead(x: number, y: number, duration: number): void {
    const ctx = this.ctx;
    const s = this.layout.s;
    ctx.beginPath();
    if (duration >= 4) {
      ctx.ellipse(x, y, 0.78 * s, 0.5 * s, 0, 0, Math.PI * 2);
      ctx.ellipse(x, y, 0.42 * s, 0.26 * s, 1.0, 0, Math.PI * 2, true);
      ctx.fill('evenodd');
      return;
    }
    ctx.ellipse(x, y, 0.62 * s, 0.43 * s, -0.36, 0, Math.PI * 2);
    if (duration >= 2) {
      ctx.ellipse(x, y, 0.5 * s, 0.2 * s, -0.55, 0, Math.PI * 2, true);
      ctx.fill('evenodd');
    } else {
      ctx.fill();
    }
  }

  private drawAccidental(alter: Alter, rightX: number, y: number): number {
    const s = this.layout.s;
    if (alter === 1) return drawGlyph(this.ctx, GLYPH.sharp, rightX, y + 1.4 * s, 2.8 * s, 'right');
    if (alter === -1) return drawGlyph(this.ctx, GLYPH.flat, rightX, y + 0.7 * s, 2.45 * s, 'right');
    return drawGlyph(this.ctx, GLYPH.natural, rightX, y + 1.35 * s, 2.7 * s, 'right');
  }

  /** Places accidentals in columns so they don't collide in chords. */
  private drawAccidentals(notes: StaffNote[], positions: number[], rightX: number, colorOf: (n: StaffNote) => string): void {
    const s = this.layout.s;
    const withAccidentals = notes
      .map((note, i) => ({ note, position: positions[i] }))
      .filter((n) => n.note.accidental !== null)
      .sort((a, b) => b.position - a.position);
    const columns: number[][] = [];
    for (const item of withAccidentals) {
      let column = columns.findIndex((col) => col.every((p) => Math.abs(p - item.position) >= 6));
      if (column < 0) {
        columns.push([]);
        column = columns.length - 1;
      }
      columns[column].push(item.position);
      this.ctx.fillStyle = colorOf(item.note);
      this.drawAccidental(item.note.accidental!, rightX - column * 1.15 * s, this.yOf(item.note.clef, item.position));
    }
  }

  private drawNoteNames(notes: StaffNote[], clef: Clef, positions: number[], x: number): void {
    const ctx = this.ctx;
    const s = this.layout.s;
    const up = this.stemUp(positions);
    const label = [...notes]
      .sort((a, b) => b.midi - a.midi)
      .map((n) => pitchLabel(n.pitch))
      .join(' ');
    const y = up ? this.yOf(clef, Math.min(...positions)) + 1.9 * s : this.yOf(clef, Math.max(...positions)) - 1.9 * s;
    ctx.font = `600 ${Math.round(s * 0.95)}px system-ui, sans-serif`;
    const w = ctx.measureText(label).width + s * 0.8;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.strokeStyle = 'rgba(37, 99, 235, 0.6)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - 0.75 * s, w, 1.5 * s, 0.75 * s);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#1e3a8a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x, y + 0.05 * s);
  }

  /** Shows where the wrongly played note sits on the staff, so the mistake is visible. */
  private drawGhosts(): void {
    const ctx = this.ctx;
    const s = this.layout.s;
    const preferFlats = this.session.source.key.fifths < 0;
    for (const ghost of this.ghosts) {
      const alpha = Math.min(1, ghost.life / ghost.maxLife / 0.4) * 0.55;
      const pitch = spellMidi(ghost.midi, preferFlats);
      const position = staffPosition(diatonicIndex(pitch), ghost.clef);
      const x = this.xOf(ghost.beat) + 1.7 * s;
      const y = this.yOf(ghost.clef, position);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = COLOR.miss;
      ctx.lineWidth = Math.max(1, s * 0.1);
      ctx.beginPath();
      for (const p of ledgerLines(position)) {
        const ly = this.yOf(ghost.clef, p);
        ctx.moveTo(x - 1.05 * s, ly);
        ctx.lineTo(x + 1.05 * s, ly);
      }
      ctx.stroke();
      ctx.fillStyle = COLOR.miss;
      this.drawNotehead(x, y, 1);
      if (pitch.alter !== 0) this.drawAccidental(pitch.alter, x - 0.95 * s, y);
      ctx.restore();
    }
  }

  /** Covers upcoming notes with an opaque drifting mist while leaving the score header legible. */
  private drawFog(): void {
    const ctx = this.ctx;
    const L = this.layout;
    const s = L.s;
    const startX = L.headerRight - 0.5 * s;
    const fogEnd = L.paper.x + L.paper.w;
    const fogW = Math.max(0, fogEnd - startX);
    if (fogW <= 0) return;

    const topY = L.paper.y;
    const h = L.paper.h;
    const fadeW = Math.min(2.4 * s, fogW * 0.25);
    const fadeStop = Math.min(0.25, fadeW / fogW);

    ctx.save();
    ctx.globalAlpha = this.fogAlpha;
    ctx.beginPath();
    ctx.rect(startX, topY, fogW, h);
    ctx.clip();

    const veil = ctx.createLinearGradient(startX, 0, fogEnd, 0);
    veil.addColorStop(0, 'rgba(235, 229, 224, 0)');
    veil.addColorStop(fadeStop, 'rgba(232, 226, 234, 0.99)');
    veil.addColorStop(0.55, 'rgba(222, 215, 232, 0.99)');
    veil.addColorStop(1, 'rgba(212, 204, 226, 0.99)');
    ctx.fillStyle = veil;
    ctx.fillRect(startX, topY, fogW, h);

    // Subtle drifting mist wisps inside the opaque fog zone
    const t = this.clock * 0.00045;
    for (let i = 0; i < 6; i++) {
      const spanX = Math.max(1, fogW - fadeW);
      const cx = startX + fadeW + ((i * 0.19 + Math.sin(t * (0.7 + i * 0.15) + i * 1.4) * 0.08 + 1) % 1) * spanX;
      const cy = topY + h * (0.18 + ((i * 0.17) % 0.7)) + Math.cos(t * 0.9 + i * 2.1) * s * 0.9;
      const r = h * (0.28 + (i % 3) * 0.09);
      const puff = ctx.createRadialGradient(cx, cy, r * 0.08, cx, cy, r);
      const tint = i % 2 === 0 ? '248, 244, 255' : '196, 181, 253';
      puff.addColorStop(0, `rgba(${tint}, ${i % 2 === 0 ? 0.34 : 0.2})`);
      puff.addColorStop(1, `rgba(${tint}, 0)`);
      ctx.fillStyle = puff;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawHeader(): void {
    const ctx = this.ctx;
    const L = this.layout;
    const s = L.s;
    ctx.fillStyle = COLOR.paper;
    ctx.fillRect(L.paper.x, L.paper.y, L.headerRight - L.paper.x, L.paper.h);
    const fade = ctx.createLinearGradient(L.headerRight, 0, L.headerRight + 1.5 * s, 0);
    fade.addColorStop(0, 'rgba(251, 247, 238, 1)');
    fade.addColorStop(1, 'rgba(251, 247, 238, 0)');
    ctx.fillStyle = fade;
    ctx.fillRect(L.headerRight, L.paper.y, 1.5 * s, L.paper.h);
    this.drawStaffLines(L.paper.x, L.headerRight + 1.5 * s);

    // System line joining the staves
    ctx.strokeStyle = COLOR.staff;
    ctx.lineWidth = Math.max(1, s * 0.12);
    ctx.beginPath();
    ctx.moveTo(L.paper.x + 0.8 * s, this.systemTop);
    ctx.lineTo(L.paper.x + 0.8 * s, this.systemBottom);
    ctx.stroke();

    const key = this.session.source.key;
    const keyInfo = describeKeySignature(key);
    let introGlow = 0;
    if (this.options.fogNotes) {
      introGlow = 0.85;
    } else if (this.fogClearedAt !== null) {
      const sinceClear = Math.max(0, this.clock - this.fogClearedAt);
      introGlow = sinceClear < 3800 ? Math.max(0, 1 - sinceClear / 3800) : 0;
    } else {
      introGlow = this.clock < 3800 ? Math.max(0, 1 - this.clock / 3800) : 0;
    }
    const keyCount = Math.abs(key.fifths);

    for (const staff of L.staves) {
      if (keyCount > 0 && introGlow > 0) {
        ctx.save();
        const boxX = L.keySigX - 0.35 * s;
        const boxY = staff.top - 0.85 * s;
        const boxW = keyCount * 1.05 * s + 0.45 * s;
        const boxH = staff.bottom - staff.top + 1.7 * s;
        ctx.fillStyle = `rgba(245, 158, 11, ${0.24 * introGlow})`;
        ctx.strokeStyle = `rgba(217, 119, 6, ${0.72 * introGlow})`;
        ctx.lineWidth = Math.max(1.2, s * 0.12);
        ctx.beginPath();
        ctx.roundRect(boxX, boxY, boxW, boxH, 0.45 * s);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = COLOR.ink;
      if (staff.clef === 'treble') drawGlyph(ctx, GLYPH.treble, L.clefX, staff.bottom + 1.63 * s, 7.02 * s);
      else drawGlyph(ctx, GLYPH.bass, L.clefX, staff.bottom - 0.46 * s, 3.58 * s);
      keySignaturePositions(key, staff.clef).forEach(({ position, alter }, i) => {
        const y = this.yOf(staff.clef, position);
        const right = L.keySigX + i * 1.05 * s + (alter === 1 ? 0.95 : 0.85) * s;
        this.drawAccidental(alter, right, y);
      });
      ctx.font = `bold ${Math.round(s * 2.35)}px "Times New Roman", Times, serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const cx = L.timeSigX + 0.9 * s;
      ctx.fillText('4', cx, staff.top + s * 1.05);
      ctx.fillText('4', cx, staff.top + s * 3.05);
    }

    ctx.save();
    const badgeFontSize = Math.max(10, Math.round(s * 0.88));
    ctx.font = `700 ${badgeFontSize}px system-ui, sans-serif`;
    const accLabel = keyInfo.accidentals.length ? keyInfo.accidentals.join(' ') : 'Natural';
    const badgeText = `🎼 ${keyInfo.title} · ${accLabel}`;
    const padX = Math.max(8, s * 0.7);
    const pillW = ctx.measureText(badgeText).width + padX * 2;
    const pillH = Math.max(18, s * 1.75);
    const pillX = L.paper.x + 0.8 * s;
    const pillY = Math.max(L.paper.y + 0.55 * s, this.systemTop - 2.35 * s);
    ctx.fillStyle = introGlow > 0 ? 'rgba(254, 243, 199, 0.96)' : 'rgba(238, 242, 255, 0.92)';
    ctx.strokeStyle =
      introGlow > 0
        ? `rgba(217, 119, 6, ${0.45 + 0.5 * introGlow})`
        : 'rgba(79, 70, 229, 0.35)';
    ctx.lineWidth = introGlow > 0 ? 1.8 : 1.1;
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, pillH / 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = introGlow > 0 ? '#78350f' : '#1e1b4b';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeText, pillX + padX, pillY + pillH / 2 + 0.5);
    ctx.restore();
  }

  private drawCombatFocusHud(): void {
    const getHud = this.options.combatHud;
    if (!getHud) return;
    const snap = getHud();
    const ctx = this.ctx;
    const L = this.layout;
    const { x: px, y: py, w: pw, h: ph } = L.paper;

    const stripRight = px + pw - 10;
    const stripX = Math.max(px + 10, Math.min(L.hitX - 36, stripRight - 360));
    const stripW = Math.max(200, stripRight - stripX);
    const stripH = clamp(L.s * 1.9, 28, 36);
    const stripY = py + 6;
    const windPulse = snap.windingUp ? 0.55 + 0.45 * Math.sin(this.clock / 80) : 0;

    ctx.save();
    ctx.fillStyle = 'rgba(18, 16, 32, 0.9)';
    ctx.strokeStyle = snap.windingUp ? `rgba(239, 68, 68, ${windPulse})` : 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = snap.windingUp ? 2 : 1;
    ctx.beginPath();
    ctx.roundRect(stripX, stripY, stripW, stripH, 9);
    ctx.fill();
    ctx.stroke();

    const drawMeter = (mx: number, my: number, mw: number, mh: number, frac: number, fill: string, shieldFrac = 0) => {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.beginPath();
      ctx.roundRect(mx, my, mw, mh, mh / 2);
      ctx.fill();
      const fw = mw * clamp(frac, 0, 1);
      if (fw > 0.5) {
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.roundRect(mx, my, fw, mh, mh / 2);
        ctx.fill();
      }
      const sw = mw * clamp(shieldFrac, 0, 1);
      if (sw > 0.5) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.72)';
        ctx.beginPath();
        ctx.roundRect(mx, my, sw, Math.max(2, mh * 0.45), mh / 2);
        ctx.fill();
      }
    };

    const padX = 10;
    const colGap = 12;
    const colW = Math.max(54, (stripW - padX * 2 - colGap * 2) / 3);
    const c1 = stripX + padX;
    const c2 = c1 + colW + colGap;
    const c3 = c2 + colW + colGap;
    const labelY = stripY + stripH * 0.35;
    const barY = stripY + stripH * 0.67;
    const barH = 6;
    const fontSize = clamp(Math.round(stripH * 0.34), 10, 12.5);
    ctx.font = `700 ${fontSize}px system-ui, sans-serif`;
    ctx.textBaseline = 'middle';

    // Column 1: Hero HP & Shield (directly over the hit line)
    const heroFrac = snap.heroMaxHp > 0 ? snap.heroHp / snap.heroMaxHp : 0;
    const heroColor = heroFrac >= 0.55 ? '#22c55e' : heroFrac >= 0.28 ? '#f59e0b' : '#ef4444';
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'left';
    ctx.fillText(`❤️ ${snap.heroHp}/${snap.heroMaxHp}`, c1, labelY, colW * 0.68);
    if (snap.heroShield > 0) {
      ctx.fillStyle = snap.heroShield >= snap.intentDamage && snap.intentDamage > 0 ? '#38bdf8' : '#7dd3fc';
      ctx.textAlign = 'right';
      ctx.fillText(`🛡️ ${snap.heroShield}`, c1 + colW, labelY, colW * 0.38);
    }
    drawMeter(c1, barY, colW, barH, heroFrac, heroColor, snap.heroMaxHp > 0 ? snap.heroShield / snap.heroMaxHp : 0);

    // Column 2: Monster Intent & Attack Timer
    let intentText: string;
    let intentColor: string;
    if (snap.intentDamage > 0) {
      const blocked = snap.heroShield >= snap.intentDamage;
      const perHit = snap.intentHits > 1 ? Math.round(snap.intentDamage / snap.intentHits) : snap.intentDamage;
      const dmgLabel = snap.intentHits > 1 ? `${perHit}×${snap.intentHits}` : `${snap.intentDamage}`;
      const drainTag = snap.intentKind === 'drain' ? ' 💚' : '';
      const enrageTag = snap.enrage > 0 ? ` +${snap.enrage}🔥` : '';
      intentText = `⚔️ ${dmgLabel}${drainTag}${enrageTag}${blocked ? ' BLOCKED' : ''}`;
      intentColor = blocked ? '#38bdf8' : snap.windingUp ? '#fca5a5' : '#fde68a';
    } else if (snap.intentKind === 'fortify') {
      intentText = `🛡️ +${snap.intentAmount}`;
      intentColor = '#7dd3fc';
    } else if (snap.intentKind === 'buff') {
      intentText = `💪 +${snap.intentAmount}`;
      intentColor = '#e879f9';
    } else {
      intentText = `🌀 ${snap.intentName}`;
      intentColor = '#ddd6fe';
    }
    ctx.fillStyle = intentColor;
    ctx.textAlign = 'left';
    ctx.fillText(intentText, c2, labelY, snap.windingUp ? colW - 18 : colW);
    if (snap.windingUp) {
      ctx.fillStyle = '#fca5a5';
      ctx.textAlign = 'right';
      ctx.fillText('⚡', c2 + colW, labelY);
    }
    const timerColor = snap.windingUp ? '#ef4444' : snap.attackProgress > 0.65 ? '#f59e0b' : '#a78bfa';
    drawMeter(c2, barY, colW, barH, snap.attackProgress, timerColor);

    // Column 3: Monster HP & Shield
    const monsterFrac = snap.monsterMaxHp > 0 ? snap.monsterHp / snap.monsterMaxHp : 0;
    if (colW >= 155) {
      ctx.fillStyle = '#cbd5e1';
      ctx.textAlign = 'left';
      ctx.fillText(snap.monsterName, c3, labelY, colW * 0.45);
    }
    ctx.fillStyle = '#fecdd3';
    ctx.textAlign = 'right';
    const monsterHpLabel = `👹 ${snap.monsterHp}/${snap.monsterMaxHp}${snap.monsterShield > 0 ? ` 🛡️${snap.monsterShield}` : ''}`;
    ctx.fillText(monsterHpLabel, c3 + colW, labelY, colW >= 155 ? colW * 0.54 : colW);
    drawMeter(c3, barY, colW, barH, monsterFrac, '#f43f5e', snap.monsterMaxHp > 0 ? snap.monsterShield / snap.monsterMaxHp : 0);

    // Bottom focus bar near the hit line: visual Pace meter + optional Fury readiness pill
    const bFontSize = clamp(Math.round(L.s * 0.62), 10, 12);
    ctx.font = `700 ${bFontSize}px system-ui, sans-serif`;
    const bH = 22;
    const bY = py + ph - bH - 6;
    const bPadX = 9;
    const bGap = 8;

    const paceLow = snap.adaptation < 0;
    const paceLabel = paceLow ? '⚠ Pace' : snap.adaptation >= 0.25 ? '🔥 Pace' : '✓ Pace';
    const penaltyText = snap.missPenalty > 0 ? `Miss -${snap.missPenalty} HP` : '';
    const meterW = clamp(pw * 0.14, 72, 118);
    const meterH = 7;
    const paceLabelW = ctx.measureText(paceLabel).width;
    const penaltyW = penaltyText ? ctx.measureText(penaltyText).width + 8 : 0;
    const pacePillW = bPadX * 2 + paceLabelW + 8 + meterW + penaltyW;

    let furyPill: { text: string; bg: string; border: string; fg: string } | null = null;
    if (this.session.flowActive) {
      furyPill = {
        text: '⚡ FURY ×2',
        bg: 'rgba(217, 119, 6, 0.95)',
        border: '#fde68a',
        fg: '#fef3c7',
      };
    } else if (this.session.flowReady) {
      const pulse = 0.65 + 0.35 * Math.sin(this.clock / 130);
      furyPill = {
        text: '⚡ FURY READY · Pedal / Space',
        bg: `rgba(180, 83, 9, ${0.85 + 0.1 * pulse})`,
        border: `rgba(253, 224, 71, ${pulse})`,
        fg: '#fef08a',
      };
    }
    const furyPillW = furyPill ? ctx.measureText(furyPill.text).width + bPadX * 2 : 0;
    const totalW = pacePillW + (furyPill ? bGap + furyPillW : 0);
    let bx = clamp(L.hitX - 18, px + 10, Math.max(px + 10, px + pw - totalW - 10));

    // Draw Pace meter pill
    const drawPaceW = Math.min(pacePillW, px + pw - 10 - bx);
    if (drawPaceW > 40) {
      const paceBg =
        paceLow
          ? snap.adaptation <= -0.5
            ? 'rgba(127, 29, 29, 0.92)'
            : 'rgba(120, 53, 15, 0.92)'
          : snap.adaptation >= 0.25
            ? 'rgba(6, 78, 59, 0.9)'
            : 'rgba(17, 24, 39, 0.88)';
      const paceBorder =
        paceLow
          ? 'rgba(251, 191, 36, 0.65)'
          : snap.adaptation >= 0.25
            ? 'rgba(52, 211, 153, 0.6)'
            : 'rgba(52, 211, 153, 0.45)';
      const paceFg = paceLow ? '#fde68a' : snap.adaptation >= 0.25 ? '#6ee7b7' : '#a7f3d0';

      ctx.fillStyle = paceBg;
      ctx.strokeStyle = paceBorder;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(bx, bY, drawPaceW, bH, bH / 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = paceFg;
      ctx.textAlign = 'left';
      ctx.fillText(paceLabel, bx + bPadX, bY + bH / 2 + 0.5);

      const mx = bx + bPadX + paceLabelW + 8;
      const availableMeterW = Math.max(24, Math.min(meterW, bx + drawPaceW - bPadX - penaltyW - mx));
      const my = bY + (bH - meterH) / 2;
      const paceFrac = clamp((snap.adaptation + 1) / 2, 0, 1);
      const paceFill =
        snap.adaptation < -0.4
          ? '#ef4444'
          : snap.adaptation < 0
            ? '#f59e0b'
            : snap.adaptation < 0.35
              ? '#34d399'
              : '#fbbf24';
      drawMeter(mx, my, availableMeterW, meterH, paceFrac, paceFill);

      // Center threshold marker (adaptation = 0: intended monster difficulty)
      const midX = mx + availableMeterW * 0.5;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.fillRect(midX - 0.75, my - 2, 1.5, meterH + 4);

      if (penaltyText && bx + drawPaceW - bPadX > mx + availableMeterW + 8) {
        ctx.fillStyle = '#fecaca';
        ctx.textAlign = 'right';
        ctx.fillText(penaltyText, bx + drawPaceW - bPadX, bY + bH / 2 + 0.5);
      }
      bx += drawPaceW + bGap;
    }

    if (furyPill) {
      const bw = Math.min(furyPillW, px + pw - 10 - bx);
      if (bw > 24) {
        ctx.fillStyle = furyPill.bg;
        ctx.strokeStyle = furyPill.border;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(bx, bY, bw, bH, bH / 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = furyPill.fg;
        ctx.textAlign = 'left';
        ctx.fillText(furyPill.text, bx + bPadX, bY + bH / 2 + 0.5, bw - bPadX * 2);
      }
    }

    ctx.restore();
  }

  private drawEffects(): void {
    const ctx = this.ctx;
    for (const r of this.rings) {
      const t = r.life / r.maxLife;
      ctx.strokeStyle = r.color;
      ctx.globalAlpha = t * 0.8;
      ctx.lineWidth = 1 + 3 * t;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const p of this.particles) {
      ctx.globalAlpha = Math.min(1, p.life / p.maxLife) * 0.9;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (const t of this.texts) {
      if (t.banner) continue;
      const k = t.life / t.maxLife;
      ctx.globalAlpha = Math.min(1, k * 2.5);
      ctx.font = `800 ${Math.round(t.size)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;
  }

  private drawBanners(): void {
    const ctx = this.ctx;
    for (const t of this.texts) {
      if (!t.banner) continue;
      const age = t.maxLife - t.life;
      const pop = age < 160 ? 0.6 + (age / 160) * 0.55 : 1.15 - Math.min(0.15, (age - 160) / 1000);
      ctx.save();
      ctx.globalAlpha = Math.min(1, (t.life / t.maxLife) * 3);
      ctx.translate(t.x, t.y);
      ctx.scale(pop, pop);
      ctx.font = `900 ${Math.round(t.size)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = Math.max(3, t.size * 0.12);
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.strokeText(t.text, 0, 0);
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, 0, 0);
      ctx.restore();
    }
  }

  private drawCountIn(): void {
    const session = this.session;
    if (this.options.hideCanvasCountIn || session.config.mode !== 'tempo' || session.beat >= 0) return;
    const ctx = this.ctx;
    const L = this.layout;
    const whole = Math.floor(session.beat);
    const count = whole + session.config.leadInBeats + 1;
    const frac = session.beat - whole;
    ctx.save();
    ctx.globalAlpha = 0.85 * (1 - frac);
    ctx.fillStyle = '#7c3aed';
    ctx.font = `900 ${Math.round(L.s * (6 + frac * 2))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(count), L.paper.x + L.paper.w * 0.62, (this.systemTop + this.systemBottom) / 2);
    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // Piano
  // ---------------------------------------------------------------------------

  private hintedKeys(): Set<number> {
    const hints = new Set<number>();
    const target = this.session.target;
    if (!target || !this.options.keyHints || this.session.config.mode !== 'wait') return hints;
    if (!target.hadMistake && this.options.noteNames !== 'always') return hints;
    for (const note of target.event.notes) if (!target.matched.has(note.midi)) hints.add(note.midi);
    return hints;
  }

  private drawPiano(piano: Rect): void {
    const ctx = this.ctx;
    const hints = this.hintedKeys();
    const pulse = 0.5 + 0.5 * Math.sin(this.clock / 150);
    ctx.save();
    ctx.fillStyle = '#0f0d1a';
    ctx.beginPath();
    ctx.roundRect(piano.x - 4, piano.y - 6, piano.w + 8, piano.h + 8, 10);
    ctx.fill();
    const draw = (key: PianoKey) => {
      const { x, y, w, h } = key.rect;
      const held = this.hub.held.has(key.midi);
      const flash = this.keyFlash.get(key.midi);
      const recentFlash = flash && this.clock - flash.time < 260;
      let fill = key.black ? '#24212f' : '#f6f5fa';
      if (held) fill = flash ? flash.color : '#7aa2ff';
      else if (recentFlash) fill = flash.color;
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.roundRect(x + (key.black ? 0 : 1), y, w - (key.black ? 0 : 2), h, [0, 0, 5, 5]);
      ctx.fill();
      if (hints.has(key.midi)) {
        ctx.fillStyle = `rgba(250, 204, 21, ${0.5 + pulse * 0.45})`;
        ctx.beginPath();
        ctx.arc(x + w / 2, y + h - Math.min(w * 0.45, h * 0.2), Math.min(w * 0.3, 9), 0, Math.PI * 2);
        ctx.fill();
      }
      if (!key.black && key.midi % 12 === 0) {
        ctx.fillStyle = key.midi === 60 ? '#2563eb' : '#8a87a0';
        ctx.font = `${key.midi === 60 ? 700 : 500} ${Math.round(Math.min(12, w * 0.45))}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(midiLabel(key.midi), x + w / 2, y + h - 4);
      }
    };
    for (const key of this.layout.keys) if (!key.black) draw(key);
    for (const key of this.layout.keys) if (key.black) draw(key);
    ctx.restore();
  }

  private keyAt(x: number, y: number): number | null {
    const inside = (r: Rect) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
    const black = this.layout.keys.find((k) => k.black && inside(k.rect));
    if (black) return black.midi;
    const white = this.layout.keys.find((k) => !k.black && inside(k.rect));
    return white ? white.midi : null;
  }

  private localPoint(event: PointerEvent): [number, number] {
    const rect = this.canvas.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    const midi = this.keyAt(...this.localPoint(event));
    if (midi === null) return;
    event.preventDefault();
    this.canvas.setPointerCapture(event.pointerId);
    this.pointerKeys.set(event.pointerId, midi);
    this.hub.noteOn(midi, 0.75, 'pointer');
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    const current = this.pointerKeys.get(event.pointerId);
    if (current === undefined) return;
    const midi = this.keyAt(...this.localPoint(event));
    if (midi === null || midi === current) return;
    this.hub.noteOff(current, 'pointer');
    this.pointerKeys.set(event.pointerId, midi);
    this.hub.noteOn(midi, 0.75, 'pointer');
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    const current = this.pointerKeys.get(event.pointerId);
    if (current === undefined) return;
    this.pointerKeys.delete(event.pointerId);
    this.hub.noteOff(current, 'pointer');
  };
}
