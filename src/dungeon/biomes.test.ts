import { describe, expect, it } from 'vitest';
import { type KeyValueStorage, loadProfile } from '../game/profile';
import { FLOW_MAX, GameSession, type SessionConfig } from '../game/session';
import { presetById } from '../music/difficulty';
import type { MusicSource, NoteEvent } from '../music/generator';
import { pickPromptNotes } from '../music/notePrompt';
import { createRng } from '../music/rng';
import { keyByName, spellMidi } from '../music/theory';
import { Combat, type CombatEvent, heroDamage, heroShield } from './combat';
import { eventsForBiome } from './events';
import { createDungeonProfile } from './meta';
import { BIOMES, MONSTERS, biomeById, biomesForAct, bossesForAct, instantiate, monsterById } from './monsters';
import { BOSS_RELICS, STANDARD_RELICS, relicById } from './relics';
import {
  FIGHT_TEMPO_BOOST,
  claimReward,
  combatOptionsFor,
  completeFight,
  createRun,
  describeFightMusic,
  endRun,
  fightDepth,
  fightDifficulty,
  generateFloor,
  monsterFightDifficulty,
  pickBossRelics,
  rest,
  runBiome,
  runBoss,
  runWorld,
  timerScaleFor,
} from './run';
import { cloneWorldBase, worldById } from './worlds';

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

describe('Biomes, Boss Pools & Boss Relics Catalog', () => {
  it('defines 6 Biomes across 3 Acts, 79 Monsters (9 Bosses), 6 Boss Relics, and biome-scoped events', () => {
    expect(BIOMES).toHaveLength(6);
    expect(MONSTERS).toHaveLength(79);
    expect(MONSTERS.filter((m) => m.tier === 'boss')).toHaveLength(9);
    expect(STANDARD_RELICS).toHaveLength(16);
    expect(BOSS_RELICS).toHaveLength(6);

    for (const m of MONSTERS) {
      expect(m.music?.styleLabel).toBeTruthy();
    }

    for (const act of [0, 1, 2] as const) {
      expect(biomesForAct(act)).toHaveLength(2);
      expect(bossesForAct(act)).toHaveLength(3);
    }

    for (const biome of BIOMES) {
      expect(biome.normals.length).toBeGreaterThanOrEqual(5);
      expect(biome.elites.length).toBeGreaterThanOrEqual(2);
      for (const id of [...biome.normals, ...biome.elites, ...biome.bosses]) {
        expect(() => monsterById(id)).not.toThrow();
      }
      const evIds = eventsForBiome(biome.id).map((e) => e.id);
      expect(evIds).toContain('fountain-harmony'); // universal event included
      expect(evIds.length).toBeGreaterThanOrEqual(7);
    }

    expect(eventsForBiome('conservatory').map((e) => e.id)).toContain('frozen-harp');
    expect(eventsForBiome('conservatory').map((e) => e.id)).not.toContain('obsidian-anvil');
    expect(eventsForBiome('volcano').map((e) => e.id)).toContain('obsidian-anvil');
  });

  it('generates deterministic biome-specific floors and honors preferred Act I startBiomeId', () => {
    for (const biome of BIOMES) {
      const floorMap = generateFloor(biome.act, createRng(100 + biome.act), biome.id);
      expect(floorMap.biomeId).toBe(biome.id);
      expect(biome.bosses).toContain(floorMap.bossId);
      const bossNode = floorMap.rows[floorMap.rows.length - 1][0];
      expect(bossNode.monsterId).toBe(floorMap.bossId);

      for (const row of floorMap.rows.slice(0, -1)) {
        for (const node of row) {
          if (node.type === 'fight') expect(monsterById(node.monsterId!).tier).toBe('normal');
          if (node.type === 'elite') expect(monsterById(node.monsterId!).tier).toBe('elite');
          if (node.type === 'event') {
            expect(eventsForBiome(biome.id).map((e) => e.id)).toContain(node.eventId);
          }
        }
      }
    }

    const meta = createDungeonProfile();
    meta.startBiomeId = 'conservatory';
    const run = createRun(42, 'beginner', presetById('beginner').settings, meta);
    expect(runBiome(run).id).toBe('conservatory');
    expect(run.biomesVisited).toEqual(['conservatory']);
    expect(meta.visitedBiomes).toEqual(['conservatory']);
    expect(biomeById('conservatory').bosses).toContain(runBoss(run).id);
  });
});

