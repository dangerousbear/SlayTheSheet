import { type DifficultySettings, cloneSettings, presetById } from '../music/difficulty';
import { d, keysUpTo } from '../music/theory';
import type { GameMode } from './session';

export interface Stage {
  id: string;
  worldId: string;
  /** Display label like "1-3". */
  label: string;
  title: string;
  description: string;
  mode: GameMode;
  bars: number;
  settings: DifficultySettings;
}

export interface World {
  id: string;
  name: string;
  icon: string;
  color: string;
  stages: Stage[];
}

export interface StarInput {
  completed: boolean;
  failed: boolean;
  accuracy: number;
  /** Share of hits judged "perfect". */
  perfectShare: number;
}

type StageDraft = Omit<Stage, 'id' | 'worldId' | 'label' | 'settings' | 'mode' | 'bars'> & {
  mode?: GameMode;
  bars?: number;
  settings: Partial<DifficultySettings>;
};

const BASE: DifficultySettings = presetById('beginner').settings;

function world(id: string, name: string, icon: string, color: string, index: number, drafts: StageDraft[]): World {
  return {
    id,
    name,
    icon,
    color,
    stages: drafts.map((draft, i) => ({
      ...draft,
      id: `${id}-${i + 1}`,
      worldId: id,
      label: `${index}-${i + 1}`,
      mode: draft.mode ?? 'wait',
      bars: draft.bars ?? 8,
      settings: { ...cloneSettings(BASE), ...draft.settings },
    })),
  };
}

export const WORLDS: World[] = [
  world('treble', 'Treble Town', '🎼', '#7c9cff', 1, [
    {
      title: 'Middle C & Friends',
      description: 'Five notes from middle C up to G. Find your home position!',
      bars: 6,
      settings: { trebleRange: [d('C4'), d('G4')], maxLeap: 2 },
    },
    {
      title: 'Climbing the Staff',
      description: 'A full octave from C4 to C5.',
      settings: { trebleRange: [d('C4'), d('C5')], maxLeap: 3 },
    },
    {
      title: 'Lines & Spaces',
      description: 'Every line and space of the treble staff, E4 to F5.',
      settings: { trebleRange: [d('E4'), d('F5')], maxLeap: 4 },
    },
    {
      title: 'First Performance',
      description: 'The music keeps moving now. Play in time with the beat!',
      mode: 'tempo',
      settings: { trebleRange: [d('C4'), d('C5')], maxLeap: 2, rhythm: 1, bpm: 60 },
    },
    {
      title: 'Sky High',
      description: 'Ledger lines above the staff, up to C6.',
      settings: { trebleRange: [d('C4'), d('C6')], maxLeap: 4, rhythm: 1 },
    },
  ]),
  world('bass', 'Bass Basement', '🎻', '#ff9f5a', 2, [
    {
      title: 'Bass Clef Basics',
      description: 'Left hand time: C3 to G3.',
      bars: 6,
      settings: { clefMode: 'bass', bassRange: [d('C3'), d('G3')], maxLeap: 2 },
    },
    {
      title: 'The Whole Bass Staff',
      description: 'G2 on the bottom line up to A3 at the top.',
      settings: { clefMode: 'bass', bassRange: [d('G2'), d('A3')], maxLeap: 3 },
    },
    {
      title: 'Down in the Cellar',
      description: 'Ledger lines below the bass staff, down to C2.',
      settings: { clefMode: 'bass', bassRange: [d('C2'), d('C4')], maxLeap: 4, rhythm: 1 },
    },
    {
      title: 'Bass Groove',
      description: 'Keep the groove going in tempo.',
      mode: 'tempo',
      settings: { clefMode: 'bass', bassRange: [d('G2'), d('A3')], maxLeap: 3, rhythm: 1, bpm: 66 },
    },
  ]),
  world('grand', 'Grand Central', '🏛️', '#5ad1b0', 3, [
    {
      title: 'Two Staves',
      description: 'Notes jump between both hands. Watch both clefs!',
      settings: { clefMode: 'grand', trebleRange: [d('C4'), d('G4')], bassRange: [d('C3'), d('G3')], maxLeap: 2 },
    },
    {
      title: 'Crossing Middle C',
      description: 'Middle C lives on both staves. Can you spot it every time?',
      settings: { clefMode: 'grand', trebleRange: [d('A3'), d('C5')], bassRange: [d('C3'), d('E4')], maxLeap: 3 },
    },
    {
      title: 'Wide Open',
      description: 'Three and a half octaves of territory.',
      settings: {
        clefMode: 'grand',
        trebleRange: [d('C4'), d('C6')],
        bassRange: [d('C2'), d('C4')],
        maxLeap: 5,
        rhythm: 1,
      },
    },
    {
      title: 'Grand Performance',
      description: 'Both staves, in tempo, twelve bars.',
      mode: 'tempo',
      bars: 12,
      settings: {
        clefMode: 'grand',
        trebleRange: [d('C4'), d('G5')],
        bassRange: [d('F2'), d('C4')],
        maxLeap: 4,
        rhythm: 1,
        bpm: 72,
      },
    },
  ]),
  world('keys', 'Key Kingdom', '🗝️', '#e879f9', 4, [
    {
      title: 'One Sharp: G Major',
      description: 'Every F is F♯ now. The key signature tells you so!',
      settings: { clefMode: 'grand', keys: ['G'], trebleRange: [d('C4'), d('G5')], bassRange: [d('F2'), d('C4')], maxLeap: 4 },
    },
    {
      title: 'One Flat: F Major',
      description: 'Every B is B♭. Don’t forget it!',
      settings: { clefMode: 'grand', keys: ['F'], trebleRange: [d('C4'), d('G5')], bassRange: [d('F2'), d('C4')], maxLeap: 4 },
    },
    {
      title: 'Two of a Kind',
      description: 'D major (F♯, C♯) and B♭ major (B♭, E♭).',
      settings: {
        clefMode: 'grand',
        keys: ['D', 'B♭'],
        trebleRange: [d('C4'), d('G5')],
        bassRange: [d('F2'), d('C4')],
        maxLeap: 4,
        rhythm: 1,
      },
    },
    {
      title: 'Accidentals Appear',
      description: 'Sharps, flats and naturals pop up mid-bar. They last until the barline!',
      settings: {
        clefMode: 'grand',
        keys: ['C', 'G', 'F'],
        accidentalChance: 0.18,
        trebleRange: [d('C4'), d('G5')],
        bassRange: [d('F2'), d('C4')],
        maxLeap: 4,
      },
    },
    {
      title: 'Key Signature Gauntlet',
      description: 'Up to four sharps or flats, in tempo.',
      mode: 'tempo',
      bars: 12,
      settings: {
        clefMode: 'grand',
        keys: keysUpTo(4),
        accidentalChance: 0.05,
        trebleRange: [d('C4'), d('A5')],
        bassRange: [d('E2'), d('C4')],
        maxLeap: 4,
        rhythm: 2,
        bpm: 72,
      },
    },
  ]),
  world('harmony', 'Harmony Heights', '🎹', '#facc15', 5, [
    {
      title: 'Intervals',
      description: 'Two notes at once. Read them as a shape!',
      settings: { trebleRange: [d('C4'), d('C6')], chordChance: 0.6, maxChordSize: 2, maxLeap: 4, keys: ['C', 'G', 'F'] },
    },
    {
      title: 'Triads',
      description: 'Three-note chords: root position and inversions.',
      settings: { trebleRange: [d('E4'), d('C6')], chordChance: 0.6, maxChordSize: 3, maxLeap: 4, keys: ['C', 'G', 'F'] },
    },
    {
      title: 'Hands Together',
      description: 'Melody on top, bass below — at the same time.',
      settings: {
        clefMode: 'grand',
        trebleRange: [d('C4'), d('G5')],
        bassRange: [d('F2'), d('B3')],
        handsTogether: 0.6,
        maxLeap: 3,
        keys: ['C', 'G', 'F'],
        rhythm: 1,
      },
    },
    {
      title: 'Eighth Note Express',
      description: 'Eighth notes in tempo. Feel the subdivisions!',
      mode: 'tempo',
      bars: 12,
      settings: {
        clefMode: 'grand',
        trebleRange: [d('C4'), d('G5')],
        bassRange: [d('F2'), d('C4')],
        maxLeap: 3,
        rhythm: 2,
        bpm: 72,
        keys: ['C', 'G', 'F'],
      },
    },
    {
      title: 'The Virtuoso',
      description: 'Everything you have learned. Sixteen bars. Good luck!',
      mode: 'tempo',
      bars: 16,
      settings: { ...cloneSettings(presetById('hard').settings), bpm: 84 },
    },
  ]),
];

