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

export interface MusicSource {
  readonly key: KeySignature;
  readonly clefs: readonly Clef[];
  generateBars(count: number): NoteEvent[];
}

export const BEATS_PER_BAR = 4;

interface RhythmPattern {
  level: number;
  durations: number[];
  weight: number;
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
  { level: 3, durations: [1.5, 0.5, 1, 1], weight: 1 },
  { level: 3, durations: [1, 1, 1.5, 0.5], weight: 1 },
  { level: 3, durations: [1.5, 0.5, 2], weight: 0.7 },
  { level: 3, durations: [3, 1], weight: 0.5 },
];

/** Relative likelihood of melodic intervals (index = letter steps). Steps dominate, like real melodies. */
const INTERVAL_WEIGHTS = [0.3, 3, 2.2, 1.4, 1.1, 0.9, 0.8, 0.8, 0.6, 0.5];

/** Returns 0 (mastered) to 1 (needs practice) for a MIDI note; used to bias note choice. */
export type WeaknessFn = (midi: number) => number;

export class MusicGenerator implements MusicSource {
  readonly key: KeySignature;
  readonly clefs: readonly Clef[];
  private beat = 0;
  private nextId = 1;
  private readonly last: Record<Clef, number | null> = { treble: null, bass: null };
  private lastHands: Clef[] = [];

  constructor(
    private readonly settings: DifficultySettings,
    private readonly rng: Rng,
    private readonly weakness: WeaknessFn = () => 0,
  ) {
    this.key = keyByName(rng.pick(settings.keys.length ? settings.keys : ['C']));
    this.clefs = settings.clefMode === 'grand' ? ['treble', 'bass'] : [settings.clefMode];
  }

  generateBars(count: number): NoteEvent[] {
    const events: NoteEvent[] = [];
    for (let i = 0; i < count; i++) events.push(...this.generateBar());
    return events;
  }

  private generateBar(): NoteEvent[] {
    const events: NoteEvent[] = [];
    let beat = this.beat;
    for (const duration of this.pickPattern()) {
      const notes = this.generateNotes();
      if (beat > this.beat && duration >= 1 && this.rng.chance(this.settings.graceChance ?? 0)) {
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
    // Favor the newest rhythms a little and bias toward the encounter's rhythmic character.
    const weights = allowed.map((p) => {
      let w = p.weight * (p.level === level && level > 0 ? 1.6 : 1);
      if (style === 'heavy') {
        if (p.durations.some((d) => d >= 2)) w *= 2.4;
        if (p.durations.filter((d) => d === 0.5).length >= 4) w *= 0.5;
      } else if (style === 'march') {
        if (!p.durations.includes(4) && !p.durations.some((d) => d === 1.5 || d === 3)) w *= 2.4;
      } else if (style === 'flowing') {
        if (p.durations.includes(2)) w *= 2.2;
      } else if (style === 'dotted') {
        if (p.durations.some((d) => d === 1.5 || d === 3)) w *= 2.8;
      }
      return w;
    });
    return this.rng.weighted(allowed, weights).durations;
  }

  private chooseHands(): Clef[] {
    if (this.clefs.length === 1) return [this.clefs[0]];
    if (this.rng.chance(this.settings.handsTogether)) return ['treble', 'bass'];
    const bias = this.settings.handBias ?? 'balanced';
    if (bias === 'treble') return [this.rng.chance(0.8) ? 'treble' : 'bass'];
    if (bias === 'bass') return [this.rng.chance(0.8) ? 'bass' : 'treble'];
    const previous = this.lastHands.length === 1 ? this.lastHands[0] : null;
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
    const melody = this.nextMelodyDiatonic(clef);
    this.last[clef] = melody;
    const diatonics = this.shouldPlayChord() ? this.buildChord(clef, melody) : [melody];
    // Random accidentals only on single notes, so chords stay consonant.
    const melodyAlter = diatonics.length === 1 ? this.chromaticAlter(melody) : null;
    return diatonics.map((index) => {
      const inKey = pitchInKey(this.key, index);
      const pitch: Pitch = index === melody && melodyAlter !== null ? { ...inKey, alter: melodyAlter } : inKey;
      return { pitch, midi: pitchToMidi(pitch), clef, accidental: null };
    });
  }

  private shouldPlayChord(): boolean {
    return this.settings.maxChordSize > 1 && this.rng.chance(this.settings.chordChance);
  }

  private nextMelodyDiatonic(clef: Clef): number {
    const [lo, hi] = this.range(clef);
    const [minMidi, maxMidi] = this.midiBounds;
    const last = this.last[clef];
    const center = (lo + hi) / 2;
    const halfSpan = Math.max(1, (hi - lo) / 2);
    // Harder settings flatten the interval curve so leaps appear more often.
    const leapiness = Math.min(0.6, Math.max(0, (this.settings.maxLeap - 3) / 8));
    const candidates: number[] = [];
    const weights: number[] = [];
    for (let index = lo; index <= hi; index++) {
      const midi = pitchToMidi(pitchInKey(this.key, index));
      if (midi < minMidi || midi > maxMidi) continue;
      let weight = 1;
      if (last !== null) {
        const interval = Math.abs(index - last);
        if (interval > this.settings.maxLeap) continue;
        weight = Math.pow(INTERVAL_WEIGHTS[Math.min(interval, INTERVAL_WEIGHTS.length - 1)], 1 - leapiness);
      }
      const edge = Math.abs(index - center) / halfSpan;
      weight *= 1.2 - 0.6 * edge * edge;
      weight *= 1 + 2.5 * clamp01(this.weakness(midi));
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
      if (dir === -1 && this.settings.accidentalChance > 0.05 && this.rng.chance(0.35)) {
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

  private chromaticAlter(index: number): Alter | null {
    if (!this.rng.chance(this.settings.accidentalChance)) return null;
    const [minMidi, maxMidi] = this.midiBounds;
    const step = pitchFromDiatonic(index).step;
    const inKey = keyAlter(this.key, step);
    const base = pitchInKey(this.key, index);
    const options = ([-1, 0, 1] as Alter[]).filter((a) => {
      if (a === inKey || isRareSpelling(step, a)) return false;
      const midi = pitchToMidi({ ...base, alter: a });
      return midi >= minMidi && midi <= maxMidi;
    });
    return options.length ? this.rng.pick(options) : null;
  }

  private buildChord(clef: Clef, melody: number): number[] {
    const size = this.rng.int(2, this.settings.maxChordSize);
    // Intervals in letter steps below (treble) or above (bass) the melody note; no seconds, max an octave.
    const shapes = size === 2 ? [[2], [3], [4], [5], [7]] : [[2, 4], [2, 5], [3, 5]];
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
