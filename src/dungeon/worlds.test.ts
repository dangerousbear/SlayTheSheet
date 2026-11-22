import { describe, expect, it } from 'vitest';
import { type KeyValueStorage, loadProfile } from '../game/profile';
import { difficultyRating } from '../music/difficulty';
import { pickPromptNotes } from '../music/notePrompt';
import { createRng } from '../music/rng';
import { createDungeonProfile } from './meta';
import { monsterById } from './monsters';
import { createRun, endRun, fightDifficulty, monsterFightDifficulty, runWorld } from './run';
import { WORLDS, cloneWorldBase, recommendedWorldId, worldById } from './worlds';

describe('World Reading Curriculum Layer', () => {
  it('orders Worlds W1–W8 monotonically and keeps each run within a narrow reading band', () => {
    const meta = createDungeonProfile();
    let prevBaseRating = 0;

    for (const world of WORLDS) {
      const baseRating = difficultyRating(world.base);
      expect(baseRating).toBeGreaterThan(prevBaseRating);
      prevBaseRating = baseRating;

      const run = createRun(42, world.id, cloneWorldBase(world), meta);
      run.biomeId = 'catacombs';
      expect(runWorld(run).id).toBe(world.id);

      const act1StartNode = { ...run.map.rows[0][0], row: 0, type: 'fight' as const };
      run.floor = 2;
      const act3BossNode = { ...run.map.rows[run.map.rows.length - 1][0], row: 11, type: 'boss' as const };

      run.floor = 0;
      const dStart = fightDifficulty(run, act1StartNode);
      expect(dStart.bpm).toBeGreaterThan(world.base.bpm);
      run.floor = 2;
      const dEnd = fightDifficulty(run, act3BossNode);

      const rStart = difficultyRating(dStart);
      const rEnd = difficultyRating(dEnd);
      expect(rEnd).toBeGreaterThanOrEqual(rStart);
      // Core invariant: reading difficulty should not balloon inside a single 3-act run
      expect(rEnd - rStart).toBeLessThanOrEqual(12);
      // Base rhythm tier never jumps mid-run
      expect(dEnd.rhythm).toBe(dStart.rhythm);
      // Sharp/flat keys never appear outside the World's curriculum
      expect(dEnd.keys.every((k) => world.base.keys.includes(k))).toBe(true);
      // Prompts remain valid in every World
      expect(pickPromptNotes(dEnd, 4, createRng(7))).toHaveLength(4);
    }
  });

  it('opens all Worlds W1–W8 in development, unlocks locked subsequent Worlds on victory, and scales crystal rewards', () => {
    const meta = createDungeonProfile();
    expect(meta.selectedWorldId).toBe('w1');
    expect(meta.unlockedWorlds).toEqual(['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8']);

    // Clearing W1 tracks clears and leaves already-unlocked worlds unchanged
    const w1Run = createRun(10, 'w1', cloneWorldBase(worldById('w1')), meta);
    w1Run.kills = { normal: 4, elite: 1, boss: 1 };
    const s1 = endRun(meta, w1Run, 'victory');
    expect(s1.worldId).toBe('w1');
    expect(s1.unlockedWorldId).toBeUndefined();
    expect(meta.clearedWorlds.w1).toBe(1);

    // Clearing W3 unlocks W4 when W4 is not yet unlocked and scales crystal yield by W3 crystalMult (1.3×)
    meta.unlockedWorlds = ['w1', 'w2', 'w3'];
    const w3Run = createRun(11, 'w3', cloneWorldBase(worldById('w3')), meta);
    w3Run.floor = 2;
    w3Run.kills = { normal: 6, elite: 2, boss: 3 };
    const s3 = endRun(meta, w3Run, 'victory');
    expect(s3.unlockedWorldId).toBe('w4');
    expect(meta.unlockedWorlds).toContain('w4');
    expect(s3.crystals).toBeGreaterThan(Math.round((6 + 6 + 30 + 10 + 25) * 1.2));

    // Repeated clears of W3 do not re-trigger unlock banner
    const w3Repeat = createRun(12, 'w3', cloneWorldBase(worldById('w3')), meta);
    const s3Repeat = endRun(meta, w3Repeat, 'victory');
    expect(s3Repeat.unlockedWorldId).toBeUndefined();
    expect(meta.clearedWorlds.w3).toBe(2);

    // Sequential chain W4 -> W5 -> ... -> W8
    for (const [id, next] of [
      ['w4', 'w5'],
      ['w5', 'w6'],
      ['w6', 'w7'],
      ['w7', 'w8'],
    ] as const) {
      const r = createRun(20, id, cloneWorldBase(worldById(id)), meta);
      const sum = endRun(meta, r, 'victory');
      expect(sum.unlockedWorldId).toBe(next);
      expect(meta.unlockedWorlds).toContain(next);
    }
    const w8Final = createRun(21, 'w8', cloneWorldBase(worldById('w8')), meta);
    expect(endRun(meta, w8Final, 'victory').unlockedWorldId).toBeUndefined();
  });

  it('bounds monster personality trade-offs strictly within the chosen World reading budget', () => {
    const meta = createDungeonProfile();
    const row0 = {
      id: 'f0-r0-c0',
      row: 0,
      col: 0,
      x: 0.5,
      type: 'fight' as const,
      next: [],
      cleared: false,
    };

    // World 1: even Act 3 Golem or Flat Bat stays C Major, single notes, no grace notes, <= 64 BPM
    const w1 = createRun(1, 'w1', cloneWorldBase(worldById('w1')), meta);
    w1.floor = 2;
    for (const mid of ['skeletal-drummer', 'crypt-toad', 'flat-bat', 'trill-imp', 'obsidian-golem']) {
      const diff = monsterFightDifficulty(w1, row0, monsterById(mid));
      expect(diff.keys).toEqual(['C']);
      expect(diff.maxChordSize).toBe(1);
      expect(diff.chordChance).toBe(0);
      expect(diff.graceChance ?? 0).toBe(0);
      expect(diff.bpm).toBeLessThanOrEqual(64);
    }

    // World 3: Flat Bat adopts flat keys (1 flat F major), keeps <= 1 sharp/flat
    const w3 = createRun(2, 'w3', cloneWorldBase(worldById('w3')), meta);
    const dBat3 = monsterFightDifficulty(w3, row0, monsterById('flat-bat'));
    expect(dBat3.keys).toEqual(['F']);

    // World 7: Obsidian Golem brings slow 3-note triads
    const w7 = createRun(3, 'w7', cloneWorldBase(worldById('w7')), meta);
    const dRoom7 = fightDifficulty(w7, row0);
    const dGolem7 = monsterFightDifficulty(w7, row0, monsterById('obsidian-golem'));
    expect(dGolem7.maxChordSize).toBe(3);
    expect(dGolem7.bpm).toBeLessThan(dRoom7.bpm);
  });

  it('migrates legacy preset profiles to Worlds cleanly and computes readiness recommendations', () => {
    const store = new Map<string, string>();
    const storage: KeyValueStorage = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => void store.set(k, v),
      removeItem: (k) => void store.delete(k),
    };
    store.set('sightreader.profile.v1', JSON.stringify({ dungeon: { presetId: 'hard' } }));
    const loaded = loadProfile(storage);
    expect(loaded.dungeon.selectedWorldId).toBe('w7');
    expect(loaded.dungeon.unlockedWorlds).toEqual(['w1', 'w2', 'w3', 'w4', 'w5', 'w6', 'w7', 'w8']);

    expect(recommendedWorldId(['w1', 'w2', 'w3'], {}, {})).toBe('w1');
    expect(recommendedWorldId(['w1', 'w2', 'w3'], { w1: 1 }, {})).toBe('w2');
    expect(
      recommendedWorldId(['w1', 'w2', 'w3'], {}, {
        60: { seen: 10, correct: 10, acc: 1, rt: 400 },
        62: { seen: 10, correct: 10, acc: 1, rt: 400 },
        64: { seen: 10, correct: 10, acc: 1, rt: 400 },
        65: { seen: 10, correct: 10, acc: 1, rt: 400 },
        67: { seen: 10, correct: 10, acc: 1, rt: 400 },
        69: { seen: 10, correct: 10, acc: 1, rt: 400 },
        71: { seen: 10, correct: 10, acc: 1, rt: 400 },
        72: { seen: 10, correct: 10, acc: 1, rt: 400 },
      }),
    ).toBe('w2');
  });
});
