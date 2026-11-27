import type { NoteStats } from '../game/mastery';
import { noteMastery } from '../game/mastery';
import { type DifficultySettings, cloneSettings } from '../music/difficulty';
import { d, keysUpTo } from '../music/theory';

export type WorldId = 'w1' | 'w2' | 'w3' | 'w4' | 'w5' | 'w6' | 'w7' | 'w8';

export interface WorldRamp {
  /** Extra diatonic steps expanded upward across the 3 acts. */
  upSteps: number;
  /** Extra diatonic steps expanded downward across the 3 acts. */
  downSteps: number;
  /** Maximum BPM added from Act I Room 0 to Act III Boss. */
  bpm: number;
  /** Extra melodic leap allowed by the end of Act III. */
  maxLeap: number;
  /** Extra accidental probability by the end of Act III. */
  accidentalChance: number;
  /** Extra chord probability (only when base.maxChordSize > 1). */
  chordChance: number;
  /** Extra hands-together probability across the run. */
  handsTogether: number;
  /** Extra grace-note probability across the run. */
  graceChance?: number;
  /** Drops C major from multi-key pools in Act II Boss & Act III to ensure practice in sharp/flat keys. */
  dropCInLateActs?: boolean;
}

export interface WorldDef {
  readonly id: WorldId;
  readonly index: number;
  readonly name: string;
  readonly icon: string;
  /** Short 1-line reading focus introduced in this world. */
  readonly concept: string;
  readonly blurb: string;
  readonly base: DifficultySettings;
  readonly ramp: WorldRamp;
  /** Monster timer leniency multiplier (longer timer = more reading headroom). */
  readonly timerFactor: number;
  /** Timing-window leniency multiplier for tempo judgment. */
  readonly timingLeniency: number;
  /** Crystal reward multiplier earned in this world. */
  readonly crystalMult: number;
}

/** All Worlds W1–W8 are open during development so any tier can be tested freely. */
export const INITIAL_UNLOCKED_WORLDS: readonly WorldId[] = ['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8'];

