import type { DifficultySettings } from './difficulty';
import type { Rng } from './rng';
import {
  type Alter,
  type Clef,
  type KeySignature,
  type Pitch,
  diatonicIndex,
  keyAlter,
  keyByName,
  pitchFromDiatonic,
  pitchInKey,
  pitchToMidi,
} from './theory';

export interface StaffNote {
  readonly pitch: Pitch;
  readonly midi: number;
  readonly clef: Clef;
  /** Accidental to print, or null when the key signature / an earlier accidental in the bar covers it. */
  accidental: Alter | null;
}

export interface NoteEvent {
  readonly id: number;
  /** Start time in beats from the beginning of the piece. */
  readonly beat: number;
  /** Length in beats (4 = whole, 2 = half, 1 = quarter, 0.5 = eighth, 1.5/3 = dotted, 0 = grace). */
  readonly duration: number;
  readonly grace?: boolean;
  readonly finishing?: boolean;
  readonly notes: StaffNote[];
}

export type PerformanceOutcome = 'perfect' | 'great' | 'good' | 'wrong' | 'miss';

export type AdaptationProfile = 'standard' | 'fightRamp';

export interface MusicGeneratorOptions {
  /** Starting adaptation offset in [-1, 1]; negative starts easier than base settings. */
  initialAdaptation?: number;
  /** 'fightRamp' escalates difficulty on every hit and drops back on mistakes/misses. */
  adaptationProfile?: AdaptationProfile;
  /** Bar-by-bar diatonic chord root degrees (0 = I, 5 = vi, etc.) shared with the active BGM accompaniment. */
  progression?: readonly number[];
  /** Optional public-domain classical motif in scale degrees relative to the minor tonic (degree 5). */
  motif?: readonly number[];
}

export interface MusicSource {
  readonly key: KeySignature;
  readonly clefs: readonly Clef[];
  readonly adaptationLevel?: number;
  generateBars(count: number): NoteEvent[];
  recordPerformance?(outcome: PerformanceOutcome): void;
}

export const BEATS_PER_BAR = 4;

interface RhythmPattern {
  level: number;
  durations: number[];
  weight: number;
  syncopated?: boolean;
}

const RHYTHM_PATTERNS: RhythmPattern[] = [
  { level: 0, durations: [1, 1, 1, 1], weight: 3 },
  { level: 1, durations: [2, 1, 1], weight: 1 },
  { level: 1, durations: [1, 1, 2], weight: 1 },
  { level: 1, durations: [2, 2], weight: 0.8 },
  { level: 1, durations: [1, 2, 1], weight: 0.6 },
  { level: 1, durations: [4], weight: 0.3 },
  { level: 2, durations: [0.5, 0.5, 1, 1, 1], weight: 1 },
  { level: 2, durations: [1, 0.5, 0.5, 1, 1], weight: 1 },
  { level: 2, durations: [1, 1, 0.5, 0.5, 1], weight: 1 },
  { level: 2, durations: [1, 1, 1, 0.5, 0.5], weight: 1 },
  { level: 2, durations: [0.5, 0.5, 0.5, 0.5, 2], weight: 0.6 },
  { level: 2, durations: [2, 0.5, 0.5, 1], weight: 0.6 },
  { level: 2, durations: [0.5, 1, 0.5, 1, 1], weight: 0.35, syncopated: true },
  { level: 2, durations: [1, 0.5, 1, 0.5, 1], weight: 0.35, syncopated: true },
  { level: 2, durations: [0.5, 1, 1, 0.5, 1], weight: 0.3, syncopated: true },
  { level: 3, durations: [1.5, 0.5, 1, 1], weight: 1 },
  { level: 3, durations: [1, 1, 1.5, 0.5], weight: 1 },
  { level: 3, durations: [1.5, 0.5, 2], weight: 0.7 },
  { level: 3, durations: [3, 1], weight: 0.5 },
];

/** Relative likelihood of melodic intervals (index = letter steps). Repeats and close steps dominate. */
const INTERVAL_WEIGHTS = [1.4, 4.2, 2.6, 1.1, 0.75, 0.55, 0.45, 0.4, 0.3, 0.25];

const ADAPTATION_DELTAS: Record<PerformanceOutcome, number> = {
  perfect: 0.06,
  great: 0.02,
  good: -0.04,
  wrong: -0.16,
  miss: -0.24,
};

const FIGHT_RAMP_DELTAS: Record<PerformanceOutcome, number> = {
  perfect: 0.12,
  great: 0.09,
  good: 0.05,
  wrong: -0.14,
  miss: -0.22,
};

/** Returns 0 (mastered) to 1 (needs practice) for a MIDI note; used to bias note choice. */
export type WeaknessFn = (midi: number) => number;

export class MusicGenerator implements MusicSource {
  readonly key: KeySignature;
  readonly clefs: readonly Clef[];
  private beat = 0;
  private currentEventBeat = 0;
  private currentEventDuration = 1;
  private nextId = 1;
  private adaptation: number;
  private readonly adaptationProfile: AdaptationProfile;
  private readonly progression: readonly number[] | null;
  private readonly motif: readonly number[] | null;
  private motifCursor = 0;
  private readonly last: Record<Clef, number | null> = { treble: null, bass: null };
  private readonly lastMidi: Record<Clef, number | null> = { treble: null, bass: null };
  private readonly prev: Record<Clef, number | null> = { treble: null, bass: null };
  private readonly dir: Record<Clef, 1 | -1> = { treble: 1, bass: -1 };
  private readonly streak: Record<Clef, number> = { treble: 0, bass: 0 };
  private readonly anchor: Record<Clef, number | null> = { treble: null, bass: null };
  private readonly handNotes: Record<Clef, number> = { treble: 0, bass: 0 };
  private readonly sameRepeat: Record<Clef, number> = { treble: 0, bass: 0 };
  private readonly trillCount: Record<Clef, number> = { treble: 0, bass: 0 };
  private readonly echoState: Record<Clef, { phrase: number[]; replay: number[]; mode: 'retro' | 'invert' }> = {
    treble: { phrase: [], replay: [], mode: 'retro' },
    bass: { phrase: [], replay: [], mode: 'retro' },
  };
  private readonly trillState: Record<Clef, { a: number; b: number; remaining: number; onB: boolean } | null> = {
    treble: null,
    bass: null,
  };
  private readonly ostinatoState: Record<Clef, { motif: number[]; pos: number; repeatsLeft: number } | null> = {
    treble: null,
    bass: null,
  };
  private readonly scaleRunState: Record<Clef, { dir: 1 | -1; remaining: number } | null> = {
    treble: null,
    bass: null,
  };
  private readonly arpState: Record<Clef, { tones: number[]; pos: number; dir: 1 | -1; stepsLeft: number } | null> = {
    treble: null,
    bass: null,
  };
  private readonly lamentState: Record<Clef, { remaining: number } | null> = {
    treble: null,
    bass: null,
  };
  private readonly octaveState: Record<Clef, { base: number; high: number; onHigh: boolean; remaining: number } | null> = {
    treble: null,
    bass: null,
  };
  private twelveToneRow: number[] = [];
  private inversionPhase = 0;
  private lastHands: Clef[] = [];

