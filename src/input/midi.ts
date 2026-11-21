import type { InputHub } from './inputHub';

export type MidiStatus = 'pending' | 'unsupported' | 'denied' | 'ready';

/** Listens to every connected MIDI input, including devices plugged in later. */
export class MidiManager {
  status: MidiStatus = 'pending';
  devices: string[] = [];
  onChange: (() => void) | null = null;
  private access: MIDIAccess | null = null;
  private initPromise: Promise<void> | null = null;

  constructor(private readonly hub: InputHub) {}

  get connected(): boolean {
    return this.devices.length > 0;
  }

  async init(): Promise<void> {
    if (this.access) return;
    if (this.initPromise) return this.initPromise;
    if (typeof navigator === 'undefined' || !('requestMIDIAccess' in navigator)) {
      this.setStatus('unsupported');
      return;
    }
    this.initPromise = (async () => {
      try {
        this.access = await navigator.requestMIDIAccess({ sysex: false });
        this.access.onstatechange = () => this.attach();
        this.status = 'ready';
        this.attach();
      } catch {
        this.setStatus('denied');
      } finally {
        this.initPromise = null;
      }
    })();
    return this.initPromise;
  }

  async retry(): Promise<boolean> {
    if (this.access) {
      this.attach();
      return this.connected;
    }
    await this.init();
    return this.connected;
  }

  private setStatus(status: MidiStatus): void {
    this.status = status;
    this.onChange?.();
  }

  private attach(): void {
    if (!this.access) return;
    const devices: string[] = [];
    for (const input of this.access.inputs.values()) {
      input.onmidimessage = (event) => this.handleMessage(event);
      if (input.state === 'connected') devices.push(input.name || 'MIDI keyboard');
    }
    this.devices = devices;
    this.onChange?.();
  }

  private handleMessage(event: MIDIMessageEvent): void {
    const data = event.data;
    if (!data || data.length < 2) return;
    const command = data[0] & 0xf0;
    const value = data.length > 2 ? data[2] : 0;
    if (command === 0x90 && value > 0) this.hub.noteOn(data[1], value / 127, 'midi');
    else if (command === 0x80 || command === 0x90) this.hub.noteOff(data[1], 'midi');
    else if (command === 0xb0 && data[1] === 64) this.hub.pedal(value >= 64, 'midi');
  }
}
