import type { HitJudgment } from '../game/session';
import { type KeySignature, pitchInKey, pitchToMidi } from '../music/theory';

export type BgmStyle = 'explore' | 'practice' | 'battle' | 'boss';

export type BgmPercussion = 'none' | 'tick' | 'march' | 'heavy';

/** Per-encounter musical arrangement locked to the active key signature. */
export interface BgmTheme {
  id: string;
  label?: string;
  /** Diatonic scale degrees (0 = I, 5 = vi minor, 1 = ii Dorian, etc.) across bars. */
  progression: readonly number[];
  /** 8-step eighth-note chord-relative degree offsets for the ostinato/arpeggio; null rests. */
  arp: readonly (number | null)[];
  /** 8-step eighth-note chord-relative degree offsets for bass pulse; null rests. */
  bass: readonly (number | null)[];
  /** Optional 16-step (2-bar) counter-melody phrase relative to the active chord degree. */
  melody?: readonly (number | null)[];
  padWave: OscillatorType;
  leadWave: OscillatorType;
  bassWave: OscillatorType;
  padCutoff: number;
  leadCutoff: number;
  padAttack?: number;
  arpDecay?: number;
  percussion?: BgmPercussion;
  bellOvertone?: boolean;
  octaveBias?: -1 | 0 | 1;
}

export interface BgmOptions {
  key: KeySignature;
  bpm: number;
  style?: BgmStyle;
  intense?: boolean;
  /** When true, locks harmony onto a rising Dominant (V7) pedal that builds tension until the finishing chord resolves it. */
  finishing?: boolean;
  theme?: BgmTheme;
}

export interface BgmMetronomeConfig {
  /** 8th-note BGM step where count-in clicks start (inclusive). */
  startStep: number;
  /** 8th-note BGM step where beat 0 (FIGHT!) lands. */
  fightStartStep: number;
  /** Whether beat clicks continue after fightStartStep during combat. */
  keepAfterCountIn: boolean;
}

type ActiveBgmOptions = Required<Omit<BgmOptions, 'theme'>> & { theme?: BgmTheme };

interface Voice {
  gain: GainNode;
  oscillators: OscillatorNode[];
}

const PROGRESSIONS: Record<BgmStyle, readonly number[]> = {
  explore: [0, 3, 0, 4], // I - IV - I - V (warm calming major)
  practice: [0, 4, 5, 3], // I - V - vi - IV
  battle: [5, 3, 4, 5], // i - VI - VII - i (relative minor)
  boss: [5, 1, 3, 2], // i - iv - VI - v (dark minor)
};

const EXPLORE_ARP = [0, 4, 7, 9, 7, 4, 2, 4];
const PRACTICE_ARP = [0, 2, 4, 2];
const BATTLE_ARP = [0, 2, 4, 7, 4, 2, 4, 5];

function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function degreeMidi(key: KeySignature, octave: number, offsetSteps: number): number {
  const tonicStep = (((key.fifths * 4) % 7) + 7) % 7;
  return pitchToMidi(pitchInKey(key, octave * 7 + tonicStep + offsetSteps));
}

function fitRegister(midi: number, lo: number, hi: number): number {
  let m = midi;
  while (m < lo) m += 12;
  while (m > hi) m -= 12;
  return m;
}

/** Tiny Web Audio synth: a soft piano-like voice for played notes plus sound effects and key-synced accompaniment. */
export class AudioEngine {
  volume = 0.7;
  sfxEnabled = true;
  bgmEnabled = true;
  bgmVolume = 0.35;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private bgmBus: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private readonly voices = new Map<number, Voice>();
  private readonly sustained = new Set<number>();
  private sustainDown = false;
  private noise: AudioBuffer | null = null;

  private bgmOptions: ActiveBgmOptions | null = null;
  private bgmPaused = false;
  private bgmTimer: number | null = null;
  private bgmStep = 0;
  private bgmNextTime = 0;
  private bgmStepDur = 0.25;
  private bgmMetronome: BgmMetronomeConfig | null = null;

  get bgmState(): (ActiveBgmOptions & { paused: boolean }) | null {
    return this.bgmOptions ? { ...this.bgmOptions, paused: this.bgmPaused } : null;
  }

  get bgmStepCount(): number {
    return this.bgmStep;
  }

  /** Current continuous BGM position in quarter-note beats, or null when BGM is inactive/paused. */
  get bgmBeat(): number | null {
    const ctx = this.ctx;
    if (!ctx || !this.bgmOptions || this.bgmPaused || ctx.state !== 'running') return null;
    return Math.max(0, (this.bgmStep - (this.bgmNextTime - ctx.currentTime) / this.bgmStepDur) / 2);
  }

