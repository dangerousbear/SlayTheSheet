import type { HitJudgment } from '../game/session';

interface Voice {
  gain: GainNode;
  oscillators: OscillatorNode[];
}

function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Tiny Web Audio synth: a soft piano-like voice for played notes plus game sound effects. */
export class AudioEngine {
  volume = 0.7;
  sfxEnabled = true;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private readonly voices = new Map<number, Voice>();
  private noise: AudioBuffer | null = null;

  /** Must be called from a user gesture (click / key press) to satisfy autoplay rules. */
  unlock(): void {
    const ctx = this.context();
    if (ctx && ctx.state === 'suspended') void ctx.resume();
  }

  setVolume(volume: number): void {
    this.volume = volume;
    if (this.master) this.master.gain.value = volume;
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
    return this.ctx;
  }

  noteOn(midi: number, velocity: number): void {
    const ctx = this.context();
    if (!ctx || !this.master) return;
    this.noteOff(midi, 0.02);
    const now = ctx.currentTime;
    const frequency = midiToFrequency(midi);
    const gain = ctx.createGain();
    const peak = 0.12 + velocity * 0.22;
    const decay = 1.2 + Math.max(0, (72 - midi) / 24);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(peak * 0.35, now + 0.25);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + decay + 1.5);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(12000, frequency * 8), now);
    filter.frequency.exponentialRampToValueAtTime(Math.min(8000, frequency * 3), now + 0.4);
    filter.connect(gain).connect(this.master);
    const partials: [OscillatorType, number, number][] = [
      ['triangle', 1, 1],
      ['sine', 2, 0.35],
      ['sine', 3, 0.12],
      ['sine', 4.01, 0.05],
    ];
    const oscillators = partials.map(([type, ratio, level]) => {
      const osc = ctx.createOscillator();
      const partialGain = ctx.createGain();
      osc.type = type;
      osc.frequency.value = frequency * ratio;
      partialGain.gain.value = level;
      osc.connect(partialGain).connect(filter);
      osc.start(now);
      osc.stop(now + decay + 1.6);
      return osc;
    });
    this.voices.set(midi, { gain, oscillators });
  }

  noteOff(midi: number, release = 0.25): void {
    const voice = this.voices.get(midi);
    if (!voice || !this.ctx) return;
    this.voices.delete(midi);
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

  click(accent: boolean): void {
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
