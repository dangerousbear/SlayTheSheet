import { describe, expect, it } from 'vitest';
import { cloneSettings, presetById } from '../music/difficulty';
import { createDailyChallenge, touchStreak } from './daily';
import { noteWeakness, recordNoteResult, weakestNotes } from './mastery';
import type { GameSpec } from './modes';
import { createProfile, loadProfile, type KeyValueStorage } from './profile';
import { levelFromXp } from './progression';
import { applySession } from './rewards';
import { ALL_STAGES, computeStars, isStageUnlocked } from './stages';
import type { SessionSummary } from './summary';

function summary(overrides: Partial<SessionSummary> = {}): SessionSummary {
  return {
    kind: 'campaign',
    mode: 'wait',
    completed: true,
    failed: false,
    score: 3000,
    accuracy: 0.9,
    perfectShare: 0.5,
    maxCombo: 12,
    hits: 30,
    resolved: 30,
    perfect: 15,
    great: 10,
    good: 5,
    miss: 0,
    wrong: 3,
    avgReactionMs: 1500,
    timeMs: 60_000,
    bars: 8,
    peakBpm: 60,
    flowActivations: 0,
    ledgerHits: 0,
    chordHits: 0,
    keyFifths: 0,
    mistakes: [],
    ...overrides,
  };
}

function spec(overrides: Partial<GameSpec> = {}): GameSpec {
  return {
    kind: 'campaign',
    title: 'test',
    subtitle: '',
    difficulty: cloneSettings(presetById('beginner').settings),
    mode: 'wait',
    bars: 8,
    useHealth: false,
    tempoRamp: false,
    seed: null,
    timed: false,
    stageId: ALL_STAGES[0].id,
    ...overrides,
  };
}

describe('levels', () => {
  it('requires more XP for each level', () => {
    expect(levelFromXp(0).level).toBe(1);
    expect(levelFromXp(99).level).toBe(1);
    expect(levelFromXp(100)).toMatchObject({ level: 2, into: 0, needed: 150 });
    expect(levelFromXp(250).level).toBe(3);
  });
});

describe('stars and unlocking', () => {
  it('awards stars by completion and accuracy', () => {
    const base = { completed: true, failed: false, accuracy: 0.7, perfectShare: 0.2 };
    expect(computeStars({ ...base, completed: false })).toBe(0);
    expect(computeStars({ ...base, failed: true })).toBe(0);
    expect(computeStars(base)).toBe(1);
    expect(computeStars({ ...base, accuracy: 0.9 })).toBe(2);
    expect(computeStars({ ...base, accuracy: 0.96 })).toBe(2);
    expect(computeStars({ ...base, accuracy: 0.96, perfectShare: 0.7 })).toBe(3);
  });

  it('unlocks stages one after another', () => {
    expect(isStageUnlocked(ALL_STAGES[0].id, {})).toBe(true);
    expect(isStageUnlocked(ALL_STAGES[1].id, {})).toBe(false);
    expect(isStageUnlocked(ALL_STAGES[1].id, { [ALL_STAGES[0].id]: 1 })).toBe(true);
  });
});

describe('streaks', () => {
  it('grows on consecutive days and resets after a gap', () => {
    const streak = { lastDay: null as string | null, count: 0, best: 0 };
    expect(touchStreak(streak, '2026-02-27')).toBe(true);
    expect(touchStreak(streak, '2026-02-27')).toBe(false);
    touchStreak(streak, '2026-02-28');
    touchStreak(streak, '2026-03-01');
    expect(streak.count).toBe(3);
    touchStreak(streak, '2026-03-05');
    expect(streak).toMatchObject({ count: 1, best: 3 });
  });
});

describe('daily challenge', () => {
  it('is the same for everyone on a given day', () => {
    const a = createDailyChallenge('2026-11-20', 1);
    const b = createDailyChallenge('2026-11-20', 1);
    expect(a.twist.id).toBe(b.twist.id);
    expect(a.spec.seed).toBe(b.spec.seed);
    expect(a.spec.difficulty).toEqual(b.spec.difficulty);
  });
});