  /** Must be called from a user gesture (click / key press) to satisfy autoplay rules. */
  unlock(): void {
    const ctx = this.context();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().then(() => {
        if (this.bgmOptions && !this.bgmPaused) {
          this.syncBgmBus();
          this.bgmNextTime = ctx.currentTime + 0.04;
          this.scheduleBgmWindow();
        }
      });
    }
  }

  setVolume(volume: number): void {
    this.volume = volume;
    if (this.master) this.master.gain.value = volume;
  }

  setBgmEnabled(enabled: boolean): void {
    this.bgmEnabled = enabled;
    this.syncBgmBus();
  }

  setBgmVolume(volume: number): void {
    this.bgmVolume = Math.max(0, Math.min(1, volume));
    this.syncBgmBus();
  }

  startBgm(opts: BgmOptions): void {
    const nextStyle: BgmStyle = opts.style ?? 'practice';
    const next: ActiveBgmOptions = {
      key: opts.key,
      bpm: Math.max(36, Math.min(180, opts.bpm)),
      style: nextStyle,
      intense: opts.intense ?? false,
      finishing: opts.finishing ?? false,
      ...(opts.theme ? { theme: opts.theme } : {}),
    };
    const sameActiveStyle = Boolean(
      this.bgmOptions &&
        !this.bgmPaused &&
        this.bgmOptions.style === nextStyle &&
        this.bgmOptions.theme?.id === opts.theme?.id &&
        (this.bgmTimer !== null || typeof AudioContext === 'undefined'),
    );
    this.bgmOptions = next;
    this.bgmPaused = false;
    if (sameActiveStyle) {
      this.syncBgmBus();
      return;
    }
    this.bgmStep = 0;
    this.bgmStepDur = 60 / next.bpm / 2;
    this.bgmMetronome = null;
    this.syncBgmBus();
    this.ensureBgmLoop();
  }

  setBgmMetronome(config: BgmMetronomeConfig | null): void {
    this.bgmMetronome = config ? { ...config } : null;
    const ctx = this.ctx;
    if (!config || !ctx || !this.bgmOptions || this.bgmPaused || ctx.state !== 'running') return;
    const minStep = Math.max(0, config.startStep);
    for (let s = minStep; s < this.bgmStep; s++) {
      if (s % 2 !== 0) continue;
      if (!this.shouldClickBgmStep(s, config)) continue;
      const when = this.bgmNextTime - (this.bgmStep - s) * this.bgmStepDur;
      if (when > ctx.currentTime + 0.005) {
        this.click(s % 8 === 0, when);
      }
    }
  }

  updateBgmMetronome(keepAfterCountIn: boolean): void {
    if (this.bgmMetronome) {
      this.bgmMetronome.keepAfterCountIn = keepAfterCountIn;
    }
  }

  private shouldClickBgmStep(step: number, cfg: BgmMetronomeConfig): boolean {
    if (step % 2 !== 0 || step < cfg.startStep) return false;
    return step <= cfg.fightStartStep || cfg.keepAfterCountIn;
  }

  updateBgm(patch: Partial<BgmOptions>): void {
    if (!this.bgmOptions) return;
    this.bgmOptions = {
      ...this.bgmOptions,
      ...patch,
      bpm: Math.max(36, Math.min(180, patch.bpm ?? this.bgmOptions.bpm)),
    };
  }

  pauseBgm(paused: boolean): void {
    if (!this.bgmOptions || this.bgmPaused === paused) return;
    this.bgmPaused = paused;
    this.syncBgmBus();
    if (paused) {
      if (this.bgmTimer !== null) {
        clearInterval(this.bgmTimer);
        this.bgmTimer = null;
      }
    } else {
      this.ensureBgmLoop();
    }
  }

  stopBgm(): void {
    if (this.bgmTimer !== null) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
    this.bgmOptions = null;
    this.bgmPaused = false;
    this.bgmStep = 0;
    this.bgmMetronome = null;
    this.syncBgmBus();
  }

  private syncBgmBus(): void {
    const ctx = this.ctx;
    const bus = this.bgmBus;
    if (!ctx || !bus) return;
    const target = this.bgmEnabled && this.bgmOptions && !this.bgmPaused ? this.bgmVolume : 0;
    bus.gain.setTargetAtTime(target, ctx.currentTime, 0.06);
  }

  private ensureBgmLoop(): void {
    const ctx = this.context();
    if (!ctx || this.bgmPaused || !this.bgmOptions) return;
    this.bgmNextTime = ctx.currentTime + 0.05;
    if (this.bgmTimer !== null) {
      clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
    this.syncBgmBus();
    this.scheduleBgmWindow();
    if (typeof window !== 'undefined') {
      this.bgmTimer = window.setInterval(() => this.scheduleBgmWindow(), 100);
    }
  }

  private scheduleBgmWindow(): void {
    const ctx = this.ctx;
    const opts = this.bgmOptions;
    if (!ctx || !this.bgmBus || !opts || this.bgmPaused || ctx.state !== 'running') return;

    const horizon = ctx.currentTime + 0.24;
    if (this.bgmNextTime < ctx.currentTime - 0.15) {
      this.bgmNextTime = ctx.currentTime + 0.02;
    }
    while (this.bgmNextTime < horizon) {
      const stepDur = 60 / opts.bpm / 2; // 8th-note steps
      this.bgmStepDur = stepDur;
      this.scheduleBgmStep(this.bgmStep, this.bgmNextTime, stepDur, opts);
      this.bgmNextTime += stepDur;
      this.bgmStep++;
    }
  }

  private scheduleBgmStep(step: number, when: number, stepDur: number, opts: ActiveBgmOptions): void {
    if (this.bgmMetronome && this.shouldClickBgmStep(step, this.bgmMetronome)) {
      this.click(step % 8 === 0, when);
    }
    if (opts.theme) {
      this.scheduleThemedBgmStep(step, when, stepDur, opts, opts.theme);
      return;
    }
    if (opts.style === 'explore') {
      this.scheduleExploreStep(step, when, stepDur, opts.key);
      return;
    }

    const { key, style, intense, finishing } = opts;
    if (finishing) {
      this.scheduleFinishingTensionStep(step, when, stepDur, opts, opts.theme);
      return;
    }
    const stepInBar = step % 8;
    const barIndex = Math.floor(step / 8) % 4;
    const chordDeg = PROGRESSIONS[style][barIndex];

    // 1. Warm sustained pad chord at start of every bar + gentle half-bar breath
    if (stepInBar === 0 || stepInBar === 4) {
      const padLevel = (intense ? 0.036 : 0.028) * (stepInBar === 4 ? 0.72 : 1);
      const padDur = stepInBar === 0 ? stepDur * 7.6 : stepDur * 3.8;
      const intervals = stepInBar === 0 ? [0, 2, 4, 7] : [2, 4, 8];
      for (const iv of intervals) {
        const midi = fitRegister(degreeMidi(key, 3, chordDeg + iv), 48, 71);
        this.bgmNote(midiToFrequency(midi), when, padDur, padLevel, 'triangle', 640, 0.14, 'pad');
      }
    }

    // 2. Soft bass root/fifth pulse
    const bassBeat =
      stepInBar === 0 ||
      stepInBar === 4 ||
      (style !== 'practice' && stepInBar === 6) ||
      (style === 'boss' && intense && stepInBar === 2);
    if (bassBeat) {
      const degree = stepInBar === 4 ? chordDeg + 4 : stepInBar === 6 ? chordDeg + 2 : chordDeg;
      const bassMidi = fitRegister(degreeMidi(key, 2, degree), 36, 51);
      const bassDur = Math.max(0.14, stepDur * 1.45);
      const bassLevel = intense ? 0.13 : 0.1;
      this.bgmNote(midiToFrequency(bassMidi), when, bassDur, bassLevel, 'sine', 380, 0.015, 'bass');
    }

    // 3. Key-locked diatonic arpeggio pluck
    const playArp = style !== 'practice' || stepInBar % 2 === 0 || (intense && stepInBar === 5);
    if (playArp) {
      const pattern = style === 'practice' ? PRACTICE_ARP : BATTLE_ARP;
      const arpSlot = style === 'practice' ? Math.floor(stepInBar / 2) % pattern.length : stepInBar;
      const arpDeg = chordDeg + pattern[arpSlot];
      const arpMidi = fitRegister(degreeMidi(key, 4, arpDeg), 55, 76);
      const arpLevel = style === 'practice' ? 0.042 : intense ? 0.062 : 0.048;
      const cutoff = intense ? 1350 : 960;
      this.bgmNote(midiToFrequency(arpMidi), when, stepDur * 1.2, arpLevel, 'triangle', cutoff, 0.01, 'arp');
    }

    // 4. Subtle high octave sparkle when intense (Flow / Fury / Boss Phase 2)
    if (intense && (stepInBar === 0 || stepInBar === 4)) {
      const hiMidi = fitRegister(degreeMidi(key, 5, stepInBar === 0 ? chordDeg + 4 : chordDeg + 7), 72, 86);
      this.bgmNote(midiToFrequency(hiMidi), when, stepDur * 1.8, 0.024, 'sine', 1800, 0.02, 'lead');
    }
  }

  /** Warm, unhurried major-key menu accompaniment (I - IV - I - V with gentle add9 shimmer). */
  private scheduleExploreStep(step: number, when: number, stepDur: number, key: KeySignature): void {
    const stepInBar = step % 8;
    const barIndex = Math.floor(step / 8) % PROGRESSIONS.explore.length;
    const chordDeg = PROGRESSIONS.explore[barIndex];

    if (stepInBar === 0) {
      const intervals = chordDeg === 0 || chordDeg === 3 ? [0, 2, 4, 8] : [0, 2, 4, 6];
      const padDur = stepDur * 7.8;
      for (const iv of intervals) {
        const midi = fitRegister(degreeMidi(key, 3, chordDeg + iv), 48, 69);
        this.bgmNote(midiToFrequency(midi), when, padDur, 0.02, 'sine', 520, 0.22, 'pad');
      }
      const bassMidi = fitRegister(degreeMidi(key, 2, chordDeg), 36, 51);
      this.bgmNote(midiToFrequency(bassMidi), when, stepDur * 4.2, 0.075, 'sine', 340, 0.025, 'bass');
    }

    if (stepInBar % 2 === 0) {
      const slot = Math.floor(step / 2) % EXPLORE_ARP.length;
      const arpMidi = fitRegister(degreeMidi(key, 4, chordDeg + EXPLORE_ARP[slot]), 57, 79);
      this.bgmNote(midiToFrequency(arpMidi), when, stepDur * 2.1, 0.028, 'triangle', 780, 0.018, 'arp');
    }
  }

  /** Per-monster battle arrangement locked to the active fight KeySignature. */
  private scheduleThemedBgmStep(
    step: number,
    when: number,
    stepDur: number,
    opts: ActiveBgmOptions,
    theme: BgmTheme,
  ): void {
    const { key, style, intense, finishing } = opts;
    if (finishing) {
      this.scheduleFinishingTensionStep(step, when, stepDur, opts, opts.theme);
      return;
    }
    const stepInBar = step % 8;
    const barIndex = Math.floor(step / 8) % theme.progression.length;
    const chordDeg = theme.progression[barIndex];
    const octShift = (theme.octaveBias ?? 0) * 12;
    const harshPad = theme.padWave === 'sawtooth' || theme.padWave === 'square';
    const harshLead = theme.leadWave === 'sawtooth' || theme.leadWave === 'square';

    // 1. Sustained minor/modal ensemble pad + half-bar upper-voicing breath
    if (stepInBar === 0 || stepInBar === 4) {
      const intervals =
        stepInBar === 0
          ? intense || style === 'boss'
            ? [0, 2, 4, 7]
            : [0, 2, 4]
          : [2, 4, 6];
      const padLevel = (intense ? 0.032 : 0.024) * (harshPad ? 0.68 : 1) * (stepInBar === 4 ? 0.65 : 1);
      const padDur = stepInBar === 0 ? stepDur * 7.5 : stepDur * 3.8;
      const padAtk = theme.padAttack ?? 0.16;
      for (const iv of intervals) {
        const midi = fitRegister(degreeMidi(key, 3, chordDeg + iv) + octShift, 42, 72);
        this.bgmNote(midiToFrequency(midi), when, padDur, padLevel, theme.padWave, theme.padCutoff, padAtk, 'pad');
      }
    }

    // 2. Monster bass pattern
    const bassDeg = theme.bass[stepInBar % theme.bass.length];
    if (bassDeg !== null) {
      const bassLo = theme.octaveBias === -1 ? 31 : 34;
      const bassHi = theme.octaveBias === -1 ? 48 : 51;
      const bassMidi = fitRegister(degreeMidi(key, 2, chordDeg + bassDeg), bassLo, bassHi);
      const bassDur = Math.max(0.14, stepDur * 1.35);
      const harshBass = theme.bassWave === 'sawtooth' || theme.bassWave === 'square';
      const bassLevel = (intense ? 0.12 : 0.095) * (harshBass ? 0.65 : 1);
      const bassCutoff = theme.bassWave === 'sine' ? 360 : 540;
      this.bgmNote(midiToFrequency(bassMidi), when, bassDur, bassLevel, theme.bassWave, bassCutoff, 0.014, 'bass');
    }

    // 3. Monster ostinato / arpeggio figure
    const arpDeg = theme.arp[stepInBar % theme.arp.length];
    if (arpDeg !== null) {
      const arpMidi = fitRegister(degreeMidi(key, 4, chordDeg + arpDeg) + octShift, 50, 80);
      const arpLevel = (intense ? 0.056 : 0.044) * (harshLead ? 0.62 : 1);
      const arpDur = Math.max(0.09, stepDur * (theme.arpDecay ?? 1.15));
      const cutoff = theme.leadCutoff * (intense ? 1.25 : 1);
      this.bgmNote(midiToFrequency(arpMidi), when, arpDur, arpLevel, theme.leadWave, cutoff, 0.008, 'arp');
      if (theme.bellOvertone) {
        this.bgmNote(midiToFrequency(arpMidi + 12), when, arpDur * 1.15, arpLevel * 0.35, 'sine', 2400, 0.005, 'lead');
      }
    }

    // 4. Monster 2-bar signature motif
    if (theme.melody && theme.melody.length > 0) {
      const melDeg = theme.melody[step % theme.melody.length];
      if (melDeg !== null) {
        const melMidi = fitRegister(degreeMidi(key, 4, chordDeg + melDeg) + octShift, 58, 84);
        const melWave: OscillatorType = harshLead ? 'triangle' : 'sine';
        const melLevel = intense ? 0.048 : 0.038;
        this.bgmNote(
          midiToFrequency(melMidi),
          when,
          Math.max(0.14, stepDur * 1.75),
          melLevel,
          melWave,
          Math.max(840, theme.leadCutoff * 1.15),
          0.015,
          'lead',
        );
      }
    }

    // 5. Texture percussion + 4-bar phrase turnaround fill
    const perc = theme.percussion ?? 'none';
    const isTurnaround = barIndex % 4 === 3 && stepInBar >= 6;
    if (perc === 'tick') {
      if (stepInBar % 2 === 0 || (intense && stepInBar === 5) || isTurnaround) {
        this.bgmPerc(when, 'tick', intense ? 0.034 : 0.024);
      }
    } else if (perc === 'march') {
      if (stepInBar === 0 || stepInBar === 4) {
        this.bgmPerc(when, 'kick', intense ? 0.1 : 0.078);
      }
      if (stepInBar === 2 || stepInBar === 6 || isTurnaround) {
        this.bgmPerc(when, 'snare', intense ? 0.042 : 0.03);
      }
      if (stepInBar % 2 === 1) {
        this.bgmPerc(when, 'tick', intense ? 0.024 : 0.016);
      }
    } else if (perc === 'heavy') {
      if (stepInBar === 0 || stepInBar === 3 || stepInBar === 4 || (intense && stepInBar === 6)) {
        this.bgmPerc(when, 'kick', intense ? 0.115 : 0.09);
      }
      if (stepInBar === 4 || stepInBar === 6 || isTurnaround) {
        this.bgmPerc(when, 'snare', intense ? 0.046 : 0.034);
      }
      if (stepInBar % 2 === 1) {
        this.bgmPerc(when, 'tick', intense ? 0.022 : 0.014);
      }
    }

    // 6. Intense high glint (Boss Phase 2 / tempo ramp)
    if (intense && (stepInBar === 0 || (!theme.melody && stepInBar === 4))) {
      const hiMidi = fitRegister(degreeMidi(key, 5, stepInBar === 0 ? chordDeg + 4 : chordDeg + 7), 72, 86);
      this.bgmNote(midiToFrequency(hiMidi), when, stepDur * 1.6, theme.melody ? 0.018 : 0.024, 'sine', 1600, 0.02);
    }
  }

  /**
   * Dominant (V7) cadential tension pedal played while a monster is at 1 HP awaiting
   * the player's Finishing Blow. Rises through the leading tone every bar so hitting
   * the Tonic/Relative-Minor finishing chord produces a true harmonic resolution.
   */
  private scheduleFinishingTensionStep(
    step: number,
    when: number,
    stepDur: number,
    opts: ActiveBgmOptions,
    theme?: BgmTheme,
  ): void {
    const { key } = opts;
    const stepInBar = step % 8;
    const dominantDeg = 4; // V in the active key signature
    const padWave: OscillatorType = theme?.padWave ?? 'sawtooth';
    const leadWave: OscillatorType = theme?.leadWave ?? 'triangle';
    const harshPad = padWave === 'sawtooth' || padWave === 'square';

    // 1. Half-bar swelling V7 / Vsus4 -> V7 dominant tension pad
    if (stepInBar === 0 || stepInBar === 4) {
      const intervals = stepInBar === 0 ? [0, 3, 4, 6] : [0, 2, 4, 6]; // V7sus4 -> V7
      const padLevel = 0.036 * (harshPad ? 0.7 : 1);
      const padCutoff = Math.max(920, (theme?.padCutoff ?? 680) * 1.35);
      for (const iv of intervals) {
        const midi = fitRegister(degreeMidi(key, 3, dominantDeg + iv), 46, 72);
        this.bgmNote(midiToFrequency(midi), when, stepDur * 3.9, padLevel, padWave, padCutoff, 0.09);
      }
    }

    // 2. Urgent 8th-note dominant pedal bass climbing through VI -> VII (leading tone) at bar end
    const bassClimbing = [0, 0, 0, 0, 0, 0, 1, 2]; // relative to V: V..V -> VI -> VII
    const bassMidi = fitRegister(degreeMidi(key, 2, dominantDeg + bassClimbing[stepInBar]), 35, 52);
    this.bgmNote(
      midiToFrequency(bassMidi),
      when,
      Math.max(0.11, stepDur * 0.92),
      0.125,
      'sawtooth',
      540 + stepInBar * 35,
      0.01,
    );

    // 3. Rising dominant arpeggio ascending toward the leading tone (degree 6 = 3rd of V)
    const tensionArp = [0, 2, 4, 6, 2, 4, 6, 7];
    const arpMidi = fitRegister(degreeMidi(key, 4, dominantDeg + tensionArp[stepInBar]), 55, 83);
    const arpCutoff = Math.max(1350, (theme?.leadCutoff ?? 1100) * 1.3) + stepInBar * 80;
    this.bgmNote(midiToFrequency(arpMidi), when, stepDur * 1.05, 0.056, leadWave, arpCutoff, 0.006);

    // 4. High leading-tone bell shimmer on beats 3 and 4
    if (stepInBar === 4 || stepInBar === 6 || stepInBar === 7) {
      const leadToneMidi = fitRegister(degreeMidi(key, 5, dominantDeg + (stepInBar === 7 ? 2 : 6)), 72, 88);
      this.bgmNote(midiToFrequency(leadToneMidi), when, stepDur * 1.4, 0.026, 'sine', 2200, 0.008);
    }

    // 5. Heartbeat timpani kick + off-beat tick
    if (stepInBar % 2 === 0) {
      this.bgmPerc(when, 'kick', stepInBar === 0 || stepInBar === 4 ? 0.115 : 0.085);
    } else {
      this.bgmPerc(when, 'tick', 0.032);
    }
  }

  private bgmPerc(start: number, kind: 'kick' | 'tick' | 'snare', level: number): void {
    const ctx = this.ctx;
    const bus = this.bgmBus;
    if (!ctx || !bus) return;
    if (kind === 'kick') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(125, start);
      osc.frequency.exponentialRampToValueAtTime(42, start + 0.095);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(level, start + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0004, start + 0.14);
      osc.connect(gain).connect(bus);
      osc.start(start);
      osc.stop(start + 0.16);

      // Subtle beater click transient for drum definition
      const clickOsc = ctx.createOscillator();
      const clickGain = ctx.createGain();
      clickOsc.type = 'triangle';
      clickOsc.frequency.setValueAtTime(310, start);
      clickOsc.frequency.exponentialRampToValueAtTime(85, start + 0.024);
      clickGain.gain.setValueAtTime(level * 0.35, start);
      clickGain.gain.exponentialRampToValueAtTime(0.0004, start + 0.028);
      clickOsc.connect(clickGain).connect(bus);
      clickOsc.start(start);
      clickOsc.stop(start + 0.032);
      return;
    }

    if (kind === 'snare') {
      // Tuned drum-shell body layered under snare wires
      const bodyOsc = ctx.createOscillator();
      const bodyGain = ctx.createGain();
      bodyOsc.type = 'triangle';
      bodyOsc.frequency.setValueAtTime(190, start);
      bodyOsc.frequency.exponentialRampToValueAtTime(112, start + 0.065);
      bodyGain.gain.setValueAtTime(level * 0.55, start);
      bodyGain.gain.exponentialRampToValueAtTime(0.0004, start + 0.075);
      bodyOsc.connect(bodyGain).connect(bus);
      bodyOsc.start(start);
      bodyOsc.stop(start + 0.085);
    }

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer();
    const filter = ctx.createBiquadFilter();
    filter.type = kind === 'tick' ? 'highpass' : 'bandpass';
    filter.frequency.setValueAtTime(kind === 'tick' ? 2800 : 1550, start);
    const dur = kind === 'tick' ? 0.032 : 0.095;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(level, start + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0004, start + dur);
    src.connect(filter).connect(gain).connect(bus);
    src.start(start);
    src.stop(start + dur + 0.02);
  }

  private bgmNote(
    freq: number,
    start: number,
    duration: number,
    level: number,
    type: OscillatorType,
    cutoff: number,
    attack: number,
    role: 'pad' | 'bass' | 'arp' | 'lead' = 'arp',
  ): void {
    const ctx = this.ctx;
    const bus = this.bgmBus;
    if (!ctx || !bus) return;
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    filter.type = 'lowpass';
    const atkEnd = start + Math.min(attack, duration * 0.4);
    if (role === 'pad') {
      filter.Q.setValueAtTime(1.05, start);
      filter.frequency.setValueAtTime(Math.max(180, cutoff * 0.72), start);
      filter.frequency.linearRampToValueAtTime(cutoff * 1.32, start + duration * 0.45);
      filter.frequency.exponentialRampToValueAtTime(Math.max(180, cutoff * 0.82), start + duration);
    } else {
      filter.Q.setValueAtTime(role === 'bass' ? 1.45 : 1.2, start);
      filter.frequency.setValueAtTime(Math.min(8500, cutoff * 2.35), start);
      filter.frequency.exponentialRampToValueAtTime(Math.max(160, cutoff), start + Math.min(0.11, duration * 0.55));
    }

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(level, atkEnd);
    gain.gain.exponentialRampToValueAtTime(0.0004, start + duration);
    filter.connect(gain).connect(bus);

    // Primary voice oscillator
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    osc.connect(filter);
    osc.start(start);
    osc.stop(start + duration + 0.04);

    // Layered ensemble voices (unison chorus / sub-bass / harmonic overtone)
    const layers: [OscillatorType, number, number][] =
      role === 'pad'
        ? [
            [type === 'sine' ? 'triangle' : type, 1.0032, 0.52],
            ['sine', 2.0, 0.2],
          ]
        : role === 'bass'
          ? [['sine', 1.0, 0.62]]
          : [
              ['triangle', 1.0022, 0.42],
              ['sine', 2.0, 0.16],
            ];
    for (const [lType, ratio, lGain] of layers) {
      const lOsc = ctx.createOscillator();
      const lNode = ctx.createGain();
      lOsc.type = lType;
      lOsc.frequency.setValueAtTime(freq * ratio, start);
      lNode.gain.setValueAtTime(lGain, start);
      lOsc.connect(lNode).connect(filter);
      lOsc.start(start);
      lOsc.stop(start + duration + 0.04);
    }
  }

  private context(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (typeof AudioContext === 'undefined') return null;
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    const compressor = this.ctx.createDynamicsCompressor();
    compressor.threshold.value = -12;
    this.master.connect(compressor).connect(this.ctx.destination);
    this.bgmBus = this.ctx.createGain();
    this.bgmBus.gain.value = this.bgmEnabled && this.bgmOptions && !this.bgmPaused ? this.bgmVolume : 0;
    this.bgmBus.connect(this.master);

    // Build a warm multi-tap concert-hall reverb send bus when DelayNode is available
    const maybeDelayCtx = this.ctx as AudioContext & { createDelay?: (maxDelayTime?: number) => DelayNode };
    if (typeof maybeDelayCtx.createDelay === 'function') {
      const send = this.ctx.createGain();
      send.gain.value = 0.22;
      this.reverbSend = send;
      this.bgmBus.connect(send);
      for (const [delaySec, fbGain, dampHz] of [
        [0.037, 0.34, 2400],
        [0.053, 0.3, 2100],
        [0.079, 0.26, 1800],
      ] as const) {
        const dNode = maybeDelayCtx.createDelay(0.2);
        dNode.delayTime.value = delaySec;
        const fb = this.ctx.createGain();
        fb.gain.value = fbGain;
        const damp = this.ctx.createBiquadFilter();
        damp.type = 'lowpass';
        damp.frequency.value = dampHz;
        send.connect(dNode);
        dNode.connect(damp);
        damp.connect(fb);
        fb.connect(dNode);
        damp.connect(this.master);
      }
    }
    return this.ctx;
  }

  get isSustainDown(): boolean {
    return this.sustainDown;
  }

  get activeVoiceCount(): number {
    return this.voices.size;
  }

  setSustain(down: boolean): void {
    if (this.sustainDown === down) return;
    this.sustainDown = down;
    if (!down) {
      const toRelease = [...this.sustained];
      this.sustained.clear();
      for (const midi of toRelease) {
        this.releaseVoice(midi, 0.28);
      }
    }
  }

  noteOn(midi: number, velocity: number): void {
    const ctx = this.context();
    if (!ctx || !this.master) return;
    this.releaseVoice(midi, 0.025);
    const now = ctx.currentTime;
    const frequency = midiToFrequency(midi);
    const vel = Math.max(0.08, Math.min(1, velocity));

    const gain = ctx.createGain();
    const peak = 0.1 + vel * 0.24;
    const decay = 1.4 + Math.max(0, (76 - midi) / 18);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(peak * 0.42, now + 0.14);
    gain.gain.exponentialRampToValueAtTime(peak * 0.18, now + 0.65);
    gain.gain.exponentialRampToValueAtTime(0.0006, now + decay + 1.8);

    const brightness = 0.45 + vel * 0.85;
    const cutStart = Math.min(14000, Math.max(800, frequency * (5 + 6 * brightness)));
    const cutSustain = Math.min(7000, Math.max(350, frequency * (1.8 + 1.6 * brightness)));
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 0.7;
    filter.frequency.setValueAtTime(cutStart, now);
    filter.frequency.exponentialRampToValueAtTime(cutSustain, now + 0.28);
    filter.frequency.exponentialRampToValueAtTime(Math.max(220, cutSustain * 0.55), now + decay + 1.2);
    filter.connect(gain).connect(this.master);
    if (this.reverbSend) gain.connect(this.reverbSend);

    const partials: [OscillatorType, number, number, number][] = [
      ['triangle', 1, 0.88, -1.8],
      ['sine', 1, 0.55, 1.8],
      ['sine', 2.001, 0.36, 0],
      ['sine', 3.003, 0.14, 0],
      ['sine', 4.008, 0.06, 0],
      ['sine', 5.015, 0.028, 0],
      ['sine', 6.025, 0.012, 0],
    ];
    const oscillators = partials.map(([type, ratio, level, detune]) => {
      const osc = ctx.createOscillator();
      const partialGain = ctx.createGain();
      osc.type = type;
      osc.frequency.value = frequency * ratio;
      if (detune !== 0) osc.detune.value = detune;
      partialGain.gain.value = level;
      osc.connect(partialGain).connect(filter);
      osc.start(now);
      osc.stop(now + decay + 1.9);
      return osc;
    });

    // Subtle 14ms felt-hammer strike transient
    const hammer = ctx.createBufferSource();
    hammer.buffer = this.noiseBuffer();
    const hammerFilter = ctx.createBiquadFilter();
    hammerFilter.type = 'bandpass';
    hammerFilter.frequency.value = Math.min(4500, Math.max(450, frequency * 2.4));
    hammerFilter.Q.value = 1.4;
    const hammerGain = ctx.createGain();
    hammerGain.gain.setValueAtTime(0.018 + vel * 0.032, now);
    hammerGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.016);
    hammer.connect(hammerFilter).connect(hammerGain).connect(this.master);
    hammer.start(now);
    hammer.stop(now + 0.02);

    this.voices.set(midi, { gain, oscillators });
  }

  noteOff(midi: number, release = 0.25): void {
    if (this.sustainDown && this.voices.has(midi)) {
      this.sustained.add(midi);
      return;
    }
    this.releaseVoice(midi, release);
  }

  private releaseVoice(midi: number, release: number): void {
    const voice = this.voices.get(midi);
    if (!voice || !this.ctx) return;
    this.voices.delete(midi);
    this.sustained.delete(midi);
    const now = this.ctx.currentTime;
    voice.gain.gain.cancelScheduledValues(now);
    voice.gain.gain.setTargetAtTime(0, now, release / 3);
    for (const osc of voice.oscillators) {
      try {
        osc.stop(now + release + 0.1);
      } catch {
        // already stopped
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Sound effects
  // ---------------------------------------------------------------------------

  private tone(frequency: number, start: number, duration: number, level: number, type: OscillatorType = 'sine'): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(level, start + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0005, start + duration);
    osc.connect(gain).connect(this.master);
    osc.start(start);
    osc.stop(start + duration + 0.05);
  }

  private sfx(): number | null {
    if (!this.sfxEnabled) return null;
    const ctx = this.context();
    return ctx ? ctx.currentTime : null;
  }

  click(accent: boolean, when?: number): void {
    if (when !== undefined) {
      if (!this.sfxEnabled || !this.ctx || !this.master) return;
      this.tone(accent ? 1760 : 1175, when, 0.05, accent ? 0.28 : 0.16, 'square');
      return;
    }
    const now = this.sfx();
    if (now === null) return;
    this.tone(accent ? 1760 : 1175, now, 0.05, accent ? 0.28 : 0.16, 'square');
  }

  /** A soft ping that climbs with the combo — subtle, but you start chasing it. */
  hit(judgment: HitJudgment, combo: number): void {
    const now = this.sfx();
    if (now === null) return;
    const climb = Math.pow(2, Math.min(combo, 36) / 72);
    const base = judgment === 'perfect' ? 1568 : judgment === 'great' ? 1319 : 1047;
    this.tone(base * climb, now, 0.09, 0.05);
    if (judgment === 'perfect') this.tone(base * climb * 1.5, now + 0.03, 0.08, 0.03);
  }

  wrong(): void {
    const now = this.sfx();
    if (now === null || !this.ctx || !this.master) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(70, now + 0.18);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.2);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 600;
    osc.connect(filter).connect(gain).connect(this.master);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  miss(): void {
    const now = this.sfx();
    if (now === null || !this.ctx || !this.master) return;
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer();
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 300;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.3, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(now);
    source.stop(now + 0.3);
  }

  milestone(): void {
    const now = this.sfx();
    if (now === null) return;
    [1047, 1319, 1568, 2093].forEach((f, i) => this.tone(f, now + i * 0.06, 0.25, 0.06));
  }

  flowReady(): void {
    const now = this.sfx();
    if (now === null) return;
    this.tone(880, now, 0.3, 0.05, 'triangle');
    this.tone(1320, now + 0.08, 0.35, 0.05, 'triangle');
  }

  flowStart(): void {
    const now = this.sfx();
    if (now === null || !this.ctx || !this.master) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.5);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(400, now);
    filter.frequency.exponentialRampToValueAtTime(6000, now + 0.5);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.07, now + 0.3);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.8);
    osc.connect(filter).connect(gain).connect(this.master);
    osc.start(now);
    osc.stop(now + 0.85);
    [1568, 2093, 2637].forEach((f, i) => this.tone(f, now + 0.35 + i * 0.05, 0.4, 0.04));
  }

  levelUp(): void {
    const now = this.sfx();
    if (now === null) return;
    [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.tone(f, now + i * 0.09, 0.3, 0.07, 'triangle'));
  }

  star(index: number): void {
    const now = this.sfx();
    if (now === null) return;
    const f = [1319, 1568, 2093][Math.min(2, index)];
    this.tone(f, now, 0.35, 0.07, 'triangle');
    this.tone(f * 2, now + 0.02, 0.25, 0.03);
  }

  swordHit(crit: boolean): void {
    const now = this.sfx();
    if (now === null || !this.ctx || !this.master) return;
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer();
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = crit ? 2800 : 1800;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(crit ? 0.16 : 0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(now);
    source.stop(now + 0.1);
    this.tone(crit ? 1047 : 740, now, 0.08, crit ? 0.07 : 0.04, 'triangle');
    if (crit) this.tone(1568, now + 0.03, 0.1, 0.06, 'triangle');
  }

  monsterAttack(): void {
    const now = this.sfx();
    if (now === null || !this.ctx || !this.master) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(55, now + 0.24);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.26);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 480;
    osc.connect(filter).connect(gain).connect(this.master);
    osc.start(now);
    osc.stop(now + 0.28);

    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer();
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.22, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    source.connect(filter).connect(nGain).connect(this.master);
    source.start(now);
    source.stop(now + 0.2);
  }

  monsterWindup(): void {
    const now = this.sfx();
    if (now === null || !this.ctx || !this.master) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(440, now + 0.28);
    gain.gain.setValueAtTime(0.035, now);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.3);
    osc.connect(gain).connect(this.master);
    osc.start(now);
    osc.stop(now + 0.32);
  }

  monsterDie(): void {
    const now = this.sfx();
    if (now === null) return;
    [523, 440, 349, 262].forEach((f, i) => this.tone(f, now + i * 0.08, 0.22, 0.06, 'sawtooth'));
  }

  heal(): void {
    const now = this.sfx();
    if (now === null) return;
    this.tone(659, now, 0.16, 0.05, 'triangle');
    this.tone(988, now + 0.08, 0.22, 0.06, 'triangle');
  }

  fury(): void {
    const now = this.sfx();
    if (now === null) return;
    [440, 554, 659, 880].forEach((f, i) => this.tone(f, now + i * 0.04, 0.35, 0.06, 'triangle'));
  }

  shieldBlock(): void {
    const now = this.sfx();
    if (now === null) return;
    this.tone(1175, now, 0.14, 0.055, 'triangle');
    this.tone(1760, now + 0.03, 0.16, 0.04, 'sine');
  }

  monsterBuff(): void {
    const now = this.sfx();
    if (now === null) return;
    [220, 262, 330].forEach((f, i) => this.tone(f, now + i * 0.07, 0.24, 0.055, 'sawtooth'));
  }

  bossPhase2(): void {
    const now = this.sfx();
    if (now === null) return;
    this.tone(147, now, 0.45, 0.08, 'sawtooth');
    this.tone(220, now + 0.04, 0.45, 0.07, 'sawtooth');
    [587, 880, 1175].forEach((f, i) => this.tone(f, now + 0.12 + i * 0.06, 0.35, 0.045, 'triangle'));
  }

  /**
   * Played when the monster casts a Finishing Note from the right edge of the staff:
   * a rising dominant horn swell followed by a crystalline chime preview of the chord.
   */
  finishingCast(key: KeySignature, notes?: readonly number[]): void {
    const now = this.sfx();
    if (now === null || !this.ctx || !this.master) return;
    const domLow = fitRegister(degreeMidi(key, 2, 4), 38, 52);
    const domHigh = domLow + 12;

    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(midiToFrequency(domLow), now);
    osc.frequency.exponentialRampToValueAtTime(midiToFrequency(domHigh), now + 0.32);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(360, now);
    filter.frequency.exponentialRampToValueAtTime(3200, now + 0.32);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.075, now + 0.18);
    gain.gain.exponentialRampToValueAtTime(0.0006, now + 0.45);
    osc.connect(filter).connect(gain).connect(this.master);
    osc.start(now);
    osc.stop(now + 0.48);

    const preview =
      notes && notes.length > 0
        ? notes
        : [degreeMidi(key, 4, 0), degreeMidi(key, 4, 2), degreeMidi(key, 4, 4)];
    preview.forEach((m, i) => {
      const f = midiToFrequency(fitRegister(m, 58, 84));
      this.tone(f, now + 0.08 + i * 0.055, 0.38, 0.055, 'triangle');
      this.tone(f * 2, now + 0.09 + i * 0.055, 0.26, 0.025, 'sine');
    });
  }

  /**
   * Grand Tonic cadential resolution played when the player strikes the Finishing Note,
   * resolving the BGM's Dominant (V7) tension into the final chord.
   */
  finishingResolve(key: KeySignature, notes?: readonly number[]): void {
    const now = this.sfx();
    if (now === null) return;
    this.swordHit(true);
    const bassTonic = fitRegister(degreeMidi(key, 2, 0), 36, 48);
    this.tone(midiToFrequency(bassTonic), now, 0.85, 0.11, 'triangle');
    this.tone(midiToFrequency(bassTonic + 12), now + 0.01, 0.75, 0.075, 'sine');

    const chord =
      notes && notes.length > 0
        ? notes
        : [degreeMidi(key, 4, 0), degreeMidi(key, 4, 2), degreeMidi(key, 4, 4)];
    chord.forEach((m, i) => {
      const freq = midiToFrequency(m);
      this.tone(freq, now + 0.02, 0.75, 0.065, 'triangle');
      this.tone(freq * 2, now + 0.05 + i * 0.045, 0.55, 0.038, 'sine');
    });
    const highTonic = fitRegister(degreeMidi(key, 5, 0), 72, 86);
    this.tone(midiToFrequency(highTonic), now + 0.18, 0.65, 0.055, 'sine');
  }

  /** Unresolved dominant recoil cue when a finishing note passes unplayed. */
  finishingMiss(key?: KeySignature): void {
    const now = this.sfx();
    if (now === null) return;
    const base = key ? fitRegister(degreeMidi(key, 3, 6), 52, 66) : 59;
    this.tone(midiToFrequency(base), now, 0.24, 0.065, 'sawtooth');
    this.tone(midiToFrequency(base - 6), now + 0.07, 0.28, 0.065, 'sawtooth');
  }

  private noiseBuffer(): AudioBuffer {
    if (this.noise) return this.noise;
    const ctx = this.ctx!;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 0.3, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noise = buffer;
    return buffer;
  }
}