describe('Boss Intents, Shield Break, Strength & Custom Phase 2', () => {
  it('cycles through fortify, attack, charge, multiHit, drain, and Phase 2 with Monster Shield breaking', () => {
    const src = source([
      [0, 1, 64],
      [1, 1, 64],
      [2, 1, 60], // C4 ledger crit
      [3, 1, 60], // C4 ledger crit
      [4, 1, 64],
    ]);
    const session = new GameSession(waitConfig(), src);
    const hero = {
      hp: 150,
      maxHp: 150,
      shield: 0,
      gold: 0,
      potions: 0,
      relics: ['velvetBaton'] as const,
      phoenixUsed: false,
    };
    const meta = createDungeonProfile();
    const run = createRun(9, 'beginner', presetById('beginner').settings, meta);
    run.hero = { ...hero, relics: ['velvetBaton'] };

    // Grand Metronome intents:
    // 0: fortify (+30 shield), 1: attack (1x = 16), 2: charge (+3 STR, 0.82 interval), 3: heavy (1.65x)
    const boss = instantiate(monsterById('grand-metronome'), 1, 1);
    const combat = new Combat(session, run.hero, boss, { damageMult: 1 });
    const events: CombatEvent[] = [];
    combat.on((e) => events.push(e));

    expect(combat.currentIntent.kind).toBe('fortify');
    expect(combat.projectedIntentDamage.total).toBe(0);

    // Move 0: Fortify adds +30 monster shield without hurting hero (6.4s passes in waiting mode, so next note is 'good')
    advanceBoth(session, combat, boss.intervalMs);
    expect(combat.monsterShield).toBe(30);
    expect(run.hero.hp).toBe(150);
    expect(events.some((e) => e.type === 'monsterShield' && e.amount === 30)).toBe(true);

    // First E4 (good after 6.4s wait on armored foe -> round(4 * 1.35 * 0.5) = 3) drops shield 30 -> 27
    session.noteOn(64);
    expect(combat.monsterShield).toBe(27);
    expect(combat.monsterHp).toBe(boss.maxHp);

    // Immediate next E4 (perfect -> round(10 * 1.35) = 14) drops shield 27 -> 13;
    // then C4 ledger Crit (round(10 * 1.5 * 1.35) = 20) * 2.5 (Velvet Baton) = 50 >= 13 -> SHATTERS shield!
    session.noteOn(64);
    expect(combat.monsterShield).toBe(13);
    session.noteOn(60); // ledger crit!
    expect(combat.monsterShield).toBe(0);
    expect(combat.monsterHp).toBeLessThan(boss.maxHp);
    expect(events.some((e) => e.type === 'shieldBreak')).toBe(true);

    // Move 1: Attack (16 dmg) is partially absorbed by shield gained from the 3 hits above
    expect(combat.currentIntent.kind).toBe('attack');
    const preMoveShield = run.hero.shield ?? 0;
    expect(preMoveShield).toBeGreaterThan(0);
    advanceBoth(session, combat, boss.intervalMs);
    expect(run.hero.hp).toBe(150 - Math.max(0, 16 - preMoveShield));

    // Move 2: Charge (+3 Strength, 0.82 interval) -> Move 3: Heavy ((16*1.65 + 3) = round(29.4) = 29)
    expect(combat.currentIntent.kind).toBe('charge');
    advanceBoth(session, combat, Math.round(boss.intervalMs * 0.82));
    expect(combat.monsterStrength).toBe(3);
    expect(events.some((e) => e.type === 'monsterCharge')).toBe(true);
    expect(combat.currentIntent.kind).toBe('heavy');
    expect(combat.projectedIntentDamage.total).toBe(Math.round(16 * 1.65 + 3));

    // Trigger Phase 2 (< 50% HP) -> Grand Metronome grants +32 Shield, +2 STR, title 'ALLEGRO OVERDRIVE!'
    combat.monsterHp = Math.floor(boss.maxHp * 0.5);
    session.noteOn(60);
    expect(combat.phase2).toBe(true);
    expect(combat.monsterShield).toBe(32);
    expect(combat.monsterStrength).toBe(5);
    expect(events.some((e) => e.type === 'phase2' && e.title === 'ALLEGRO OVERDRIVE!')).toBe(true);

    combat.destroy();
  });

  it('executes multiHit intents on Banshee Diva and drain healing on Seraph of Silence', () => {
    const seraph = instantiate(monsterById('seraph-silence'), 2, 1);
    const session = new GameSession(waitConfig(), source([[0, 1, 64]]));
    const hero = { hp: 200, maxHp: 200, shield: 0, gold: 0, potions: 0, relics: [] as [], phoenixUsed: false };
    const combat = new Combat(session, hero, seraph, { damageMult: 1 });

    // Move 0: multiHit (3 x round(18 * 0.45) = 3 * 8 = 24)
    expect(combat.currentIntent.kind).toBe('multiHit');
    expect(combat.projectedIntentDamage).toEqual({ perHit: 8, hits: 3, total: 24 });
    advanceBoth(session, combat, combat.currentIntervalMs);
    expect(hero.hp).toBe(176);

    // Move 1: fortify + buff (+34 shield, +2 STR)
    advanceBoth(session, combat, combat.currentIntervalMs);
    expect(combat.monsterShield).toBe(34);
    expect(combat.monsterStrength).toBe(2);

    // Move 2: drain (round(18*0.9 + 2) = 18 dmg + heal 24 HP)
    combat.monsterHp = 300;
    advanceBoth(session, combat, combat.currentIntervalMs);
    expect(hero.hp).toBe(176 - 18);
    expect(combat.monsterHp).toBe(324);

    combat.destroy();
  });
});

