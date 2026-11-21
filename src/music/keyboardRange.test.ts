import { describe, expect, it } from 'vitest';
import { AudioEngine } from '../audio/audio';
import { createDungeonProfile } from '../dungeon/meta';
import { createRun, fightDifficulty } from '../dungeon/run';
import { type KeyValueStorage, loadProfile } from '../game/profile';
import { pianoRangeFor } from '../render/renderer';
import { PRESETS, presetById } from './difficulty';
import { MusicGenerator } from './generator';
import {
  KEYBOARD_PRESETS,
  clampDifficultyToKeyboard,
  detectKeyboardPreset,
  normalizeKeyboardRange,
  resolveKeyboardRange,
} from './keyboardRange';
import { pickPromptNotes } from './notePrompt';
import { createRng } from './rng';
import { d, keyByName } from './theory';

describe('MIDI keyboard model detection & preset resolution', () => {
  it('detects 61-key and other common controller sizes from MIDI device names', () => {
    const keystation = detectKeyboardPreset(['Keystation 61 MK3', 'MIDIIN2 (Keystation 61 MK3)']);
    expect(keystation).toMatchObject({ id: '61', keys: 61, range: [36, 96] });

    expect(detectKeyboardPreset(['Komplete Kontrol S88 MK2'])?.range).toEqual([21, 108]);
    expect(detectKeyboardPreset(['Roland Juno-DS 76'])?.range).toEqual([28, 103]);
    expect(detectKeyboardPreset(['Nord Electro 6D 73'])?.keys).toBe(73);
    expect(detectKeyboardPreset(['Arturia KeyLab Essential 49'])?.range).toEqual([36, 84]);
    expect(detectKeyboardPreset(['Korg microKEY-37'])?.range).toEqual([48, 84]);
    expect(detectKeyboardPreset(['Akai MPK Mini MK3'])?.range).toEqual([48, 72]);
    expect(detectKeyboardPreset(['Alesis V25'])?.range).toEqual([48, 72]);
    expect(detectKeyboardPreset(['Generic USB MIDI Interface'])).toBeNull();
  });

  it('resolves auto, preset, and custom ranges and normalizes out-of-order inputs', () => {
    expect(KEYBOARD_PRESETS.length).toBe(6);

    const auto61 = resolveKeyboardRange('auto', [21, 108], ['Keystation 61 MK3']);
    expect(auto61.range).toEqual([36, 96]);
    expect(auto61.keys).toBe(61);
    expect(auto61.autoDetected).toBe(true);

    const preset49 = resolveKeyboardRange('49', [21, 108], ['Keystation 61 MK3']);
    expect(preset49.range).toEqual([36, 84]);
    expect(preset49.autoDetected).toBe(false);

    const custom = resolveKeyboardRange('custom', [84, 36], []);
    expect(custom.range).toEqual([36, 84]);
    expect(custom.keys).toBe(49);

    expect(normalizeKeyboardRange([60, 62])).toEqual([60, 72]); // enforces >= 12 semitone span
  });
});

