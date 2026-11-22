import { describe, expect, it } from 'vitest';
import type { MusicSource, NoteEvent } from '../music/generator';
import { keyByName, spellMidi } from '../music/theory';
import { FLOW_MAX, GameSession, type SessionConfig, type SessionEvent } from './session';

/** A fake piece: each entry is [beat, duration, ...midi notes]. */
function source(entries: [number, number, ...number[]][]): MusicSource {
  const events: NoteEvent[] = entries.map(([beat, duration, ...midis], i) => ({
    id: i + 1,
    beat,
    duration,
    notes: midis.map((midi) => ({ pitch: spellMidi(midi), midi, clef: 'treble' as const, accidental: null })),
  }));
  let delivered = false;
  return {
    key: keyByName('C'),
    clefs: ['treble'],
    generateBars: () => {
      if (delivered) return [];
      delivered = true;
      return events;
    },
  };
}

function config(overrides: Partial<SessionConfig> = {}): SessionConfig {
  return {
    mode: 'wait',
    bpm: 60,
    bars: 2,
    useHealth: false,
    tempoRamp: false,
    acceptAnyOctave: false,
    leadInBeats: 4,
    timingLeniency: 1,
    ...overrides,
  };
}

function record(session: GameSession): SessionEvent[] {
  const log: SessionEvent[] = [];
  session.on((e) => log.push(e));
  return log;
}

/** Advances like a 60 fps game loop would (update() clamps single frames to 100 ms). */
function advance(session: GameSession, ms: number): void {
  for (let t = 0; t < ms - 1e-9; t += 10) session.update(Math.min(10, ms - t));
}

const quarters = (...midis: number[]) => source(midis.map((m, i) => [i, 1, m] as [number, number, number]));

describe('GameSession — wait mode', () => {
  it('waits for the right note and rewards playing quickly', () => {
    const session = new GameSession(config(), quarters(60, 62, 64, 65));
    const log = record(session);
    advance(session, 500);
    session.noteOn(60);
    expect(session.target?.event.beat).toBe(1);
    expect(log.find((e) => e.type === 'hit')).toMatchObject({ judgment: 'perfect' });
    expect(session.combo).toBe(1);
  });

  it('counts a wrong note as a mistake, breaks the combo and downgrades the hit', () => {
    const session = new GameSession(config(), quarters(60, 62, 64, 65));
    session.noteOn(60);
    session.noteOn(61);
    expect(session.combo).toBe(0);
    expect(session.stats.wrong).toBe(1);
    session.noteOn(62);
    expect(session.events[1].judgment).toBe('good');
    expect(session.accuracy).toBe(0.5);
  });

  it('requires every note of a chord, and repeated chord keys are not mistakes', () => {
    const session = new GameSession(config(), source([[0, 1, 60, 64, 67], [1, 1, 62]]));
    const log = record(session);
    session.noteOn(60);
    session.noteOn(60);
    session.noteOn(64);
    expect(session.target?.event.beat).toBe(0);
    expect(log.filter((e) => e.type === 'partial')).toHaveLength(2);
    session.noteOn(67);
    expect(session.events[0].status).toBe('hit');
    expect(session.stats.wrong).toBe(0);
  });

  it('accepts other octaves only when that option is on', () => {
    const strict = new GameSession(config(), quarters(60, 62));
    strict.noteOn(72);
    expect(strict.stats.wrong).toBe(1);
    const relaxed = new GameSession(config({ acceptAnyOctave: true }), quarters(60, 62));
    relaxed.noteOn(72);
    expect(relaxed.events[0].status).toBe('hit');
  });

  it('finishes after the last note of a fixed-length piece', () => {
    const session = new GameSession(config({ bars: 1 }), quarters(60, 62, 64, 65));
    const log = record(session);
    for (const midi of [60, 62, 64, 65]) {
      session.noteOn(midi);
      advance(session, 300);
    }
    expect(session.finished).toBe(true);
    expect(log.at(-1)).toEqual({ type: 'finish', failed: false });
  });

  it('raises the multiplier every 10 notes in a row', () => {
    const midis = Array.from({ length: 12 }, (_, i) => 60 + (i % 5));
    const session = new GameSession(config({ bars: 3 }), quarters(...midis));
    for (const m of midis.slice(0, 10)) session.noteOn(m);
    expect(session.multiplier).toBe(2);
    session.noteOn(0);
    expect(session.multiplier).toBe(1);
  });
});

