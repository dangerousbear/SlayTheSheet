import { describe, expect, it } from 'vitest';
import { createDungeonProfile } from '../dungeon/meta';
import { MONSTERS, monsterById, monsterThemeBadge } from '../dungeon/monsters';
import { createRun, monsterFightDifficulty } from '../dungeon/run';
import { cloneWorldBase, worldById } from '../dungeon/worlds';
import { GameSession } from '../game/session';
import { type DifficultySettings, cloneSettings, presetById } from './difficulty';
import { BEATS_PER_BAR, MusicGenerator, type MusicSource, type NoteEvent, type PerformanceOutcome } from './generator';
import { CLASSICAL_THEMES, classicalThemeForMonster } from './repertoire';
import { createRng } from './rng';
import { d, diatonicIndex, keyAlter, keyByName, parsePitch, pitchToMidi, spellMidi } from './theory';

function generate(settings: DifficultySettings, bars: number, seed = 1, weakness?: (midi: number) => number) {
  const generator = new MusicGenerator(settings, createRng(seed), weakness);
  return { generator, events: generator.generateBars(bars) };
}

function settingsWith(overrides: Partial<DifficultySettings>, base = 'medium'): DifficultySettings {
  return { ...cloneSettings(presetById(base).settings), ...overrides };
}

