import { type DifficultySettings, cloneSettings } from './difficulty';
import { midiLabel, pitchFromDiatonic, pitchToMidi } from './theory';

export type KeyboardSizeId = 'auto' | '88' | '76' | '61' | '49' | '37' | '25' | 'custom';

export interface KeyboardPreset {
  readonly id: Exclude<KeyboardSizeId, 'auto' | 'custom'>;
  readonly keys: number;
  readonly name: string;
  readonly range: [number, number];
}

export const KEYBOARD_PRESETS: readonly KeyboardPreset[] = [
  { id: '88', keys: 88, name: '88 keys (A0–C8)', range: [21, 108] },
  { id: '76', keys: 76, name: '76 keys (E1–G7)', range: [28, 103] },
  { id: '61', keys: 61, name: '61 keys (C2–C7)', range: [36, 96] },
  { id: '49', keys: 49, name: '49 keys (C2–C6)', range: [36, 84] },
  { id: '37', keys: 37, name: '37 keys (C3–C6)', range: [48, 84] },
  { id: '25', keys: 25, name: '25 keys (C3–C5)', range: [48, 72] },
];

export const DEFAULT_KEYBOARD_RANGE: [number, number] = [36, 96];

export function keyboardPresetById(id: Exclude<KeyboardSizeId, 'auto' | 'custom'>): KeyboardPreset {
  return KEYBOARD_PRESETS.find((p) => p.id === id) ?? KEYBOARD_PRESETS[2];
}

export function normalizeKeyboardRange(range: readonly [number, number]): [number, number] {
  const rawLo = Math.round(Number.isFinite(range[0]) ? range[0] : DEFAULT_KEYBOARD_RANGE[0]);
  const rawHi = Math.round(Number.isFinite(range[1]) ? range[1] : DEFAULT_KEYBOARD_RANGE[1]);
  let lo = Math.max(21, Math.min(96, Math.min(rawLo, rawHi)));
  let hi = Math.min(108, Math.max(lo + 12, Math.max(rawLo, rawHi)));
  if (hi - lo < 12) lo = Math.max(21, hi - 12);
  return [lo, hi];
}

/** Infers physical key range from connected MIDI device model names (e.g. "Keystation 61 MK3"). */
export function detectKeyboardPreset(deviceNames: readonly string[]): KeyboardPreset | null {
  const joined = deviceNames.join(' ').toLowerCase();
  if (!joined.trim()) return null;

  const special: Array<[RegExp, KeyboardPreset]> = [
    [/(?:^|[^0-9])88(?=[^0-9]|$)/, keyboardPresetById('88')],
    [/(?:^|[^0-9])76(?=[^0-9]|$)/, keyboardPresetById('76')],
    [/(?:^|[^0-9])73(?=[^0-9]|$)/, { id: '76', keys: 73, name: '73 keys (E1–E7)', range: [28, 100] }],
    [/(?:^|[^0-9])61(?=[^0-9]|$)/, keyboardPresetById('61')],
    [/(?:^|[^0-9])49(?=[^0-9]|$)/, keyboardPresetById('49')],
    [/(?:^|[^0-9])37(?=[^0-9]|$)/, keyboardPresetById('37')],
    [/(?:^|[^0-9])32(?=[^0-9]|$)/, { id: '25', keys: 32, name: '32 keys (F2–C5)', range: [41, 72] }],
    [/(?:^|[^0-9])25(?=[^0-9]|$)/, keyboardPresetById('25')],
  ];
  for (const [pattern, preset] of special) {
    if (pattern.test(joined)) return preset;
  }
  if (/\b(?:mini|micro|nano)\b/.test(joined)) return keyboardPresetById('25');
  return null;
}

export interface ResolvedKeyboardRange {
  range: [number, number];
  keys: number;
  label: string;
  autoDetected: boolean;
  matchedDevice: string | null;
}

export function resolveKeyboardRange(
  sizing: KeyboardSizeId,
  customRange: readonly [number, number],
  deviceNames: readonly string[],
): ResolvedKeyboardRange {
  if (sizing === 'auto') {
    const matched = detectKeyboardPreset(deviceNames);
    if (matched) {
      return {
        range: [...matched.range] as [number, number],
        keys: matched.keys,
        label: `${matched.name} · Auto-detected`,
        autoDetected: true,
        matchedDevice: deviceNames[0] ?? null,
      };
    }
    const fallback = normalizeKeyboardRange(customRange);
    const keys = fallback[1] - fallback[0] + 1;
    return {
      range: fallback,
      keys,
      label: `${keys} keys (${midiLabel(fallback[0])}–${midiLabel(fallback[1])})`,
      autoDetected: false,
      matchedDevice: null,
    };
  }

  if (sizing === 'custom') {
    const norm = normalizeKeyboardRange(customRange);
    const keys = norm[1] - norm[0] + 1;
    return {
      range: norm,
      keys,
      label: `${keys} keys (${midiLabel(norm[0])}–${midiLabel(norm[1])}) · Custom`,
      autoDetected: false,
      matchedDevice: null,
    };
  }

  const preset = keyboardPresetById(sizing);
  return {
    range: [...preset.range] as [number, number],
    keys: preset.keys,
    label: preset.name,
    autoDetected: false,
    matchedDevice: null,
  };
}

/** Finds natural diatonic [minD, maxD] whose MIDI pitches lie inside [minMidi, maxMidi]. */
export function diatonicBoundsForMidiRange(range: readonly [number, number]): [number, number] {
  const [minMidi, maxMidi] = normalizeKeyboardRange(range);
  let minD = 0;
  let maxD = 63;
  for (let i = 0; i <= 63; i++) {
    const m = pitchToMidi(pitchFromDiatonic(i));
    if (m >= minMidi) {
      minD = i;
      break;
    }
  }
  for (let i = 63; i >= 0; i--) {
    const m = pitchToMidi(pitchFromDiatonic(i));
    if (m <= maxMidi) {
      maxD = i;
      break;
    }
  }
  return [minD, Math.max(minD, maxD)];
}

function clampSpan(range: [number, number], minD: number, maxD: number): [number, number] {
  let lo = Math.max(minD, Math.min(maxD, range[0]));
  let hi = Math.min(maxD, Math.max(minD, range[1]));
  if (lo > hi) [lo, hi] = [hi, lo];
  if (hi - lo < 4) {
    hi = Math.min(maxD, lo + 4);
    lo = Math.max(minD, hi - 4);
  }
  return [lo, hi];
}

/** Attaches keyboard MIDI bounds and clamps treble/bass diatonic spans so every note is playable. */
export function clampDifficultyToKeyboard(
  settings: DifficultySettings,
  range: readonly [number, number],
): DifficultySettings {
  const norm = normalizeKeyboardRange(range);
  const s = cloneSettings(settings);
  s.keyboardRange = norm;
  const [minD, maxD] = diatonicBoundsForMidiRange(norm);
  s.trebleRange = clampSpan(s.trebleRange, minD, maxD);
  s.bassRange = clampSpan(s.bassRange, minD, maxD);
  return s;
}