describe('Biome Auras, Boss Relics, Act Portals & Backward-Compatible Saves', () => {
  it('applies Biome Auras (conservatory frost shield, fungal combo heal & regen, volcano ±15%, astral crit shield, clockwork speed & flow)', () => {
    const meta = createDungeonProfile();
    const run = createRun(5, 'beginner', presetById('beginner').settings, meta);

    // Conservatory: +10% slower timer, starts enemy with Frost Shield
    run.biomeId = 'conservatory';
    const consScale = timerScaleFor(run, { ...loadProfile({ getItem: () => null, setItem: () => {}, removeItem: () => {} }).settings }, meta);
    run.biomeId = 'catacombs';
    const catScale = timerScaleFor(run, { ...loadProfile({ getItem: () => null, setItem: () => {}, removeItem: () => {} }).settings }, meta);
    expect(consScale).toBeGreaterThan(catScale);

    const s1 = new GameSession(waitConfig(), source([[0, 1, 64]]));
    const slime = instantiate(monsterById('offkey-slime'), 0, 1); // 50 HP
    const cCons = new Combat(s1, { ...run.hero }, slime, { damageMult: 1, biomeId: 'conservatory' });
    expect(cCons.monsterShield).toBe(8);
    cCons.destroy();

    // Volcano: +15% hero dmg and +15% monster dmg
    expect(
      heroDamage({
        judgment: 'perfect',
        noteCount: 1,
        hard: false,
        multiplier: 1,
        flow: false,
        damageMult: 1 * 1.15,
        relics: [],
        armored: false,
      }).damage,
    ).toBe(12);
    const sVolc = new GameSession(waitConfig(), source([[0, 1, 64]]));
    const hVolc = { hp: 100, maxHp: 100, gold: 0, potions: 0, relics: [], phoenixUsed: false };
    const cVolc = new Combat(sVolc, hVolc, slime, { damageMult: 1, biomeId: 'volcano' });
    expect(cVolc.projectedIntentDamage.total).toBe(Math.round(8 * 1.15)); // 9
    cVolc.destroy();

    // Astral: crits grant +3 shield; Fungal: 8-combo heals +3 HP & monster heals 4% on turn
    const sAst = new GameSession(waitConfig(), source([[0, 1, 60]])); // C4 ledger crit
    const hAst = { hp: 100, maxHp: 100, shield: 0, gold: 0, potions: 0, relics: [], phoenixUsed: false };
    const cAst = new Combat(sAst, hAst, slime, { damageMult: 1, biomeId: 'astral' });
    sAst.noteOn(60);
    const astHitShield = heroShield({
      judgment: 'perfect',
      durationBeats: 1,
      incomingDamage: cAst.baseIntentDamage,
      intervalMs: cAst.currentIntervalMs,
      bpm: sAst.bpm,
    });
    expect(hAst.shield).toBe(astHitShield + 3);
    cAst.destroy();

    const sFung = new GameSession(waitConfig(), source([[0, 1, 64]]));
    const hFung = { hp: 70, maxHp: 100, shield: 0, gold: 0, potions: 0, relics: [], phoenixUsed: false };
    const cFung = new Combat(sFung, hFung, instantiate(monsterById('spore-spider'), 1, 1), {
      damageMult: 1,
      biomeId: 'fungal',
    });
    sFung.combo = 7;
    sFung.noteOn(64); // reaches combo 8 -> +3 HP
    expect(hFung.hp).toBe(73);
    cFung.monsterHp = 40;
    advanceBoth(sFung, cFung, cFung.currentIntervalMs);
    expect(cFung.monsterHp).toBe(40 + Math.max(1, Math.round(60 * 0.04)));
    cFung.destroy();

    // Astral fightDifficulty sharpens challenge gently within the World band
    run.biomeId = 'astral';
    const baseDiff = run.difficulty;
    const astDiff = fightDifficulty(run, run.map.rows[0][0]);
    expect(astDiff.accidentalChance).toBe(Math.min(0.38, baseDiff.accidentalChance + 0.02));
    expect(astDiff.maxLeap).toBe(Math.min(9, baseDiff.maxLeap + 1));

    // Clockwork +25% Perfect Fury charge
    const sClk = new GameSession(waitConfig(), source([[0, 1, 64]]));
    const hClk = { hp: 100, maxHp: 100, gold: 0, potions: 0, relics: [], phoenixUsed: false };
    const cClk = new Combat(sClk, hClk, slime, { damageMult: 1, biomeId: 'clockwork' });
    sClk.noteOn(64); // base 7 + round(7 * 0.25)=2 = 9
    expect(sClk.flow).toBe(9);
    cClk.destroy();
  });

  it('drops Boss Relics in Boss Chests, applies Boss Relic effects, transitions Biomes via Act Portals, and hydrates legacy profiles', () => {
    const meta = createDungeonProfile();
    const run = createRun(17, 'beginner', presetById('beginner').settings, meta);

    // Boss fight reward drops 3 Boss Relics and sets isBossReward
    const bossNode = run.map.rows[run.map.rows.length - 1][0];
    const reward = completeFight(run, bossNode.id, createRng(12), meta, 50);
    expect(reward.isBossReward).toBe(true);
    expect(reward.relicChoices).toHaveLength(3);
    for (const id of reward.relicChoices) expect(relicById(id).rarity).toBe('boss');

    // Pick Obsidian Pedal via Act Portal into Clockwork Belfry
    const res = claimReward(run, 'obsidianPedal', meta, 'clockwork');
    expect(res).toBe('continue');
    expect(run.floor).toBe(1);
    expect(runBiome(run).id).toBe('clockwork');
    expect(run.biomesVisited).toHaveLength(2);
    expect(run.biomesVisited).toContain('clockwork');
    expect(meta.discoveredRelics).toContain('obsidianPedal');

    // Metronome Heart, Sovereign Crown, Astral Prism, Cursed Key checks
    run.hero.relics.push('metronomeHeart', 'sovereignCrown', 'prismLens', 'cursedKey');
    const opts = combatOptionsFor(run, meta);
    expect(opts.startShield).toBeGreaterThanOrEqual(18);
    expect(opts.startFlow).toBeGreaterThanOrEqual(35);
    expect(opts.critBonus).toBeCloseTo(0.2);

    // Cursed Key lowers Campfire healing by 10% (from 40% to 30% for Knight-Bard)
    run.hero.hp = 40;
    const node = run.map.rows[1][0];
    rest(run, node.id, 'heal', meta);
    expect(run.hero.hp).toBe(40 + Math.round(run.hero.maxHp * 0.3));

    // Prism Lens heals 4 HP & grants +4 shield every 5th combo hit; Obsidian Pedal adds +10% monster max HP on Fury
    const s = new GameSession(waitConfig(), source([[0, 1, 64]]));
    const c = new Combat(s, run.hero, instantiate(monsterById('offkey-slime'), 0, 1), opts);
    run.hero.hp = 50;
    run.hero.shield = 0;
    s.combo = 4;
    s.noteOn(64); // combo 5 -> prismLens (+4 HP, +4 Shield) + base hit shield
    const prismHitShield = heroShield({
      judgment: 'perfect',
      durationBeats: 1,
      incomingDamage: c.baseIntentDamage,
      intervalMs: c.currentIntervalMs,
      bpm: s.bpm,
    });
    expect(run.hero.hp).toBe(54);
    expect(run.hero.shield).toBe(prismHitShield + 4);
    s.flow = FLOW_MAX;
    s.activateFlow(); // obsidianPedal +0.10 -> round(50 * 0.2) = 10 burst dmg
    expect(c.monsterHp).toBeLessThanOrEqual(30);
    c.destroy();

    // pickBossRelics falls back cleanly once all 6 boss relics are owned
    const maxedHero = { ...run.hero, relics: [...BOSS_RELICS] };
    const fallback = pickBossRelics(maxedHero, 3, createRng(3));
    expect(fallback).toHaveLength(3);
    expect(fallback.every((id) => relicById(id).rarity !== 'boss')).toBe(true);

    // RunSummary includes biomesVisited
    const summary = endRun(meta, run, 'victory');
    expect(summary.biomesVisited).toEqual(run.biomesVisited);

    // Backward-compatible legacy profile loading
    const store = new Map<string, string>();
    const storage: KeyValueStorage = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => void store.set(k, v),
      removeItem: (k) => void store.delete(k),
    };
    store.set('sightreader.profile.v1', JSON.stringify({ dungeon: { crystals: 25 } }));
    const loaded = loadProfile(storage);
    expect(loaded.dungeon.visitedBiomes).toEqual([]);
    expect(loaded.dungeon.startBiomeId).toBe('random');
  });
});