  constructor(
    private readonly settings: DifficultySettings,
    private readonly rng: Rng,
    private readonly weakness: WeaknessFn = () => 0,
    options?: MusicGeneratorOptions,
  ) {
    this.key = keyByName(rng.pick(settings.keys.length ? settings.keys : ['C']));
    this.clefs = settings.clefMode === 'grand' ? ['treble', 'bass'] : [settings.clefMode];
    this.adaptation = Math.max(-1, Math.min(1, options?.initialAdaptation ?? 0));
    this.adaptationProfile = options?.adaptationProfile ?? 'standard';
    this.progression = options?.progression && options.progression.length > 0 ? options.progression : null;
    this.motif = options?.motif && options.motif.length > 0 ? options.motif : null;
  }

  get adaptationLevel(): number {
    return this.adaptation;
  }

  /** Adjusts upcoming generated bars based on recent hits, mistakes, and misses. */
  recordPerformance(outcome: PerformanceOutcome): void {
    const deltas = this.adaptationProfile === 'fightRamp' ? FIGHT_RAMP_DELTAS : ADAPTATION_DELTAS;
    this.adaptation = Math.max(-1, Math.min(1, this.adaptation + deltas[outcome]));
  }

  private scaledChance(base: number, minMult: number, downSlope: number, upSlope: number, cap: number): number {
    if (base <= 0) return 0;
    if (this.adaptation === 0) return base;
    const mult =
      this.adaptation < 0
        ? Math.max(minMult, 1 + downSlope * this.adaptation)
        : 1 + upSlope * this.adaptation;
    return Math.min(Math.max(base, cap), base * mult);
  }

  private effectiveMaxLeap(): number {
    const delta =
      this.adaptation < 0
        ? -Math.round(-this.adaptation * 2)
        : Math.round(this.adaptation * (this.adaptationProfile === 'fightRamp' ? 2 : 1));
    let leap = Math.max(1, Math.min(9, this.settings.maxLeap + delta));
    if (this.settings.themeFocus === 'octaves' && this.settings.maxLeap >= 7) {
      leap = Math.max(7, leap);
    } else if (this.settings.themeFocus === 'tritones' && this.settings.maxLeap >= 4) {
      leap = Math.max(4, leap);
    }
    return leap;
  }

  private effectiveChordChance(): number {
    const ramp = this.adaptationProfile === 'fightRamp';
    const focus = this.settings.themeFocus;
    if (
      focus === 'blockyChords' ||
      focus === 'octaves' ||
      focus === 'toneClusters' ||
      focus === 'inversions'
    ) {
      return this.scaledChance(this.settings.chordChance, 0.78, 0.25, ramp ? 0.45 : 0.25, 0.9);
    }
    return this.scaledChance(this.settings.chordChance, 0.25, 0.7, ramp ? 0.55 : 0.3, ramp ? 0.85 : 0.75);
  }

  private effectiveHandsTogether(): number {
    const ramp = this.adaptationProfile === 'fightRamp';
    return this.scaledChance(this.settings.handsTogether, 0.2, 0.65, ramp ? 0.5 : 0.25, ramp ? 0.9 : 0.85);
  }

  private effectiveAccidentalChance(): number {
    const ramp = this.adaptationProfile === 'fightRamp';
    const focus = this.settings.themeFocus;
    if (focus === 'tritones' || focus === 'atonal') {
      return this.scaledChance(this.settings.accidentalChance, 0.75, 0.28, ramp ? 0.5 : 0.25, 0.75);
    }
    return this.scaledChance(this.settings.accidentalChance, 0.2, 0.65, ramp ? 0.5 : 0.25, ramp ? 0.55 : 0.45);
  }

  private effectiveGraceChance(): number {
    const ramp = this.adaptationProfile === 'fightRamp';
    if (this.settings.themeFocus === 'graceNotes') {
      return this.scaledChance(this.settings.graceChance ?? 0, 0.9, 0.15, ramp ? 0.35 : 0.2, 0.88);
    }
    return this.scaledChance(this.settings.graceChance ?? 0, 0.15, 0.8, ramp ? 0.5 : 0.25, ramp ? 0.6 : 0.5);
  }

  generateBars(count: number): NoteEvent[] {
    const events: NoteEvent[] = [];
    for (let i = 0; i < count; i++) events.push(...this.generateBar());
    return events;
  }

  private generateBar(): NoteEvent[] {
    const events: NoteEvent[] = [];
    let beat = this.beat;
    const graceChance = this.effectiveGraceChance();
    for (const duration of this.pickPattern()) {
      this.currentEventBeat = beat;
      this.currentEventDuration = duration;
      const notes = this.generateNotes();
      const canGrace = duration >= 1 || (this.settings.themeFocus === 'graceNotes' && duration >= 0.5);
      if (beat > this.beat && canGrace && this.rng.chance(graceChance)) {
        const graceNote = this.makeGraceNote(notes);
        if (graceNote) {
          events.push({
            id: this.nextId++,
            beat: Number((beat - 0.24).toFixed(3)),
            duration: 0,
            grace: true,
            notes: [graceNote],
          });
        }
      }
      events.push({ id: this.nextId++, beat, duration, notes });
      beat += duration;
    }
    this.beat += BEATS_PER_BAR;
    this.assignAccidentals(events);
    return events;
  }

