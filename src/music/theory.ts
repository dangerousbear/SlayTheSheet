export type Clef = 'treble' | 'bass';
export type Alter = -1 | 0 | 1;

/** A spelled pitch. `step` is the letter: 0 = C ... 6 = B. */
export interface Pitch {
  readonly step: number;
  readonly alter: Alter;
  readonly octave: number;
}

export const STEP_LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
const STEP_SEMITONES = [0, 2, 4, 5, 7, 9, 11];

export const ACCIDENTAL_TEXT: Record<Alter, string> = { [-1]: '♭', 0: '♮', 1: '♯' };

export function pitchToMidi(p: Pitch): number {
  return (p.octave + 1) * 12 + STEP_SEMITONES[p.step] + p.alter;
}

/** Number of letter-name steps above C0. Two pitches with the same index sit on the same staff position. */
export function diatonicIndex(p: Pitch): number {
  return p.octave * 7 + p.step;
}

export function pitchFromDiatonic(diatonic: number, alter: Alter = 0): Pitch {
  const octave = Math.floor(diatonic / 7);
  return { step: diatonic - octave * 7, alter, octave };
}

/** Parses names like "C4", "F#5", "Bb3", "E♭2". */
export function parsePitch(name: string): Pitch {
  const match = /^([A-Ga-g])([#♯b♭]?)(-?\d+)$/.exec(name.trim());
  if (!match) throw new Error(`Invalid pitch name: ${name}`);
  const step = STEP_LETTERS.indexOf(match[1].toUpperCase() as (typeof STEP_LETTERS)[number]);
  const acc = match[2];
  const alter: Alter = acc === '#' || acc === '♯' ? 1 : acc === 'b' || acc === '♭' ? -1 : 0;
  return { step, alter, octave: Number(match[3]) };
}

/** Diatonic index of a note name, e.g. d('C4') === 28. */
export function d(name: string): number {
  return diatonicIndex(parsePitch(name));
}

export function pitchLabel(p: Pitch, withOctave = true): string {
  const acc = p.alter === 0 ? '' : ACCIDENTAL_TEXT[p.alter];
  return `${STEP_LETTERS[p.step]}${acc}${withOctave ? p.octave : ''}`;
}

const SHARP_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

export function midiLabel(midi: number): string {
  return `${SHARP_NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

export function isBlackKey(midi: number): boolean {
  return [1, 3, 6, 8, 10].includes(((midi % 12) + 12) % 12);
}

const SHARP_SPELLING: [number, Alter][] = [
  [0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [3, 0], [3, 1], [4, 0], [4, 1], [5, 0], [5, 1], [6, 0],
];
const FLAT_SPELLING: [number, Alter][] = [
  [0, 0], [1, -1], [1, 0], [2, -1], [2, 0], [3, 0], [4, -1], [4, 0], [5, -1], [5, 0], [6, -1], [6, 0],
];

/** Spells a MIDI note with sharps (or flats), e.g. 61 -> C♯4 / D♭4. */
export function spellMidi(midi: number, preferFlats = false): Pitch {
  const pitchClass = ((midi % 12) + 12) % 12;
  const [step, alter] = (preferFlats ? FLAT_SPELLING : SHARP_SPELLING)[pitchClass];
  return { step, alter, octave: Math.floor(midi / 12) - 1 };
}

// ---------------------------------------------------------------------------
// Key signatures
// ---------------------------------------------------------------------------

export interface KeySignature {
  readonly name: string;
  /** Positive = number of sharps, negative = number of flats. */
  readonly fifths: number;
}

export const KEY_SIGNATURES: readonly KeySignature[] = [
  { name: 'C', fifths: 0 },
  { name: 'G', fifths: 1 },
  { name: 'D', fifths: 2 },
  { name: 'A', fifths: 3 },
  { name: 'E', fifths: 4 },
  { name: 'B', fifths: 5 },
  { name: 'F♯', fifths: 6 },
  { name: 'C♯', fifths: 7 },
  { name: 'F', fifths: -1 },
  { name: 'B♭', fifths: -2 },
  { name: 'E♭', fifths: -3 },
  { name: 'A♭', fifths: -4 },
  { name: 'D♭', fifths: -5 },
  { name: 'G♭', fifths: -6 },
  { name: 'C♭', fifths: -7 },
];

export function keyByName(name: string): KeySignature {
  const key = KEY_SIGNATURES.find((k) => k.name === name);
  if (!key) throw new Error(`Unknown key: ${name}`);
  return key;
}

/** Keys whose signature has at most `maxAccidentals` sharps or flats. */
export function keysUpTo(maxAccidentals: number): string[] {
  return KEY_SIGNATURES.filter((k) => Math.abs(k.fifths) <= maxAccidentals).map((k) => k.name);
}

export interface KeySignatureDescription {
  readonly name: string;
  readonly title: string;
  readonly accidentals: readonly string[];
  readonly shortLabel: string;
  readonly summary: string;
}

export function describeKeySignature(key: KeySignature): KeySignatureDescription {
  const title = `Key of ${key.name} Major`;
  if (key.fifths > 0) {
    const accidentals = SHARP_ORDER.slice(0, key.fifths).map((step) => `${STEP_LETTERS[step]}♯`);
    return {
      name: key.name,
      title,
      accidentals,
      shortLabel: accidentals.join(' '),
      summary: `${key.fifths} sharp${key.fifths === 1 ? '' : 's'}: ${accidentals.join(' · ')}`,
    };
  }
  if (key.fifths < 0) {
    const count = -key.fifths;
    const accidentals = FLAT_ORDER.slice(0, count).map((step) => `${STEP_LETTERS[step]}♭`);
    return {
      name: key.name,
      title,
      accidentals,
      shortLabel: accidentals.join(' '),
      summary: `${count} flat${count === 1 ? '' : 's'}: ${accidentals.join(' · ')}`,
    };
  }
  return {
    name: key.name,
    title,
    accidentals: [],
    shortLabel: 'all natural',
    summary: 'No sharps or flats',
  };
}

const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6]; // F C G D A E B
const FLAT_ORDER = [6, 2, 5, 1, 4, 0, 3]; // B E A D G C F

/** The alteration the key signature applies to a letter step. */
export function keyAlter(key: KeySignature, step: number): Alter {
  if (key.fifths > 0) return SHARP_ORDER.slice(0, key.fifths).includes(step) ? 1 : 0;
  if (key.fifths < 0) return FLAT_ORDER.slice(0, -key.fifths).includes(step) ? -1 : 0;
  return 0;
}

/** The pitch at a diatonic index as it sounds in the given key (no accidentals). */
export function pitchInKey(key: KeySignature, diatonic: number): Pitch {
  const natural = pitchFromDiatonic(diatonic);
  return { ...natural, alter: keyAlter(key, natural.step) };
}

/** Letter-name step (0 = C .. 6 = B) of the tonic of a major key signature. */
export function tonicStep(key: KeySignature): number {
  return (((key.fifths * 4) % 7) + 7) % 7;
}

// ---------------------------------------------------------------------------
// Staff geometry
// ---------------------------------------------------------------------------

/** Diatonic index of the bottom staff line: E4 for treble, G2 for bass. */
export const CLEF_BOTTOM_LINE: Record<Clef, number> = { treble: 30, bass: 18 };

/** 0 = bottom line, 1 = first space, ..., 8 = top line. Negative/above 8 need ledger lines. */
export function staffPosition(diatonic: number, clef: Clef): number {
  return diatonic - CLEF_BOTTOM_LINE[clef];
}

const KEY_SIG_POSITIONS: Record<Clef, { sharp: number[]; flat: number[] }> = {
  treble: { sharp: [8, 5, 9, 6, 3, 7, 4], flat: [4, 7, 3, 6, 2, 5, 1] },
  bass: { sharp: [6, 3, 7, 4, 1, 5, 2], flat: [2, 5, 1, 4, 0, 3, -1] },
};

export function keySignaturePositions(key: KeySignature, clef: Clef): { position: number; alter: Alter }[] {
  const count = Math.abs(key.fifths);
  const alter: Alter = key.fifths > 0 ? 1 : -1;
  const positions = KEY_SIG_POSITIONS[clef][key.fifths > 0 ? 'sharp' : 'flat'];
  return positions.slice(0, count).map((position) => ({ position, alter }));
}

/** Staff positions of the ledger lines a note at `position` needs. */
export function ledgerLines(position: number): number[] {
  const lines: number[] = [];
  for (let p = -2; p >= position; p -= 2) lines.push(p);
  for (let p = 10; p <= position; p += 2) lines.push(p);
  return lines;
}
