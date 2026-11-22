import type { Settings } from '../game/profile';
import { KEYBOARD_HELP } from '../input/keyboard';
import {
  KEYBOARD_PRESETS,
  type KeyboardSizeId,
  keyboardPresetById,
  normalizeKeyboardRange,
} from '../music/keyboardRange';
import { midiLabel } from '../music/theory';
import type { App } from './app';
import { $, $$, esc } from './html';

function midiKeyOptions(fromMidi: number, toMidi: number, selected: number): string {
  const options: string[] = [];
  for (let m = fromMidi; m <= toMidi; m++) {
    options.push(`<option value="${m}" ${m === selected ? 'selected' : ''}>${esc(midiLabel(m))}</option>`);
  }
  return options.join('');
}

export function renderSettings(app: App): void {
  const s = app.profile.settings;
  const midi = app.midiSummary();
  const kb = app.effectiveKeyboardInfo();
  const midiLabels: Record<string, string> = { ready: 'Connected', none: 'No device', error: 'Unavailable', pending: 'Connecting' };
  const select = (key: keyof Settings, options: [string, string][]) =>
    `<select data-setting="${key}">${options
      .map(([value, label]) => `<option value="${value}" ${String(s[key]) === value ? 'selected' : ''}>${esc(label)}</option>`)
      .join('')}</select>`;
  const toggle = (key: keyof Settings) => `<input type="checkbox" class="switch" data-setting="${key}" ${s[key] ? 'checked' : ''}>`;
  const row = (title: string, detail: string, control: string) =>
    `<div class="setting"><div class="text"><b>${esc(title)}</b><small>${esc(detail)}</small></div>${control}</div>`;

  const sizingOptions = [
    `<option value="auto" ${s.keyboardSizing === 'auto' ? 'selected' : ''}>Auto-detect (from MIDI model)</option>`,
    ...KEYBOARD_PRESETS.map(
      (p) => `<option value="${p.id}" ${s.keyboardSizing === p.id ? 'selected' : ''}>${esc(p.name)}</option>`,
    ),
    `<option value="custom" ${s.keyboardSizing === 'custom' ? 'selected' : ''}>Custom range</option>`,
  ].join('');

  app.screen.innerHTML = `
    <div class="screen-title"><button class="back" data-back>← Back</button><h1>Settings</h1></div>
    <div class="settings-grid">
      <section class="card">
        <h2>Input</h2>
        ${row('MIDI', midi.text, `<span class="pill midi-status" data-state="${midi.state}"><span class="dot"></span>${esc(midiLabels[midi.state] ?? midi.state)}</span>`)}
        ${row('Bluetooth MIDI', 'Connect Roland / Yamaha / Casio BLE-MIDI pianos directly in Chrome or Edge on Windows/macOS', '<button class="btn small" data-settings-ble-midi>📶 Connect Bluetooth MIDI</button>')}
        <div class="setting"><div class="text"><b>Test your keyboard</b><small>Play any key (MIDI, computer keys or pedal)</small></div>
          <div class="midi-test" data-test>—</div></div>
        ${row('Computer keyboard octave', 'Which octave the A key plays (Z / X change it while playing)',
          `<select data-octave>${[2, 3, 4, 5].map((o) => `<option value="${o}" ${app.keyboard.octave === o ? 'selected' : ''}>C${o}</option>`).join('')}</select>`)}
        ${row('Accept any octave', 'Count a note as correct in any octave — handy for small 25-key controllers', toggle('acceptAnyOctave'))}
        <div class="setting kb-setting">
          <div class="text">
            <b>Piano key range</b>
            <small>Keeps all sheet music, dungeon scaling, and prompts within your physical keys</small>
            <small class="kb-active-line" data-kb-info>Active: ${esc(kb.label)}${kb.autoDetected && kb.matchedDevice ? ` (${esc(kb.matchedDevice)})` : ''}</small>
          </div>
          <div class="kb-controls">
            <select data-kb-sizing>${sizingOptions}</select>
            <div class="kb-bounds-row">
              <label>Low <select data-kb-low>${midiKeyOptions(21, 96, kb.range[0])}</select></label>
              <label>High <select data-kb-high>${midiKeyOptions(33, 108, kb.range[1])}</select></label>
              <button class="btn small" data-kb-calibrate title="Press your lowest and highest keys to set range">🎹 Calibrate</button>
            </div>
            <small class="muted kb-cal-msg hidden" data-kb-cal-msg></small>
          </div>
        </div>
        <p class="muted" style="font-size:13px">${esc(KEYBOARD_HELP)}</p>
      </section>
      <section class="card">
        <h2>Sound</h2>
        ${row('Piano sound', 'Play warm acoustic piano sound through your speakers for MIDI, computer keys, and mouse.',
          select('instrumentSound', [['on', 'Always (MIDI + keys)'], ['auto', 'Auto (computer keys only)'], ['off', 'Off']]))}
        ${row('Sound effects', 'Hit pings, combo fanfares and misses', toggle('sfx'))}
        ${row('Background music', 'Accompaniment in the same key as your sheet music', toggle('bgm'))}
        ${row('Music volume', 'Volume of the key-synced accompaniment', `<input type="range" min="0" max="1" step="0.05" value="${s.bgmVolume}" data-setting="bgmVolume" style="width:160px">`)}
        ${row('Metronome', 'Click along in tempo modes (the count-in always clicks)', toggle('metronome'))}
        ${row('Master volume', '', `<input type="range" min="0" max="1" step="0.05" value="${s.volume}" data-setting="volume" style="width:160px">`)}
      </section>
      <section class="card">
        <h2>Learning aids</h2>
        ${row('Show note names', 'Label notes on the staff', select('noteNames', [['never', 'Never'], ['mistakes', 'After a mistake'], ['always', 'Always']]))}
        ${row('Key hints', 'Light up the right piano key after a mistake (waiting modes)', toggle('keyHints'))}
        ${row('Timing window', 'How strict tempo modes are about timing',
          select('timingLeniency', [['0.75', 'Strict'], ['1', 'Normal'], ['1.4', 'Relaxed'], ['1.9', 'Very relaxed']]))}
      </section>
      <section class="card">
        <h2>Display</h2>
        ${row('On-screen piano', 'Shows the keys you press and lets you click to play', toggle('showPiano'))}
        ${row('Note spacing', 'Spread the music out more or less',
          select('zoom', [['0.8', 'Compact'], ['1', 'Normal'], ['1.25', 'Wide'], ['1.5', 'Extra wide']]))}
        <div class="setting"><div class="text"><b>Reset progress</b><small>Deletes XP, stars, records and note statistics</small></div>
          <button class="btn danger" data-reset>Reset…</button></div>
      </section>
    </div>`;

  for (const input of $$(app.screen, '[data-setting]') as (HTMLInputElement | HTMLSelectElement)[]) {
    input.addEventListener('input', () => {
      const key = input.dataset.setting as keyof Settings;
      const settings = app.profile.settings as unknown as Record<string, unknown>;
      if (input instanceof HTMLInputElement && input.type === 'checkbox') settings[key] = input.checked;
      else if (typeof s[key] === 'number') settings[key] = Number(input.value);
      else settings[key] = input.value;
      app.applyAudioSettings();
      app.save();
    });
  }
  $(app.screen, '[data-settings-ble-midi]').addEventListener('click', () => {
    void app.connectBluetoothMidi();
  });
  $(app.screen, '[data-octave]').addEventListener('input', (event) => {
    app.keyboard.setBaseOctave(Number((event.target as HTMLSelectElement).value));
  });

  $(app.screen, '[data-kb-sizing]').addEventListener('change', (event) => {
    const val = (event.target as HTMLSelectElement).value as KeyboardSizeId;
    s.keyboardSizing = val;
    if (val !== 'auto' && val !== 'custom') {
      s.keyboardRange = [...keyboardPresetById(val).range] as [number, number];
    }
    app.save();
    app.show('settings');
  });

  const applyCustomBounds = () => {
    const low = Number(($(app.screen, '[data-kb-low]') as HTMLSelectElement).value);
    const high = Number(($(app.screen, '[data-kb-high]') as HTMLSelectElement).value);
    s.keyboardSizing = 'custom';
    s.keyboardRange = normalizeKeyboardRange([low, high]);
    app.save();
    app.show('settings');
  };
  $(app.screen, '[data-kb-low]').addEventListener('change', applyCustomBounds);
  $(app.screen, '[data-kb-high]').addEventListener('change', applyCustomBounds);

  let calibrating = false;
  let firstCalMidi: number | null = null;
  const calBtn = $(app.screen, '[data-kb-calibrate]');
  const calMsg = $(app.screen, '[data-kb-cal-msg]');
  calBtn.addEventListener('click', () => {
    calibrating = !calibrating;
    firstCalMidi = null;
    calBtn.textContent = calibrating ? '✕ Cancel' : '🎹 Calibrate';
    calMsg.classList.toggle('hidden', !calibrating);
    if (calibrating) calMsg.textContent = 'Press the LOWEST key on your keyboard…';
  });

  $(app.screen, '[data-reset]').addEventListener('click', () => {
    if (confirm('Really reset all progress? This cannot be undone.')) {
      app.resetProgress();
      app.toast('🧹', 'Progress reset');
      app.show('home');
    }
  });
  $(app.screen, '[data-back]').addEventListener('click', () => app.show('home'));

  // Live input tester + 2-key calibration
  app.setKeyboardActive(true);
  const test = $(app.screen, '[data-test]');
  const unsubscribe = app.hub.subscribe({
    noteOn: (e) => {
      test.textContent = `${midiLabel(e.midi)} ${e.source === 'midi' ? '🎹' : e.source === 'keyboard' ? '⌨️' : '🖱️'}`;
      if (!calibrating) return;
      if (firstCalMidi === null) {
        firstCalMidi = e.midi;
        calMsg.textContent = `First key: ${midiLabel(e.midi)} — now press your HIGHEST key…`;
      } else {
        const range = normalizeKeyboardRange([firstCalMidi, e.midi]);
        s.keyboardSizing = 'custom';
        s.keyboardRange = range;
        app.audio.star(1);
        app.save();
        app.toast('🎹', 'Keyboard range calibrated', `${midiLabel(range[0])}–${midiLabel(range[1])} (${range[1] - range[0] + 1} keys)`);
        app.show('settings');
      }
    },
    pedal: (down) => {
      if (down) test.textContent = 'Pedal ✔';
    },
  });
  app.onLeave(unsubscribe);
}
