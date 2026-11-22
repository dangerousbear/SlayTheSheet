import { describe, expect, it } from 'vitest';
import { recordNoteResult } from '../game/mastery';
import { createProfile, loadProfile, type KeyValueStorage } from '../game/profile';
import { ALL_STAGES } from '../game/stages';
import { FLOW_MAX, GameSession, type SessionConfig } from '../game/session';
import { presetById } from '../music/difficulty';
import type { MusicSource, NoteEvent } from '../music/generator';
import { keyByName, spellMidi } from '../music/theory';
import { Combat, type CombatEvent, heroDamage, heroShield } from './combat';
import {
  buyUpgrade,
  createDungeonProfile,
  isUpgradeUnlocked,
  respecUpgrades,
  spentCrystals,
  syncMetaUnlocks,
  totalUpgradeRanks,
  unlockClass,
  unlockRelic,
} from './meta';
import { instantiate, monsterById } from './monsters';
import { STARTER_RELICS } from './relics';
import { computeResonance } from './resonance';
import {
  POTION_PRICE,
  combatOptionsFor,
  createRun,
  endRun,
  potionShopPrice,
  relicShopPrice,
  usePotion,
} from './run';

function source(entries: [number, number, ...number[]][]): MusicSource {
  const events: NoteEvent[] = entries.map(([beat, duration, ...midis], i) => ({
    id: i + 1,
    beat,
    duration,
    notes: midis.map((midi) => ({ pitch: spellMidi(midi), midi, clef: 'treble' as const, accidental: null })),
  }));
  let offset = 0;
  return {
    key: keyByName('C'),
    clefs: ['treble'],
    generateBars: () => {
      const batch = events.map((e, i) => ({ ...e, id: offset * 100 + i + 1, beat: e.beat + offset }));
      offset += Math.max(4, entries.length);
      return batch;
    },
  };
}

function waitConfig(): SessionConfig {
  return {
    mode: 'wait',
    bpm: 60,
    bars: null,
    useHealth: false,
    tempoRamp: false,
    acceptAnyOctave: false,
    leadInBeats: 4,
    timingLeniency: 1,
  };
}

function advanceBoth(session: GameSession, combat: Combat, ms: number): void {
  for (let t = 0; t < ms - 1e-9; t += 10) {
    const dt = Math.min(10, ms - t);
    session.update(dt);
    combat.update(dt);
  }
}

describe('Sight-Reading Resonance', () => {
  it('computes capped damage, HP, and Crystal bonuses from overall profile progress', () => {
    const profile = createProfile();
    expect(computeResonance(profile)).toEqual({
      masteredNotes: 0,
      level: 1,
      campaignStars: 0,
      damageBonusPct: 0,
      hpBonus: 0,
      crystalBonusPct: 0,
    });

    // Master 25 notes -> capped at 40% damage bonus (20 * 2%)
    for (let m = 48; m < 73; m++) {
      for (let i = 0; i < 10; i++) recordNoteResult(profile.noteStats, m, true, 500);
    }
    // High XP -> capped at +40 HP
    profile.xp = 100_000;
    // 20 campaign stages at 3 stars = 60 stars -> capped at +50% crystals
    for (const s of ALL_STAGES.slice(0, 20)) profile.stageStars[s.id] = 3;

    const r = computeResonance(profile);
    expect(r.masteredNotes).toBe(25);
    expect(r.damageBonusPct).toBe(40);
    expect(r.hpBonus).toBe(40);
    expect(r.crystalBonusPct).toBe(50);
  });
});

