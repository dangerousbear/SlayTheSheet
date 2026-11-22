import { describe, expect, it, vi } from 'vitest';
import { InputHub } from '../input/inputHub';
import { cloneSettings, presetById } from './difficulty';
import { NoteChoiceController, matchesPrompt, pickBattleStartNotes, pickPromptNotes } from './notePrompt';
import { createRng } from './rng';
import { diatonicIndex, keyAlter, keyByName } from './theory';

describe('pickPromptNotes', () => {
  it('picks unique notes within difficulty range and falls back cleanly if count exceeds range', () => {
    const beginner = presetById('beginner').settings;
    expect(beginner.clefMode).toBe('grand');
    const trebleBeginner = { ...beginner, clefMode: 'treble' as const };
    const five = pickPromptNotes(trebleBeginner, 5, createRng(123));
    expect(five).toHaveLength(5);
    expect(new Set(five.map((p) => p.midi)).size).toBe(5);
    for (const p of five) {
      expect(p.midi).toBeGreaterThanOrEqual(60);
      expect(p.midi).toBeLessThanOrEqual(67);
    }

    const eight = pickPromptNotes(trebleBeginner, 8, createRng(456));
    expect(eight).toHaveLength(8);
    expect(new Set(eight.map((p) => p.midi)).size).toBe(8);
  });

  it('deduplicates pitch classes when acceptAnyOctave is true', () => {
    const hard = presetById('hard').settings;
    const prompts = pickPromptNotes(hard, 6, createRng(77), { acceptAnyOctave: true });
    expect(prompts).toHaveLength(6);
    expect(new Set(prompts.map((p) => ((p.midi % 12) + 12) % 12)).size).toBe(6);
  });

  it('prints explicit accidentals for notes altered by the chosen key signature', () => {
    const gMajor = cloneSettings(presetById('easy').settings);
    gMajor.keys = ['G'];
    gMajor.accidentalChance = 0;
    const prompts = pickPromptNotes(gMajor, 15, createRng(99));
    const fSharp = prompts.find((p) => p.pitch.step === 3); // F
    expect(fSharp).toBeDefined();
    expect(fSharp!.pitch.alter).toBe(1);
    expect(fSharp!.accidental).toBe(1);
  });

  it('always uses the treble (G) clef for menu prompts even on grand or bass difficulty settings, with optional accidentals', () => {
    const grand = presetById('hard').settings;
    expect(grand.clefMode).toBe('grand');
    for (const p of pickPromptNotes(grand, 6, createRng(17))) {
      expect(p.clef).toBe('treble');
    }

    const bassOnly = { ...presetById('easy').settings, clefMode: 'bass' as const };
    for (const p of pickPromptNotes(bassOnly, 5, createRng(19))) {
      expect(p.clef).toBe('treble');
    }

    const beginner = presetById('beginner').settings;
    const withAcc = pickPromptNotes(beginner, 5, createRng(23), { accidentalChance: 0.35 });
    expect(withAcc).toHaveLength(5);
    expect(withAcc.every((p) => p.clef === 'treble')).toBe(true);
    expect(withAcc.some((p) => p.accidental !== null)).toBe(true);
  });
});

describe('NoteChoiceController', () => {
  it('enforces grace period, cooldown, octave matching, disabled state, pedal, and destroy', () => {
    let time = 1000;
    const hub = new InputHub();
    const prompts = pickPromptNotes(presetById('beginner').settings, 3, createRng(10));
    const onA = vi.fn();
    const onB = vi.fn();
    const onC = vi.fn();
    const onPedal = vi.fn();
    const onWrong = vi.fn();

    const ctrl = new NoteChoiceController(
      hub,
      [
        { id: 'a', prompt: prompts[0], onSelect: onA },
        { id: 'b', prompt: prompts[1], enabled: false, onSelect: onB },
        { id: 'c', prompt: prompts[2], onSelect: onC },
      ],
      { graceMs: 350, cooldownMs: 220, onPedal, onWrong, now: () => time },
    );

    // Ignored during graceMs
    hub.noteOn(prompts[0].midi, 0.8, 'midi');
    hub.pedal(true, 'midi');
    hub.pedal(false, 'midi');
    expect(onA).not.toHaveBeenCalled();
    expect(onPedal).not.toHaveBeenCalled();

    // Past graceMs: disabled choice triggers onWrong; enabled choice triggers onSelect
    time = 1500;
    hub.noteOn(prompts[1].midi, 0.8, 'midi');
    expect(onB).not.toHaveBeenCalled();
    expect(onWrong).toHaveBeenCalledWith(prompts[1].midi, 'midi');

    hub.noteOn(prompts[0].midi, 0.8, 'midi');
    expect(onA).toHaveBeenCalledTimes(1);

    // Rapid second port within cooldownMs is ignored
    time = 1600;
    hub.noteOn(prompts[2].midi, 0.8, 'midi');
    expect(onC).not.toHaveBeenCalled();

    // Past cooldownMs: matches and triggers pedal
    time = 1900;
    hub.pedal(true, 'midi');
    hub.pedal(false, 'midi');
    expect(onPedal).toHaveBeenCalledTimes(1);

    time = 2200;
    ctrl.destroy();
    hub.noteOn(prompts[2].midi, 0.8, 'midi');
    expect(onC).not.toHaveBeenCalled();
  });

  it('matches across octaves when acceptAnyOctave is true and defaults NoteChoiceController to any octave', () => {
    const prompt = pickPromptNotes(presetById('beginner').settings, 1, createRng(5))[0];
    expect(matchesPrompt(prompt, prompt.midi + 12, false)).toBe(false);
    expect(matchesPrompt(prompt, prompt.midi + 12, true)).toBe(true);

    let time = 1000;
    const hub = new InputHub();
    const prompts = pickPromptNotes(presetById('beginner').settings, 2, createRng(8), { acceptAnyOctave: true });
    const onFirst = vi.fn();
    const onSecond = vi.fn();
    const ctrl = new NoteChoiceController(
      hub,
      [
        { id: 'a', prompt: prompts[0], onSelect: onFirst },
        { id: 'b', prompt: prompts[1], onSelect: onSecond },
      ],
      { graceMs: 0, cooldownMs: 0, now: () => time },
    );
    hub.noteOn(prompts[0].midi - 12, 0.8, 'midi');
    hub.noteOn(prompts[1].midi + 24, 0.8, 'midi');
    expect(onFirst).toHaveBeenCalledTimes(1);
    expect(onSecond).toHaveBeenCalledTimes(1);
    ctrl.destroy();
  });
});

