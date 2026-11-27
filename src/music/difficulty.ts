import { d, keyByName, keysUpTo } from './theory';

export type ClefMode = 'treble' | 'bass' | 'grand';
export type RhythmStyle = 'balanced' | 'heavy' | 'march' | 'flowing' | 'dotted' | 'syncopated';
export type HandBias = 'balanced' | 'treble' | 'bass';
export type MelodicStyle =
  | 'free'
  | 'ostinato'
  | 'pendulum'
  | 'arpeggio'
  | 'lament'
  | 'trill'
  | 'stomp'
  | 'scaleRun'
  | 'echo'
  | 'tritone'
  | 'octaves'
  | 'atonal';
export type AccidentalBias = 'either' | 'flat' | 'sharp';
export type ChordVoicing = 'balanced' | 'fifths' | 'triads' | 'inversions' | 'clusters' | 'octaves';
export type ScaleFilter = 'diatonic' | 'pentatonic' | 'blues' | 'harmonicMinor';
export type MonsterThemeTag =
  | 'blockyChords'
  | 'repeatedNotes'
  | 'tritones'
  | 'octaves'
  | 'graceNotes'
  | 'trills'
  | 'scaleRuns'
  | 'arpeggios'
  | 'toneClusters'
  | 'inversions'
  | 'echoes'
  | 'pendulum'
  | 'laments'
  | 'bassStomps'
  | 'atonal';

/**
 * Rhythm complexity:
 * 0 = quarter notes only, 1 = + half & whole notes, 2 = + eighth notes, 3 = + dotted rhythms.
 */
export type RhythmLevel = 0 | 1 | 2 | 3;

export interface DifficultySettings {
  clefMode: ClefMode;
  /** Diatonic index range (inclusive) for the right hand / treble staff. */
  trebleRange: [number, number];
  /** Diatonic index range (inclusive) for the left hand / bass staff. */
  bassRange: [number, number];
  /** Key signatures to choose from (one per piece). */
  keys: string[];
  /** Probability that a melody note gets a chromatic accidental. */
  accidentalChance: number;
  /** Largest melodic jump in letter steps (2 = a third, 4 = a fifth, 7 = an octave). */
  maxLeap: number;
  /** Probability that a hand plays a chord instead of a single note. */
  chordChance: number;
  maxChordSize: 1 | 2 | 3;
  /** Grand staff only: probability both hands play at the same time. */
  handsTogether: number;
  rhythm: RhythmLevel;
  /** Tempo used by tempo modes, and scroll speed in wait modes. */
  bpm: number;
  /** Optional physical MIDI key bounds [minMidi, maxMidi] (e.g. [36, 96] for 61 keys). */
  keyboardRange?: [number, number];
  /** Optional probability that a non-downbeat main note gets an ornamental grace note. */
  graceChance?: number;
  /** Optional rhythmic pattern bias for monster/encounter flavor. */
  rhythmStyle?: RhythmStyle;
  /** Optional single-hand bias on Grand Staff ('treble', 'bass', or 'balanced'). */
  handBias?: HandBias;
  /** Optional melodic contour personality for distinct monster phrases. */
  melodicStyle?: MelodicStyle;
  /** Optional chromatic alteration preference ('flat', 'sharp', or 'either'). */
  accidentalBias?: AccidentalBias;
  /** Optional chord voicing preference ('balanced', 'fifths', 'triads', 'inversions', or 'clusters'). */
  chordVoicing?: ChordVoicing;
  /** Optional scale/mode restriction for specialized encounters. */
  scaleFilter?: ScaleFilter;
  /** Explicit signature theme focus so adaptive difficulty preserves monster identity. */
  themeFocus?: MonsterThemeTag;
}

export interface DifficultyPreset {
  id: string;
  name: string;
  icon: string;
  blurb: string;
  settings: DifficultySettings;
}

