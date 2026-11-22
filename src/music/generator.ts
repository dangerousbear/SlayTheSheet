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
  readonly notes: StaffNote[];
}

export type PerformanceOutcome = 'perfect' | 'great' | 'good' | 'wrong' | 'miss';

export type AdaptationProfile = 'standard' | 'fightRamp';

export interface MusicGeneratorOptions {
  /** Starting adaptation offset in [-1, 1]; negative starts easier than base settings. */
  initialAdaptation?: number;
  /** 'fightRamp' escalates difficulty on every hit and drops back on mistakes/misses. */
  adaptationProfile?: AdaptationProfile;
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
  private nextId = 1;
  private adaptation: number;
  private readonly adaptationProfile: AdaptationProfile;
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
    return Math.max(1, Math.min(9, this.settings.maxLeap + delta));
  }

  private effectiveChordChance(): number {
    const ramp = this.adaptationProfile === 'fightRamp';
    return this.scaledChance(this.settings.chordChance, 0.25, 0.7, ramp ? 0.55 : 0.3, ramp ? 0.85 : 0.75);
  }

  private effectiveHandsTogether(): number {
    const ramp = this.adaptationProfile === 'fightRamp';
    return this.scaledChance(this.settings.handsTogether, 0.2, 0.65, ramp ? 0.5 : 0.25, ramp ? 0.9 : 0.85);
  }

  private effectiveAccidentalChance(): number {
    const ramp = this.adaptationProfile === 'fightRamp';
    return this.scaledChance(this.settings.accidentalChance, 0.2, 0.65, ramp ? 0.5 : 0.25, ramp ? 0.55 : 0.45);
  }

  private effectiveGraceChance(): number {
    const ramp = this.adaptationProfile === 'fightRamp';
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
      const notes = this.generateNotes();
      if (beat > this.beat && duration >= 1 && this.rng.chance(graceChance)) {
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
        } else {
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
        if (p.durations.some((d) => d >= 2)) w *= 2.4;
        if (p.durations.filter((d) => d === 0.5).length >= 4) w *= 0.5;
      } else if (style === 'march') {
        if (!p.durations.includes(4) && !p.durations.some((d) => d === 1.5 || d === 3)) w *= 2.4;
      } else if (style === 'flowing') {
        if (p.durations.includes(2)) w *= 2.2;
      } else if (style === 'dotted') {
        if (p.durations.some((d) => d === 1.5 || d === 3)) w *= 2.8;
      } else if (style === 'syncopated') {
        if (p.syncopated) w *= 4.5;
        else if (p.level >= 2) w *= 0.65;
      }
      return w;
    });
    return this.rng.weighted(allowed, weights).durations;
  }

  private chooseHands(): Clef[] {
    if (this.clefs.length === 1) return [this.clefs[0]];
    if (this.rng.chance(this.effectiveHandsTogether())) return ['treble', 'bass'];
    const bias = this.settings.handBias ?? 'balanced';
    if (bias === 'treble') return [this.rng.chance(0.8) ? 'treble' : 'bass'];
    if (bias === 'bass') return [this.rng.chance(0.8) ? 'bass' : 'treble'];
    const previous = this.lastHands.length === 1 ? this.lastHands[0] : null;
    if (this.settings.melodicStyle === 'pendulum' && previous) {
      return [this.rng.chance(0.72) ? (previous === 'treble' ? 'bass' : 'treble') : previous];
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

  private generateHand(clef: Clef): StaffNote[] {
    if (this.settings.melodicStyle === 'atonal') {
      const pick = this.nextAtonalPick(clef);
      if (pick) {
        this.updatePhraseState(clef, pick.index);
        const diatonics = this.shouldPlayChord() ? this.buildChord(clef, pick.index) : [pick.index];
        const useAlter = diatonics.length === 1 && pick.alter !== null ? pick.alter : null;
        const staffNotes = diatonics.map((index) => {
          const inKey = pitchInKey(this.key, index);
          const pitch: Pitch = index === pick.index && useAlter !== null ? { ...inKey, alter: useAlter } : inKey;
          return { pitch, midi: pitchToMidi(pitch), clef, accidental: null };
        });
        this.lastMidi[clef] = staffNotes[0]?.midi ?? this.lastMidi[clef];
        return staffNotes;
      }
    }

    const melody = this.nextEchoOrMelodyDiatonic(clef);
    this.updatePhraseState(clef, melody);
    const diatonics = this.shouldPlayChord() ? this.buildChord(clef, melody) : [melody];
    // Random accidentals only on single notes, so chords stay consonant.
    const melodyAlter = diatonics.length === 1 ? this.chromaticAlter(melody, clef) : null;
    const staffNotes = diatonics.map((index) => {
      const inKey = pitchInKey(this.key, index);
      const pitch: Pitch = index === melody && melodyAlter !== null ? { ...inKey, alter: melodyAlter } : inKey;
      return { pitch, midi: pitchToMidi(pitch), clef, accidental: null };
    });
    this.lastMidi[clef] = staffNotes[0]?.midi ?? this.lastMidi[clef];
    return staffNotes;
  }

  private relKeyDegree(index: number): number {
    const tonicStep = (((this.key.fifths * 4) % 7) + 7) % 7;
    return (((index - tonicStep) % 7) + 7) % 7;
  }

  private nextEchoOrMelodyDiatonic(clef: Clef): number {
    if (this.settings.melodicStyle !== 'echo') return this.nextMelodyDiatonic(clef);
    const st = this.echoState[clef];
    const [lo, hi] = this.range(clef);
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
    const center = (lo + hi) / 2;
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
    } else if (voicing === 'triads') {
      shapes = size === 2 ? [[2], [2], [4], [5]] : [[2, 4], [2, 5], [3, 5]];
    } else {
      shapes = size === 2 ? [[2], [3], [4], [5], [7]] : [[2, 4], [2, 5], [3, 5]];
    }
    const direction = clef === 'treble' ? -1 : 1;
    const [lo, hi] = this.range(clef);
    const [minMidi, maxMidi] = this.midiBounds;
    const valid = shapes.filter((shape) =>
      shape.every((i) => {
        const index = melody + direction * i;
        if (index < lo - 2 || index > hi + 2) return false;
        const midi = pitchToMidi(pitchInKey(this.key, index));
        return midi >= minMidi && midi <= maxMidi;
      }),
    );
    if (valid.length === 0) return [melody];
    return [melody, ...this.rng.pick(valid).map((i) => melody + direction * i)];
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