describe('Constellation Talent Tree & Respec', () => {
  it('enforces branching prerequisites and refunds spent Crystals on respec', () => {
    const meta = createDungeonProfile();
    meta.crystals = 500;

    // Root is unlocked; child branches locked until vitality >= 1
    expect(isUpgradeUnlocked(meta, 'vitality')).toBe(true);
    expect(isUpgradeUnlocked(meta, 'strength')).toBe(false);
    expect(isUpgradeUnlocked(meta, 'patience')).toBe(false);
    expect(isUpgradeUnlocked(meta, 'fortune')).toBe(false);
    expect(buyUpgrade(meta, 'strength')).toBe(false);

    expect(buyUpgrade(meta, 'vitality')).toBe(true); // 30
    expect(isUpgradeUnlocked(meta, 'strength')).toBe(true);
    expect(isUpgradeUnlocked(meta, 'patience')).toBe(true);
    expect(isUpgradeUnlocked(meta, 'fortune')).toBe(true);
    expect(isUpgradeUnlocked(meta, 'keenEye')).toBe(false);

    expect(buyUpgrade(meta, 'fortune')).toBe(true); // 30
    expect(buyUpgrade(meta, 'haggler')).toBe(true); // 45
    // Heirloom requires supplies OR haggler
    expect(isUpgradeUnlocked(meta, 'heirloom')).toBe(true);
    expect(buyUpgrade(meta, 'heirloom')).toBe(true); // 140

    expect(totalUpgradeRanks(meta)).toBe(4);
    expect(spentCrystals(meta)).toBe(30 + 30 + 45 + 140);
    expect(meta.crystals).toBe(500 - 245);

    const refunded = respecUpgrades(meta);
    expect(refunded).toBe(245);
    expect(meta.crystals).toBe(500);
    expect(totalUpgradeRanks(meta)).toBe(0);
    expect(isUpgradeUnlocked(meta, 'strength')).toBe(false);
  });
});

describe('Hero Classes, Relic Vault & Milestones', () => {
  it('unlocks classes and relics via Crystals or milestones and applies class bonuses on createRun', () => {
    const meta = createDungeonProfile();
    expect(meta.unlockedClasses).toEqual(['bard']);
    expect(meta.unlockedRelics).toEqual([...STARTER_RELICS]);

    meta.crystals = 100;
    expect(unlockClass(meta, 'blade')).toBe(true); // costs 60
    expect(meta.crystals).toBe(40);
    expect(unlockRelic(meta, 'furyPedal')).toBe(true); // costs 40
    expect(meta.crystals).toBe(0);

    // Milestone unlocks
    meta.stats.bossesSlain = 1;
    meta.stats.bestFloor = 2;
    meta.stats.runs = 3;
    const unlocked = syncMetaUnlocks(meta, { masteredNotes: 12, level: 4, campaignStars: 15 });
    expect(unlocked.classes).toContain('guardian');
    expect(unlocked.classes).toContain('maestro');
    expect(unlocked.relics).toContain('phoenixFeather');
    expect(unlocked.relics).toContain('metronomeShield');
    expect(unlocked.relics).toContain('goldenClef');
    expect(unlocked.relics).toContain('tempoCrown');
    expect(unlocked.relics).toContain('resonantHeart');

    meta.selectedClassId = 'maestro';
    meta.upgrades.vitality = 1;
    meta.upgrades.fortune = 1;
    meta.upgrades.haggler = 1;
    meta.upgrades.heirloom = 1;

    const res = { masteredNotes: 5, level: 3, campaignStars: 10, damageBonusPct: 10, hpBonus: 4, crystalBonusPct: 10 };
    const run = createRun(123, 'beginner', presetById('beginner').settings, meta, 1, res);
    expect(run.classId).toBe('maestro');
    expect(run.hero.maxHp).toBe(95 + 10 + 4);
    expect(run.hero.gold).toBe(25);
    expect(run.hero.relics).toContain('furyPedal'); // maestro starter relic
    expect(run.hero.relics.length).toBe(2); // furyPedal + heirloom common relic
    expect(potionShopPrice(meta)).toBe(Math.round(POTION_PRICE * 0.85));
    expect(relicShopPrice('sharpBlade', meta)).toBe(Math.round(70 * 0.85));

    run.kills.normal = 5;
    const summary = endRun(meta, run, 'defeat', res);
    expect(summary.crystals).toBe(Math.round(5 * 1.1)); // 6
  });

  it('hydrates missing metaprogression fields safely from older saves', () => {
    const store = new Map<string, string>();
    const storage: KeyValueStorage = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => void store.set(k, v),
      removeItem: (k) => void store.delete(k),
    };
    store.set('sightreader.profile.v1', JSON.stringify({ dungeon: { crystals: 42, upgrades: { vitality: 2 } } }));
    const loaded = loadProfile(storage);
    expect(loaded.dungeon.crystals).toBe(42);
    expect(loaded.dungeon.upgrades.vitality).toBe(2);
    expect(loaded.dungeon.upgrades.heirloom).toBe(0);
    expect(loaded.dungeon.selectedClassId).toBe('bard');
    expect(loaded.dungeon.unlockedClasses).toEqual(['bard']);
    expect(loaded.dungeon.unlockedRelics).toEqual([...STARTER_RELICS]);
    expect(loaded.dungeon.defeatedMonsters).toEqual({});
  });
});

