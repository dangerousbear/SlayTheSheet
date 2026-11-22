import { describe, expect, it } from 'vitest';
import { MONSTERS } from '../dungeon/monsters';
import { keyByName } from '../music/theory';
import { AudioEngine } from './audio';
import { bgmThemeForMonster } from './monsterThemes';

function makeFakeAudioContext() {
  const scheduledFreqs: number[] = [];
  const scheduledWaves: OscillatorType[] = [];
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
          setValueAtTime: (freq: number) => {
            scheduledFreqs.push(freq);
            scheduledWaves.push(osc.type);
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

  return { FakeAudioContext, scheduledFreqs, scheduledWaves, getNoiseCount: () => noiseBurstCount };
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

      audio.stopBgm();
    } finally {
      (globalThis as { AudioContext?: unknown }).AudioContext = origAudioCtx;
    }
  });
});