describe('MusicGenerator', () => {
  it('is deterministic for a given seed', () => {
    const a = generate(presetById('hard').settings, 8, 42).events;
    const b = generate(presetById('hard').settings, 8, 42).events;
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('fills every bar with exactly four beats', () => {
    for (const rhythm of [0, 1, 2, 3] as const) {
      const { events } = generate(settingsWith({ rhythm }), 16, rhythm + 7);
      for (let bar = 0; bar < 16; bar++) {
        const inBar = events.filter((e) => e.beat >= bar * BEATS_PER_BAR && e.beat < (bar + 1) * BEATS_PER_BAR);
        expect(inBar.reduce((sum, e) => sum + e.duration, 0)).toBe(BEATS_PER_BAR);
      }
    }
  });

  it('keeps single-note melodies inside the range, the key and the leap limit', () => {
    const settings = settingsWith({
      clefMode: 'treble',
      trebleRange: [d('C4'), d('C5')],
      keys: ['D'],
      accidentalChance: 0,
      chordChance: 0,
      maxChordSize: 1,
      maxLeap: 3,
    });
    const { events } = generate(settings, 40, 3);
    const key = keyByName('D');
    let previous: number | null = null;
    for (const event of events) {
      expect(event.notes).toHaveLength(1);
      const note = event.notes[0];
      const index = diatonicIndex(note.pitch);
      expect(index).toBeGreaterThanOrEqual(d('C4'));
      expect(index).toBeLessThanOrEqual(d('C5'));
      expect(note.pitch.alter).toBe(keyAlter(key, note.pitch.step));
      expect(note.accidental).toBeNull();
      if (previous !== null) expect(Math.abs(index - previous)).toBeLessThanOrEqual(3);
      previous = index;
    }
  });

  it('prints an accidental only when it differs from what is already in effect in the bar', () => {
    const settings = settingsWith({ clefMode: 'treble', keys: ['G'], accidentalChance: 0.5, chordChance: 0, rhythm: 2 });
    const { events } = generate(settings, 30, 11);
    const key = keyByName('G');
    const byBar = new Map<number, NoteEvent[]>();
    for (const e of events) byBar.set(Math.floor(e.beat / 4), [...(byBar.get(Math.floor(e.beat / 4)) ?? []), e]);
    let printed = 0;
    for (const bar of byBar.values()) {
      const inEffect = new Map<number, number>();
      for (const note of bar.flatMap((e) => e.notes)) {
        const slot = diatonicIndex(note.pitch);
        const expected = inEffect.get(slot) ?? keyAlter(key, note.pitch.step);
        if (note.accidental === null) expect(note.pitch.alter).toBe(expected);
        else {
          expect(note.accidental).toBe(note.pitch.alter);
          expect(note.pitch.alter).not.toBe(expected);
          printed++;
        }
        inEffect.set(slot, note.pitch.alter);
      }
    }
    expect(printed).toBeGreaterThan(5);
  });

  it('never lets the hands collide on the grand staff', () => {
    const settings = settingsWith({ handsTogether: 1, chordChance: 0.5, maxChordSize: 3 }, 'virtuoso');
    const { events } = generate(settings, 40, 5);
    for (const event of events) {
      const treble = event.notes.filter((n) => n.clef === 'treble').map((n) => n.midi);
      const bass = event.notes.filter((n) => n.clef === 'bass').map((n) => n.midi);
      if (treble.length && bass.length) expect(Math.max(...bass)).toBeLessThan(Math.min(...treble));
      expect(new Set(event.notes.map((n) => n.midi)).size).toBe(event.notes.length);
    }
  });

  it('builds chords of the requested size', () => {
    const settings = settingsWith({ clefMode: 'treble', chordChance: 1, maxChordSize: 3, trebleRange: [d('C4'), d('C6')] });
    const sizes = new Set(generate(settings, 20, 9).events.map((e) => e.notes.length));
    expect(sizes.has(2) || sizes.has(3)).toBe(true);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(3);
  });

  it('brings up weak notes more often', () => {
    const settings = settingsWith({ clefMode: 'treble', trebleRange: [d('C4'), d('G4')], keys: ['C'], chordChance: 0, maxLeap: 4 }, 'beginner');
    const g4 = pitchToMidi(parsePitch('G4'));
    const count = (events: NoteEvent[]) => events.filter((e) => e.notes[0].midi === g4).length;
    const neutral = count(generate(settings, 150, 21, () => 0).events);
    const biased = count(generate(settings, 150, 21, (midi) => (midi === g4 ? 1 : 0)).events);
    expect(biased).toBeGreaterThan(neutral * 1.4);
  });

  it('generates ornamental grace notes inside the bar without altering bar durations and respects handBias & rhythmStyle', () => {
    const graceSettings = settingsWith({
      clefMode: 'treble',
      keys: ['G'],
      graceChance: 0.7,
      rhythm: 2,
      chordChance: 0,
    });
    const { events } = generate(graceSettings, 16, 12);
    const graces = events.filter((e) => e.grace);
    expect(graces.length).toBeGreaterThan(4);
    for (const g of graces) {
      expect(g.duration).toBe(0);
      expect(g.notes).toHaveLength(1);
      // Grace notes never fall on beat 0 of a bar
      expect(g.beat - Math.floor(g.beat / BEATS_PER_BAR) * BEATS_PER_BAR).toBeGreaterThan(0);
    }
    for (let bar = 0; bar < 16; bar++) {
      const inBar = events.filter((e) => e.beat >= bar * BEATS_PER_BAR && e.beat < (bar + 1) * BEATS_PER_BAR);
      expect(inBar.reduce((sum, e) => sum + e.duration, 0)).toBe(BEATS_PER_BAR);
    }

    const bassFav = settingsWith({ clefMode: 'grand', handsTogether: 0, handBias: 'bass', chordChance: 0 });
    const bassEvents = generate(bassFav, 24, 5).events;
    const bassSingleCount = bassEvents.filter((e) => e.notes.every((n) => n.clef === 'bass')).length;
    expect(bassSingleCount / bassEvents.length).toBeGreaterThan(0.65);

    const heavyEvents = generate(settingsWith({ rhythm: 2, rhythmStyle: 'heavy', chordChance: 0 }), 30, 8).events;
    const marchEvents = generate(settingsWith({ rhythm: 2, rhythmStyle: 'march', chordChance: 0 }), 30, 8).events;
    const halfPlus = (list: NoteEvent[]) => list.filter((e) => e.duration >= 2).length;
    expect(halfPlus(heavyEvents)).toBeGreaterThan(halfPlus(marchEvents));
  });
});

describe('Monster melodic, accidental, and chord personalities', () => {
  const monoTreble = (overrides: Partial<DifficultySettings>) =>
    settingsWith({
      clefMode: 'treble',
      keys: ['C'],
      trebleRange: [d('C4'), d('G5')],
      rhythm: 0,
      maxLeap: 5,
      chordChance: 0,
      accidentalChance: 0,
      ...overrides,
    });

  const stepDiffs = (events: NoteEvent[]) => {
    const indices = events.map((e) => diatonicIndex(e.notes[0].pitch));
    const diffs: number[] = [];
    for (let i = 1; i < indices.length; i++) diffs.push(indices[i] - indices[i - 1]);
    return { indices, diffs };
  };

  it('produces distinct melodic contours for ostinato, trill, arpeggio, lament, and pendulum', () => {
    const freeDiffs = stepDiffs(generate(monoTreble({ melodicStyle: 'free' }), 32, 11).events).diffs;
    const ostinatoDiffs = stepDiffs(generate(monoTreble({ melodicStyle: 'ostinato' }), 32, 11).events).diffs;
    const countZero = (arr: number[]) => arr.filter((x) => x === 0).length;
    expect(countZero(ostinatoDiffs)).toBeGreaterThan(countZero(freeDiffs) * 2);

    const trill = stepDiffs(generate(monoTreble({ melodicStyle: 'trill' }), 32, 19).events);
    let turns = 0;
    for (let i = 2; i < trill.indices.length; i++) {
      if (trill.indices[i] === trill.indices[i - 2] && Math.abs(trill.indices[i - 1] - trill.indices[i]) === 1) {
        turns++;
      }
    }
    expect(turns).toBeGreaterThan(15);

    const arpDiffs = stepDiffs(generate(monoTreble({ melodicStyle: 'arpeggio' }), 32, 23).events).diffs;
    const countThirds = (arr: number[]) => arr.filter((x) => Math.abs(x) === 2).length;
    expect(countThirds(arpDiffs)).toBeGreaterThan(countThirds(freeDiffs) * 1.5);

    const lament = stepDiffs(generate(monoTreble({ melodicStyle: 'lament' }), 32, 29).events);
    let stepwiseRuns = 0;
    for (let i = 2; i < lament.diffs.length; i++) {
      const a = lament.diffs[i - 2];
      const b = lament.diffs[i - 1];
      const c = lament.diffs[i];
      if (Math.abs(a) === 1 && a === b && b === c) stepwiseRuns++;
    }
    expect(stepwiseRuns).toBeGreaterThan(5);

    // Pendulum alternates treble <-> bass hands more often than balanced/free on grand staff
    const grandFree = generate(
      settingsWith({ clefMode: 'grand', handsTogether: 0, chordChance: 0, handBias: 'balanced', melodicStyle: 'free' }),
      32,
      31,
    ).events;
    const grandPendulum = generate(
      settingsWith({ clefMode: 'grand', handsTogether: 0, chordChance: 0, handBias: 'balanced', melodicStyle: 'pendulum' }),
      32,
      31,
    ).events;
    const handSwitches = (events: NoteEvent[]) => {
      let sw = 0;
      for (let i = 1; i < events.length; i++) {
        if (events[i].notes[0].clef !== events[i - 1].notes[0].clef) sw++;
      }
      return sw;
    };
    expect(handSwitches(grandPendulum)).toBeGreaterThan(handSwitches(grandFree) * 1.5);
  });

  it('respects flat/sharp accidentalBias, fifths chordVoicing, and strictly stays inside range & maxLeap', () => {
    const flatNotes = generate(
      monoTreble({ accidentalChance: 0.4, accidentalBias: 'flat' }),
      24,
      14,
    ).events.flatMap((e) => e.notes);
    const flatAlters = flatNotes.filter((n) => n.accidental !== null);
    expect(flatAlters.length).toBeGreaterThan(5);
    expect(flatAlters.filter((n) => n.pitch.alter === -1).length).toBeGreaterThan(
      flatAlters.filter((n) => n.pitch.alter === 1).length,
    );

    const sharpNotes = generate(
      monoTreble({ accidentalChance: 0.4, accidentalBias: 'sharp' }),
      24,
      14,
    ).events.flatMap((e) => e.notes);
    const sharpAlters = sharpNotes.filter((n) => n.accidental !== null);
    expect(sharpAlters.length).toBeGreaterThan(5);
    expect(sharpAlters.filter((n) => n.pitch.alter === 1).length).toBeGreaterThan(
      sharpAlters.filter((n) => n.pitch.alter === -1).length,
    );

    const fifthEvents = generate(
      settingsWith({
        clefMode: 'bass',
        keys: ['C'],
        bassRange: [d('F2'), d('C4')],
        chordChance: 1,
        maxChordSize: 2,
        chordVoicing: 'fifths',
        melodicStyle: 'stomp',
      }),
      24,
      37,
    ).events.filter((e) => e.notes.length === 2);
    const fifthIntervals = fifthEvents.filter(
      (e) => Math.abs(diatonicIndex(e.notes[1].pitch) - diatonicIndex(e.notes[0].pitch)) === 4,
    );
    expect(fifthIntervals.length / fifthEvents.length).toBeGreaterThan(0.5);

    for (const style of ['ostinato', 'pendulum', 'arpeggio', 'lament', 'trill', 'stomp'] as const) {
      const cfg = monoTreble({ melodicStyle: style, trebleRange: [d('C4'), d('E5')], maxLeap: 4 });
      const { events } = generate(cfg, 16, 41);
      let prevIdx: number | null = null;
      for (const e of events) {
        const idx = diatonicIndex(e.notes[0].pitch);
        expect(idx).toBeGreaterThanOrEqual(d('C4'));
        expect(idx).toBeLessThanOrEqual(d('E5'));
        if (prevIdx !== null) expect(Math.abs(idx - prevIdx)).toBeLessThanOrEqual(4);
        prevIdx = idx;
      }
    }
  });

  it('adapts bar difficulty smoothly to hits, wrong notes, and misses within configured bounds', () => {
    const gen = new MusicGenerator(presetById('medium').settings, createRng(10));
    expect(gen.adaptationLevel).toBe(0);

    // Misses ease more quickly than single perfect hits escalate, and clamp to [-1, 1]
    gen.recordPerformance('miss');
    expect(gen.adaptationLevel).toBeCloseTo(-0.24, 6);
    gen.recordPerformance('perfect');
    expect(gen.adaptationLevel).toBeCloseTo(-0.18, 6);
    for (let i = 0; i < 10; i++) gen.recordPerformance('miss');
    expect(gen.adaptationLevel).toBe(-1);
    for (let i = 0; i < 40; i++) gen.recordPerformance('perfect');
    expect(gen.adaptationLevel).toBe(1);

    // Compare struggling (-1) vs thriving (+1) output on rich Grand Staff settings
    const rich = settingsWith({
      clefMode: 'grand',
      rhythm: 2,
      maxLeap: 5,
      chordChance: 0.45,
      maxChordSize: 3,
      handsTogether: 0.45,
      accidentalChance: 0.25,
    });
    const measureStats = (events: NoteEvent[]) => {
      const regular = events.filter((e) => !e.grace);
      const eighths = regular.filter((e) => e.duration <= 0.5).length;
      const chords = regular.filter((e) => e.notes.length > 1).length;
      const bothHands = regular.filter(
        (e) => new Set(e.notes.map((n) => n.clef)).size > 1,
      ).length;
      const accidentals = regular.flatMap((e) => e.notes).filter((n) => n.accidental !== null).length;
      const trebleIndices = regular
        .map((e) => e.notes.find((n) => n.clef === 'treble'))
        .filter((n): n is NonNullable<typeof n> => Boolean(n))
        .map((n) => diatonicIndex(n.pitch));
      let leapSum = 0;
      for (let i = 1; i < trebleIndices.length; i++) leapSum += Math.abs(trebleIndices[i] - trebleIndices[i - 1]);
      return { eighths, chords, bothHands, accidentals, leapSum };
    };

    const easedGen = new MusicGenerator(rich, createRng(99));
    for (let i = 0; i < 8; i++) easedGen.recordPerformance('miss');
    const easedStats = measureStats(easedGen.generateBars(60));

    const pushedGen = new MusicGenerator(rich, createRng(99));
    for (let i = 0; i < 20; i++) pushedGen.recordPerformance('perfect');
    const pushedStats = measureStats(pushedGen.generateBars(60));

    expect(easedStats.eighths).toBeLessThan(pushedStats.eighths);
    expect(easedStats.chords).toBeLessThan(pushedStats.chords);
    expect(easedStats.bothHands).toBeLessThan(pushedStats.bothHands);
    expect(easedStats.accidentals).toBeLessThan(pushedStats.accidentals);
    expect(easedStats.leapSum).toBeLessThan(pushedStats.leapSum);

    // Zero-configured features (chordChance = 0, handsTogether = 0, accidentalChance = 0) never turn on even at +1
    const strict = settingsWith({
      clefMode: 'grand',
      chordChance: 0,
      maxChordSize: 1,
      handsTogether: 0,
      accidentalChance: 0,
      graceChance: 0,
    });
    const strictGen = new MusicGenerator(strict, createRng(55));
    for (let i = 0; i < 25; i++) strictGen.recordPerformance('perfect');
    for (const ev of strictGen.generateBars(32)) {
      expect(ev.grace).toBeFalsy();
      expect(ev.notes).toHaveLength(1);
      expect(ev.notes[0].accidental).toBeNull();
    }

    // GameSession forwards hit, wrong, and miss events to source.recordPerformance
    const logged: PerformanceOutcome[] = [];
    let barBeat = 0;
    const spySource: MusicSource = {
      key: keyByName('C'),
      clefs: ['treble'],
      generateBars: (count) => {
        const out: NoteEvent[] = [];
        for (let b = 0; b < count; b++) {
          for (let i = 0; i < 4; i++) {
            out.push({
              id: barBeat + i + 1,
              beat: barBeat + i,
              duration: 1,
              notes: [{ pitch: spellMidi(64), midi: 64, clef: 'treble', accidental: null }],
            });
          }
          barBeat += 4;
        }
        return out;
      },
      recordPerformance: (outcome) => logged.push(outcome),
    };
    const session = new GameSession(
      {
        mode: 'tempo',
        bpm: 120,
        bars: null,
        useHealth: false,
        tempoRamp: false,
        acceptAnyOctave: false,
        leadInBeats: 0,
        timingLeniency: 1,
      },
      spySource,
    );
    session.noteOn(60); // wrong
    session.noteOn(64); // hit -> perfect at t=0
    for (let t = 0; t < 8; t++) session.update(100); // skips past beat 1 note (690ms) at 500ms/beat -> 1 miss
    expect(logged).toEqual(['wrong', 'perfect', 'miss']);
  });

  it('supports fightRamp: starts easier and ramps up on every right note', () => {
    const rich = settingsWith({
      clefMode: 'grand',
      rhythm: 2,
      maxLeap: 5,
      chordChance: 0.45,
      maxChordSize: 3,
      handsTogether: 0.45,
      accidentalChance: 0.25,
    });
    const rampGen = new MusicGenerator(rich, createRng(77), () => 0, {
      initialAdaptation: -0.55,
      adaptationProfile: 'fightRamp',
    });
    expect(rampGen.adaptationLevel).toBeCloseTo(-0.55, 6);

    // Every hit increases difficulty (-0.55 + 0.12*5 = +0.05; good +0.05 > 0)
    rampGen.recordPerformance('good');
    expect(rampGen.adaptationLevel).toBeCloseTo(-0.5, 6);
    for (let i = 0; i < 4; i++) rampGen.recordPerformance('perfect');
    rampGen.recordPerformance('great');
    expect(rampGen.adaptationLevel).toBeGreaterThan(0);

    // Pushing to max (+1) reaches cap within ~14 hits, and misses/wrongs pull back
    for (let i = 0; i < 10; i++) rampGen.recordPerformance('perfect');
    expect(rampGen.adaptationLevel).toBe(1);
    rampGen.recordPerformance('wrong');
    expect(rampGen.adaptationLevel).toBeCloseTo(0.86, 6);
    rampGen.recordPerformance('miss');
    expect(rampGen.adaptationLevel).toBeCloseTo(0.64, 6);

    // Compare starting difficulty (-0.55) vs ramped-up difficulty
    const measureRich = (events: NoteEvent[]) => {
      const regular = events.filter((e) => !e.grace);
      return {
        eighths: regular.filter((e) => e.duration <= 0.5).length,
        chords: regular.filter((e) => e.notes.length > 1).length,
        bothHands: regular.filter((e) => new Set(e.notes.map((n) => n.clef)).size > 1).length,
        accidentals: regular.flatMap((e) => e.notes).filter((n) => n.accidental !== null).length,
      };
    };
    const startGen = new MusicGenerator(rich, createRng(123), () => 0, {
      initialAdaptation: -0.55,
      adaptationProfile: 'fightRamp',
    });
    const highGen = new MusicGenerator(rich, createRng(123), () => 0, {
      initialAdaptation: -0.55,
      adaptationProfile: 'fightRamp',
    });
    for (let i = 0; i < 14; i++) highGen.recordPerformance('perfect');
    const startStats = measureRich(startGen.generateBars(60));
    const highStats = measureRich(highGen.generateBars(60));
    expect(startStats.eighths).toBeLessThan(highStats.eighths);
    expect(startStats.chords).toBeLessThan(highStats.chords);
    expect(startStats.bothHands).toBeLessThan(highStats.bothHands);
    expect(startStats.accidentals).toBeLessThan(highStats.accidentals);

    // On rhythm 1, ramping from -0.55 to +1 increases note density and trims sparse half/whole notes
    const r1 = settingsWith({ rhythm: 1, chordChance: 0, handsTogether: 0 });
    const r1Start = new MusicGenerator(r1, createRng(88), () => 0, {
      initialAdaptation: -0.55,
      adaptationProfile: 'fightRamp',
    }).generateBars(60);
    const r1HighGen = new MusicGenerator(r1, createRng(88), () => 0, {
      initialAdaptation: -0.55,
      adaptationProfile: 'fightRamp',
    });
    for (let i = 0; i < 14; i++) r1HighGen.recordPerformance('perfect');
    const r1High = r1HighGen.generateBars(60);
    expect(r1High.length).toBeGreaterThan(r1Start.length);
    const longNotes = (list: NoteEvent[]) => list.filter((e) => e.duration >= 2).length;
    expect(longNotes(r1High)).toBeLessThan(longNotes(r1Start));

    // Fight starting adaptation (-0.8) reaches nominal difficulty within 7 clean hits
    const lowStartGen = new MusicGenerator(rich, createRng(78), () => 0, {
      initialAdaptation: -0.8,
      adaptationProfile: 'fightRamp',
    });
    expect(lowStartGen.adaptationLevel).toBeCloseTo(-0.8, 6);
    for (let i = 0; i < 6; i++) lowStartGen.recordPerformance('perfect');
    expect(lowStartGen.adaptationLevel).toBeLessThan(0);
    lowStartGen.recordPerformance('perfect');
    expect(lowStartGen.adaptationLevel).toBeGreaterThan(0);
  });

  it('supports pentatonic, blues, harmonicMinor, scaleRun, echo, tritone, atonal, inversions, clusters, and syncopated styles', () => {
    const baseCfg = (extra: Partial<DifficultySettings>) =>
      settingsWith({
        clefMode: 'treble',
        keys: ['C'],
        trebleRange: [d('C4'), d('E5')],
        accidentalChance: 0,
        chordChance: 0,
        maxChordSize: 1,
        maxLeap: 5,
        rhythm: 2,
        keyboardRange: [48, 84],
        ...extra,
      });

    // 1. Pentatonic restricts to C D E G A (pitch classes 0, 2, 4, 7, 9)
    const pent = generate(baseCfg({ scaleFilter: 'pentatonic' }), 24, 101).events;
    const pentPcs = new Set(pent.flatMap((e) => e.notes).map((n) => n.midi % 12));
    for (const pc of pentPcs) expect([0, 2, 4, 7, 9]).toContain(pc);

    // 2. Blues & harmonicMinor stay within bounds and emit expected accidental colors
    const blues = generate(baseCfg({ scaleFilter: 'blues', accidentalChance: 0.4, rhythmStyle: 'dotted' }), 24, 102).events;
    const harmonic = generate(baseCfg({ scaleFilter: 'harmonicMinor', accidentalChance: 0.5 }), 24, 103).events;
    expect(blues.some((e) => e.notes.some((n) => n.accidental !== null))).toBe(true);
    expect(harmonic.some((e) => e.notes.some((n) => n.pitch.step === 4 && n.pitch.alter === 1))).toBe(true);

    // 3. scaleRun creates longer consecutive stepwise runs than free
    const countStepwise = (events: NoteEvent[]) => {
      let c = 0;
      for (let i = 1; i < events.length; i++) {
        if (Math.abs(diatonicIndex(events[i].notes[0].pitch) - diatonicIndex(events[i - 1].notes[0].pitch)) === 1) c++;
      }
      return c;
    };
    const freeRun = countStepwise(generate(baseCfg({ melodicStyle: 'free' }), 30, 104).events);
    const scalarRun = countStepwise(generate(baseCfg({ melodicStyle: 'scaleRun' }), 30, 104).events);
    expect(scalarRun).toBeGreaterThan(freeRun);

    // 4. echo stays inside range and maxLeap cleanly
    const echoEvents = generate(baseCfg({ melodicStyle: 'echo', rhythm: 0, maxLeap: 4 }), 16, 105).events;
    expect(echoEvents).toHaveLength(64);
    for (let i = 1; i < echoEvents.length; i++) {
      const idx = diatonicIndex(echoEvents[i].notes[0].pitch);
      const prevIdx = diatonicIndex(echoEvents[i - 1].notes[0].pitch);
      expect(idx).toBeGreaterThanOrEqual(d('C4'));
      expect(idx).toBeLessThanOrEqual(d('E5'));
      expect(Math.abs(idx - prevIdx)).toBeLessThanOrEqual(4);
    }

    // 5. tritone emphasizes 6-semitone intervals
    const triEvents = generate(baseCfg({ melodicStyle: 'tritone', accidentalChance: 0.45 }), 32, 106).events;
    let tritones = 0;
    for (let i = 1; i < triEvents.length; i++) {
      if (Math.abs(triEvents[i].notes[0].midi - triEvents[i - 1].notes[0].midi) % 12 === 6) tritones++;
    }
    expect(tritones).toBeGreaterThan(6);

    // 6. atonal covers all 12 chromatic pitch classes while keeping bounds & maxLeap
    const atonalEvents = generate(baseCfg({ melodicStyle: 'atonal', accidentalChance: 0.4, maxLeap: 6 }), 12, 107).events;
    const atonalPcs = new Set(atonalEvents.map((e) => e.notes[0].midi % 12));
    expect(atonalPcs.size).toBe(12);
    for (const e of atonalEvents) {
      expect(e.notes[0].midi).toBeGreaterThanOrEqual(48);
      expect(e.notes[0].midi).toBeLessThanOrEqual(84);
    }

    // 7. inversions cycles root / 1st / 2nd inversion intervals (outer spans 4, 5, 5 + middle diff)
    const invEvents = generate(
      baseCfg({ chordVoicing: 'inversions', chordChance: 1, maxChordSize: 3, rhythm: 0 }),
      9,
      108,
    ).events;
    const shapes = invEvents.map((e) => {
      const idxs = e.notes.map((n) => diatonicIndex(n.pitch)).sort((a, b) => a - b);
      return `${idxs[1] - idxs[0]}-${idxs[2] - idxs[1]}`;
    });
    expect(shapes.some((s) => s === '2-2')).toBe(true);
    expect(shapes.some((s) => s === '3-2' || s === '2-3')).toBe(true);

    // 8. clusters stacks adjacent scale degrees (diff === 1 for every adjacent pair)
    const clusterEvents = generate(
      baseCfg({ chordVoicing: 'clusters', chordChance: 1, maxChordSize: 3, rhythm: 0 }),
      8,
      109,
    ).events;
    for (const e of clusterEvents) {
      const idxs = e.notes.map((n) => diatonicIndex(n.pitch)).sort((a, b) => a - b);
      expect(idxs.length).toBeGreaterThanOrEqual(2);
      for (let i = 1; i < idxs.length; i++) {
        expect(idxs[i] - idxs[i - 1]).toBe(1);
      }
    }

    // 9. syncopated emits 4-beat syncopated bars cleanly
    const syncBars = generate(baseCfg({ rhythm: 2, rhythmStyle: 'syncopated' }), 20, 110).events;
    let offBeatBars = 0;
    for (let b = 0; b < 20; b++) {
      const inBar = syncBars.filter((e) => e.beat >= b * 4 && e.beat < (b + 1) * 4);
      expect(inBar.reduce((s, e) => s + e.duration, 0)).toBe(4);
      if (inBar.some((e) => e.beat - b * 4 === 0.5 && e.duration === 1)) offBeatBars++;
    }
    expect(offBeatBars).toBeGreaterThan(5);
  });

  it('favors repeated notes and close intervals in standard free melodies without getting stuck on long repeats', () => {
    const { diffs } = stepDiffs(generate(monoTreble({ melodicStyle: 'free', maxLeap: 5 }), 48, 303).events);
    const closeSteps = diffs.filter((d) => Math.abs(d) <= 2).length;
    const repeats = diffs.filter((d) => d === 0).length;
    expect(closeSteps / diffs.length).toBeGreaterThanOrEqual(0.65);
    expect(repeats).toBeGreaterThanOrEqual(10);

    let consecutiveZero = 0;
    let maxConsecutiveZero = 0;
    for (const d of diffs) {
      consecutiveZero = d === 0 ? consecutiveZero + 1 : 0;
      maxConsecutiveZero = Math.max(maxConsecutiveZero, consecutiveZero);
    }
    expect(maxConsecutiveZero).toBeLessThanOrEqual(5);
  });

  it('produces unmistakable structured motifs for trill, scaleRun, arpeggio, ostinato, and tritone within bounds', () => {
    // Trill: high frequency of A-B-A-B adjacent turns (> 25 over 32 bars)
    const trill = stepDiffs(generate(monoTreble({ melodicStyle: 'trill', handBias: 'treble' }), 32, 401).events);
    let trillTurns = 0;
    for (let i = 2; i < trill.indices.length; i++) {
      if (trill.indices[i] === trill.indices[i - 2] && Math.abs(trill.indices[i - 1] - trill.indices[i]) === 1) {
        trillTurns++;
      }
    }
    expect(trillTurns).toBeGreaterThan(25);

    // ScaleRun: commits to long consecutive unidirectional staircases (>= 4 steps in a row)
    const run = stepDiffs(generate(monoTreble({ melodicStyle: 'scaleRun' }), 32, 402).events);
    let bestRunLen = 0;
    let curLen = 0;
    let curDir = 0;
    for (const d of run.diffs) {
      if ((d === 1 || d === -1) && (curDir === 0 || d === curDir)) {
        curLen++;
        curDir = d;
      } else if (d === 1 || d === -1) {
        curLen = 1;
        curDir = d;
      } else {
        curLen = 0;
        curDir = 0;
      }
      bestRunLen = Math.max(bestRunLen, curLen);
    }
    expect(bestRunLen).toBeGreaterThanOrEqual(4);

    // Arpeggio: outlines broken triad sequences (+2, +2 or -2, -2)
    const arp = stepDiffs(generate(monoTreble({ melodicStyle: 'arpeggio' }), 32, 403).events);
    let brokenTriads = 0;
    for (let i = 1; i < arp.diffs.length; i++) {
      if (Math.abs(arp.diffs[i]) === 2 && arp.diffs[i] === arp.diffs[i - 1]) brokenTriads++;
    }
    expect(brokenTriads).toBeGreaterThanOrEqual(5);

    // Ostinato: repeats exact 4-note motifs
    const ost = stepDiffs(generate(monoTreble({ melodicStyle: 'ostinato' }), 24, 404).events);
    let motifRepeats = 0;
    for (let i = 4; i + 3 < ost.indices.length; i++) {
      if (
        ost.indices[i] === ost.indices[i - 4] &&
        ost.indices[i + 1] === ost.indices[i - 3] &&
        ost.indices[i + 2] === ost.indices[i - 2] &&
        ost.indices[i + 3] === ost.indices[i - 1]
      ) {
        motifRepeats++;
      }
    }
    expect(motifRepeats).toBeGreaterThanOrEqual(3);

    // Tritone: emits > 15 true 6-semitone intervals over 32 bars
    const triEvents = generate(monoTreble({ melodicStyle: 'tritone', accidentalChance: 0.45 }), 32, 405).events;
    let triIntervals = 0;
    for (let i = 1; i < triEvents.length; i++) {
      if (Math.abs(triEvents[i].notes[0].midi - triEvents[i - 1].notes[0].midi) % 12 === 6) triIntervals++;
    }
    expect(triIntervals).toBeGreaterThan(15);

    // Bounds & maxLeap invariant across all structured styles
    for (const style of ['trill', 'ostinato', 'scaleRun', 'arpeggio', 'lament', 'pendulum', 'echo', 'tritone'] as const) {
      const cfg = monoTreble({ melodicStyle: style, trebleRange: [d('C4'), d('E5')], maxLeap: 3, accidentalChance: 0.25 });
      const { events } = generate(cfg, 20, 406);
      let prevIdx: number | null = null;
      for (const e of events) {
        const idx = diatonicIndex(e.notes[0].pitch);
        expect(idx).toBeGreaterThanOrEqual(d('C4'));
        expect(idx).toBeLessThanOrEqual(d('E5'));
        if (prevIdx !== null) expect(Math.abs(idx - prevIdx)).toBeLessThanOrEqual(3);
        prevIdx = idx;
      }
    }
  });

  it('locks strong-beat melody and bass notes onto the active bar BGM chord progression', () => {
    const progression = [5, 3, 4, 5]; // i - VI - VII - i in C major / A minor
    const cfg = settingsWith({
      clefMode: 'grand',
      keys: ['C'],
      trebleRange: [d('C4'), d('E5')],
      bassRange: [d('F2'), d('C4')],
      rhythm: 1,
      maxLeap: 5,
      chordChance: 0,
      accidentalChance: 0,
      handsTogether: 1,
    });
    const unharmonized = new MusicGenerator(cfg, createRng(512)).generateBars(32);
    const harmonized = new MusicGenerator(cfg, createRng(512), () => 0, { progression }).generateBars(32);

    const chordToneRate = (events: NoteEvent[]) => {
      const downbeats = events.filter((e) => !e.grace && Math.abs(e.beat - Math.floor(e.beat / 4) * 4) < 0.01);
      let hits = 0;
      let total = 0;
      for (const ev of downbeats) {
        const barIdx = Math.floor(ev.beat / 4);
        const chordDeg = progression[barIdx % progression.length];
        for (const n of ev.notes) {
          const ct = (((n.pitch.step - chordDeg) % 7) + 7) % 7;
          if (ct === 0 || ct === 2 || ct === 4) hits++;
          total++;
        }
      }
      return hits / Math.max(1, total);
    };

    expect(chordToneRate(harmonized)).toBeGreaterThan(chordToneRate(unharmonized) + 0.12);
    expect(chordToneRate(harmonized)).toBeGreaterThan(0.65);
  });

  it('weaves public-domain classical repertoire motifs into statement bars while respecting range and leap bounds', () => {
    expect(CLASSICAL_THEMES.length).toBeGreaterThanOrEqual(12);
    for (const theme of CLASSICAL_THEMES) {
      expect(theme.year).toBeLessThan(1900);
      expect(theme.progression).toHaveLength(4);
      expect(theme.motifDegrees).toHaveLength(16);
    }

    for (const monster of MONSTERS) {
      const assigned = classicalThemeForMonster(monster);
      expect(CLASSICAL_THEMES).toContain(assigned);
    }

    const mountainKing = CLASSICAL_THEMES.find((t) => t.id === 'mountain-king')!;
    const cfg = settingsWith({
      clefMode: 'treble',
      keys: ['C'],
      trebleRange: [d('C4'), d('E5')],
      rhythm: 0,
      maxLeap: 4,
      chordChance: 0,
      accidentalChance: 0,
    });
    const plain = new MusicGenerator(cfg, createRng(707)).generateBars(16);
    const themed = new MusicGenerator(cfg, createRng(707), () => 0, {
      progression: mountainKing.progression,
      motif: mountainKing.motifDegrees,
    }).generateBars(16);

    const motifMatchRate = (events: NoteEvent[]) => {
      let cursor = 0;
      let matches = 0;
      let total = 0;
      for (const ev of events) {
        const barIdx = Math.floor(ev.beat / 4);
        if (barIdx % 4 >= 2) continue;
        const targetDeg = (((5 + mountainKing.motifDegrees[cursor % mountainKing.motifDegrees.length]) % 7) + 7) % 7;
        cursor++;
        total++;
        if (ev.notes[0].pitch.step === targetDeg) matches++;
      }
      return matches / Math.max(1, total);
    };

    expect(motifMatchRate(themed)).toBeGreaterThan(motifMatchRate(plain) + 0.2);
  });

  it('makes monster signature themes unmistakably present in generated notes (blocky chords, repeated notes, tritones, octaves, grace notes)', () => {
    for (const m of MONSTERS) {
      const badge = monsterThemeBadge(m);
      expect(badge.icon.length).toBeGreaterThan(0);
      expect(badge.label.length).toBeGreaterThan(0);
    }

    const meta = createDungeonProfile();
    const dummyNode = { id: 'f0-r0-c0', row: 0, col: 0, x: 0.5, type: 'fight' as const, next: [], cleared: false };
    const fightGen = (worldId: 'w2' | 'w3' | 'w4' | 'w7', monsterId: string, seed: number) => {
      const run = createRun(seed, worldId, cloneWorldBase(worldById(worldId)), meta);
      const diff = monsterFightDifficulty(run, dummyNode, monsterById(monsterId));
      return new MusicGenerator(diff, createRng(seed), () => 0, {
        initialAdaptation: -0.8,
        adaptationProfile: 'fightRamp',
      });
    };

    // 1. Blocky Chords (Monolith Golem in W4): >= 45% of regular events are chords from bar 1
    const golemEvents = fightGen('w4', 'monolith-golem', 101).generateBars(24).filter((e) => !e.grace);
    const chordRate = golemEvents.filter((e) => e.notes.length > 1).length / golemEvents.length;
    expect(chordRate).toBeGreaterThanOrEqual(0.45);

    // 2. Repeated Notes (Skeletal Drummer in W3): >= 35% of consecutive intervals are exact repeats
    const drummerEvents = fightGen('w3', 'skeletal-drummer', 102).generateBars(24).filter((e) => !e.grace);
    let repeats = 0;
    let totalTransitions = 0;
    for (let i = 1; i < drummerEvents.length; i++) {
      if (drummerEvents[i].notes[0].clef !== drummerEvents[i - 1].notes[0].clef) continue;
      totalTransitions++;
      if (drummerEvents[i].notes[0].midi === drummerEvents[i - 1].notes[0].midi) repeats++;
    }
    expect(repeats / Math.max(1, totalTransitions)).toBeGreaterThanOrEqual(0.35);

    // 3. Tritones (Tritone Banshee in W3 & Off-Key Slime in W2): >= 30% of same-hand melodic transitions are 6 semitones
    for (const [wid, mid] of [
      ['w3', 'tritone-banshee'],
      ['w2', 'offkey-slime'],
    ] as const) {
      const triEvs = fightGen(wid, mid, 103).generateBars(28).filter((e) => !e.grace);
      let tritones = 0;
      let triTrans = 0;
      for (let i = 1; i < triEvs.length; i++) {
        if (triEvs[i].notes[0].clef !== triEvs[i - 1].notes[0].clef) continue;
        triTrans++;
        if (Math.abs(triEvs[i].notes[0].midi - triEvs[i - 1].notes[0].midi) % 12 === 6) tritones++;
      }
      expect(tritones / Math.max(1, triTrans)).toBeGreaterThanOrEqual(0.3);
    }

    // 4. Octaves (Chime Warden & Nebula Wisp in W3): >= 35% harmonic octaves or melodic octave leaps
    for (const mid of ['bell-warden', 'star-wisp']) {
      const octEvs = fightGen('w3', mid, 104).generateBars(24).filter((e) => !e.grace);
      let octEvents = 0;
      for (let i = 0; i < octEvs.length; i++) {
        const cur = octEvs[i].notes;
        const hasHarmonicOct =
          cur.length >= 2 && cur.some((a) => cur.some((b) => Math.abs(a.midi - b.midi) === 12));
        const hasMelodicOct =
          i > 0 &&
          octEvs[i - 1].notes[0].clef === cur[0].clef &&
          Math.abs(cur[0].midi - octEvs[i - 1].notes[0].midi) === 12;
        if (hasHarmonicOct || hasMelodicOct) octEvents++;
      }
      expect(octEvents / octEvs.length).toBeGreaterThanOrEqual(0.35);
    }

    // 5. Grace Notes (Mycelial Jester & Banshee Diva in W3): >= 35% of regular notes ornamented, never on beat 0
    for (const mid of ['mycelial-jester', 'banshee-diva']) {
      const allGraceEvs = fightGen('w3', mid, 105).generateBars(24);
      const graces = allGraceEvs.filter((e) => e.grace);
      const regular = allGraceEvs.filter((e) => !e.grace);
      expect(graces.length / regular.length).toBeGreaterThanOrEqual(0.35);
      for (const g of graces) {
        expect(g.beat - Math.floor(g.beat / BEATS_PER_BAR) * BEATS_PER_BAR).toBeGreaterThan(0);
      }
    }
  });
});