  private pickPattern(): number[] {
    const level = this.settings.rhythm;
    const style = this.settings.rhythmStyle ?? 'balanced';
    const allowed = RHYTHM_PATTERNS.filter((p) => p.level <= level);
    const adapt = this.adaptation;
    // Favor the newest rhythms a little, bias toward encounter style, and breathe when struggling.
    const weights = allowed.map((p) => {
      let w = p.weight * (p.level === level && level > 0 ? 1.6 : 1);
      if (adapt < 0) {
        const ease = -adapt;
        if (p.level <= 1) {
          w *= 1 + 1.8 * ease;
          if (p.durations.some((d) => d >= 2)) w *= 1 + 0.6 * ease;
        } else if (!(style === 'syncopated' && p.syncopated)) {
          w *= Math.max(0.15, 1 - 0.75 * ease);
        }
      } else if (adapt > 0) {
        if (level >= 2) {
          if (p.level >= 2) {
            w *= 1 + (this.adaptationProfile === 'fightRamp' ? 1.1 : 0.5) * adapt;
          } else if (p.level === 0 || p.durations.some((d) => d >= 2)) {
            w *= Math.max(0.35, 1 - 0.55 * adapt);
          }
        } else if (level === 1) {
          if (p.level === 0) w *= 1 + 1.2 * adapt;
          else if (p.durations.some((d) => d >= 2)) w *= Math.max(0.25, 1 - 0.65 * adapt);
        }
      }
      if (style === 'heavy') {
        if (p.durations.some((d) => d >= 2)) w *= 3.2;
        if (p.durations.filter((d) => d === 0.5).length >= 4) w *= 0.3;
      } else if (style === 'march') {
        if (!p.durations.includes(4) && !p.durations.some((d) => d === 1.5 || d === 3)) w *= 2.4;
      } else if (style === 'flowing') {
        if (p.durations.includes(2)) w *= 2.2;
      } else if (style === 'dotted') {
        if (p.durations.some((d) => d === 1.5 || d === 3)) w *= 3.5;
      } else if (style === 'syncopated') {
        if (p.syncopated) w *= 4.5;
        else if (p.level >= 2) w *= 0.65;
      }
      if (this.settings.themeFocus === 'blockyChords') {
        if (p.durations.every((d) => d >= 1) && p.durations.every((d) => d <= 2)) w *= 2.5;
        if (p.durations.filter((d) => d === 0.5).length >= 4) w *= 0.25;
      }
      return w;
    });
    return this.rng.weighted(allowed, weights).durations;
  }

  private chooseHands(): Clef[] {
    if (this.clefs.length === 1) return [this.clefs[0]];
    if (this.rng.chance(this.effectiveHandsTogether())) return ['treble', 'bass'];
    const bias = this.settings.handBias ?? 'balanced';
    if (bias === 'treble') return [this.rng.chance(0.9) ? 'treble' : 'bass'];
    if (bias === 'bass') return [this.rng.chance(0.9) ? 'bass' : 'treble'];
    const previous = this.lastHands.length === 1 ? this.lastHands[0] : null;
    if (this.settings.melodicStyle === 'pendulum' && previous) {
      return [this.rng.chance(0.85) ? (previous === 'treble' ? 'bass' : 'treble') : previous];
    }
    if (previous && this.rng.chance(0.65)) return [previous];
    return [this.rng.chance(0.5) ? 'treble' : 'bass'];
  }

  private get midiBounds(): [number, number] {
    return this.settings.keyboardRange ?? [21, 108];
  }

  private range(clef: Clef): [number, number] {
    const [rawLo, rawHi] = clef === 'treble' ? this.settings.trebleRange : this.settings.bassRange;
    if (!this.settings.keyboardRange) return [rawLo, rawHi];
    const [minMidi, maxMidi] = this.midiBounds;
    const valid: number[] = [];
    for (let i = 0; i <= 63; i++) {
      const m = pitchToMidi(pitchInKey(this.key, i));
      if (m >= minMidi && m <= maxMidi) valid.push(i);
    }
    if (valid.length === 0) return [rawLo, rawHi];
    const minD = valid[0];
    const maxD = valid[valid.length - 1];
    let lo = Math.max(minD, Math.min(maxD, rawLo));
    let hi = Math.min(maxD, Math.max(minD, rawHi));
    if (hi - lo < 4 && maxD - minD >= 4) {
      hi = Math.min(maxD, lo + 4);
      lo = Math.max(minD, hi - 4);
    }
    return [lo, hi];
  }

  private generateNotes(): StaffNote[] {
    const hands = this.chooseHands();
    this.lastHands = hands;
    const notes = hands.map((clef) => this.generateHand(clef));
    if (notes.length === 2) {
      const [treble, bass] = notes;
      const trebleLow = Math.min(...treble.map((n) => n.midi));
      // Hands would collide or cross: let the right hand play alone.
      if (Math.max(...bass.map((n) => n.midi)) >= trebleLow) return treble;
    }
    return notes.flat();
  }

  private emitPickedHand(clef: Clef, index: number, alter: Alter | null): StaffNote[] {
    this.updatePhraseState(clef, index);
    const diatonics = this.shouldPlayChord() ? this.buildChord(clef, index) : [index];
    // Chromatic alterations apply only on single notes, so chords stay consonant.
    const useAlter = diatonics.length === 1 ? alter : null;
    const staffNotes = diatonics.map((idx) => {
      const inKey = pitchInKey(this.key, idx);
      const pitch: Pitch = idx === index && useAlter !== null ? { ...inKey, alter: useAlter } : inKey;
      return { pitch, midi: pitchToMidi(pitch), clef, accidental: null };
    });
    this.lastMidi[clef] = staffNotes[0]?.midi ?? this.lastMidi[clef];
    return staffNotes;
  }

  private generateHand(clef: Clef): StaffNote[] {
    if (this.settings.melodicStyle === 'atonal') {
      const pick = this.nextAtonalPick(clef);
      if (pick) return this.emitPickedHand(clef, pick.index, pick.alter);
    }

    if (
      this.settings.melodicStyle === 'tritone' &&
      this.handNotes[clef] % 2 === 1 &&
      this.rng.chance(0.88)
    ) {
      const tri = this.pickTritoneTarget(clef);
      if (tri) return this.emitPickedHand(clef, tri.index, tri.alter);
    }

    const melody = this.nextStyledMelodyDiatonic(clef);
    return this.emitPickedHand(clef, melody, this.chromaticAlter(melody, clef));
  }

  private pickTritoneTarget(clef: Clef): { index: number; alter: Alter | null } | null {
    const prevMidi = this.lastMidi[clef];
    if (prevMidi === null) return null;
    const [lo, hi] = this.range(clef);
    const [minMidi, maxMidi] = this.midiBounds;
    const last = this.last[clef];
    const maxLeap = this.effectiveMaxLeap();
    const allowChromatic = this.effectiveAccidentalChance() > 0;
    const alters: (Alter | null)[] = allowChromatic ? [null, -1, 0, 1] : [null];
    const opts: { index: number; alter: Alter | null }[] = [];
    for (let index = lo; index <= hi; index++) {
      if (last !== null && Math.abs(index - last) > maxLeap) continue;
      const base = pitchInKey(this.key, index);
      const step = pitchFromDiatonic(index).step;
      for (const a of alters) {
        const pitch = a === null ? base : { ...base, alter: a };
        if (a !== null && (a === base.alter || isRareSpelling(step, a))) continue;
        const midi = pitchToMidi(pitch);
        if (midi < minMidi || midi > maxMidi || midi === prevMidi) continue;
        if (Math.abs(midi - prevMidi) % 12 === 6) opts.push({ index, alter: a });
      }
    }
    return opts.length > 0 ? this.rng.pick(opts) : null;
  }

