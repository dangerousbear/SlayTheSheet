import type { InputHub } from './inputHub';

/** Physical key codes (layout independent) laid out like a piano: A = C, W = C♯, S = D, ... */
const KEY_OFFSETS: Record<string, number> = {
  KeyA: 0,
  KeyW: 1,
  KeyS: 2,
  KeyE: 3,
  KeyD: 4,
  KeyF: 5,
  KeyT: 6,
  KeyG: 7,
  KeyY: 8,
  KeyH: 9,
  KeyU: 10,
  KeyJ: 11,
  KeyK: 12,
  KeyO: 13,
  KeyL: 14,
  KeyP: 15,
  Semicolon: 16,
  Quote: 17,
};

export const KEYBOARD_HELP = 'A W S E D F T G Y H U J K O L P = piano keys · Z / X = octave down / up · Space = Flow · Esc = pause';

/** Lets people without a MIDI keyboard play with the computer keyboard. */
export class ComputerKeyboard {
  /** MIDI number of the note on the A key. */
  baseNote = 60;
  onOctaveChange: ((baseNote: number) => void) | null = null;
  private readonly down = new Map<string, number>();

  constructor(
    private readonly hub: InputHub,
    private readonly isActive: () => boolean,
  ) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.releaseAll);
  }

  setBaseOctave(octave: number): void {
    this.baseNote = Math.min(96, Math.max(24, (octave + 1) * 12));
    this.onOctaveChange?.(this.baseNote);
  }

  get octave(): number {
    return this.baseNote / 12 - 1;
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (!this.isActive() || isTyping(event) || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'Escape') {
      this.hub.action('pause');
      return;
    }
    if (event.code === 'Space') {
      event.preventDefault();
      if (!event.repeat) this.hub.pedal(true, 'keyboard');
      return;
    }
    if (event.code === 'KeyZ' || event.code === 'KeyX') {
      if (!event.repeat) this.setBaseOctave(this.octave + (event.code === 'KeyZ' ? -1 : 1));
      return;
    }
    const offset = KEY_OFFSETS[event.code];
    if (offset === undefined) return;
    event.preventDefault();
    if (event.repeat || this.down.has(event.code)) return;
    const midi = this.baseNote + offset;
    this.down.set(event.code, midi);
    this.hub.noteOn(midi, 0.8, 'keyboard');
  };

  private readonly onKeyUp = (event: KeyboardEvent): void => {
    if (event.code === 'Space') {
      this.hub.pedal(false, 'keyboard');
      return;
    }
    const midi = this.down.get(event.code);
    if (midi === undefined) return;
    this.down.delete(event.code);
    this.hub.noteOff(midi, 'keyboard');
  };

  private readonly releaseAll = (): void => {
    for (const midi of this.down.values()) this.hub.noteOff(midi, 'keyboard');
    this.down.clear();
    this.hub.pedal(false, 'keyboard');
  };
}

function isTyping(event: KeyboardEvent): boolean {
  const target = event.target as HTMLElement | null;
  if (!target) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}