describe('Shield, New Relics, and Class Combat Passives', () => {
  it('applies tempoCrown, Shield blocking, metronomeShield, goldenClef, and resonantHeart', () => {
    // Tempo Crown (+30% damage at >= 80% HP)
    expect(
      heroDamage({
        judgment: 'perfect',
        noteCount: 1,
        hard: false,
        multiplier: 1,
        flow: false,
        damageMult: 1,
        relics: ['tempoCrown'],
        armored: false,
        hpFraction: 0.85,
      }).damage,
    ).toBe(13);

    const session = new GameSession(waitConfig(), source([[0, 1, 64], [1, 1, 60]]));
    const meta = createDungeonProfile();
    meta.selectedClassId = 'guardian';
    meta.unlockedClasses.push('guardian');
    meta.upgrades.vitality = 1;
    meta.upgrades.patience = 1;
    meta.upgrades.aegis = 1; // +6 shield on top of Guardian's 10 -> 16 shield
    const run = createRun(7, 'beginner', presetById('beginner').settings, meta);
    run.hero.relics.push('metronomeShield', 'goldenClef', 'resonantHeart');

    const monster = instantiate(monsterById('offkey-slime'), 0, 1); // dmg 8, 7000ms
    const combat = new Combat(session, run.hero, monster, combatOptionsFor(run, meta));
    const events: CombatEvent[] = [];
    combat.on((e) => events.push(e));

    expect(run.hero.shield).toBe(16);

    // Monster attacks for 8 (-3 from Guardian's armorPlate = 5) -> fully absorbed by 16 shield (11 left)
    advanceBoth(session, combat, 7000);
    expect(run.hero.hp).toBe(run.hero.maxHp);
    expect(run.hero.shield).toBe(11);
    expect(events.find((e) => e.type === 'monsterAttack')).toMatchObject({ damage: 0, blocked: 5 });

    // Combo = 9 -> 10 triggers metronomeShield (+5 shield + 'good' hit shield after 7s wait), and C4 (ledger) crit triggers goldenClef
    const hitShield = heroShield({
      judgment: 'good',
      durationBeats: 1,
      incomingDamage: combat.baseIntentDamage,
      intervalMs: combat.currentIntervalMs,
      bpm: session.bpm,
    });
    session.combo = 9;
    session.noteOn(64); // E4 -> hits combo 10 -> +5 shield + hitShield
    expect(run.hero.shield).toBe(11 + 5 + hitShield);

    const goldBefore = run.hero.gold;
    const flowBefore = session.flow;
    session.noteOn(60); // C4 ledger crit -> goldenClef (+2 gold, +4 flow) + hitShield
    expect(run.hero.gold).toBe(goldBefore + 2);
    expect(session.flow).toBe(Math.min(FLOW_MAX, flowBefore + 7 + 4));

    // Resonant Heart potion grants +15 shield and +25 flow
    const shieldPrePotion = run.hero.shield ?? 0;
    run.hero.hp = 50;
    run.hero.potions = 1;
    const flowPrePotion = session.flow;
    expect(usePotion(run.hero, session)).toBe(true);
    expect(run.hero.hp).toBe(85);
    expect(run.hero.shield).toBe(shieldPrePotion + 15);
    expect(session.flow).toBe(Math.min(FLOW_MAX, flowPrePotion + 25));

    combat.destroy();
  });
});