  private relKeyDegree(index: number): number {
    const tonicStep = (((this.key.fifths * 4) % 7) + 7) % 7;
    return (((index - tonicStep) % 7) + 7) % 7;
  }

  private isValidDiatonicRaw(index: number): boolean {
    if (this.settings.scaleFilter === 'pentatonic') {
      const deg = this.relKeyDegree(index);
      if (deg !== 0 && deg !== 1 && deg !== 2 && deg !== 4 && deg !== 5) return false;
    }
    const [minMidi, maxMidi] = this.midiBounds;
    const midi = pitchToMidi(pitchInKey(this.key, index));
    return midi >= minMidi && midi <= maxMidi;
  }

  private isValidDiatonic(clef: Clef, index: number, lo: number, hi: number): boolean {
    if (index < lo || index > hi) return false;
    const last = this.last[clef];
    if (last !== null && Math.abs(index - last) > this.effectiveMaxLeap()) return false;
    return this.isValidDiatonicRaw(index);
  }

  private nextStyledMelodyDiatonic(clef: Clef): number {
    const [lo, hi] = this.range(clef);
    switch (this.settings.melodicStyle) {
      case 'echo':
        return this.nextEchoDiatonic(clef, lo, hi);
      case 'trill':
        return this.nextTrillDiatonic(clef, lo, hi);
      case 'ostinato':
        return this.nextOstinatoDiatonic(clef, lo, hi);
      case 'scaleRun':
        return this.nextScaleRunDiatonic(clef, lo, hi);
      case 'arpeggio':
        return this.nextArpeggioDiatonic(clef, lo, hi);
      case 'lament':
        return this.nextLamentDiatonic(clef, lo, hi);
      case 'pendulum':
        return this.nextPendulumDiatonic(clef, lo, hi);
      case 'octaves':
        return this.nextOctavesDiatonic(clef, lo, hi);
      default:
        return this.nextMelodyDiatonic(clef);
    }
  }

  private nextEchoDiatonic(clef: Clef, lo: number, hi: number): number {
    const st = this.echoState[clef];
    const [minMidi, maxMidi] = this.midiBounds;
    const maxLeap = this.effectiveMaxLeap();
    const last = this.last[clef];

    if (st.replay.length > 0) {
      let target = Math.max(lo, Math.min(hi, st.replay.shift()!));
      if (last !== null && Math.abs(target - last) > maxLeap) {
        target = last + Math.sign(target - last) * maxLeap;
        target = Math.max(lo, Math.min(hi, target));
      }
      const m = pitchToMidi(pitchInKey(this.key, target));
      if (m >= minMidi && m <= maxMidi) return target;
    }

    const melody = this.nextMelodyDiatonic(clef);
    st.phrase.push(melody);
    if (st.phrase.length >= 4) {
      const p = st.phrase;
      st.replay =
        st.mode === 'retro'
          ? [p[3], p[2], p[1], p[0]]
          : p.map((idx) => 2 * p[0] - idx);
      st.mode = st.mode === 'retro' ? 'invert' : 'retro';
      st.phrase = [];
    }
    return melody;
  }

  private nextTrillDiatonic(clef: Clef, lo: number, hi: number): number {
    const st = this.trillState[clef];
    if (st && st.remaining > 0) {
      const next = st.onB ? st.b : st.a;
      st.onB = !st.onB;
      st.remaining--;
      if (this.isValidDiatonic(clef, next, lo, hi)) return next;
      this.trillState[clef] = null;
    }
    const seed = this.nextMelodyDiatonic(clef);
    const upperPref = this.settings.handBias === 'treble' || seed <= lo;
    const firstTry = seed + (upperPref ? 1 : -1);
    const secondTry = seed + (upperPref ? -1 : 1);
    const partner = this.isValidDiatonic(clef, firstTry, lo, hi)
      ? firstTry
      : this.isValidDiatonic(clef, secondTry, lo, hi)
        ? secondTry
        : null;
    if (partner !== null) {
      this.trillState[clef] = { a: seed, b: partner, remaining: this.rng.int(3, 5), onB: true };
    }
    return seed;
  }

  private nextOstinatoDiatonic(clef: Clef, lo: number, hi: number): number {
    let st = this.ostinatoState[clef];
    if (st && st.pos >= st.motif.length) {
      if (st.repeatsLeft > 0) {
        st.pos = 0;
        st.repeatsLeft--;
      } else {
        st = null;
        this.ostinatoState[clef] = null;
      }
    }
    if (st && st.pos < st.motif.length) {
      const candidate = st.motif[st.pos];
      st.pos++;
      if (this.isValidDiatonic(clef, candidate, lo, hi)) return candidate;
      this.ostinatoState[clef] = null;
    }
    const base = this.nextMelodyDiatonic(clef);
    const maxLeap = this.effectiveMaxLeap();
    const neighbors = [1, -1, 2, -2, Math.min(3, maxLeap), -Math.min(3, maxLeap)]
      .map((d) => base + d)
      .filter((n) => n !== base && Math.abs(n - base) <= maxLeap && n >= lo && n <= hi && this.isValidDiatonicRaw(n));
    if (neighbors.length === 0) return base;
    const nb = this.rng.pick(neighbors);
    const motif = this.rng.chance(0.6) ? [base, base, base, nb] : [base, base, nb, nb];
    this.ostinatoState[clef] = { motif, pos: 1, repeatsLeft: this.rng.int(1, 2) };
    return base;
  }

  private nextScaleStep(clef: Clef, from: number, dir: 1 | -1, lo: number, hi: number): number | null {
    const stepLimit = this.settings.scaleFilter === 'pentatonic' ? 2 : 1;
    for (let d = 1; d <= stepLimit; d++) {
      const idx = from + dir * d;
      if (this.isValidDiatonic(clef, idx, lo, hi)) return idx;
    }
    return null;
  }

  private nextScaleRunDiatonic(clef: Clef, lo: number, hi: number): number {
    const last = this.last[clef];
    if (last === null) {
      this.scaleRunState[clef] = { dir: this.rng.chance(0.5) ? 1 : -1, remaining: this.rng.int(5, 7) };
      return this.nextMelodyDiatonic(clef);
    }
    let st = this.scaleRunState[clef];
    if (!st || st.remaining <= 0) {
      const goUp = last <= lo + 2 ? true : last >= hi - 2 ? false : this.rng.chance(0.5);
      st = { dir: goUp ? 1 : -1, remaining: this.rng.int(5, 8) };
      this.scaleRunState[clef] = st;
    }
    let next = this.nextScaleStep(clef, last, st.dir, lo, hi);
    if (next === null) {
      st.dir = (st.dir === 1 ? -1 : 1) as 1 | -1;
      st.remaining = this.rng.int(4, 7);
      next = this.nextScaleStep(clef, last, st.dir, lo, hi);
    }
    if (next !== null) {
      st.remaining--;
      return next;
    }
    this.scaleRunState[clef] = null;
    return this.nextMelodyDiatonic(clef);
  }

