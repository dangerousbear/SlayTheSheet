import { describe, expect, it } from 'vitest';
import { FLOW_MAX, GameSession, type SessionConfig } from '../game/session';
import { MusicGenerator, type MusicSource, type NoteEvent } from '../music/generator';
import { createRng } from '../music/rng';
import { keyByName, spellMidi } from '../music/theory';
import {
  BattleReadyGate,
  Combat,
  type CombatEvent,
  FINISHING_RETRY_MS,
  createFinishingNoteEvent,
  heroDamage,
  heroShield,
  isHardEvent,
  missPenaltyDamage,
} from './combat';
import { instantiate, monsterById } from './monsters';
import { type HeroState, monsterHpScale } from './run';
import { worldById } from './worlds';
import type { NotePrompt } from '../music/notePrompt';

function source(entries: [number, number, ...number[]][], opts: { accidental?: boolean } = {}): MusicSource {
  const events: NoteEvent[] = entries.map(([beat, duration, ...midis], i) => ({
    id: i + 1,
    beat,
    duration,
    notes: midis.map((midi) => ({
      pitch: spellMidi(midi),
      midi,
      clef: 'treble' as const,
      accidental: opts.accidental ? 1 : null,
    })),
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

function config(overrides: Partial<SessionConfig> = {}): SessionConfig {
  return {
    mode: 'wait',
    bpm: 60,
    bars: null,
    useHealth: false,
    tempoRamp: false,
    acceptAnyOctave: false,
    leadInBeats: 4,
    timingLeniency: 1,
    ...overrides,
  };
}

function advanceBoth(session: GameSession, combat: Combat, ms: number): void {
  for (let t = 0; t < ms - 1e-9; t += 10) {
    const dt = Math.min(10, ms - t);
    session.update(dt);
    combat.update(dt);
  }
}

function makeHero(overrides: Partial<HeroState> = {}): HeroState {
  return {
    hp: 100,
    maxHp: 100,
    gold: 0,
    potions: 0,
    relics: [],
    phoenixUsed: false,
    ...overrides,
  };
}

describe('heroDamage', () => {
  it('computes base, chord crit, flow, armored, and relic modifiers', () => {
    const base = {
      judgment: 'perfect' as const,
      noteCount: 1,
      hard: false,
      multiplier: 1,
      flow: false,
      damageMult: 1,
      relics: [] as const,
      armored: false,
    };
    expect(heroDamage(base)).toEqual({ damage: 10, crit: false });
    expect(heroDamage({ ...base, noteCount: 2 })).toEqual({ damage: 23, crit: true });
    expect(heroDamage({ ...base, flow: true })).toEqual({ damage: 20, crit: false });
    expect(heroDamage({ ...base, judgment: 'good', armored: true })).toEqual({ damage: 2, crit: false });
    expect(heroDamage({ ...base, hard: true, relics: ['ledgerLens'] })).toEqual({ damage: 20, crit: true });
    expect(heroDamage({ ...base, multiplier: 3, relics: ['crescendo'] })).toEqual({ damage: 14, crit: false });
    expect(heroDamage({ ...base, relics: ['sharpBlade'] })).toEqual({ damage: 12, crit: false });
  });

  it('detects hard events by accidentals or ledger lines', () => {
    const easy: NoteEvent = {
      id: 1,
      beat: 0,
      duration: 1,
      notes: [{ pitch: spellMidi(64), midi: 64, clef: 'treble', accidental: null }], // E4 = bottom line
    };
    const ledger: NoteEvent = {
      id: 2,
      beat: 1,
      duration: 1,
      notes: [{ pitch: spellMidi(60), midi: 60, clef: 'treble', accidental: null }], // C4 = ledger line
    };
    const accidental: NoteEvent = {
      id: 3,
      beat: 2,
      duration: 1,
      notes: [{ pitch: spellMidi(66), midi: 66, clef: 'treble', accidental: 1 }],
    };
    const grace: NoteEvent = {
      id: 4,
      beat: 2.76,
      duration: 0,
      grace: true,
      notes: [{ pitch: spellMidi(64), midi: 64, clef: 'treble', accidental: null }],
    };
    expect(isHardEvent(easy)).toBe(false);
    expect(isHardEvent(ledger)).toBe(true);
    expect(isHardEvent(accidental)).toBe(true);
    expect(isHardEvent(grace)).toBe(true);
  });
});

describe('Combat', () => {
  it('attacks the hero after intervalMs, applies enrage on wrong notes, and resets enrage', () => {
    const src = source([
      [0, 1, 64],
      [1, 1, 65],
      [2, 1, 67],
      [3, 1, 69],
    ]);
    const session = new GameSession(config(), src);
    const hero = makeHero();
    const monster = instantiate(monsterById('offkey-slime'), 0, 1); // dmg 8, 7000ms
    const combat = new Combat(session, hero, monster, { damageMult: 1 });
    const log: CombatEvent[] = [];
    combat.on((e) => log.push(e));

    // Wrong note enrages +1
    session.noteOn(60);
    expect(combat.enrage).toBe(1);
    expect(log.some((e) => e.type === 'enrage' && e.stacks === 1)).toBe(true);

    // Advance up to windup and through attack
    advanceBoth(session, combat, 6000);
    expect(log.some((e) => e.type === 'monsterWindup')).toBe(true);
    expect(combat.windingUp).toBe(true);

    advanceBoth(session, combat, 1000);
    expect(hero.hp).toBe(100 - Math.round(8 * 1.25)); // 90
    expect(combat.enrage).toBe(0);
    expect(log.find((e) => e.type === 'monsterAttack')).toMatchObject({ damage: 10, enraged: 1 });
    combat.destroy();
  });

  it('ends the session with victory when the monster reaches 0 HP', () => {
    const src = source([
      [0, 1, 64],
      [1, 1, 64],
      [2, 1, 64],
      [3, 1, 64],
    ]);
    const session = new GameSession(config(), src);
    const hero = makeHero();
    const monster = { ...instantiate(monsterById('flat-bat'), 0, 1), maxHp: 25 };
    const combat = new Combat(session, hero, monster, { damageMult: 1 });
    const log: CombatEvent[] = [];
    combat.on((e) => log.push(e));

    session.noteOn(64);
    session.noteOn(64);
    session.noteOn(64); // 30 dmg >= 25 -> enters finishing blow
    expect(combat.finishing).toBe(true);
    expect(combat.monsterHp).toBe(1);
    expect(combat.outcome).toBeNull();

    const finishEv = session.events.find((e) => e.status === 'pending' && e.event.finishing);
    expect(finishEv).toBeDefined();
    // Existing notes before the finisher remain on the staff
    while (session.target && !session.target.event.finishing) {
      for (const n of session.target.event.notes) session.noteOn(n.midi);
    }
    session.beat = finishEv!.event.beat;
    for (const n of finishEv!.event.notes) session.noteOn(n.midi);

    expect(combat.monsterHp).toBe(0);
    expect(combat.outcome).toBe('victory');
    expect(session.finished).toBe(true);
    expect(log.some((e) => e.type === 'finishingStart')).toBe(true);
    expect(log.some((e) => e.type === 'finishingHit')).toBe(true);
    expect(log.filter((e) => e.type === 'end')).toEqual([{ type: 'end', outcome: 'victory' }]);
    combat.destroy();
  });

  it('ends with defeat at 0 HP and revives once with Phoenix Feather', () => {
    const src = source([[0, 1, 64]]);
    const session = new GameSession(config(), src);
    const hero = makeHero({ hp: 5, maxHp: 100, relics: ['phoenixFeather'] });
    const monster = instantiate(monsterById('offkey-slime'), 0, 1); // dmg 8, 7000ms
    const combat = new Combat(session, hero, monster, { damageMult: 1 });
    const log: CombatEvent[] = [];
    combat.on((e) => log.push(e));

    advanceBoth(session, combat, 7000);
    expect(hero.phoenixUsed).toBe(true);
    expect(hero.hp).toBe(30);
    expect(combat.outcome).toBeNull();
    expect(log.some((e) => e.type === 'revive')).toBe(true);

    hero.hp = 5;
    advanceBoth(session, combat, 7000);
    expect(hero.hp).toBe(0);
    expect(combat.outcome).toBe('defeat');
    expect(session.finished).toBe(true);
    combat.destroy();
  });

  it('handles calmMind, regenerating, fury bursts, and boss phase2', () => {
    const src = source([
      [0, 1, 64],
      [1, 1, 64],
    ]);
    const session = new GameSession(config(), src);
    const hero = makeHero({ relics: ['calmMind', 'furyPedal'] });
    const monster = instantiate(monsterById('mossy-slime'), 1, 1); // regenerating, 70 hp, 7500ms
    const combat = new Combat(session, hero, monster, { damageMult: 1 });

    // First wrong note ignored by calmMind; second enrages
    session.noteOn(60);
    expect(combat.enrage).toBe(0);
    session.noteOn(60);
    expect(combat.enrage).toBe(1);

    // Damage monster (prior wrong notes make judgment 'good' = 4 dmg) then let it attack and regenerate
    session.noteOn(64);
    expect(combat.monsterHp).toBe(66);
    advanceBoth(session, combat, 7500);
    expect(combat.monsterHp).toBe(66 + Math.round(70 * 0.06)); // 70
    combat.destroy();

    // Boss phase2 + Fury burst
    const bossSession = new GameSession(config(), source([[0, 1, 64]]));
    const bossHero = makeHero({ relics: ['furyPedal'] });
    const boss = instantiate(monsterById('bone-conductor'), 0, 1); // 240 hp, 6500ms
    const bossCombat = new Combat(bossSession, bossHero, boss, { damageMult: 1 });
    const events: CombatEvent[] = [];
    bossCombat.on((e) => events.push(e));

    bossSession.flow = FLOW_MAX;
    bossSession.activateFlow(); // 25% of 240 = 60 dmg -> 180 hp
    expect(bossCombat.monsterHp).toBe(180);
    expect(events.some((e) => e.type === 'fury' && e.damage === 60)).toBe(true);

    bossCombat.monsterHp = 121;
    bossSession.noteOn(64); // >= 10 dmg -> <= 111 hp <= 120 (50%)
    expect(bossCombat.phase2).toBe(true);
    expect(events.some((e) => e.type === 'phase2')).toBe(true);
    bossCombat.destroy();
  });

  it('enrages monsters on missed regular notes in tempo mode, but spares missed grace notes', () => {
    let delivered = false;
    const src: MusicSource = {
      key: keyByName('C'),
      clefs: ['treble'],
      generateBars: () => {
        if (delivered) return [];
        delivered = true;
        return [
          { id: 1, beat: 0.76, duration: 0, grace: true, notes: [{ pitch: spellMidi(66), midi: 66, clef: 'treble', accidental: 1 }] },
          { id: 2, beat: 1, duration: 1, notes: [{ pitch: spellMidi(67), midi: 67, clef: 'treble', accidental: null }] },
        ];
      },
    };
    const session = new GameSession(config({ mode: 'tempo', leadInBeats: 0 }), src);
    const hero = makeHero();
    const monster = instantiate(monsterById('flat-bat'), 0, 1);
    const combat = new Combat(session, hero, monster, { damageMult: 1 });

    // Skip past the grace note (0.76 + 0.19s = 0.95 -> 970 ms): grace misses cleanly with 0 Enrage
    advanceBoth(session, combat, 980);
    expect(session.events[0].status).toBe('missed');
    expect(combat.enrage).toBe(0);

    // Skip past the regular note (beat 1.0 + 0.19s -> 1250 ms): regular miss triggers Enrage +1
    advanceBoth(session, combat, 300);
    expect(session.events[1].status).toBe('missed');
    expect(combat.enrage).toBe(1);
    combat.destroy();
  });

  it('validates generated F-clef and G-clef staging prompts after the initial grace window', () => {
    const prompts: NotePrompt[] = [
      { pitch: spellMidi(48), midi: 48, clef: 'bass', accidental: null },
      { pitch: spellMidi(64), midi: 64, clef: 'treble', accidental: null },
      { pitch: spellMidi(67), midi: 67, clef: 'treble', accidental: null },
    ];
    const gate = new BattleReadyGate(prompts, false, 250);

    // During initial 250ms grace period, lingering map-navigation notes are ignored
    gate.advance(100);
    expect(gate.noteOn(48)).toEqual({ outcome: 'ignored', matchedIndex: null, ready: false });
    expect(gate.matchedCount).toBe(0);

    // Wrong note rejects cleanly without advancing readiness
    gate.advance(150);
    expect(gate.noteOn(62)).toEqual({ outcome: 'wrong', matchedIndex: null, ready: false });
    expect(gate.ready).toBe(false);

    // Prompts can be matched in any order; re-striking an already-matched note returns 'already'
    expect(gate.noteOn(64)).toEqual({ outcome: 'matched', matchedIndex: 1, ready: false });
    expect(gate.noteOn(64)).toEqual({ outcome: 'already', matchedIndex: null, ready: false });
    expect(gate.noteOn(48)).toEqual({ outcome: 'matched', matchedIndex: 0, ready: false });
    expect(gate.noteOn(67)).toEqual({ outcome: 'matched', matchedIndex: 2, ready: true });
    expect(gate.ready).toBe(true);
    expect(gate.noteOn(60)).toEqual({ outcome: 'ignored', matchedIndex: null, ready: true });

    // Supports octave-agnostic matching when enabled
    const anyOctave = new BattleReadyGate(prompts.slice(0, 2), true, 250);
    anyOctave.advance(300);
    expect(anyOctave.noteOn(60)).toEqual({ outcome: 'matched', matchedIndex: 0, ready: false });
    expect(anyOctave.noteOn(52)).toEqual({ outcome: 'matched', matchedIndex: 1, ready: true });
  });

  it('scales per-hit shield with note duration and judgment so perfect play takes 0 HP damage across encounters', () => {
    expect(heroShield({ judgment: 'perfect', durationBeats: 1, incomingDamage: 12, intervalMs: 6000, bpm: 60 })).toBe(3);
    expect(heroShield({ judgment: 'perfect', durationBeats: 2, incomingDamage: 12, intervalMs: 6000, bpm: 60 })).toBe(5);
    expect(heroShield({ judgment: 'great', durationBeats: 2, incomingDamage: 12, intervalMs: 6000, bpm: 60 })).toBe(3);
    expect(heroShield({ judgment: 'good', durationBeats: 2, incomingDamage: 12, intervalMs: 6000, bpm: 60 })).toBe(1);
    expect(heroShield({ judgment: 'perfect', durationBeats: 0, incomingDamage: 10, intervalMs: 6000, bpm: 60 })).toBe(2);

    const simulatePerfectRun = (monsterId: string, duration: number, bpm: number) => {
      let nextBeat = 0;
      let nextId = 1;
      const steadySource: MusicSource = {
        key: keyByName('C'),
        clefs: ['treble'],
        generateBars: (bars) => {
          const out: NoteEvent[] = [];
          const perBar = Math.round(4 / duration);
          for (let b = 0; b < bars; b++) {
            for (let i = 0; i < perBar; i++) {
              out.push({
                id: nextId++,
                beat: nextBeat + i * duration,
                duration,
                notes: [{ pitch: spellMidi(64), midi: 64, clef: 'treble', accidental: null }],
              });
            }
            nextBeat += 4;
          }
          return out;
        },
      };
      const session = new GameSession(
        config({ mode: 'tempo', bpm, leadInBeats: 0 }),
        steadySource,
      );
      const hero = makeHero({ hp: 80, maxHp: 80 });
      const combat = new Combat(session, hero, instantiate(monsterById(monsterId), 0, 1), { damageMult: 1 });
      const log: CombatEvent[] = [];
      combat.on((e) => log.push(e));

      let safety = 0;
      while (combat.outcome === null && safety < 20000) {
        safety++;
        session.update(10);
        combat.update(10);
        while (session.target && !session.target.event.grace && session.beat >= session.target.event.beat - 0.001) {
          const ev = session.target;
          for (const n of ev.event.notes) session.noteOn(n.midi);
          if (session.target === ev) break;
        }
      }
      combat.destroy();
      return { hero, combat, log };
    };

    for (const [id, dur, bpm] of [
      ['offkey-slime', 1, 54],
      ['discordia-dragon', 2, 68],
      ['seraph-silence', 1, 72],
      ['grand-metronome', 0.5, 80],
    ] as const) {
      const { hero, combat, log } = simulatePerfectRun(id, dur, bpm);
      expect(combat.outcome).toBe('victory');
      expect(hero.hp).toBe(80);
      expect(log.some((e) => e.type === 'heroStrike' && (e.shieldGained ?? 0) > 0)).toBe(true);
      expect(log.every((e) => e.type !== 'monsterAttack' || e.damage === 0)).toBe(true);
    }

    // Mistakes + sluggish 'good' hits allow the enraged monster to pierce shield and deal HP damage
    const weakSrc = source([
      [0, 1, 64],
      [1, 1, 65],
      [2, 1, 67],
      [3, 1, 69],
    ]);
    const sloppySession = new GameSession(config({ mode: 'wait', bpm: 60 }), weakSrc);
    const sloppyHero = makeHero({ hp: 80, maxHp: 80 });
    const dragon = instantiate(monsterById('discordia-dragon'), 0, 1);
    const sloppyCombat = new Combat(sloppySession, sloppyHero, dragon, { damageMult: 1 });
    sloppySession.noteOn(60); // wrong -> +1 Enrage & downgrades current note to 'good'
    sloppySession.noteOn(60); // wrong -> +2 Enrage
    sloppySession.noteOn(64); // 'good' only grants minimal shield
    advanceBoth(sloppySession, sloppyCombat, dragon.intervalMs);
    expect(sloppyHero.hp).toBeLessThan(80);
    sloppyCombat.destroy();
  });

  it('scales monster HP by fight DPS and tier so normal combats last roughly ~10 seconds across Worlds', () => {
    const w1 = worldById('w1').base;
    const w3 = worldById('w3').base;
    const w7 = worldById('w7').base;

    const slime = monsterById('offkey-slime');
    const bat = monsterById('flat-bat');
    const elite = monsterById('goblin-bandmaster');
    const boss = monsterById('bone-conductor');

    const s1 = monsterHpScale(slime, w1, 1);
    const s3 = monsterHpScale(slime, w3, 1);
    const s7 = monsterHpScale(slime, w7, 1);
    expect(s1).toBeGreaterThanOrEqual(1.5);
    expect(s3).toBeGreaterThan(s1);
    expect(s7).toBeGreaterThan(s3);
    expect(s7).toBeLessThanOrEqual(5.5);

    const eScale = monsterHpScale(elite, w3, 1);
    const bScale = monsterHpScale(boss, w3, 1);
    expect(eScale).toBeGreaterThanOrEqual(1.1);
    expect(eScale).toBeLessThanOrEqual(4.0);
    expect(bScale).toBeGreaterThanOrEqual(1.0);
    expect(bScale).toBeLessThanOrEqual(3.2);

    expect(instantiate(slime, 0, 1, s1).maxHp).toBe(Math.round(slime.hp * s1));

    const simulateRealFightMs = (def: typeof slime, diff: typeof w1, seed: number) => {
      const gen = new MusicGenerator(diff, createRng(seed));
      const session = new GameSession(config({ mode: 'tempo', bpm: diff.bpm, leadInBeats: 0 }), gen);
      const hero = makeHero();
      const scale = monsterHpScale(def, diff, 1);
      const combat = new Combat(session, hero, instantiate(def, 0, 1, scale), { damageMult: 1 });

      while (combat.outcome === null && session.timeMs < 45000) {
        session.update(10);
        combat.update(10);
        while (session.target && !session.target.event.grace && session.beat >= session.target.event.beat - 0.001) {
          const ev = session.target;
          for (const n of ev.event.notes) session.noteOn(n.midi);
          if (session.target === ev) break;
        }
      }
      combat.destroy();
      return { outcome: combat.outcome, durationMs: session.timeMs };
    };

    const avgMs = (def: typeof slime, diff: typeof w1) => {
      const runs = [1, 2, 3, 4, 5, 6].map((seed) => simulateRealFightMs(def, diff, seed));
      for (const r of runs) expect(r.outcome).toBe('victory');
      return runs.reduce((s, r) => s + r.durationMs, 0) / runs.length;
    };

    expect(avgMs(slime, w1)).toBeGreaterThanOrEqual(7000);
    expect(avgMs(slime, w1)).toBeLessThanOrEqual(21500);
    expect(avgMs(slime, w3)).toBeGreaterThanOrEqual(7000);
    expect(avgMs(slime, w3)).toBeLessThanOrEqual(21500);
    expect(avgMs(bat, w3)).toBeGreaterThanOrEqual(7000);
    expect(avgMs(bat, w3)).toBeLessThanOrEqual(21500);
  });

  it('inflicts miss-penalty HP damage on missed notes and scales up below intended difficulty', () => {
    // At or above intended difficulty: base miss penalty (> 0)
    const base = missPenaltyDamage({ adaptationLevel: 0, monsterDamage: 18 });
    expect(base).toBeGreaterThan(0);
    expect(missPenaltyDamage({ adaptationLevel: 0.6, monsterDamage: 18 })).toBe(base);

    // Deeper negative adaptation and higher monster damage strictly increase penalty
    const shallow = missPenaltyDamage({ adaptationLevel: -0.25, monsterDamage: 12 });
    const mid = missPenaltyDamage({ adaptationLevel: -0.55, monsterDamage: 12 });
    const deep = missPenaltyDamage({ adaptationLevel: -1, monsterDamage: 12 });
    expect(shallow).toBeGreaterThan(0);
    expect(mid).toBeGreaterThan(shallow);
    expect(deep).toBeGreaterThan(mid);

    const easyMonster = missPenaltyDamage({ adaptationLevel: -0.6, monsterDamage: 8 });
    const hardMonster = missPenaltyDamage({ adaptationLevel: -0.6, monsterDamage: 18 });
    expect(hardMonster).toBeGreaterThan(easyMonster);

    // Live Combat with negative adaptationLevel deals direct HP damage on missed notes
    const missSrc = (adapt: number): MusicSource => {
      let nextBeat = 0;
      let nextId = 1;
      return {
        key: keyByName('C'),
        clefs: ['treble'],
        adaptationLevel: adapt,
        generateBars: () => {
          const ev: NoteEvent = {
            id: nextId++,
            beat: nextBeat,
            duration: 1,
            notes: [{ pitch: spellMidi(64), midi: 64, clef: 'treble', accidental: null }],
          };
          nextBeat += 4;
          return [ev];
        },
      };
    };

    const monster = instantiate(monsterById('offkey-slime'), 0, 1); // dmg 8, 7000ms
    const easySession = new GameSession(config({ mode: 'tempo', bpm: 60, leadInBeats: 0 }), missSrc(-0.8));
    const lowHero = makeHero({ hp: 100, maxHp: 100 });
    const combatLow = new Combat(easySession, lowHero, monster, { damageMult: 1 });
    const lowLog: CombatEvent[] = [];
    combatLow.on((e) => lowLog.push(e));

    // Advance past 1000ms + 190ms miss window (before monster 7000ms timer fires)
    advanceBoth(easySession, combatLow, 1250);
    const expectedPenalty = missPenaltyDamage({ adaptationLevel: -0.8, monsterDamage: monster.damage });
    expect(lowHero.hp).toBe(100 - expectedPenalty);
    expect(lowLog.some((e) => e.type === 'missPenalty' && e.damage === expectedPenalty && e.adaptation === -0.8)).toBe(true);
    combatLow.destroy();

    // Above intended difficulty: missed note still deals base missPenalty HP damage
    const highSession = new GameSession(config({ mode: 'tempo', bpm: 60, leadInBeats: 0 }), missSrc(0.2));
    const highHero = makeHero({ hp: 100, maxHp: 100 });
    const combatHigh = new Combat(highSession, highHero, monster, { damageMult: 1 });
    const highLog: CombatEvent[] = [];
    combatHigh.on((e) => highLog.push(e));

    advanceBoth(highSession, combatHigh, 1250);
    const basePenalty = missPenaltyDamage({ adaptationLevel: 0.2, monsterDamage: monster.damage });
    expect(basePenalty).toBeGreaterThan(0);
    expect(highHero.hp).toBe(100 - basePenalty);
    expect(highLog.some((e) => e.type === 'missPenalty' && e.damage === basePenalty)).toBe(true);
    combatHigh.destroy();

    // Lethal missPenalty ends Combat in defeat cleanly (or triggers Phoenix Feather)
    const lethalSession = new GameSession(config({ mode: 'tempo', bpm: 60, leadInBeats: 0 }), missSrc(-0.8));
    const brittleHero = makeHero({ hp: 2, maxHp: 100 });
    const combatLethal = new Combat(lethalSession, brittleHero, monster, { damageMult: 1 });
    advanceBoth(lethalSession, combatLethal, 1250);
    expect(brittleHero.hp).toBe(0);
    expect(combatLethal.outcome).toBe('defeat');
    expect(lethalSession.finished).toBe(true);
    combatLethal.destroy();
  });

  it('deals fractional damage and shield on small errors without enraging the monster or draining miss penalty HP', () => {
    let delivered = false;
    const src: MusicSource = {
      key: keyByName('G'),
      clefs: ['treble'],
      adaptationLevel: -0.8,
      generateBars: () => {
        if (delivered) return [];
        delivered = true;
        return [
          { id: 1, beat: 0, duration: 1, notes: [{ pitch: { step: 3, octave: 4, alter: 1 }, midi: 66, clef: 'treble', accidental: 1 }] }, // F#4
          { id: 2, beat: 1, duration: 1, notes: [{ pitch: { step: 4, octave: 4, alter: 0 }, midi: 67, clef: 'treble', accidental: null }] }, // G4
        ];
      },
    };
    const session = new GameSession(config({ mode: 'tempo', bpm: 60, leadInBeats: 0 }), src);
    const hero = makeHero({ hp: 100, maxHp: 100, relics: ['vampFang'] });
    const monster = instantiate(monsterById('offkey-slime'), 0, 1); // 60 HP, 8 dmg, 7000ms
    const combat = new Combat(session, hero, monster, { damageMult: 1 });
    const log: CombatEvent[] = [];
    combat.on((e) => log.push(e));

    // Beat 0: play natural F4 (65) on accidental F#4 (66) -> 50% of 'good' damage (4 * 0.5 = 2), non-crit, half shield
    session.noteOn(65);
    const smallHit = log.find((e) => e.type === 'heroStrike');
    expect(smallHit).toMatchObject({ damage: 2, crit: false, judgment: 'good' });
    expect(combat.monsterHp).toBe(monster.maxHp - 2);
    expect(combat.enrage).toBe(0);
    expect(hero.hp).toBe(100);
    expect(hero.shield).toBeGreaterThan(0);

    // Beat 1: play wrong octave G5 (79) on G4 (67) -> fractional hit without enrage
    const hpBeforeSecond = combat.monsterHp;
    advanceBoth(session, combat, 1000);
    session.noteOn(79);
    expect(hpBeforeSecond - combat.monsterHp).toBe(2);
    expect(combat.enrage).toBe(0);
    expect(log.some((e) => e.type === 'missPenalty')).toBe(false);
    combat.destroy();
  });

  it('sends highlighted finishing triads/octaves at lethal HP and retries after a short interval if missed', () => {
    const triad = createFinishingNoteEvent(1, 4, { key: keyByName('C'), clefs: ['treble'] }, 0);
    const octave = createFinishingNoteEvent(2, 6, { key: keyByName('C'), clefs: ['treble'] }, 1);
    expect(triad.finishing).toBe(true);
    expect(triad.notes.map((n) => n.midi)).toEqual([60, 64, 67]); // C4-E4-G4 triad
    expect(octave.finishing).toBe(true);
    expect(octave.notes.map((n) => n.midi)).toEqual([60, 72]); // C4-C5 octave

    let nextBeat = 0;
    let nextId = 1;
    const src: MusicSource = {
      key: keyByName('C'),
      clefs: ['treble'],
      adaptationLevel: 0,
      generateBars: () => {
        const out: NoteEvent[] = [];
        for (let i = 0; i < 4; i++) {
          out.push({
            id: nextId++,
            beat: nextBeat++,
            duration: 1,
            notes: [{ pitch: spellMidi(64), midi: 64, clef: 'treble', accidental: null }],
          });
        }
        return out;
      },
    };

    const session = new GameSession(config({ mode: 'tempo', bpm: 60, leadInBeats: 0 }), src);
    const hero = makeHero({ hp: 100, maxHp: 100 });
    const monster = { ...instantiate(monsterById('offkey-slime'), 0, 1), maxHp: 10 };
    const combat = new Combat(session, hero, monster, { damageMult: 1 });
    const log: CombatEvent[] = [];
    combat.on((e) => log.push(e));

    // Hit first note -> 10 dmg >= 10 HP -> enters finishing state
    session.noteOn(64);
    expect(combat.finishing).toBe(true);
    expect(combat.monsterHp).toBe(1);
    expect(combat.outcome).toBeNull();
    expect(log.filter((e) => e.type === 'finishingSent')).toHaveLength(1);

    // Advance past the first finishing note without playing it -> monster survives and schedules retry
    const firstFinish = session.events.find((e) => e.status === 'pending' && e.event.finishing)!;
    expect(firstFinish).toBeDefined();
    expect(firstFinish.event.beat % 4).toBe(0);
    expect(firstFinish.event.beat).toBeGreaterThanOrEqual(session.beat + session.finishingLeadBeats);
    advanceBoth(session, combat, (firstFinish.event.beat - session.beat) * 1000 + 250);
    expect(firstFinish.status).toBe('missed');
    expect(log.some((e) => e.type === 'finishingMiss')).toBe(true);
    expect(combat.outcome).toBeNull();
    expect(combat.finishing).toBe(true);

    // Advance past FINISHING_RETRY_MS -> second finishing note is sent
    advanceBoth(session, combat, FINISHING_RETRY_MS + 50);
    expect(log.filter((e) => e.type === 'finishingSent')).toHaveLength(2);
    const secondFinish = session.events.find((e) => e.status === 'pending' && e.event.finishing)!;
    expect(secondFinish).toBeDefined();
    expect(secondFinish.event.beat % 4).toBe(0);
    expect(secondFinish.event.id).not.toBe(firstFinish.event.id);

    // Advance to second finishing note and play all its notes -> monster dies!
    advanceBoth(session, combat, Math.max(0, (secondFinish.event.beat - session.beat) * 1000));
    for (const n of secondFinish.event.notes) session.noteOn(n.midi);
    expect(combat.monsterHp).toBe(0);
    expect(combat.outcome).toBe('victory');
    expect(log.some((e) => e.type === 'finishingHit')).toBe(true);
    combat.destroy();
  });
});