export const WORLDS: readonly WorldDef[] = [
  {
    id: 'w1',
    index: 1,
    name: 'First Notes',
    icon: '🌱',
    concept: '5-Finger C Major',
    blurb: 'C3–G3 & C4–G4 in C major, steady quarter notes, one hand at a time at a calm tempo.',
    base: {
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
    ramp: {
      upSteps: 1,
      downSteps: 0,
      bpm: 6,
      maxLeap: 1,
      accidentalChance: 0,
      chordChance: 0,
      handsTogether: 0,
    },
    timerFactor: 1.45,
    timingLeniency: 1.55,
    crystalMult: 1.0,
  },
  {
    id: 'w2',
    index: 2,
    name: 'Reaching Out',
    icon: '🎈',
    concept: 'Full Staff & Halves',
    blurb: 'Full treble & bass staves in C major, mixing quarter, half, and whole notes.',
    base: {
      clefMode: 'grand',
      trebleRange: [d('C4'), d('E5')],
      bassRange: [d('G2'), d('C4')],
      keys: ['C'],
      accidentalChance: 0,
      maxLeap: 4,
      chordChance: 0,
      maxChordSize: 1,
      handsTogether: 0,
      rhythm: 1,
      bpm: 56,
    },
    ramp: {
      upSteps: 2,
      downSteps: 1,
      bpm: 8,
      maxLeap: 1,
      accidentalChance: 0,
      chordChance: 0,
      handsTogether: 0,
    },
    timerFactor: 1.3,
    timingLeniency: 1.4,
    crystalMult: 1.15,
  },
  {
    id: 'w3',
    index: 3,
    name: 'New Keys',
    icon: '🎼',
    concept: '1♯ / 1♭ & Eighths',
    blurb: 'Introduces G & F major key signatures, eighth notes, and gentle chromatic accidentals.',
    base: {
      clefMode: 'grand',
      trebleRange: [d('C4'), d('G5')],
      bassRange: [d('F2'), d('C4')],
      keys: ['C', 'G', 'F'],
      accidentalChance: 0.03,
      maxLeap: 5,
      chordChance: 0,
      maxChordSize: 1,
      handsTogether: 0,
      rhythm: 2,
      bpm: 66,
    },
    ramp: {
      upSteps: 2,
      downSteps: 1,
      bpm: 8,
      maxLeap: 1,
      accidentalChance: 0.03,
      chordChance: 0,
      handsTogether: 0,
      dropCInLateActs: true,
    },
    timerFactor: 1.18,
    timingLeniency: 1.3,
    crystalMult: 1.3,
  },
  {
    id: 'w4',
    index: 4,
    name: 'Two Hands',
    icon: '🎹',
    concept: 'Hands Together & Intervals',
    blurb: 'Both hands play together with gentle 2-note intervals in C, G, and F major.',
    base: {
      clefMode: 'grand',
      trebleRange: [d('B3'), d('G5')],
      bassRange: [d('F2'), d('D4')],
      keys: ['C', 'G', 'F'],
      accidentalChance: 0.05,
      maxLeap: 5,
      chordChance: 0.14,
      maxChordSize: 2,
      handsTogether: 0.22,
      rhythm: 2,
      bpm: 72,
    },
    ramp: {
      upSteps: 1,
      downSteps: 1,
      bpm: 6,
      maxLeap: 1,
      accidentalChance: 0.03,
      chordChance: 0.06,
      handsTogether: 0.1,
      dropCInLateActs: true,
    },
    timerFactor: 1.1,
    timingLeniency: 1.25,
    crystalMult: 1.5,
  },
  {
    id: 'w5',
    index: 5,
    name: 'Ledger Lines',
    icon: '🧭',
    concept: 'Extended Range & 2♯/2♭',
    blurb: 'Upper and lower ledger lines, D & B♭ major (up to 2♯/2♭), and wider melodic leaps.',
    base: {
      clefMode: 'grand',
      trebleRange: [d('A3'), d('C6')],
      bassRange: [d('D2'), d('E4')],
      keys: keysUpTo(2),
      accidentalChance: 0.1,
      maxLeap: 6,
      chordChance: 0.18,
      maxChordSize: 2,
      handsTogether: 0.28,
      rhythm: 2,
      bpm: 78,
    },
    ramp: {
      upSteps: 1,
      downSteps: 1,
      bpm: 8,
      maxLeap: 1,
      accidentalChance: 0.04,
      chordChance: 0.06,
      handsTogether: 0.1,
      dropCInLateActs: true,
    },
    timerFactor: 1.02,
    timingLeniency: 1.2,
    crystalMult: 1.75,
  },
  {
    id: 'w6',
    index: 6,
    name: 'Sharps & Flats',
    icon: '✨',
    concept: 'Up to 3♯/3♭ & Dotted',
    blurb: 'A & E♭ major (3♯/3♭), dotted rhythms, and denser two-hand patterns.',
    base: {
      clefMode: 'grand',
      trebleRange: [d('A3'), d('C6')],
      bassRange: [d('D2'), d('E4')],
      keys: keysUpTo(3),
      accidentalChance: 0.12,
      maxLeap: 6,
      chordChance: 0.22,
      maxChordSize: 2,
      handsTogether: 0.34,
      rhythm: 3,
      bpm: 84,
    },
    ramp: {
      upSteps: 1,
      downSteps: 1,
      bpm: 8,
      maxLeap: 1,
      accidentalChance: 0.04,
      chordChance: 0.06,
      handsTogether: 0.1,
      dropCInLateActs: true,
    },
    timerFactor: 0.98,
    timingLeniency: 1.15,
    crystalMult: 2.0,
  },
  {
    id: 'w7',
    index: 7,
    name: 'Harmony',
    icon: '🔥',
    concept: 'Triads & Rich Voicings',
    blurb: 'Full 3-note triads, up to 4♯/4♭ keys, wide ledger spans, and dotted rhythms.',
    base: {
      clefMode: 'grand',
      trebleRange: [d('G3'), d('E6')],
      bassRange: [d('C2'), d('G4')],
      keys: keysUpTo(4),
      accidentalChance: 0.12,
      maxLeap: 7,
      chordChance: 0.2,
      maxChordSize: 3,
      handsTogether: 0.36,
      rhythm: 3,
      bpm: 90,
    },
    ramp: {
      upSteps: 1,
      downSteps: 1,
      bpm: 8,
      maxLeap: 1,
      accidentalChance: 0.04,
      chordChance: 0.08,
      handsTogether: 0.08,
      dropCInLateActs: true,
    },
    timerFactor: 0.94,
    timingLeniency: 1.1,
    crystalMult: 2.3,
  },
  {
    id: 'w8',
    index: 8,
    name: 'Virtuoso',
    icon: '👑',
    concept: 'All Keys, Grace Notes & Speed',
    blurb: 'Up to 6♯/6♭ keys, brisk tempo, ornamental grace notes, and demanding grand-staff harmony.',
    base: {
      clefMode: 'grand',
      trebleRange: [d('F3'), d('G6')],
      bassRange: [d('B1'), d('A4')],
      keys: keysUpTo(6),
      accidentalChance: 0.18,
      maxLeap: 8,
      chordChance: 0.4,
      maxChordSize: 3,
      handsTogether: 0.55,
      rhythm: 3,
      bpm: 108,
      graceChance: 0.1,
    },
    ramp: {
      upSteps: 1,
      downSteps: 1,
      bpm: 10,
      maxLeap: 1,
      accidentalChance: 0.04,
      chordChance: 0.06,
      handsTogether: 0.08,
      graceChance: 0.08,
      dropCInLateActs: true,
    },
    timerFactor: 0.9,
    timingLeniency: 1.05,
    crystalMult: 2.7,
  },
];

const LEGACY_PRESET_WORLD: Record<string, WorldId> = {
  beginner: 'w1',
  easy: 'w3',
  medium: 'w5',
  hard: 'w7',
  virtuoso: 'w8',
};

export function isWorldId(id: string): id is WorldId {
  return WORLDS.some((w) => w.id === id);
}

export function worldIdForLegacyPreset(presetId?: string): WorldId {
  if (!presetId) return 'w1';
  if (isWorldId(presetId)) return presetId;
  return LEGACY_PRESET_WORLD[presetId] ?? 'w1';
}

const WORLD_BY_ID = new Map<string, WorldDef>(WORLDS.map((w) => [w.id, w]));

export function worldById(id: string): WorldDef {
  return WORLD_BY_ID.get(id) ?? WORLD_BY_ID.get(worldIdForLegacyPreset(id)) ?? WORLDS[0];
}

export function nextWorldId(id: WorldId): WorldId | null {
  const idx = WORLDS.findIndex((w) => w.id === id);
  if (idx < 0 || idx + 1 >= WORLDS.length) return null;
  return WORLDS[idx + 1].id;
}

export function worldsUpTo(id: WorldId): WorldId[] {
  const idx = WORLDS.findIndex((w) => w.id === id);
  const end = idx < 0 ? 0 : idx;
  return WORLDS.slice(0, end + 1).map((w) => w.id);
}

export function cloneWorldBase(world: WorldDef): DifficultySettings {
  return cloneSettings(world.base);
}

/**
 * Picks a helpful "Recommended" badge in Camp: if the player has already cleared at
 * least one world, nudge the next uncleared unlocked world; otherwise estimate comfort
 * from existing NoteStats mastery (within Worlds 1–3).
 */
export function recommendedWorldId(
  unlocked: readonly WorldId[],
  cleared: Partial<Record<WorldId, number>>,
  noteStats: NoteStats,
): WorldId {
  const unlockedSet = new Set(unlocked);
  const hasAnyClear = WORLDS.some((w) => (cleared[w.id] ?? 0) > 0);
  if (hasAnyClear) {
    const firstUncleared = WORLDS.find((w) => unlockedSet.has(w.id) && (cleared[w.id] ?? 0) === 0);
    if (firstUncleared) return firstUncleared.id;
    const highestUnlocked = [...WORLDS].reverse().find((w) => unlockedSet.has(w.id));
    return highestUnlocked?.id ?? 'w1';
  }

  let mastered = 0;
  for (const stat of Object.values(noteStats)) {
    if (noteMastery(stat) >= 0.7) mastered++;
  }
  const target: WorldId = mastered >= 18 ? 'w3' : mastered >= 8 ? 'w2' : 'w1';
  return unlockedSet.has(target) ? target : unlocked[0] ?? 'w1';
}