  private nextArpeggioDiatonic(clef: Clef, lo: number, hi: number): number {
    const maxLeap = this.effectiveMaxLeap();
    if (maxLeap < 2) return this.nextMelodyDiatonic(clef);
    const st = this.arpState[clef];
    if (st && st.stepsLeft > 0) {
      let nextPos = st.pos + st.dir;
      if (nextPos >= st.tones.length || nextPos < 0) {
        st.dir = (st.dir === 1 ? -1 : 1) as 1 | -1;
        nextPos = st.pos + st.dir;
      }
      if (nextPos >= 0 && nextPos < st.tones.length) {
        const target = st.tones[nextPos];
        if (this.isValidDiatonic(clef, target, lo, hi)) {
          st.pos = nextPos;
          st.stepsLeft--;
          return target;
        }
      }
      this.arpState[clef] = null;
    }
    const anchor = this.nextMelodyDiatonic(clef);
    const upRaw = [anchor, anchor + 2, anchor + 4, ...(maxLeap >= 3 ? [anchor + 7] : [])].filter(
      (t) => t >= lo && t <= hi && this.isValidDiatonicRaw(t),
    );
    const downRaw = [anchor - 4, anchor - 2, anchor].filter(
      (t) => t >= lo && t <= hi && this.isValidDiatonicRaw(t),
    );
    let tones = upRaw;
    let dir: 1 | -1 = 1;
    if (tones.length < 3 && downRaw.length >= 3) {
      tones = downRaw;
      dir = -1;
    }
    const contiguous: number[] = tones.length ? [tones[0]] : [];
    for (let i = 1; i < tones.length; i++) {
      if (Math.abs(tones[i] - contiguous[contiguous.length - 1]) <= maxLeap) contiguous.push(tones[i]);
    }
    const anchorPos = contiguous.indexOf(anchor);
    if (contiguous.length >= 3 && anchorPos >= 0) {
      this.arpState[clef] = { tones: contiguous, pos: anchorPos, dir, stepsLeft: this.rng.int(4, 6) };
      return anchor;
    }
    this.arpState[clef] = null;
    return anchor;
  }

  private nextLamentDiatonic(clef: Clef, lo: number, hi: number): number {
    const last = this.last[clef];
    if (last === null) {
      this.lamentState[clef] = { remaining: this.rng.int(3, 5) };
      return this.nextMelodyDiatonic(clef);
    }
    const st = this.lamentState[clef];
    if (st && st.remaining > 0) {
      const down = last - 1;
      if (this.isValidDiatonic(clef, down, lo, hi)) {
        st.remaining--;
        return down;
      }
      st.remaining = 0;
    }
    const liftSteps = Math.min(4, this.effectiveMaxLeap());
    for (let d = liftSteps; d >= 2; d--) {
      if (this.isValidDiatonic(clef, last + d, lo, hi)) {
        this.lamentState[clef] = { remaining: this.rng.int(3, 5) };
        return last + d;
      }
    }
    this.lamentState[clef] = { remaining: this.rng.int(2, 4) };
    return this.nextMelodyDiatonic(clef);
  }

  private nextPendulumDiatonic(clef: Clef, lo: number, hi: number): number {
    const last = this.last[clef];
    const anchor = this.anchor[clef];
    if (last === null || anchor === null || !this.isValidDiatonic(clef, anchor, lo, hi)) {
      return this.nextMelodyDiatonic(clef);
    }
    if (last !== anchor) return anchor;
    const maxSpread = Math.min(4, this.effectiveMaxLeap());
    const minSpread = Math.min(2, maxSpread);
    const candidates: number[] = [];
    for (let d = minSpread; d <= maxSpread; d++) {
      if (this.isValidDiatonic(clef, anchor + d, lo, hi)) candidates.push(anchor + d);
      if (this.isValidDiatonic(clef, anchor - d, lo, hi)) candidates.push(anchor - d);
    }
    return candidates.length > 0 ? this.rng.pick(candidates) : this.nextMelodyDiatonic(clef);
  }

  private nextOctavesDiatonic(clef: Clef, lo: number, hi: number): number {
    const st = this.octaveState[clef];
    if (st && st.remaining > 0) {
      const target = st.onHigh ? st.high : st.base;
      st.onHigh = !st.onHigh;
      st.remaining--;
      if (this.isValidDiatonic(clef, target, lo, hi)) return target;
      this.octaveState[clef] = null;
    }

    const maxLeap = this.effectiveMaxLeap();
    const jump = maxLeap >= 7 ? 7 : Math.min(maxLeap, 4);
    const base = this.nextMelodyDiatonic(clef);
    const [minMidi, maxMidi] = this.midiBounds;
    const fitsRaw = (idx: number) => {
      if (idx < lo || idx > hi || !this.isValidDiatonicRaw(idx)) return false;
      const m = pitchToMidi(pitchInKey(this.key, idx));
      return m >= minMidi && m <= maxMidi;
    };

    const up = base + jump;
    const down = base - jump;
    if (fitsRaw(up)) {
      this.octaveState[clef] = { base, high: up, onHigh: true, remaining: this.rng.int(2, 4) };
      return base;
    }
    if (fitsRaw(down)) {
      this.octaveState[clef] = { base, high: down, onHigh: true, remaining: this.rng.int(2, 4) };
      return base;
    }
    return base;
  }

  private nextAtonalPick(clef: Clef): { index: number; alter: Alter | null } | null {
    if (this.twelveToneRow.length === 0) {
      const row = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
      for (let i = row.length - 1; i > 0; i--) {
        const j = this.rng.int(0, i);
        [row[i], row[j]] = [row[j], row[i]];
      }
      this.twelveToneRow = row;
    }
    const targetPc = this.twelveToneRow.shift()!;
    const [lo, hi] = this.range(clef);
    const [minMidi, maxMidi] = this.midiBounds;
    const last = this.last[clef];
    const maxLeap = this.effectiveMaxLeap();
    const center = (lo + hi) / 2;

    const opts: { index: number; alter: Alter | null }[] = [];
    const weights: number[] = [];
    for (let index = lo; index <= hi; index++) {
      if (last !== null && Math.abs(index - last) > maxLeap) continue;
      const base = pitchInKey(this.key, index);
      const step = pitchFromDiatonic(index).step;
      const allowChromatic = this.effectiveAccidentalChance() > 0;
      const alters: (Alter | null)[] = allowChromatic ? [null, -1, 0, 1] : [null];
      for (const a of alters) {
        const pitch = a === null ? base : { ...base, alter: a };
        if (a !== null && (a === base.alter || isRareSpelling(step, a))) continue;
        const midi = pitchToMidi(pitch);
        if (midi < minMidi || midi > maxMidi) continue;
        if (((midi % 12) + 12) % 12 !== targetPc) continue;
        opts.push({ index, alter: a === null ? null : a });
        const dist = last !== null ? Math.abs(index - last) : Math.abs(index - center);
        weights.push(1 / (1 + 0.35 * dist));
      }
    }
    if (opts.length === 0) return null;
    return this.rng.weighted(opts, weights);
  }

