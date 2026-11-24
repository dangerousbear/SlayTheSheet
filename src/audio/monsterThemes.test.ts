import { describe, expect, it } from 'vitest';
import { MONSTERS } from '../dungeon/monsters';
import { GameSession } from '../game/session';
import type { MusicSource } from '../music/generator';
import { keyByName, spellMidi } from '../music/theory';
import { computeSyncedCountdown } from '../ui/fight';
import { AudioEngine } from './audio';
import { bgmThemeForMonster } from './monsterThemes';

function makeFakeAudioContext() {
  const scheduledFreqs: number[] = [];
  const scheduledWaves: OscillatorType[] = [];
  const scheduledEvents: { freq: number; wave: OscillatorType; start: number }[] = [];
  let noiseBurstCount = 0;

  const makeParam = () => ({
    value: 0,
    setValueAtTime: (v: number) => {
      void v;
    },
    linearRampToValueAtTime: () => {},
    exponentialRampToValueAtTime: () => {},
    setTargetAtTime: () => {},
  });

  const makeNode = () => ({
    connect(target: unknown) {
      return target;
    },
    disconnect() {},
  });

  class FakeAudioContext {
    currentTime = 0;
    sampleRate = 44100;
    state: AudioContextState = 'running';
    destination = makeNode();
    createGain() {
      return { ...makeNode(), gain: makeParam() };
    }
    createDynamicsCompressor() {
      return { ...makeNode(), threshold: makeParam() };
    }
    createBiquadFilter() {
      return { ...makeNode(), type: 'lowpass', Q: makeParam(), frequency: makeParam() };
    }
    createBuffer(_ch: number, len: number) {
      const data = new Float32Array(len);
      return { getChannelData: () => data };
    }
    createOscillator() {
      const osc = {
        ...makeNode(),
        type: 'sine' as OscillatorType,
        frequency: {
          setValueAtTime: (freq: number, start = 0) => {
            scheduledFreqs.push(freq);
            scheduledWaves.push(osc.type);
            scheduledEvents.push({ freq, wave: osc.type, start });
          },
          exponentialRampToValueAtTime: () => {},
        },
        start: () => {},
        stop: () => {},
      };
      return osc;
    }
    createBufferSource() {
      noiseBurstCount++;
      return {
        ...makeNode(),
        buffer: null,
        start: () => {},
        stop: () => {},
      };
    }
    resume() {
      return Promise.resolve();
    }
  }

  return { FakeAudioContext, scheduledFreqs, scheduledWaves, scheduledEvents, getNoiseCount: () => noiseBurstCount };
}