describe('GameSession — tempo mode', () => {
  const tempo = (overrides: Partial<SessionConfig> = {}) => config({ mode: 'tempo', useHealth: true, ...overrides });

  it('counts in before the first note and ignores noodling during the count-in', () => {
    const session = new GameSession(tempo(), quarters(60, 62, 64, 65));
    const log = record(session);
    advance(session, 1050);
    session.noteOn(50);
    expect(session.stats.wrong).toBe(0);
    expect(log.filter((e) => e.type === 'tick').map((e) => (e as { beat: number }).beat)).toEqual([-4, -3]);
  });

  it('judges timing: on the beat is perfect, a bit late is good', () => {
    const session = new GameSession(tempo(), quarters(60, 62, 64, 65));
    advance(session, 4000); // reach beat 0
    session.noteOn(60);
    expect(session.events[0].judgment).toBe('perfect');
    advance(session, 1150); // 150 ms after beat 1
    session.noteOn(62);
    expect(session.events[1].judgment).toBe('good');
  });

  it('misses notes that pass the line and drains health until the run fails', () => {
    const notes = Array.from({ length: 8 }, (_, i) => 60 + i);
    const session = new GameSession(tempo({ bars: 2 }), quarters(...notes));
    const log = record(session);
    advance(session, 4000);
    for (let i = 0; i < 40 && !session.finished; i++) advance(session, 100);
    expect(session.stats.miss).toBeGreaterThan(0);
    expect(session.health).toBeLessThan(100);
    session.health = 5;
    for (let i = 0; i < 20 && !session.finished; i++) advance(session, 100);
    expect(session.failed).toBe(true);
    expect(log.at(-1)).toEqual({ type: 'finish', failed: true });
  });

  it('speeds up every four bars in survival', () => {
    const session = new GameSession(tempo({ bars: null, tempoRamp: true, useHealth: false }), quarters(60));
    const start = session.bpm;
    advance(session, 22_000);
    expect(session.beat).toBeGreaterThan(16);
    expect(session.bpm).toBe(start + 4);
  });

  it('prevents playing ahead in tempo mode while giving grace notes widened early forgiveness', () => {
    const src: MusicSource = {
      key: keyByName('C'),
      clefs: ['treble'],
      generateBars: () => [
        { id: 1, beat: 0, duration: 1, notes: [{ pitch: spellMidi(64), midi: 64, clef: 'treble', accidental: null }] },
        { id: 2, beat: 0.76, duration: 0, grace: true, notes: [{ pitch: spellMidi(66), midi: 66, clef: 'treble', accidental: 1 }] },
        { id: 3, beat: 1, duration: 1, notes: [{ pitch: spellMidi(67), midi: 67, clef: 'treble', accidental: null }] },
      ],
    };
    const session = new GameSession(tempo({ bars: 1 }), src);
    advance(session, 4000); // beat 0
    session.noteOn(64);
    expect(session.events[0].status).toBe('hit');

    // Mashing beat 1 (67) way too early at beat 0.3 (-700 ms) is rejected as wrong
    advance(session, 300);
    session.noteOn(67);
    expect(session.stats.wrong).toBe(1);
    expect(session.events[2].status).toBe('pending');

    // At beat 0.52 (240 ms before grace note at 0.76), widened early window (1.4 * 190 = 266 ms) catches the grace note!
    advance(session, 220);
    session.noteOn(66);
    expect(session.events[1].status).toBe('hit');
  });

  it('gives fractional reward in tempo mode for missed accidentals and wrong octaves without breaking combo', () => {
    const perfCalls: string[] = [];
    const gKey = keyByName('G');
    let delivered = false;
    const src: MusicSource = {
      key: gKey,
      clefs: ['treble'],
      generateBars: () => {
        if (delivered) return [];
        delivered = true;
        return [
          { id: 1, beat: 0, duration: 1, notes: [{ pitch: { step: 2, octave: 4, alter: 0 }, midi: 64, clef: 'treble', accidental: null }] }, // E4
          { id: 2, beat: 1, duration: 1, notes: [{ pitch: { step: 3, octave: 4, alter: 1 }, midi: 66, clef: 'treble', accidental: null }] }, // F#4
          { id: 3, beat: 2, duration: 1, notes: [{ pitch: { step: 3, octave: 4, alter: 0 }, midi: 65, clef: 'treble', accidental: 0 }] }, // F♮4
          { id: 4, beat: 3, duration: 1, notes: [{ pitch: { step: 0, octave: 4, alter: 0 }, midi: 60, clef: 'treble', accidental: null }] }, // C4
          { id: 5, beat: 4, duration: 1, notes: [{ pitch: { step: 4, octave: 4, alter: 0 }, midi: 67, clef: 'treble', accidental: null }] }, // G4
        ];
      },
      recordPerformance: (o) => perfCalls.push(o),
    };
    const session = new GameSession(tempo({ bars: 2, leadInBeats: 0 }), src);
    const log = record(session);

    // Beat 0: exact E4 builds combo to 1
    session.noteOn(64);
    expect(session.combo).toBe(1);
    const scoreAfterExact = session.score;

    // Beat 1: F4 (65) instead of F#4 (66) -> accidental small error (50% of good = 20, combo stays 1)
    advance(session, 1000);
    session.noteOn(65);
    expect(session.events[1].status).toBe('hit');
    expect(session.events[1].judgment).toBe('good');
    expect(session.events[1].smallError).toBe('accidental');
    expect(session.events[1].hadMistake).toBe(true);
    expect(session.score - scoreAfterExact).toBe(20);
    expect(session.combo).toBe(1);
    expect(session.stats.wrong).toBe(0);

    // Beat 2: F#4 (66) instead of printed F♮4 (65) in G major -> accidental small error
    advance(session, 1000);
    session.noteOn(66);
    expect(session.events[2].status).toBe('hit');
    expect(session.events[2].smallError).toBe('accidental');
    expect(session.stats.wrong).toBe(0);

    // Beat 3: C5 (72) instead of C4 (60) -> wrong octave small error
    advance(session, 1000);
    session.noteOn(72);
    expect(session.events[3].status).toBe('hit');
    expect(session.events[3].smallError).toBe('octave');
    expect(session.combo).toBe(1);
    expect(session.stats.wrong).toBe(0);
    // recordPerformance only received 'perfect' from beat 0, not the 3 small errors
    expect(perfCalls).toEqual(['perfect']);

    // Beat 4: unrelated wrong note A4 (69) on G4 (67) still counts as full mistake
    advance(session, 1000);
    session.noteOn(69);
    expect(session.stats.wrong).toBe(1);
    expect(session.combo).toBe(0);
    expect(session.events[4].status).toBe('pending');
    expect(log.filter((e) => e.type === 'hit' && e.smallError)).toHaveLength(3);
  });
});

describe('GameSession — Flow', () => {
  it('can only be unleashed when full, and doubles points', () => {
    const midis = Array.from({ length: 30 }, (_, i) => 60 + (i % 3));
    const session = new GameSession(config({ bars: 8 }), quarters(...midis));
    expect(session.activateFlow()).toBe(false);
    session.flow = FLOW_MAX;
    expect(session.activateFlow()).toBe(true);
    const before = session.score;
    session.noteOn(60);
    expect(session.score - before).toBe(200);
  });
});