  private updatePhraseState(clef: Clef, melody: number): void {
    const prev = this.prev[clef];
    const last = this.last[clef];
    const style = this.settings.melodicStyle ?? 'free';
    const [lo, hi] = this.range(clef);

    if (last !== null && melody === last) {
      this.sameRepeat[clef]++;
    } else {
      this.sameRepeat[clef] = 1;
    }

    if (prev !== null && last !== null && melody === prev && Math.abs(last - prev) === 1) {
      this.trillCount[clef]++;
    } else {
      this.trillCount[clef] = 0;
    }

    if (melody >= hi - 1) {
      this.dir[clef] = -1;
      this.streak[clef] = 0;
    } else if (melody <= lo + 1) {
      this.dir[clef] = 1;
      this.streak[clef] = 0;
    } else if (last !== null && melody !== last) {
      const stepDir: 1 | -1 = melody > last ? 1 : -1;
      if (stepDir === this.dir[clef]) {
        const limit = style === 'scaleRun' ? 6 : style === 'lament' ? 4 : 3;
        this.streak[clef]++;
        if (this.streak[clef] >= limit) {
          this.dir[clef] = (this.dir[clef] === 1 ? -1 : 1) as 1 | -1;
          this.streak[clef] = 0;
        }
      } else {
        this.dir[clef] = stepDir;
        this.streak[clef] = 1;
      }
    }

    this.handNotes[clef]++;
    const anchorRefresh = style === 'pendulum' ? 6 : 8;
    if (this.anchor[clef] === null || this.handNotes[clef] % anchorRefresh === 0) {
      this.anchor[clef] = melody;
    }

    this.prev[clef] = last;
    this.last[clef] = melody;
    if (this.motif && (clef === 'treble' || this.clefs.length === 1)) {
      const barIdx = Math.floor(this.currentEventBeat / BEATS_PER_BAR);
      if (barIdx % 4 < 2) {
        this.motifCursor = (this.motifCursor + 1) % this.motif.length;
      }
    }
  }

  private shouldPlayChord(): boolean {
    return this.settings.maxChordSize > 1 && this.rng.chance(this.effectiveChordChance());
  }

  private styleWeight(clef: Clef, index: number, lo: number, hi: number): number {
    const style = this.settings.melodicStyle ?? 'free';
    if (style === 'free') return 1;

    const maxLeap = this.effectiveMaxLeap();
    const last = this.last[clef];
    const prev = this.prev[clef];
    const anchor = this.anchor[clef];
    const interval = last !== null ? Math.abs(index - last) : 0;
    let mult = 1;

    if (style === 'ostinato') {
      if (last !== null) {
        if (interval === 0) mult *= this.sameRepeat[clef] < 3 ? 6.5 : 0.35;
        else if (interval <= 2) mult *= 1.4;
        else mult *= 0.65;
      }
      if (anchor !== null && index === anchor) mult *= 2.2;
    } else if (style === 'trill') {
      if (prev !== null && last !== null && Math.abs(last - prev) === 1 && Math.abs(prev - last) <= maxLeap) {
        if (index === prev) mult *= this.trillCount[clef] < 4 ? 7.5 : 0.3;
        else if (interval === 1) mult *= 2.2;
      } else if (last !== null) {
        if (interval === 1) mult *= 3.2;
        else if (interval === 0) mult *= 0.4;
      }
      if (clef === 'treble' && hi > lo) {
        const rel = (index - lo) / (hi - lo);
        mult *= 0.8 + 0.55 * rel;
      }
    } else if (style === 'arpeggio') {
      if (last !== null) {
        if (interval === 2) mult *= 4.2;
        else if (interval === 4 && maxLeap >= 4) mult *= 2.2;
        else if (interval === 1) mult *= 0.65;
        else if (interval === 0) mult *= 0.25;
        if (index !== last && (index > last ? 1 : -1) === this.dir[clef]) {
          mult *= 2.4;
        }
      }
    } else if (style === 'lament') {
      if (last !== null) {
        if (interval === 1) mult *= 4.2;
        else if (interval === 0) mult *= 0.3;
        else if (interval >= 3) mult *= 0.35;
        if (index !== last && (index > last ? 1 : -1) === this.dir[clef]) {
          mult *= 4.5;
        }
      }
    } else if (style === 'pendulum') {
      if (anchor !== null && last !== null) {
        if (last === anchor) {
          if (interval >= 2 && interval <= Math.min(4, maxLeap)) mult *= 3.6;
          else if (interval === 0) mult *= 0.25;
        } else {
          if (index === anchor) mult *= 6.0;
          else if (interval === 0) mult *= 0.4;
        }
      }
    } else if (style === 'stomp') {
      if (last !== null) {
        if (interval === 3 || interval === 4) mult *= 3.0;
        else if (maxLeap < 3 && interval === 2) mult *= 2.4;
        else if (interval === 0) mult *= 1.8;
        else if (interval === 1) mult *= 0.7;
      }
      if (hi > lo) {
        const rel = (index - lo) / (hi - lo);
        mult *= 1.35 - 0.55 * rel;
      }
    } else if (style === 'scaleRun') {
      if (last !== null) {
        if (interval === 1) {
          mult *= index !== last && (index > last ? 1 : -1) === this.dir[clef] ? 7.5 : 2.8;
        } else if (interval === 0) {
          mult *= 0.2;
        } else if (interval >= 3) {
          mult *= 0.25;
        }
      }
    } else if (style === 'tritone') {
      if (last !== null) {
        if (interval === 3 || interval === 4) mult *= 4.5;
        else if (interval === 0) mult *= 0.25;
      }
    }

    return mult;
  }

