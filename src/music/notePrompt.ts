import type { InputHub, InputSource } from '../input/inputHub';
import type { DifficultySettings } from './difficulty';
import type { WeaknessFn } from './generator';
import type { Rng } from './rng';
import {
  type Alter,
  type Clef,
  type KeySignature,
  type Pitch,
  keyAlter,
  keyByName,
  pitchInKey,
  pitchToMidi,
} from './theory';

export interface NotePrompt {
  readonly pitch: Pitch;
  readonly midi: number;
  readonly clef: Clef;
  readonly accidental: Alter | null;
}

export interface PickPromptOptions {
  acceptAnyOctave?: boolean;
  weakness?: WeaknessFn;
  key?: KeySignature;
  accidentalChance?: number;
}

function mod12(midi: number): number {
  return ((midi % 12) + 12) % 12;
}

function isRareSpelling(step: number, alter: Alter): boolean {
  return (alter === 1 && (step === 2 || step === 6)) || (alter === -1 && (step === 0 || step === 3));
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** Picks `count` unique sight-reading note prompts from the player's current difficulty settings. */
export function pickPromptNotes(
  difficulty: DifficultySettings,
  count: number,
  rng: Rng,
  opts: PickPromptOptions = {},
): NotePrompt[] {
  if (count <= 0) return [];
  const acceptAnyOctave = opts.acceptAnyOctave ?? false;
  const weakness = opts.weakness;
  const [minMidi, maxMidi] = difficulty.keyboardRange ?? [21, 108];
  const clef: Clef = 'treble';
  const [lo, hi] = difficulty.trebleRange;
  const accidentalChance = clamp01(opts.accidentalChance ?? difficulty.accidentalChance);
  const key = opts.key ?? keyByName(rng.pick(difficulty.keys.length ? difficulty.keys : ['C']));

  const dedupKey = (midi: number) => (acceptAnyOctave ? mod12(midi) : midi);
  const seen = new Set<number>();
  const pool: { prompt: NotePrompt; weight: number }[] = [];

  for (let diatonic = lo; diatonic <= hi; diatonic++) {
    const base = pitchInKey(key, diatonic);
    let pitch = base;
    if (rng.chance(accidentalChance)) {
      const inKey = keyAlter(key, base.step);
      const options = ([-1, 0, 1] as Alter[]).filter((a) => {
        if (a === inKey || isRareSpelling(base.step, a)) return false;
        const m = pitchToMidi({ ...base, alter: a });
        return m >= minMidi && m <= maxMidi;
      });
      if (options.length) pitch = { ...base, alter: rng.pick(options) };
    }
    const midi = pitchToMidi(pitch);
    if (midi < minMidi || midi > maxMidi) continue;
    const dk = dedupKey(midi);
    if (seen.has(dk)) continue;
    seen.add(dk);
    const accidental: Alter | null = pitch.alter !== 0 ? pitch.alter : null;
    const weight = 1 + (weakness ? 2 * clamp01(weakness(midi)) : 0);
    pool.push({ prompt: { pitch, midi, clef, accidental }, weight });
  }

  const picked: NotePrompt[] = [];
  const remaining = [...pool];
  while (picked.length < count && remaining.length > 0) {
    const chosen = rng.weighted(
      remaining,
      remaining.map((c) => c.weight),
    );
    picked.push(chosen.prompt);
    const idx = remaining.indexOf(chosen);
    remaining.splice(idx, 1);
  }

  // Fill from non-rare chromatic accidentals inside the treble range before adding ledger lines.
  if (picked.length < count) {
    const extraChromatic: NotePrompt[] = [];
    for (let diatonic = lo; diatonic <= hi; diatonic++) {
      const base = pitchInKey(key, diatonic);
      for (const alter of [-1, 0, 1] as Alter[]) {
        if (isRareSpelling(base.step, alter)) continue;
        const pitch: Pitch = { ...base, alter };
        const midi = pitchToMidi(pitch);
        if (midi < minMidi || midi > maxMidi) continue;
        const dk = dedupKey(midi);
        if (seen.has(dk)) continue;
        seen.add(dk);
        extraChromatic.push({ pitch, midi, clef, accidental: alter !== 0 ? alter : null });
      }
    }
    while (picked.length < count && extraChromatic.length > 0) {
      const idx = rng.int(0, extraChromatic.length - 1);
      picked.push(extraChromatic.splice(idx, 1)[0]);
    }
  }

  // Fallback for small custom ranges: expand diatonically outward on treble staff.
  if (picked.length < count) {
    for (let step = 1; picked.length < count && step <= 28; step++) {
      for (const diatonic of [hi + step, lo - step]) {
        if (picked.length >= count) break;
        const pitch = pitchInKey(key, diatonic);
        const midi = pitchToMidi(pitch);
        if (midi < minMidi || midi > maxMidi) continue;
        const dk = dedupKey(midi);
        if (seen.has(dk)) continue;
        seen.add(dk);
        picked.push({ pitch, midi, clef, accidental: pitch.alter !== 0 ? pitch.alter : null });
      }
    }
  }

  // Last-resort chromatic expansion (e.g., acceptAnyOctave with >7 choices).
  if (picked.length < count) {
    for (let midi = Math.max(21, minMidi); picked.length < count && midi <= Math.min(108, maxMidi); midi++) {
      const dk = dedupKey(midi);
      if (seen.has(dk)) continue;
      seen.add(dk);
      // Map pitch class cleanly
      const pcs: [number, Alter][] = [
        [0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [3, 0], [3, 1], [4, 0], [4, 1], [5, 0], [5, 1], [6, 0],
      ];
      const [s, a] = pcs[mod12(midi)];
      const p: Pitch = { step: s, alter: a, octave: Math.floor(midi / 12) - 1 };
      picked.push({ pitch: p, midi, clef, accidental: a !== 0 ? a : null });
    }
  }

  return picked;
}

export function matchesPrompt(prompt: NotePrompt, midi: number, acceptAnyOctave: boolean): boolean {
  return acceptAnyOctave ? mod12(prompt.midi) === mod12(midi) : prompt.midi === midi;
}

export interface NoteChoice {
  id: string;
  prompt: NotePrompt;
  enabled?: boolean;
  onSelect: () => void;
}

export interface NoteChoiceOptions {
  acceptAnyOctave?: boolean;
  graceMs?: number;
  cooldownMs?: number;
  onPedal?: () => void;
  onMatch?: (choice: NoteChoice, midi: number, source: InputSource) => void;
  onWrong?: (midi: number, source: InputSource) => void;
  now?: () => number;
}

/**
 * Listens to InputHub (MIDI, computer keyboard, or pointer) and matches incoming notes against displayed NoteChoices.
 */
export class NoteChoiceController {
  private readonly now: () => number;
  private readonly graceMs: number;
  private readonly cooldownMs: number;
  private readonly createdAt: number;
  private lastTriggerAt = -Infinity;
  private destroyed = false;
  private readonly unsubscribe: () => void;

  constructor(
    hub: InputHub,
    private choices: NoteChoice[],
    private readonly opts: NoteChoiceOptions = {},
  ) {
    this.now = opts.now ?? (() => Date.now());
    this.graceMs = opts.graceMs ?? 350;
    this.cooldownMs = opts.cooldownMs ?? 220;
    this.createdAt = this.now();

    this.unsubscribe = hub.subscribe({
      noteOn: (e) => {
        if (this.destroyed) return;
        const t = this.now();
        if (t - this.createdAt < this.graceMs) return;
        if (t - this.lastTriggerAt < this.cooldownMs) return;
        const anyOctave = this.opts.acceptAnyOctave ?? false;
        const match = this.choices.find(
          (c) => c.enabled !== false && matchesPrompt(c.prompt, e.midi, anyOctave),
        );
        if (match) {
          this.lastTriggerAt = t;
          this.opts.onMatch?.(match, e.midi, e.source);
          match.onSelect();
        } else {
          this.opts.onWrong?.(e.midi, e.source);
        }
      },
      pedal: (down) => {
        if (this.destroyed || !down || !this.opts.onPedal) return;
        const t = this.now();
        if (t - this.createdAt < this.graceMs) return;
        if (t - this.lastTriggerAt < this.cooldownMs) return;
        this.lastTriggerAt = t;
        this.opts.onPedal();
      },
    });
  }

  setChoices(choices: NoteChoice[]): void {
    this.choices = choices;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.unsubscribe();
  }
}
