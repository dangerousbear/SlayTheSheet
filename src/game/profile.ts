import { type DungeonProfile, createDungeonProfile } from '../dungeon/meta';
import {
  INITIAL_UNLOCKED_WORLDS,
  isWorldId,
  worldIdForLegacyPreset,
  worldsUpTo,
} from '../dungeon/worlds';
import { type DifficultySettings, cloneSettings } from '../music/difficulty';
import { DEFAULT_KEYBOARD_RANGE, type KeyboardSizeId, normalizeKeyboardRange } from '../music/keyboardRange';
import type { NoteStats } from './mastery';

export interface Settings {
  /** Play notes through the speakers. "auto" = only for computer keyboard / mouse input. */
  instrumentSound: 'auto' | 'on' | 'off';
  volume: number;
  sfx: boolean;
  bgm: boolean;
  bgmVolume: number;
  /** Metronome clicks during tempo modes (the count-in always clicks). */
  metronome: boolean;
  noteNames: 'never' | 'mistakes' | 'always';
  /** Highlight the right key on the on-screen piano after a mistake. */
  keyHints: boolean;
  acceptAnyOctave: boolean;
  keyboardSizing: KeyboardSizeId;
  keyboardRange: [number, number];
  timingLeniency: number;
  showPiano: boolean;
  /** Horizontal spacing of the scrolling music. */
  zoom: number;
}

export interface PersonalBest {
  score: number;
  timeMs: number | null;
  bars: number;
}

export interface Profile {
  version: 1;
  xp: number;
  stageStars: Record<string, number>;
  stageBestScore: Record<string, number>;
  /** Achievement id -> unlock timestamp. */
  achievements: Record<string, number>;
  bests: Record<string, PersonalBest>;
  streak: { lastDay: string | null; count: number; best: number };
  dailyDone: Record<string, number>;
  noteStats: NoteStats;
  totals: { sessions: number; notesHit: number; chordsHit: number; playTimeMs: number; perfects: number };
  freePlay: { modeId: string; presetId: string; custom: DifficultySettings | null };
  settings: Settings;
  dungeon: DungeonProfile;
}

export const DEFAULT_SETTINGS: Settings = {
  instrumentSound: 'auto',
  volume: 0.7,
  sfx: true,
  bgm: true,
  bgmVolume: 0.35,
  metronome: true,
  noteNames: 'mistakes',
  keyHints: true,
  acceptAnyOctave: false,
  keyboardSizing: 'auto',
  keyboardRange: [...DEFAULT_KEYBOARD_RANGE] as [number, number],
  timingLeniency: 1,
  showPiano: true,
  zoom: 1,
};

export function createProfile(): Profile {
  return {
    version: 1,
    xp: 0,
    stageStars: {},
    stageBestScore: {},
    achievements: {},
    bests: {},
    streak: { lastDay: null, count: 0, best: 0 },
    dailyDone: {},
    noteStats: {},
    totals: { sessions: 0, notesHit: 0, chordsHit: 0, playTimeMs: 0, perfects: 0 },
    freePlay: { modeId: 'practice', presetId: 'beginner', custom: null },
    settings: { ...DEFAULT_SETTINGS },
    dungeon: createDungeonProfile(),
  };
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const STORAGE_KEY = 'sightreader.profile.v1';

export function loadProfile(storage: KeyValueStorage): Profile {
  const fresh = createProfile();
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return fresh;
    const saved = JSON.parse(raw) as Partial<Profile>;
    // Merge over defaults so profiles saved by older versions gain new fields.
    return {
      ...fresh,
      ...saved,
      version: 1,
      streak: { ...fresh.streak, ...saved.streak },
      totals: { ...fresh.totals, ...saved.totals },
      freePlay: {
        ...fresh.freePlay,
        ...saved.freePlay,
        custom: saved.freePlay?.custom ? cloneSettings(saved.freePlay.custom) : null,
      },
      settings: {
        ...DEFAULT_SETTINGS,
        ...saved.settings,
        bgm: saved.settings?.bgm ?? DEFAULT_SETTINGS.bgm,
        bgmVolume: saved.settings?.bgmVolume ?? DEFAULT_SETTINGS.bgmVolume,
        keyboardSizing: saved.settings?.keyboardSizing ?? DEFAULT_SETTINGS.keyboardSizing,
        keyboardRange: saved.settings?.keyboardRange
          ? normalizeKeyboardRange(saved.settings.keyboardRange)
          : ([...DEFAULT_SETTINGS.keyboardRange] as [number, number]),
      },
      dungeon: {
        ...fresh.dungeon,
        ...saved.dungeon,
        upgrades: { ...fresh.dungeon.upgrades, ...saved.dungeon?.upgrades },
        stats: { ...fresh.dungeon.stats, ...saved.dungeon?.stats },
        selectedClassId: saved.dungeon?.selectedClassId ?? fresh.dungeon.selectedClassId,
        unlockedClasses: saved.dungeon?.unlockedClasses?.length
          ? [...new Set([...fresh.dungeon.unlockedClasses, ...saved.dungeon.unlockedClasses])]
          : [...fresh.dungeon.unlockedClasses],
        unlockedRelics: saved.dungeon?.unlockedRelics?.length
          ? [...new Set([...fresh.dungeon.unlockedRelics, ...saved.dungeon.unlockedRelics])]
          : [...fresh.dungeon.unlockedRelics],
        discoveredRelics: saved.dungeon?.discoveredRelics ? [...saved.dungeon.discoveredRelics] : [],
        defeatedMonsters: { ...saved.dungeon?.defeatedMonsters },
        visitedBiomes: saved.dungeon?.visitedBiomes ? [...saved.dungeon.visitedBiomes] : [],
        startBiomeId: saved.dungeon?.startBiomeId ?? fresh.dungeon.startBiomeId,
        ...(() => {
          const fallbackWorld = worldIdForLegacyPreset(saved.dungeon?.presetId);
          const selectedWorldId =
            saved.dungeon?.selectedWorldId && isWorldId(saved.dungeon.selectedWorldId)
              ? saved.dungeon.selectedWorldId
              : fallbackWorld;
          const savedUnlocked = (saved.dungeon?.unlockedWorlds ?? []).filter(isWorldId);
          const unlockedWorlds = [
            ...new Set([...INITIAL_UNLOCKED_WORLDS, ...worldsUpTo(selectedWorldId), ...savedUnlocked]),
          ];
          const clearedWorlds = { ...saved.dungeon?.clearedWorlds };
          return { selectedWorldId, unlockedWorlds, clearedWorlds };
        })(),
        activeRun: saved.dungeon?.activeRun
          ? {
              ...saved.dungeon.activeRun,
              worldId:
                saved.dungeon.activeRun.worldId && isWorldId(saved.dungeon.activeRun.worldId)
                  ? saved.dungeon.activeRun.worldId
                  : worldIdForLegacyPreset(saved.dungeon.activeRun.presetId),
              difficulty:
                saved.dungeon.activeRun.presetId !== 'custom' &&
                saved.dungeon.activeRun.difficulty?.clefMode === 'treble'
                  ? { ...saved.dungeon.activeRun.difficulty, clefMode: 'grand' as const }
                  : saved.dungeon.activeRun.difficulty,
            }
          : null,
      },
    };
  } catch {
    return fresh;
  }
}

export function saveProfile(storage: KeyValueStorage, profile: Profile): void {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Storage full or blocked (private mode): progress just won't persist.
  }
}

export function clearProfile(storage: KeyValueStorage): void {
  storage.removeItem(STORAGE_KEY);
}