export const PRESETS: readonly DifficultyPreset[] = [
  {
    id: 'beginner',
    name: 'Beginner',
    icon: '🌱',
    blurb: 'Very easy start: C major, slow tempo (48 BPM), one note at a time.',
    settings: {
      clefMode: 'grand',
      trebleRange: [d('C4'), d('G4')],
      bassRange: [d('C3'), d('G3')],
      keys: ['C'],
      accidentalChance: 0,
      maxLeap: 2,
      chordChance: 0,
      maxChordSize: 1,
      handsTogether: 0,
      rhythm: 0,
      bpm: 48,
    },
  },
  {
    id: 'easy',
    name: 'Easy',
    icon: '🎈',
    blurb: 'Grand staff, one hand at a time, simple keys.',
    settings: {
      clefMode: 'grand',
      trebleRange: [d('C4'), d('G5')],
      bassRange: [d('F2'), d('C4')],
      keys: ['C', 'G', 'F'],
      accidentalChance: 0,
      maxLeap: 4,
      chordChance: 0,
      maxChordSize: 1,
      handsTogether: 0,
      rhythm: 1,
      bpm: 60,
    },
  },
  {
    id: 'medium',
    name: 'Medium',
    icon: '🎯',
    blurb: 'Ledger lines, two-note chords, some hands together.',
    settings: {
      clefMode: 'grand',
      trebleRange: [d('A3'), d('C6')],
      bassRange: [d('E2'), d('E4')],
      keys: keysUpTo(2),
      accidentalChance: 0.05,
      maxLeap: 5,
      chordChance: 0.15,
      maxChordSize: 2,
      handsTogether: 0.2,
      rhythm: 2,
      bpm: 80,
    },
  },
  {
    id: 'hard',
    name: 'Hard',
    icon: '🔥',
    blurb: 'Wide range, up to 4 sharps/flats, triads, dotted rhythms.',
    settings: {
      clefMode: 'grand',
      trebleRange: [d('G3'), d('E6')],
      bassRange: [d('C2'), d('G4')],
      keys: keysUpTo(4),
      accidentalChance: 0.1,
      maxLeap: 7,
      chordChance: 0.3,
      maxChordSize: 3,
      handsTogether: 0.4,
      rhythm: 3,
      bpm: 96,
    },
  },
  {
    id: 'virtuoso',
    name: 'Virtuoso',
    icon: '👑',
    blurb: 'Every key, big leaps, chords in both hands.',
    settings: {
      clefMode: 'grand',
      trebleRange: [d('F3'), d('A6')],
      bassRange: [d('A1'), d('A4')],
      keys: keysUpTo(7),
      accidentalChance: 0.15,
      maxLeap: 9,
      chordChance: 0.45,
      maxChordSize: 3,
      handsTogether: 0.6,
      rhythm: 3,
      bpm: 116,
    },
  },
];

export function presetById(id: string): DifficultyPreset {
  const preset = PRESETS.find((p) => p.id === id);
  if (!preset) throw new Error(`Unknown preset: ${id}`);
  return preset;
}

export function cloneSettings(settings: DifficultySettings): DifficultySettings {
  return {
    ...settings,
    trebleRange: [...settings.trebleRange],
    bassRange: [...settings.bassRange],
    keys: [...settings.keys],
    ...(settings.keyboardRange ? { keyboardRange: [...settings.keyboardRange] as [number, number] } : {}),
  };
}

/** Rough 0–100 rating, shown in the UI so custom settings feel comparable to presets. */
export function difficultyRating(s: DifficultySettings): number {
  const span = (r: [number, number]) => r[1] - r[0] + 1;
  const range =
    s.clefMode === 'grand' ? span(s.trebleRange) + span(s.bassRange) : span(s.clefMode === 'treble' ? s.trebleRange : s.bassRange);
  const maxKey = Math.max(0, ...s.keys.map((k) => Math.abs(keyByName(k).fifths)));
  const score =
    Math.min(range, 36) * 0.8 +
    (s.clefMode === 'grand' ? 8 : 0) +
    maxKey * 2.5 +
    s.accidentalChance * 60 +
    s.maxLeap * 1.2 +
    s.chordChance * (s.maxChordSize - 1) * 25 +
    (s.graceChance ?? 0) * 14 +
    s.handsTogether * 12 +
    s.rhythm * 3 +
    Math.max(0, s.bpm - 60) * 0.12;
  return Math.max(1, Math.min(100, Math.round(score)));
}
