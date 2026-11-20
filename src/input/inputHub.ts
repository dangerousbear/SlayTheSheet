export type InputSource = 'midi' | 'keyboard' | 'pointer';

export interface NoteInput {
  midi: number;
  velocity: number;
  source: InputSource;
}

export interface InputListener {
  noteOn?(input: NoteInput): void;
  noteOff?(input: NoteInput): void;
  /** Sustain pedal (MIDI CC64) or the space bar. */
  pedal?(down: boolean, source: InputSource): void;
  action?(name: 'pause'): void;
}

/** Merges MIDI, computer keyboard and on-screen piano input into one stream. */
export class InputHub {
  readonly held = new Map<number, InputSource>();
  lastSource: InputSource | null = null;
  private readonly listeners = new Set<InputListener>();
  private pedalDown = false;

  subscribe(listener: InputListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  noteOn(midi: number, velocity: number, source: InputSource): void {
    this.held.set(midi, source);
    this.lastSource = source;
    for (const l of this.listeners) l.noteOn?.({ midi, velocity, source });
  }

  noteOff(midi: number, source: InputSource): void {
    if (!this.held.has(midi)) return;
    this.held.delete(midi);
    for (const l of this.listeners) l.noteOff?.({ midi, velocity: 0, source });
  }

  pedal(down: boolean, source: InputSource): void {
    if (down === this.pedalDown) return;
    this.pedalDown = down;
    for (const l of this.listeners) l.pedal?.(down, source);
  }

  action(name: 'pause'): void {
    for (const l of this.listeners) l.action?.(name);
  }

  releaseAll(): void {
    for (const [midi, source] of [...this.held]) this.noteOff(midi, source);
  }
}