export const ALL_STAGES: Stage[] = WORLDS.flatMap((w) => w.stages);

export function stageById(id: string): Stage | undefined {
  return ALL_STAGES.find((s) => s.id === id);
}

/** A stage unlocks once the previous stage has at least one star. */
export function isStageUnlocked(stageId: string, stars: Record<string, number>): boolean {
  const index = ALL_STAGES.findIndex((s) => s.id === stageId);
  if (index <= 0) return index === 0;
  return (stars[ALL_STAGES[index - 1].id] ?? 0) > 0;
}

export function nextStage(stageId: string): Stage | undefined {
  const index = ALL_STAGES.findIndex((s) => s.id === stageId);
  return index >= 0 ? ALL_STAGES[index + 1] : undefined;
}

/** 1 star = cleared, 2 = 85%+ first-try accuracy, 3 = 95%+ with mostly "perfect" hits. */
export function computeStars(input: StarInput): number {
  if (!input.completed || input.failed) return 0;
  if (input.accuracy >= 0.95 && input.perfectShare >= 0.6) return 3;
  if (input.accuracy >= 0.85) return 2;
  return 1;
}

export function totalStars(stars: Record<string, number>): number {
  return ALL_STAGES.reduce((sum, s) => sum + (stars[s.id] ?? 0), 0);
}

/** Index of the furthest stage the player has cleared, or -1. */
export function furthestClearedIndex(stars: Record<string, number>): number {
  let furthest = -1;
  ALL_STAGES.forEach((s, i) => {
    if ((stars[s.id] ?? 0) > 0) furthest = i;
  });
  return furthest;
}