describe('Monster individual music & calming major menu music', () => {
  it('generates a valid, minor-rooted deterministic BgmTheme for every monster in MONSTERS', () => {
    expect(MONSTERS.length).toBeGreaterThanOrEqual(51);
    const minorRoots = new Set([5, 1, 2]);
    const signatures = new Set<string>();

    for (const monster of MONSTERS) {
      const theme = bgmThemeForMonster(monster);
      expect(theme.id).toBe(monster.id);
      expect(theme.progression.length).toBeGreaterThanOrEqual(4);
      expect(minorRoots.has(theme.progression[0])).toBe(true);
      expect(theme.arp.length).toBe(8);
      expect(theme.bass.length).toBe(8);
      expect(theme.melody?.length).toBe(16);

      // Deterministic across repeated invocations
      expect(bgmThemeForMonster(monster)).toEqual(theme);

      const sig = JSON.stringify([
        theme.progression,
        theme.arp,
        theme.bass,
        theme.melody,
        theme.padWave,
        theme.leadWave,
        theme.percussion,
        theme.octaveBias ?? 0,
      ]);
      signatures.add(sig);
    }

    // Every monster in the dungeon has a genuinely unique musical theme
    expect(signatures.size).toBe(MONSTERS.length);
  });

  it('tracks monster themes across startBgm and updateBgm while resetting step on monster switches', () => {
    const audio = new AudioEngine();
    const harpsichord = bgmThemeForMonster(MONSTERS.find((m) => m.id === 'phantom-harpsichord')!);
    const toad = bgmThemeForMonster(MONSTERS.find((m) => m.id === 'crypt-toad')!);

    audio.startBgm({ key: keyByName('C'), bpm: 92, style: 'battle', theme: harpsichord });
    expect(audio.bgmState?.theme?.id).toBe('phantom-harpsichord');

    // Simulate playback progress then tempo ramp update: theme stays intact
    (audio as unknown as { bgmStep: number }).bgmStep = 12;
    audio.updateBgm({ bpm: 108, intense: true });
    expect(audio.bgmState?.theme?.id).toBe('phantom-harpsichord');
    expect(audio.bgmState?.intense).toBe(true);
    expect(audio.bgmStepCount).toBe(12);

    // Switching to another monster resets step counter to bar 1
    audio.startBgm({ key: keyByName('D'), bpm: 84, style: 'battle', theme: toad });
    expect(audio.bgmState?.theme?.id).toBe('crypt-toad');
    expect(audio.bgmStepCount).toBe(0);

    // Switching to calming major explore clears theme
    audio.startBgm({ key: keyByName('C'), bpm: 64, style: 'explore' });
    expect(audio.bgmState?.theme).toBeUndefined();
    expect(audio.bgmState?.style).toBe('explore');
    audio.stopBgm();
  });

  it('schedules calming major explore steps and per-monster battle themes without errors', () => {
    const fake = makeFakeAudioContext();
    const origAudioCtx = (globalThis as { AudioContext?: unknown }).AudioContext;
    (globalThis as { AudioContext?: unknown }).AudioContext = fake.FakeAudioContext;

    try {
      const audio = new AudioEngine();
      // 1. Explore in C major -> bass roots at step 0 and step 8 belong to I (C) and IV (F)
      audio.startBgm({ key: keyByName('C'), bpm: 64, style: 'explore' });
      const internal = audio as unknown as {
        bgmStep: number;
        bgmOptions: NonNullable<AudioEngine['bgmState']>;
        scheduleBgmStep: (step: number, when: number, stepDur: number, opts: unknown) => void;
      };
      for (let step = 0; step < 32; step++) {
        internal.scheduleBgmStep(step, step * 0.45, 0.45, internal.bgmOptions);
      }
      // First scheduled explore pad/bass includes C (~130.8 Hz / ~65.4 Hz) and no noise bursts
      expect(fake.scheduledFreqs.some((f) => Math.abs(f - 130.81) < 2 || Math.abs(f - 65.41) < 2)).toBe(true);
      expect(fake.getNoiseCount()).toBe(0);

      // 2. Boss battle with Grand Metronome -> schedules clockwork tick percussion + minor theme cleanly
      const metronome = MONSTERS.find((m) => m.id === 'grand-metronome')!;
      const metroTheme = bgmThemeForMonster(metronome);
      audio.startBgm({ key: keyByName('C'), bpm: 100, style: 'boss', intense: true, theme: metroTheme });
      for (let step = 0; step < 32; step++) {
        internal.scheduleBgmStep(step, step * 0.3, 0.3, internal.bgmOptions);
      }
      expect(fake.getNoiseCount()).toBeGreaterThan(0);
      // C major's relative minor root is A (~110 Hz / ~55 Hz / ~220 Hz)
      expect(fake.scheduledFreqs.some((f) => Math.abs(f - 110) < 2 || Math.abs(f - 55) < 2)).toBe(true);

      // 3. Finishing tension mode locks onto Dominant (V7 in C major = G root ~98 Hz / ~49 Hz, leading tone B ~493.88 Hz)
      fake.scheduledFreqs.length = 0;
      audio.updateBgm({ finishing: true });
      for (let step = 0; step < 8; step++) {
        internal.scheduleBgmStep(step, step * 0.3, 0.3, internal.bgmOptions);
      }
      expect(fake.scheduledFreqs.some((f) => Math.abs(f - 98) < 2 || Math.abs(f - 49) < 2)).toBe(true);
      expect(fake.scheduledFreqs.some((f) => Math.abs(f - 493.88) < 3 || Math.abs(f - 246.94) < 3)).toBe(true);

      // 4. Finishing cast, miss, and resolution cadences schedule cleanly
      const beforeSfx = fake.scheduledFreqs.length;
      audio.finishingCast(keyByName('C'), [60, 64, 67]);
      audio.finishingMiss(keyByName('C'));
      audio.finishingResolve(keyByName('C'), [60, 64, 67]);
      expect(fake.scheduledFreqs.length).toBeGreaterThan(beforeSfx + 6);

      audio.stopBgm();
    } finally {
      (globalThis as { AudioContext?: unknown }).AudioContext = origAudioCtx;
    }
  });

  it('synchronizes fight countdown, BGM beat clock, and sample-accurate metronome clicks', () => {
    for (const beat of [0.0, 0.2, 1.5, 3.9, 5.8, 7.9]) {
      const res = computeSyncedCountdown(beat);
      expect(res.targetDownbeat % 4).toBe(0);
      expect(res.targetDownbeat - beat).toBeGreaterThanOrEqual(3.2);
      expect(res.targetDownbeat - beat).toBeLessThan(7.2);
      expect(res.startBeat).toBeCloseTo(beat - res.targetDownbeat, 6);
      expect(res.countInStartBeat).toBeGreaterThanOrEqual(res.targetDownbeat - 4);
      expect(res.countInStartBeat).toBeLessThanOrEqual(res.targetDownbeat - 3);
      expect(Number.isInteger(res.countInStartBeat)).toBe(true);
    }

    const fake = makeFakeAudioContext();
    const origAudioCtx = (globalThis as { AudioContext?: unknown }).AudioContext;
    (globalThis as { AudioContext?: unknown }).AudioContext = fake.FakeAudioContext;

    try {
      const audio = new AudioEngine();
      // 120 BPM -> 1 quarter beat = 0.5s, 1 8th-note step = 0.25s
      audio.startBgm({ key: keyByName('C'), bpm: 120, style: 'battle' });
      const initialBeat = audio.bgmBeat;
      expect(initialBeat).not.toBeNull();
      expect(initialBeat!).toBeGreaterThanOrEqual(0);

      // Simulate BGM at step 2 (currentTime = 0.05 -> step 0..1 already past 0.05..0.55)
      // Enable BGM metronome from step 2..8 (clicks at steps 2, 4, 6, 8)
      const countBefore = fake.scheduledEvents.length;
      audio.setBgmMetronome({ startStep: 2, fightStartStep: 8, keepAfterCountIn: false });
      const internal = audio as unknown as {
        bgmStep: number;
        bgmNextTime: number;
        bgmOptions: NonNullable<AudioEngine['bgmState']>;
        scheduleBgmStep: (step: number, when: number, stepDur: number, opts: unknown) => void;
      };
      // Catch-up for already-scheduled steps >= 2 (< bgmStep) should have scheduled click(s), then schedule further steps through step 12
      while (internal.bgmStep <= 12) {
        internal.scheduleBgmStep(internal.bgmStep, internal.bgmNextTime, 0.25, internal.bgmOptions);
        internal.bgmNextTime += 0.25;
        internal.bgmStep++;
      }

      const clicks = fake.scheduledEvents
        .slice(countBefore)
        .filter((e) => e.wave === 'square' && (e.freq === 1760 || e.freq === 1175));
      // Steps 2 (1175), 4 (1175), 6 (1175), 8 (1760 accent on FIGHT!), and 0 after fightStartStep (keepAfterCountIn=false)
      expect(clicks.map((c) => c.freq)).toEqual([1175, 1175, 1175, 1760]);

      // Toggle keepAfterCountIn -> true while advancing steps 14..16 triggers beat 2 (step 16 -> 1760 accent)
      const countAfter = fake.scheduledEvents.length;
      audio.updateBgmMetronome(true);
      for (let s = 13; s <= 16; s++) {
        internal.scheduleBgmStep(s, 0.05 + s * 0.25, 0.25, internal.bgmOptions);
      }
      const resumedClicks = fake.scheduledEvents
        .slice(countAfter)
        .filter((e) => e.wave === 'square' && (e.freq === 1760 || e.freq === 1175));
      expect(resumedClicks.map((c) => c.freq)).toEqual([1175, 1760]);

      audio.stopBgm();
    } finally {
      (globalThis as { AudioContext?: unknown }).AudioContext = origAudioCtx;
    }

    // Verify GameSession.alignBeat + updateToBeat emit ticks in lockstep
    const dummySource: MusicSource = {
      key: keyByName('C'),
      clefs: ['treble'],
      generateBars: () => [
        { id: 1, beat: 0, duration: 4, notes: [{ pitch: spellMidi(64), midi: 64, clef: 'treble', accidental: null }] },
      ],
    };
    const session = new GameSession(
      {
        mode: 'tempo',
        bpm: 120,
        bars: null,
        useHealth: false,
        tempoRamp: false,
        acceptAnyOctave: false,
        leadInBeats: 4,
        timingLeniency: 1,
      },
      dummySource,
    );
    const ticks: number[] = [];
    session.on((ev) => {
      if (ev.type === 'tick') ticks.push(ev.beat);
    });
    session.alignBeat(-4.3);
    for (const b of [-4.1, -4.0, -3.5, -3.0, -2.0, -1.0, 0.0, 1.0]) {
      session.updateToBeat(b, 50);
    }
    expect(ticks).toEqual([-4, -3, -2, -1, 0, 1]);
  });
});
