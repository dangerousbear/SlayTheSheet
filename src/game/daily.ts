import { type DifficultySettings, PRESETS, cloneSettings } from '../music/difficulty';
import { createRng, hashString } from '../music/rng';
import { KEY_SIGNATURES } from '../music/theory';
import type { GameSpec } from './modes';

export interface DailyTwist {
  id: string;
  name: string;
  icon: string;
  description: string;
  apply(settings: DifficultySettings, pick: <T>(items: readonly T[]) => T): void;
}

export const DAILY_TWISTS: readonly DailyTwist[] = [
  {
    id: 'ledgers',
    name: 'Ledger Lines Galore',
    icon: '🪜',
    description: 'The range stretches far above and below the staff.',
    apply: (s) => {
      s.trebleRange = [s.trebleRange[0] - 2, s.trebleRange[1] + 4];
      s.bassRange = [s.bassRange[0] - 4, s.bassRange[1] + 2];
    },
  },
  {
    id: 'storm',
    name: 'Accidental Storm',
    icon: '⛈️',
    description: 'Sharps, flats and naturals everywhere.',
    apply: (s) => {
      s.accidentalChance = Math.min(0.35, s.accidentalChance + 0.2);
    },
  },
  {
    id: 'leaps',
    name: 'Leap Day',
    icon: '🦘',
    description: 'Big jumps between notes.',
    apply: (s) => {
      s.maxLeap = Math.min(9, s.maxLeap + 3);
    },
  },
  {
    id: 'chords',
    name: 'Chord Rush',
    icon: '🎹',
    description: 'Lots of two- and three-note chords.',
    apply: (s) => {
      s.chordChance = Math.min(0.7, s.chordChance + 0.35);
      s.maxChordSize = s.maxChordSize < 2 ? 2 : 3;
    },
  },
  {
    id: 'key',
    name: 'Key of the Day',
    icon: '🗝️',
    description: 'One special key signature for the whole challenge.',
    apply: (s, pick) => {
      // A step or two beyond the keys this level already uses.
      const current = Math.max(0, ...s.keys.map((k) => Math.abs(KEY_SIGNATURES.find((x) => x.name === k)?.fifths ?? 0)));
      const most = Math.min(5, current + 2);
      const candidates = KEY_SIGNATURES.filter((k) => Math.abs(k.fifths) >= Math.max(1, most - 2) && Math.abs(k.fifths) <= most);
      s.keys = [pick(candidates).name];
    },
  },
  {
    id: 'bass',
    name: 'Bass Boost',
    icon: '🔊',
    description: 'A day for the left hand.',
    apply: (s) => {
      s.clefMode = 'bass';
      s.bassRange = [Math.min(s.bassRange[0], 18), Math.max(s.bassRange[1], 26)];
    },
  },
];

export interface DailyChallenge {
  dateKey: string;
  twist: DailyTwist;
  spec: GameSpec;
}

/** Local calendar date as YYYY-MM-DD. */
export function dateKey(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function previousDateKey(key: string): string {
  const [y, m, day] = key.split('-').map(Number);
  return dateKey(new Date(y, m - 1, day - 1));
}

/**
 * Today's challenge: everyone with the same progress gets the same music.
 * `tier` (0..PRESETS.length-1) scales the base difficulty with campaign progress.
 */
export function createDailyChallenge(key: string, tier: number): DailyChallenge {
  const rng = createRng(hashString(`daily:${key}`));
  const preset = PRESETS[Math.max(0, Math.min(PRESETS.length - 1, tier))];
  const settings = cloneSettings(preset.settings);
  const twist = rng.pick(DAILY_TWISTS);
  twist.apply(settings, rng.pick);
  const sprint = rng.chance(0.5);
  return {
    dateKey: key,
    twist,
    spec: {
      kind: 'daily',
      title: `Daily Challenge · ${twist.name}`,
      subtitle: sprint ? 'Sprint — 8 bars against the clock' : 'Performance — 12 bars in tempo',
      difficulty: settings,
      mode: sprint ? 'wait' : 'tempo',
      bars: sprint ? 8 : 12,
      useHealth: !sprint,
      tempoRamp: false,
      seed: hashString(`daily-music:${key}`),
      timed: sprint,
      presetId: preset.id,
      dailyKey: key,
    },
  };
}

/** Updates a daily play streak in place. Returns true if today extended (or started) the streak. */
export function touchStreak(streak: { lastDay: string | null; count: number; best: number }, today: string): boolean {
  if (streak.lastDay === today) return false;
  streak.count = streak.lastDay === previousDateKey(today) ? streak.count + 1 : 1;
  streak.lastDay = today;
  streak.best = Math.max(streak.best, streak.count);
  return true;
}