describe('applySession', () => {
  it('awards stars, XP and first achievements for a campaign clear', () => {
    const profile = createProfile();
    const report = applySession(profile, spec(), summary(), '2026-11-20', 1);
    expect(report.stars).toBe(2);
    expect(profile.stageStars[ALL_STAGES[0].id]).toBe(2);
    expect(isStageUnlocked(ALL_STAGES[1].id, profile.stageStars)).toBe(true);
    expect(report.xpGained).toBe(profile.xp);
    expect(report.xpBreakdown.map((b) => b.label)).toContain('New stars');
    expect(report.newAchievements.map((a) => a.id)).toContain('first-steps');
    expect(profile.streak.count).toBe(1);
  });

  it('only pays star XP for stars not earned before', () => {
    const profile = createProfile();
    applySession(profile, spec(), summary(), '2026-11-20');
    const again = applySession(profile, spec(), summary(), '2026-11-20');
    expect(again.xpBreakdown.map((b) => b.label)).not.toContain('New stars');
    expect(again.newAchievements).toHaveLength(0);
  });

  it('gives the daily bonus once per day', () => {
    const profile = createProfile();
    const daily = spec({ kind: 'daily', stageId: undefined, dailyKey: '2026-11-20', seed: 1 });
    expect(applySession(profile, daily, summary({ kind: 'daily' }), '2026-11-20').dailyFirstClear).toBe(true);
    expect(applySession(profile, daily, summary({ kind: 'daily' }), '2026-11-20').dailyFirstClear).toBe(false);
  });

  it('treats a faster sprint time as a personal best', () => {
    const profile = createProfile();
    const sprint = spec({ kind: 'free', stageId: undefined, freeModeId: 'sprint', presetId: 'easy', timed: true });
    applySession(profile, sprint, summary({ kind: 'free', timeMs: 50_000 }), '2026-11-20');
    expect(applySession(profile, sprint, summary({ kind: 'free', timeMs: 55_000, score: 99_999 }), '2026-11-20').newBest).toBe(false);
    expect(applySession(profile, sprint, summary({ kind: 'free', timeMs: 40_000 }), '2026-11-20').newBest).toBe(true);
  });
});

describe('mastery', () => {
  it('prefers unseen and weak notes, and fades as notes are learned', () => {
    const stats = {};
    expect(noteWeakness(stats, 60)).toBe(1);
    for (let i = 0; i < 12; i++) recordNoteResult(stats, 60, true, 500);
    for (let i = 0; i < 12; i++) recordNoteResult(stats, 62, i % 2 === 0, 3000);
    expect(noteWeakness(stats, 60)).toBeLessThan(0.15);
    expect(noteWeakness(stats, 62)).toBeGreaterThan(noteWeakness(stats, 60));
  });

  it('lists the most-missed notes first', () => {
    expect(weakestNotes(new Map([[60, 1], [64, 3], [62, 2], [65, 0]]))).toEqual([64, 62, 60]);
  });
});

describe('profile storage', () => {
  it('fills in fields missing from older saves and survives corrupt data', () => {
    const store = new Map<string, string>();
    const storage: KeyValueStorage = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => void store.set(k, v),
      removeItem: (k) => void store.delete(k),
    };
    store.set('sightreader.profile.v1', JSON.stringify({ xp: 500, settings: { volume: 0.2 } }));
    const loaded = loadProfile(storage);
    expect(loaded.xp).toBe(500);
    expect(loaded.settings.volume).toBe(0.2);
    expect(loaded.settings.noteNames).toBe('mistakes');
    expect(loaded.totals.notesHit).toBe(0);
    expect(loaded.dungeon.crystals).toBe(0);
    expect(loaded.dungeon.upgrades.vitality).toBe(0);
    expect(loaded.dungeon.activeRun).toBeNull();
    store.set('sightreader.profile.v1', '{not json');
    expect(loadProfile(storage).xp).toBe(0);
  });
});