  private nextMelodyDiatonic(clef: Clef): number {
    const [lo, hi] = this.range(clef);
    const [minMidi, maxMidi] = this.midiBounds;
    const last = this.last[clef];
    const biasShift = this.settings.handBias === 'treble' ? 0.62 : this.settings.handBias === 'bass' ? 0.35 : 0.5;
    const center = lo + (hi - lo) * biasShift;
    const halfSpan = Math.max(1, (hi - lo) / 2);
    const maxLeap = this.effectiveMaxLeap();
    // Harder settings flatten the interval curve moderately so leaps still accent close steps.
    const leapiness = Math.min(0.45, Math.max(0, (maxLeap - 3) / 10));
    const candidates: number[] = [];
    const weights: number[] = [];
    const scaleFilter = this.settings.scaleFilter ?? 'diatonic';
    for (let index = lo; index <= hi; index++) {
      const relDeg = this.relKeyDegree(index);
      if (scaleFilter === 'pentatonic' && relDeg !== 0 && relDeg !== 1 && relDeg !== 2 && relDeg !== 4 && relDeg !== 5) {
        continue;
      }
      const midi = pitchToMidi(pitchInKey(this.key, index));
      if (midi < minMidi || midi > maxMidi) continue;
      let weight = 1;
      if (last !== null) {
        const interval = Math.abs(index - last);
        if (interval > maxLeap) continue;
        weight = Math.pow(INTERVAL_WEIGHTS[Math.min(interval, INTERVAL_WEIGHTS.length - 1)], 1 - leapiness);
        if (interval === 0 && this.sameRepeat[clef] >= 3) weight *= 0.25;
      }
      if (scaleFilter === 'blues') {
        weight *= relDeg === 3 || relDeg === 6 ? 0.15 : 2.4;
      } else if (scaleFilter === 'harmonicMinor') {
        weight *= relDeg === 5 || relDeg === 4 || relDeg === 3 ? 1.5 : 1;
      }
      const edge = Math.abs(index - center) / halfSpan;
      weight *= 1.2 - 0.6 * edge * edge;
      weight *= 1 + 2.5 * clamp01(this.weakness(midi));
      weight *= this.styleWeight(clef, index, lo, hi);
      weight *= this.harmonicWeight(clef, index, relDeg);
      candidates.push(index);
      weights.push(weight);
    }
    if (candidates.length === 0) {
      const target = last ?? center;
      let best = Math.round(Math.min(hi, Math.max(lo, target)));
      let bestDist = Infinity;
      for (let index = lo; index <= hi; index++) {
        const midi = pitchToMidi(pitchInKey(this.key, index));
        if (midi < minMidi || midi > maxMidi) continue;
        const dist = Math.abs(index - target);
        if (dist < bestDist) {
          bestDist = dist;
          best = index;
        }
      }
      return best;
    }
    return this.rng.weighted(candidates, weights);
  }

  /**
   * Aligns generated melody and bass notes with the active bar's BGM chord progression
   * and 4-bar phrase structure so strong beats land on consonant chord tones (root, 3rd, 5th),
   * weak beats flow via passing tones, and 4-bar phrase endings resolve cleanly.
   */
  private harmonicWeight(clef: Clef, index: number, relDeg: number): number {
    if (!this.progression && !this.motif) return 1;
    const barIdx = Math.floor(this.currentEventBeat / BEATS_PER_BAR);
    const beatInBar = this.currentEventBeat - barIdx * BEATS_PER_BAR;
    let mult = 1;

    // 1. Classical repertoire motif guidance during Statement Bars (bars 1–2 of each 4-bar phrase)
    // Skip when an explicit signature melodicStyle is active so monster themes remain unmistakable.
    const freeStyle = !this.settings.melodicStyle || this.settings.melodicStyle === 'free';
    if (freeStyle && this.motif && (clef === 'treble' || this.clefs.length === 1) && barIdx % 4 < 2) {
      const motifStep = this.motif[this.motifCursor % this.motif.length];
      const targetRelDeg = (((5 + motifStep) % 7) + 7) % 7;
      if (relDeg === targetRelDeg) {
        mult *= 6.2;
      } else {
        const degDist = Math.min(
          ((relDeg - targetRelDeg) % 7 + 7) % 7,
          ((targetRelDeg - relDeg) % 7 + 7) % 7,
        );
        if (degDist === 1) mult *= 1.65;
      }
    }

    if (!this.progression) return mult;
    const chordDeg = this.progression[barIdx % this.progression.length];
    const chordTone = (((relDeg - chordDeg) % 7) + 7) % 7;
    const isDownbeat = beatInBar < 0.01;
    const isHalfBar = Math.abs(beatInBar - 2) < 0.01;
    const isStrongBeat = isDownbeat || isHalfBar || this.currentEventDuration >= 1.5;
    const isPhraseEnd = barIdx % 4 === 3 && beatInBar >= 2;
    const last = this.last[clef];

    if (clef === 'bass') {
      if (isDownbeat || this.currentEventDuration >= 2) {
        if (chordTone === 0) mult *= 4.2;
        else if (chordTone === 4) mult *= 2.4;
        else if (chordTone === 2) mult *= 1.55;
        else mult *= 0.45;
      } else if (isHalfBar) {
        if (chordTone === 4) mult *= 2.8;
        else if (chordTone === 0) mult *= 2.2;
        else if (chordTone === 2) mult *= 1.5;
      } else if (chordTone === 0 || chordTone === 2 || chordTone === 4) {
        mult *= 1.45;
      }
    } else {
      if (isStrongBeat) {
        if (chordTone === 0) mult *= isDownbeat ? 2.85 : 2.15;
        else if (chordTone === 2) mult *= isDownbeat ? 2.55 : 2.0;
        else if (chordTone === 4) mult *= isDownbeat ? 2.45 : 1.95;
        else if (chordTone === 6 || chordTone === 5) mult *= 1.2;
        else if (chordTone === 3 && this.currentEventDuration >= 1.5) mult *= 0.52;
      } else {
        // Weak beats: reward smooth stepwise passing motion or chord arpeggiation
        if (last !== null && Math.abs(index - last) === 1) mult *= 1.55;
        if (chordTone === 0 || chordTone === 2 || chordTone === 4) mult *= 1.3;
      }
    }

    if (isPhraseEnd) {
      if (chordTone === 0 || relDeg === 0 || relDeg === 5) mult *= 2.1;
      else if (chordTone === 4 || relDeg === 4) mult *= 1.55;
    }

    return mult;
  }

