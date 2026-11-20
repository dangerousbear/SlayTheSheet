import type { Settings } from '../game/profile';
import { KEYBOARD_HELP } from '../input/keyboard';
import { midiLabel } from '../music/theory';
import type { App } from './app';
import { $, $$, esc } from './html';

export function renderSettings(app: App): void {
  const s = app.profile.settings;
  const midi = app.midiSummary();
  const midiLabels: Record<string, string> = { ready: 'Connected', none: 'No device', error: 'Unavailable', pending: 'Connecting' };
  const select = (key: keyof Settings, options: [string, string][]) =>
    `<select data-setting="${key}">${options
      .map(([value, label]) => `<option value="${value}" ${String(s[key]) === value ? 'selected' : ''}>${esc(label)}</option>`)
      .join('')}</select>`;
  const toggle = (key: keyof Settings) => `<input type="checkbox" class="switch" data-setting="${key}" ${s[key] ? 'checked' : ''}>`;
  const row = (title: string, detail: string, control: string) =>
    `<div class="setting"><div class="text"><b>${esc(title)}</b><small>${esc(detail)}</small></div>${control}</div>`;

  app.screen.innerHTML = `
    <div class="screen-title"><button class="back" data-back>← Back</button><h1>Settings</h1></div>
    <div class="settings-grid">
      <section class="card">
        <h2>Input</h2>
        ${row('MIDI', midi.text, `<span class="pill midi-status" data-state="${midi.state}"><span class="dot"></span>${esc(midiLabels[midi.state] ?? midi.state)}</span>`)}
        <div class="setting"><div class="text"><b>Test your keyboard</b><small>Play any key (MIDI, computer keys or pedal)</small></div>
          <div class="midi-test" data-test>—</div></div>
        ${row('Computer keyboard octave', 'Which octave the A key plays (Z / X change it while playing)',
          `<select data-octave>${[2, 3, 4, 5].map((o) => `<option value="${o}" ${app.keyboard.octave === o ? 'selected' : ''}>C${o}</option>`).join('')}</select>`)}
        ${row('Accept any octave', 'Count a note as correct in any octave — handy for small 25-key controllers', toggle('acceptAnyOctave'))}
        <p class="muted" style="font-size:13px">${esc(KEYBOARD_HELP)}</p>
      </section>
      <section class="card">
        <h2>Sound</h2>
        ${row('Piano sound', 'Play notes through the speakers. Auto = only for computer keys / mouse',
          select('instrumentSound', [['auto', 'Auto'], ['on', 'Always'], ['off', 'Never']]))}
        ${row('Sound effects', 'Hit pings, combo fanfares and misses', toggle('sfx'))}
        ${row('Metronome', 'Click along in tempo modes (the count-in always clicks)', toggle('metronome'))}
        ${row('Volume', '', `<input type="range" min="0" max="1" step="0.05" value="${s.volume}" data-setting="volume" style="width:160px">`)}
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
  $(app.screen, '[data-octave]').addEventListener('input', (event) => {
    app.keyboard.setBaseOctave(Number((event.target as HTMLSelectElement).value));
  });
  $(app.screen, '[data-reset]').addEventListener('click', () => {
    if (confirm('Really reset all progress? This cannot be undone.')) {
      app.resetProgress();
      app.toast('🧹', 'Progress reset');
      app.show('home');
    }
  });
  $(app.screen, '[data-back]').addEventListener('click', () => app.show('home'));

  // Live input tester
  app.setKeyboardActive(true);
  const test = $(app.screen, '[data-test]');
  const unsubscribe = app.hub.subscribe({
    noteOn: (e) => {
      test.textContent = `${midiLabel(e.midi)} ${e.source === 'midi' ? '🎹' : e.source === 'keyboard' ? '⌨️' : '🖱️'}`;
    },
    pedal: (down) => {
      if (down) test.textContent = 'Pedal ✔';
    },
  });
  app.onLeave(unsubscribe);
}