describe('Keyboard range enforcement in MusicGenerator, pickPromptNotes, pianoRangeFor & Dungeon', () => {
  it('keeps all generated Virtuoso and custom notes strictly within a 61-key [36, 96] keyboard', () => {
    const virtuoso61 = clampDifficultyToKeyboard(presetById('virtuoso').settings, [36, 96]);
    expect(virtuoso61.bassRange[0]).toBe(d('C2'));
    expect(virtuoso61.keyboardRange).toEqual([36, 96]);

    // Stress-test across keys including extreme C# and Cb signatures
    for (const keys of [['C'], ['C♯'], ['C♭'], virtuoso61.keys]) {
      const gen = new MusicGenerator({ ...virtuoso61, keys }, createRng(2026));
      const events = gen.generateBars(50);
      expect(events.length).toBeGreaterThan(0);
      for (const ev of events) {
        for (const note of ev.notes) {
          expect(note.midi).toBeGreaterThanOrEqual(36);
          expect(note.midi).toBeLessThanOrEqual(96);
        }
      }
    }

    // Also test a compact 25-key [48, 72] controller on Easy (grand staff)
    const easy25 = clampDifficultyToKeyboard(presetById('easy').settings, [48, 72]);
    const gen25 = new MusicGenerator(easy25, createRng(99));
    for (const ev of gen25.generateBars(40)) {
      for (const note of ev.notes) {
        expect(note.midi).toBeGreaterThanOrEqual(48);
        expect(note.midi).toBeLessThanOrEqual(72);
      }
    }
  });

  it('clamps pickPromptNotes, pianoRangeFor, and Act 3 Boss dungeon scaling to the keyboard range', () => {
    const virtuoso61 = clampDifficultyToKeyboard(presetById('virtuoso').settings, [36, 96]);
    for (const p of pickPromptNotes(virtuoso61, 5, createRng(7))) {
      expect(p.midi).toBeGreaterThanOrEqual(36);
      expect(p.midi).toBeLessThanOrEqual(96);
    }

    const [pLo61, pHi61] = pianoRangeFor(virtuoso61);
    expect(pLo61).toBeGreaterThanOrEqual(36);
    expect(pHi61).toBeLessThanOrEqual(96);

    const easy25 = clampDifficultyToKeyboard(presetById('easy').settings, [48, 72]);
    expect(pianoRangeFor(easy25)).toEqual([48, 72]);

    // Dungeon Act 3 Boss with Beginner + 61-key clamp never exceeds [36, 96]
    const meta = createDungeonProfile();
    const run = createRun(55, 'beginner', { ...presetById('beginner').settings, keyboardRange: [36, 96] }, meta);
    run.floor = 2;
    const bossNode = { ...run.map.rows[run.map.rows.length - 1][0], row: 11, type: 'boss' as const };
    const bossDiff = fightDifficulty(run, bossNode);
    expect(bossDiff.keyboardRange).toEqual([36, 96]);
    const gen = new MusicGenerator(bossDiff, createRng(123));
    for (const ev of gen.generateBars(40)) {
      for (const n of ev.notes) {
        expect(n.midi).toBeGreaterThanOrEqual(36);
        expect(n.midi).toBeLessThanOrEqual(96);
      }
    }

    // Legacy profile hydration preserves defaults cleanly
    const store = new Map<string, string>();
    const storage: KeyValueStorage = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => void store.set(k, v),
      removeItem: (k) => void store.delete(k),
    };
    store.set('sightreader.profile.v1', JSON.stringify({ settings: { volume: 0.5 } }));
    const loaded = loadProfile(storage);
    expect(loaded.settings.keyboardSizing).toBe('auto');
    expect(loaded.settings.keyboardRange).toEqual([36, 96]);
    expect(loaded.settings.bgm).toBe(true);
    expect(loaded.settings.bgmVolume).toBe(0.35);
  });
});