  private makeGraceNote(mainNotes: StaffNote[]): StaffNote | null {
    const trebleNotes = mainNotes.filter((n) => n.clef === 'treble');
    const pool = trebleNotes.length > 0 ? trebleNotes : mainNotes;
    if (pool.length === 0) return null;
    const anchor = pool.reduce((a, b) => (b.midi > a.midi ? b : a));
    const anchorDiatonic = diatonicIndex(anchor.pitch);
    const [minMidi, maxMidi] = this.midiBounds;
    const preferDir = this.rng.chance(0.55) ? -1 : 1;

    for (const dir of [preferDir, -preferDir]) {
      const base = pitchInKey(this.key, anchorDiatonic + dir);
      let pitch: Pitch = base;
      if (dir === -1 && this.effectiveAccidentalChance() > 0.05 && this.rng.chance(0.35)) {
        const raised: Alter = Math.min(1, base.alter + 1) as Alter;
        if (raised !== base.alter && !isRareSpelling(base.step, raised)) {
          const chromaticPitch: Pitch = { ...base, alter: raised };
          const chromaticMidi = pitchToMidi(chromaticPitch);
          if (chromaticMidi >= minMidi && chromaticMidi <= maxMidi && chromaticMidi !== anchor.midi) {
            pitch = chromaticPitch;
          }
        }
      }
      const midi = pitchToMidi(pitch);
      if (midi >= minMidi && midi <= maxMidi && midi !== anchor.midi) {
        return { pitch, midi, clef: anchor.clef, accidental: null };
      }
    }
    return null;
  }

  private chromaticAlter(index: number, clef: Clef): Alter | null {
    if (!this.rng.chance(this.effectiveAccidentalChance())) return null;
    const [minMidi, maxMidi] = this.midiBounds;
    const step = pitchFromDiatonic(index).step;
    const inKey = keyAlter(this.key, step);
    const base = pitchInKey(this.key, index);
    const options = ([-1, 0, 1] as Alter[]).filter((a) => {
      if (a === inKey || isRareSpelling(step, a)) return false;
      const midi = pitchToMidi({ ...base, alter: a });
      return midi >= minMidi && midi <= maxMidi;
    });
    if (options.length === 0) return null;

    const scaleFilter = this.settings.scaleFilter ?? 'diatonic';
    const relDeg = this.relKeyDegree(index);
    if (scaleFilter === 'harmonicMinor' && relDeg === 4) {
      const raised = options.find((a) => a > inKey);
      if (raised !== undefined && this.rng.chance(0.9)) return raised;
    }
    if (scaleFilter === 'blues' && (relDeg === 1 || relDeg === 2)) {
      const blue = relDeg === 1 ? options.find((a) => a > inKey) : options.find((a) => a < inKey);
      if (blue !== undefined && this.rng.chance(0.85)) return blue;
    }
    if (this.settings.melodicStyle === 'tritone') {
      const prevMidi = this.lastMidi[clef];
      if (prevMidi !== null) {
        const tritone = options.find((a) => Math.abs(pitchToMidi({ ...base, alter: a }) - prevMidi) % 12 === 6);
        if (tritone !== undefined && this.rng.chance(0.85)) return tritone;
      }
    }

    const bias = this.settings.accidentalBias ?? 'either';
    if (bias === 'flat') {
      const flats = options.filter((a) => a < inKey);
      if (flats.length > 0 && this.rng.chance(0.85)) return this.rng.pick(flats);
    } else if (bias === 'sharp') {
      const sharps = options.filter((a) => a > inKey);
      if (sharps.length > 0 && this.rng.chance(0.85)) return this.rng.pick(sharps);
    }
    return this.rng.pick(options);
  }

  private buildChord(clef: Clef, melody: number): number[] {
    const size = this.rng.int(2, this.settings.maxChordSize);
    const voicing = this.settings.chordVoicing ?? 'balanced';
    // Intervals in letter steps below (treble) or above (bass) the melody note; no seconds except clusters, max an octave.
    let shapes: number[][];
    if (voicing === 'inversions') {
      const phase = this.inversionPhase % 3;
      this.inversionPhase++;
      shapes =
        size === 2
          ? phase === 0
            ? [[2]]
            : phase === 1
              ? [[3]]
              : [[4]]
          : phase === 0
            ? [[2, 4]]
            : phase === 1
              ? [[2, 5]]
              : [[3, 5]];
    } else if (voicing === 'clusters') {
      shapes = size === 2 ? [[1]] : [[1, 2]];
    } else if (voicing === 'fifths') {
      shapes = size === 2 ? [[4], [4], [4], [4], [3], [7]] : [[4, 7], [2, 4]];
    } else if (voicing === 'octaves') {
      shapes = size === 2 ? [[7]] : [[4, 7], [2, 7]];
    } else if (voicing === 'triads') {
      shapes = size === 2 ? [[2], [2], [4], [5]] : [[2, 4], [2, 5], [3, 5]];
    } else {
      shapes = size === 2 ? [[2], [3], [4], [5], [7]] : [[2, 4], [2, 5], [3, 5]];
    }
    const direction = clef === 'treble' ? -1 : 1;
    const [lo, hi] = this.range(clef);
    const [minMidi, maxMidi] = this.midiBounds;
    const filterShapes = (dir: number) =>
      shapes.filter((shape) =>
        shape.every((i) => {
          const index = melody + dir * i;
          if (index < lo - 2 || index > hi + 2) return false;
          const midi = pitchToMidi(pitchInKey(this.key, index));
          return midi >= minMidi && midi <= maxMidi;
        }),
      );
    let chosenDir = direction;
    let valid = filterShapes(direction);
    if (valid.length === 0) {
      valid = filterShapes(-direction);
      chosenDir = -direction;
    }
    if (valid.length === 0) return [melody];
    if (this.progression && valid.length > 1) {
      const barIdx = Math.floor(this.currentEventBeat / BEATS_PER_BAR);
      const chordDeg = this.progression[barIdx % this.progression.length];
      const shapeWeights = valid.map((shape) => {
        let w = 1;
        for (const i of shape) {
          const deg = this.relKeyDegree(melody + chosenDir * i);
          const ct = (((deg - chordDeg) % 7) + 7) % 7;
          if (ct === 0 || ct === 2 || ct === 4) w *= 2.4;
          else if (ct === 6 || ct === 5) w *= 1.15;
          else w *= 0.6;
        }
        return w;
      });
      return [melody, ...this.rng.weighted(valid, shapeWeights).map((i) => melody + chosenDir * i)];
    }
    return [melody, ...this.rng.pick(valid).map((i) => melody + chosenDir * i)];
  }

  /** Accidentals last until the end of the bar, per staff position, like in printed music. */
  private assignAccidentals(events: NoteEvent[]): void {
    const inEffect = new Map<string, Alter>();
    for (const event of events) {
      for (const note of event.notes) {
        const slot = `${note.clef}:${diatonicIndex(note.pitch)}`;
        const current = inEffect.get(slot) ?? keyAlter(this.key, note.pitch.step);
        note.accidental = note.pitch.alter !== current ? note.pitch.alter : null;
        inEffect.set(slot, note.pitch.alter);
      }
    }
  }
}

/** E♯, B♯, C♭ and F♭ are correct but confusing outside extreme keys, so random accidentals avoid them. */
function isRareSpelling(step: number, alter: Alter): boolean {
  return (alter === 1 && (step === 2 || step === 6)) || (alter === -1 && (step === 0 || step === 3));
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