describe('pickBattleStartNotes', () => {
  it('always returns at least one bass (F clef) and one treble (G clef) note across presets and constrained keyboards', () => {
    for (const preset of ['beginner', 'easy', 'medium', 'hard'] as const) {
      const settings = presetById(preset).settings;
      const notes = pickBattleStartNotes(settings, createRng(42));
      expect(notes.some((n) => n.clef === 'bass')).toBe(true);
      expect(notes.some((n) => n.clef === 'treble')).toBe(true);
    }

    const trebleOnly = { ...presetById('easy').settings, clefMode: 'treble' as const };
    const narrow = pickBattleStartNotes(trebleOnly, createRng(99), {
      pianoRange: [48, 84],
    });
    expect(narrow.some((n) => n.clef === 'bass' && n.midi < 60)).toBe(true);
    expect(narrow.some((n) => n.clef === 'treble' && n.midi >= 60)).toBe(true);

    const compactKb = { ...presetById('beginner').settings, keyboardRange: [55, 72] as [number, number] };
    const compactNotes = pickBattleStartNotes(compactKb, createRng(7));
    expect(compactNotes.some((n) => n.clef === 'bass')).toBe(true);
    expect(compactNotes.some((n) => n.clef === 'treble')).toBe(true);
    for (const n of compactNotes) {
      expect(n.midi).toBeGreaterThanOrEqual(55);
      expect(n.midi).toBeLessThanOrEqual(72);
    }
  });

  it('prints accidentals relative to the battle key signature rather than repeating key flats/sharps', () => {
    const gMajor = keyByName('G');
    const base = { ...presetById('easy').settings, accidentalChance: 0 };
    let sawFSharp = false;
    for (let seed = 1; seed <= 30; seed++) {
      const notes = pickBattleStartNotes(base, createRng(seed), { key: gMajor });
      for (const n of notes) {
        if (n.pitch.step === 3) {
          expect(n.pitch.alter).toBe(1);
          expect(n.accidental).toBeNull();
          sawFSharp = true;
        }
      }
    }
    expect(sawFSharp).toBe(true);

    const chromatic = pickBattleStartNotes({ ...base, accidentalChance: 1 }, createRng(15), { key: gMajor });
    expect(chromatic.some((n) => n.accidental !== null)).toBe(true);
  });

  it('deduplicates pitch classes when acceptAnyOctave is true and adds a non-colliding chord tone on harder fights', () => {
    const chordSettings = { ...presetById('medium').settings, chordChance: 0.25, maxChordSize: 2 as const };
    const notes = pickBattleStartNotes(chordSettings, createRng(12), {
      key: keyByName('F'),
      acceptAnyOctave: true,
    });
    expect(notes).toHaveLength(3);
    const pcs = notes.map((n) => ((n.midi % 12) + 12) % 12);
    expect(new Set(pcs).size).toBe(notes.length);

    const trebles = notes.filter((n) => n.clef === 'treble');
    expect(trebles).toHaveLength(2);
    const spacing = Math.abs(diatonicIndex(trebles[1].pitch) - diatonicIndex(trebles[0].pitch));
    expect(spacing).toBeGreaterThanOrEqual(2);
  });

  it('always includes at least one key-signature accidental in non-C keys', () => {
    const base = { ...presetById('easy').settings, accidentalChance: 0 };
    for (const keyName of ['G', 'F', 'D', 'B♭', 'A', 'E♭'] as const) {
      const key = keyByName(keyName);
      for (let seed = 1; seed <= 10; seed++) {
        const notes = pickBattleStartNotes(base, createRng(seed), { key });
        const hasKeyAcc = notes.some((n) => n.pitch.alter === keyAlter(key, n.pitch.step) && n.pitch.alter !== 0);
        expect(hasKeyAcc).toBe(true);
      }
    }
  });
});
