import type { DifficultySettings } from '../music/difficulty';
import type { GameMode, SessionConfig } from './session';
import type { Settings } from './profile';

export type FreeModeId = 'practice' | 'sprint' | 'performance' | 'survival';

export interface FreeMode {
  id: FreeModeId;
  name: string;
  icon: string;
  description: string;
  mode: GameMode;
  bars: number | null;
  useHealth: boolean;
  tempoRamp: boolean;
  /** What a personal best is measured in. */
  metric: 'score' | 'time' | 'bars';
}

export const FREE_MODES: readonly FreeMode[] = [
  {
    id: 'practice',
    name: 'Practice',
    icon: '🌱',
    description: 'The music waits for you. Endless and pressure-free — quit whenever you like.',
    mode: 'wait',
    bars: null,
    useHealth: false,
    tempoRamp: false,
    metric: 'score',
  },
  {
    id: 'sprint',
    name: 'Sprint',
    icon: '⏱️',
    description: 'Eight bars, against the clock. Read ahead and beat your best time!',
    mode: 'wait',
    bars: 8,
    useHealth: false,
    tempoRamp: false,
    metric: 'time',
  },
  {
    id: 'performance',
    name: 'Performance',
    icon: '🎼',
    description: 'Sixteen bars in tempo. Mistakes drain your harmony — keep it alive.',
    mode: 'tempo',
    bars: 16,
    useHealth: true,
    tempoRamp: false,
    metric: 'score',
  },
  {
    id: 'survival',
    name: 'Survival',
    icon: '🔥',
    description: 'Endless music that speeds up every four bars. How long can you last?',
    mode: 'tempo',
    bars: null,
    useHealth: true,
    tempoRamp: true,
    metric: 'bars',
  },
];

export function freeModeById(id: string): FreeMode {
  return FREE_MODES.find((m) => m.id === id) ?? FREE_MODES[0];
}

export type GameKind = 'campaign' | 'free' | 'daily' | 'dungeon';

/** Everything needed to start (or restart) a game. */
export interface GameSpec {
  kind: GameKind;
  title: string;
  subtitle: string;
  difficulty: DifficultySettings;
  mode: GameMode;
  bars: number | null;
  useHealth: boolean;
  tempoRamp: boolean;
  /** null = new random piece every time. */
  seed: number | null;
  /** Show the elapsed time and run a 3-2-1 countdown (Sprint). */
  timed: boolean;
  stageId?: string;
  freeModeId?: FreeModeId;
  presetId?: string;
  dailyKey?: string;
}

export function sessionConfigFor(spec: GameSpec, settings: Settings): SessionConfig {
  return {
    mode: spec.mode,
    bpm: spec.difficulty.bpm,
    bars: spec.bars,
    useHealth: spec.useHealth,
    tempoRamp: spec.tempoRamp,
    acceptAnyOctave: settings.acceptAnyOctave,
    leadInBeats: 4,
    timingLeniency: settings.timingLeniency,
  };
}

/** Key under which personal bests are stored, or null when the game has no comparable record. */
export function bestKeyFor(spec: GameSpec): string | null {
  if (spec.kind === 'campaign' && spec.stageId) return `stage:${spec.stageId}`;
  if (spec.kind === 'daily' && spec.dailyKey) return `daily:${spec.dailyKey}`;
  if (spec.kind === 'free' && spec.freeModeId && spec.presetId) return `free:${spec.freeModeId}:${spec.presetId}`;
  return null;
}