describe('Progressive Sheet Music Difficulty Escalation', () => {
  it('keeps each World inside a narrow reading band across Act 1–3 while allowing World selection and monster budget trade-offs', () => {
    const meta = createDungeonProfile();
    const span = (r: [number, number]) => r[1] - r[0] + 1;

    // World 1 (First Notes): Act 1 Row 0 -> Act 3 Boss stays C major, single quarter notes, gentle BPM & leap growth
    const w1Run = createRun(42, 'w1', cloneWorldBase(worldById('w1')), meta);
    w1Run.biomeId = 'catacombs';
    expect(runWorld(w1Run).id).toBe('w1');

    const row0Node = { ...w1Run.map.rows[0][0], row: 0, type: 'fight' as const };
    expect(fightDepth(w1Run, row0Node)).toBe(0);
    const d0 = fightDifficulty(w1Run, row0Node);
    const m0 = describeFightMusic(d0);
    expect(span(d0.trebleRange)).toBe(5); // C4-G4
    expect(d0.keys).toEqual(['C']);
    expect(d0.rhythm).toBe(0);
    expect(d0.maxLeap).toBe(2);
    expect(d0.accidentalChance).toBe(0);
    expect(d0.maxChordSize).toBe(1);
    expect(d0.bpm).toBe(Math.round(worldById('w1').base.bpm * FIGHT_TEMPO_BOOST));

    const bossAct1Node = { ...w1Run.map.rows[w1Run.map.rows.length - 1][0], row: 11, type: 'boss' as const };
    const bossAct3Node = { ...bossAct1Node, row: 11, type: 'boss' as const };
    w1Run.floor = 2;
    expect(fightDepth(w1Run, bossAct3Node)).toBe(40);
    const d1End = fightDifficulty(w1Run, bossAct3Node);
    const m1End = describeFightMusic(d1End);
    expect(d1End.keys).toEqual(['C']);
    expect(d1End.rhythm).toBe(0);
    expect(d1End.maxChordSize).toBe(1);
    expect(d1End.handsTogether).toBe(0);
    expect(m1End.rating - m0.rating).toBeGreaterThanOrEqual(1);
    expect(m1End.rating - m0.rating).toBeLessThanOrEqual(6);

    // Monster personalities in World 1 stay single-note C major with gentle tempo variation (<= 64 BPM)
    w1Run.floor = 0;
    const dDrummerW1 = monsterFightDifficulty(w1Run, row0Node, monsterById('skeletal-drummer'));
    expect(dDrummerW1.keys).toEqual(['C']);
    expect(dDrummerW1.bpm).toBeGreaterThan(d0.bpm);
    expect(dDrummerW1.bpm).toBeLessThanOrEqual(64);
    expect(dDrummerW1.maxChordSize).toBe(1);

    const dBatW1 = monsterFightDifficulty(w1Run, row0Node, monsterById('flat-bat'));
    expect(dBatW1.keys).toEqual(['C']);
    expect(dBatW1.accidentalChance).toBeLessThanOrEqual(0.12);
    expect(dBatW1.maxChordSize).toBe(1);

    // World 3 (New Keys): introduces 1#/1b keys & eighth notes, dropping C in late acts
    const w3Run = createRun(43, 'w3', cloneWorldBase(worldById('w3')), meta);
    w3Run.biomeId = 'catacombs';
    const d3Start = fightDifficulty(w3Run, row0Node);
    expect(d3Start.keys).toEqual(['C', 'G', 'F']);
    expect(d3Start.rhythm).toBe(2);
    w3Run.floor = 1;
    const d3Act2Boss = fightDifficulty(w3Run, bossAct1Node);
    expect(d3Act2Boss.keys).not.toContain('C');
    expect(d3Act2Boss.keys).toEqual(['G', 'F']);

    // Slow brutish Crypt Bass Toad in W3 trades speed for gentle 2-note bass chords
    const dToadW3 = monsterFightDifficulty(w3Run, row0Node, monsterById('crypt-toad'));
    expect(dToadW3.bpm).toBeLessThan(d3Start.bpm);
    expect(dToadW3.maxChordSize).toBe(2);
    expect(dToadW3.handBias).toBe('bass');

    // World 7 (Harmony): supports triads, dotted rhythms, up to 4#/4b, and respects 61-key clamp
    const w7Run = createRun(44, 'w7', { ...cloneWorldBase(worldById('w7')), keyboardRange: [36, 96] }, meta);
    w7Run.biomeId = 'catacombs';
    w7Run.floor = 2;
    const midAct3Node = { ...row0Node, row: 6, type: 'fight' as const };
    const d7Room = fightDifficulty(w7Run, midAct3Node);
    const d7Golem = monsterFightDifficulty(w7Run, midAct3Node, monsterById('obsidian-golem'));
    expect(d7Room.rhythm).toBe(3);
    expect(d7Golem.bpm).toBeLessThan(d7Room.bpm);
    expect(d7Golem.maxChordSize).toBe(3);
    expect(d7Golem.keyboardRange).toEqual([36, 96]);

    // Grand Metronome carries tempoRamp and strict march rhythmStyle
    const metronome = monsterById('grand-metronome');
    expect(metronome.music?.tempoRamp).toBe(true);
    const dMetronome = monsterFightDifficulty(w3Run, bossAct1Node, metronome);
    expect(dMetronome.rhythmStyle).toBe('march');
    expect(dMetronome.maxChordSize).toBe(1);
    expect(dMetronome.chordChance).toBe(0);

    // pickPromptNotes works cleanly across World tiers
    for (const d of [d0, d1End, d3Start, d3Act2Boss, d7Room]) {
      expect(pickPromptNotes(d, 4, createRng(77))).toHaveLength(4);
    }
  });
});

