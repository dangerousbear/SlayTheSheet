import { describe, expect, it, vi } from 'vitest';
import { InputHub } from '../input/inputHub';
import { cloneSettings, presetById } from './difficulty';
import { NoteChoiceController, matchesPrompt, pickPromptNotes } from './notePrompt';
import { createRng } from './rng';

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

  it('matches across octaves when acceptAnyOctave is true', () => {
    const prompt = pickPromptNotes(presetById('beginner').settings, 1, createRng(5))[0];
    expect(matchesPrompt(prompt, prompt.midi + 12, false)).toBe(false);
    expect(matchesPrompt(prompt, prompt.midi + 12, true)).toBe(true);
  });
});