describe('Grand Staff default & Key-synced Background Music Engine', () => {
  it('uses both staffs (grand clefMode) across all 5 difficulty presets and upgrades older saved runs', () => {
    for (const preset of PRESETS) {
      expect(preset.settings.clefMode).toBe('grand');
    }

    const store = new Map<string, string>();
    const storage: KeyValueStorage = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => void store.set(k, v),
      removeItem: (k) => void store.delete(k),
    };
    const meta = createDungeonProfile();
    const legacyRun = createRun(7, 'beginner', { ...presetById('beginner').settings, clefMode: 'treble' }, meta);
    store.set('sightreader.profile.v1', JSON.stringify({ dungeon: { ...meta, activeRun: legacyRun } }));

    const upgraded = loadProfile(storage);
    expect(upgraded.dungeon.activeRun?.difficulty.clefMode).toBe('grand');
  });

  it('tracks key signature, BPM, style, pause, and mute state cleanly on AudioEngine BGM', () => {
    const audio = new AudioEngine();
    expect(audio.bgmState).toBeNull();

    audio.startBgm({ key: keyByName('D'), bpm: 92, style: 'battle' });
    expect(audio.bgmState).toMatchObject({
      key: { name: 'D', fifths: 2 },
      bpm: 92,
      style: 'battle',
      intense: false,
      paused: false,
    });

    audio.updateBgm({ intense: true, bpm: 108, key: keyByName('B♭') });
    expect(audio.bgmState).toMatchObject({
      key: { name: 'B♭', fifths: -2 },
      bpm: 108,
      intense: true,
    });

    audio.pauseBgm(true);
    expect(audio.bgmState?.paused).toBe(true);
    audio.pauseBgm(false);
    expect(audio.bgmState?.paused).toBe(false);

    audio.setBgmEnabled(false);
    audio.setBgmVolume(0.5);
    expect(audio.bgmEnabled).toBe(false);
    expect(audio.bgmVolume).toBe(0.5);

    audio.stopBgm();
    expect(audio.bgmState).toBeNull();
  });

  it('supports explore BGM style, preserves step continuity in the same style, and respects explicit prompt keys', () => {
    const audio = new AudioEngine();
    audio.startBgm({ key: keyByName('D'), bpm: 70, style: 'explore' });
    expect(audio.bgmState).toMatchObject({
      key: { name: 'D', fifths: 2 },
      bpm: 70,
      style: 'explore',
      intense: false,
      paused: false,
    });

    (audio as unknown as { bgmStep: number }).bgmStep = 6;
    audio.startBgm({ key: keyByName('F'), bpm: 72, style: 'explore' });
    expect(audio.bgmStepCount).toBe(6);
    expect(audio.bgmState).toMatchObject({
      key: { name: 'F', fifths: -1 },
      bpm: 72,
      style: 'explore',
    });

    audio.startBgm({ key: keyByName('F'), bpm: 94, style: 'battle' });
    expect(audio.bgmStepCount).toBe(0);
    audio.stopBgm();

    const base = PRESETS[PRESETS.length - 1].settings;
    const settings = { ...base, accidentalChance: 0, keys: ['C', 'F', 'B♭', 'E'] };
    const eMajor = keyByName('E');
    const prompts = pickPromptNotes(settings, 4, createRng(42), { key: eMajor });
    const expectedAlters: Record<number, number> = {
      0: 1, // C#
      1: 1, // D#
      2: 0, // E
      3: 1, // F#
      4: 1, // G#
      5: 0, // A
      6: 0, // B
    };
    expect(prompts).toHaveLength(4);
    for (const prompt of prompts) {
      expect(prompt.pitch.alter).toBe(expectedAlters[prompt.pitch.step]);
    }
  });

  it('holds released voices when sustain pedal is down and releases them when lifted', () => {
    const prevAudioContext = (globalThis as { AudioContext?: unknown }).AudioContext;
    const makeParam = () => ({
      value: 0,
      setValueAtTime: () => {},
      linearRampToValueAtTime: () => {},
      exponentialRampToValueAtTime: () => {},
      cancelScheduledValues: () => {},
      setTargetAtTime: () => {},
    });
    class FakeAudioContext {
      currentTime = 0;
      sampleRate = 44100;
      destination = {};
      createGain() {
        return { gain: makeParam(), connect: (target: unknown) => target };
      }
      createDynamicsCompressor() {
        return { threshold: makeParam(), connect: (target: unknown) => target };
      }
      createBiquadFilter() {
        return { type: '', Q: makeParam(), frequency: makeParam(), connect: (target: unknown) => target };
      }
      createOscillator() {
        return {
          type: '',
          frequency: makeParam(),
          detune: makeParam(),
          connect: (target: unknown) => target,
          start: () => {},
          stop: () => {},
        };
      }
      createBuffer(_channels: number, length: number) {
        return { getChannelData: () => new Float32Array(length) };
      }
      createBufferSource() {
        return { buffer: null, connect: (target: unknown) => target, start: () => {}, stop: () => {} };
      }
    }
    (globalThis as { AudioContext?: unknown }).AudioContext = FakeAudioContext;
    try {
      const audio = new AudioEngine();
      audio.noteOn(60, 0.8);
      expect(audio.activeVoiceCount).toBe(1);
      audio.noteOff(60);
      expect(audio.activeVoiceCount).toBe(0);

      audio.setSustain(true);
      expect(audio.isSustainDown).toBe(true);
      audio.noteOn(60, 0.7);
      audio.noteOn(64, 0.7);
      expect(audio.activeVoiceCount).toBe(2);

      // Releasing key 60 keeps its voice ringing while pedal stays down, while 64 remains held down
      audio.noteOff(60);
      expect(audio.activeVoiceCount).toBe(2);

      // Lifting sustain stops released key 60 but leaves still-pressed key 64 active
      audio.setSustain(false);
      expect(audio.isSustainDown).toBe(false);
      expect(audio.activeVoiceCount).toBe(1);

      audio.noteOff(64);
      expect(audio.activeVoiceCount).toBe(0);
    } finally {
      if (prevAudioContext === undefined) {
        delete (globalThis as { AudioContext?: unknown }).AudioContext;
      } else {
        (globalThis as { AudioContext?: unknown }).AudioContext = prevAudioContext;
      }
    }
  });
});

