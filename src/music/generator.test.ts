import { describe, expect, it } from 'vitest';
import { type DifficultySettings, cloneSettings, presetById } from './difficulty';
import { BEATS_PER_BAR, MusicGenerator, type NoteEvent } from './generator';
import { createRng } from './rng';
import { d, diatonicIndex, keyAlter, keyByName, parsePitch, pitchToMidi } from './theory';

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
