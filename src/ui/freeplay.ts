import { FREE_MODES, type GameSpec, freeModeById } from '../game/modes';
import { metricFor } from '../game/rewards';
import {
  type DifficultySettings,
  PRESETS,
  type RhythmLevel,
  cloneSettings,
  difficultyRating,
  presetById,
} from '../music/difficulty';
import { KEY_SIGNATURES, keyByName, pitchFromDiatonic, pitchLabel } from '../music/theory';
import type { App } from './app';
import { $, $$, esc, formatTime } from './html';

const LEAP_NAMES = ['', '2nd', '3rd', '4th', '5th', '6th', '7th', 'Octave', '9th', '10th'];
const RHYTHM_NAMES = ['Quarter notes only', '+ Half & whole notes', '+ Eighth notes', '+ Dotted rhythms'];
const TREBLE_NOTES = range(26, 49); // A3..C7
const BASS_NOTES = range(12, 30); // A1..E4

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

function noteOptions(notes: number[], selected: number): string {
  return notes
    .map((n) => `<option value="${n}" ${n === selected ? 'selected' : ''}>${pitchLabel(pitchFromDiatonic(n))}</option>`)
    .join('');
}

function buildSpec(modeId: string, presetId: string, settings: DifficultySettings): GameSpec {
  const mode = freeModeById(modeId);
  const presetName = presetId === 'custom' ? 'Custom' : presetById(presetId).name;
  return {
    kind: 'free',
    title: `${mode.name} · ${presetName}`,
    subtitle: mode.description,
    difficulty: cloneSettings(settings),
    mode: mode.mode,
    bars: mode.bars,
    useHealth: mode.useHealth,
    tempoRamp: mode.tempoRamp,
    seed: null,
    timed: mode.metric === 'time',
    freeModeId: mode.id,
    presetId,
  };
}

export function renderFreePlay(app: App): void {
  const prefs = app.profile.freePlay;
  let modeId = freeModeById(prefs.modeId).id as string;
  let presetId = prefs.presetId === 'custom' || PRESETS.some((p) => p.id === prefs.presetId) ? prefs.presetId : 'beginner';
  let custom: DifficultySettings = prefs.custom ? cloneSettings(prefs.custom) : cloneSettings(presetById('easy').settings);
  let hasCustom = prefs.custom !== null;

  const current = (): DifficultySettings => (presetId === 'custom' ? custom : presetById(presetId).settings);

  app.screen.innerHTML = `
    <div class="screen-title"><button class="back" data-back>← Back</button><h1>Free Play</h1></div>
    <div class="section-label">Mode</div>
    <div class="choice-grid">
      ${FREE_MODES.map(
        (m) => `<button class="choice" data-mode="${m.id}"><span class="icon">${m.icon}</span><b>${esc(m.name)}</b><p>${esc(m.description)}</p></button>`,
      ).join('')}
    </div>
    <div class="section-label">Difficulty</div>
    <div class="chips">
      ${PRESETS.map((p) => `<button class="chip" data-preset="${p.id}" title="${esc(p.blurb)}">${p.icon} ${esc(p.name)}</button>`).join('')}
      <button class="chip" data-preset="custom">🛠️ Custom</button>
    </div>
    <p class="muted" data-blurb></p>
    <div class="card custom-form hidden" data-custom></div>
    <div class="free-footer">
      <div>
        <div class="rating">Difficulty <span class="meter"><i data-rating-bar></i></span> <b data-rating></b></div>
        <div class="best" data-best></div>
      </div>
      <button class="btn primary big" data-start>▶ Play</button>
    </div>`;

  const customEl = $(app.screen, '[data-custom]');

  const renderCustomForm = () => {
    const s = custom;
    customEl.innerHTML = `
      <div class="field"><span class="field-label">Staff</span>
        <select data-field="clefMode">
          <option value="treble" ${s.clefMode === 'treble' ? 'selected' : ''}>Treble clef (right hand)</option>
          <option value="bass" ${s.clefMode === 'bass' ? 'selected' : ''}>Bass clef (left hand)</option>
          <option value="grand" ${s.clefMode === 'grand' ? 'selected' : ''}>Grand staff (both hands)</option>
        </select></div>
      <div class="field"><span class="field-label">Treble range</span>
        <div class="row"><select data-field="trebleLow">${noteOptions(TREBLE_NOTES, s.trebleRange[0])}</select> –
        <select data-field="trebleHigh">${noteOptions(TREBLE_NOTES, s.trebleRange[1])}</select></div></div>
      <div class="field"><span class="field-label">Bass range</span>
        <div class="row"><select data-field="bassLow">${noteOptions(BASS_NOTES, s.bassRange[0])}</select> –
        <select data-field="bassHigh">${noteOptions(BASS_NOTES, s.bassRange[1])}</select></div></div>
      <div class="field wide"><span class="field-label">Key signatures (one is picked per piece)</span>
        <div class="chips key-chips">${KEY_SIGNATURES.map(
          (k) =>
            `<button class="chip${s.keys.includes(k.name) ? ' selected' : ''}" data-key="${esc(k.name)}">${esc(k.name)} <span class="muted">${
              k.fifths === 0 ? '' : `${Math.abs(k.fifths)}${k.fifths > 0 ? '♯' : '♭'}`
            }</span></button>`,
        ).join('')}</div></div>
      <div class="field"><label>Largest leap: <b data-out="maxLeap">${LEAP_NAMES[s.maxLeap]}</b></label>
        <input type="range" min="1" max="9" step="1" value="${s.maxLeap}" data-field="maxLeap"></div>
      <div class="field"><label>Random accidentals: <b data-out="accidentalChance">${Math.round(s.accidentalChance * 100)}%</b></label>
        <input type="range" min="0" max="0.35" step="0.01" value="${s.accidentalChance}" data-field="accidentalChance"></div>
      <div class="field"><span class="field-label">Rhythm</span>
        <select data-field="rhythm">${RHYTHM_NAMES.map((n, i) => `<option value="${i}" ${s.rhythm === i ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div class="field"><label>Chords: <b data-out="chordChance">${Math.round(s.chordChance * 100)}%</b></label>
        <input type="range" min="0" max="0.8" step="0.05" value="${s.chordChance}" data-field="chordChance"></div>
      <div class="field"><span class="field-label">Largest chord</span>
        <select data-field="maxChordSize">
          <option value="1" ${s.maxChordSize === 1 ? 'selected' : ''}>Single notes</option>
          <option value="2" ${s.maxChordSize === 2 ? 'selected' : ''}>Two notes (intervals)</option>
          <option value="3" ${s.maxChordSize === 3 ? 'selected' : ''}>Three notes (triads)</option>
        </select></div>
      <div class="field"><label>Hands together (grand staff): <b data-out="handsTogether">${Math.round(s.handsTogether * 100)}%</b></label>
        <input type="range" min="0" max="1" step="0.05" value="${s.handsTogether}" data-field="handsTogether"></div>
      <div class="field"><label>Tempo: <b data-out="bpm">${s.bpm} BPM</b></label>
        <input type="range" min="40" max="180" step="2" value="${s.bpm}" data-field="bpm"></div>`;

    for (const input of $$(customEl, '[data-field]') as (HTMLInputElement | HTMLSelectElement)[]) {
      input.addEventListener('input', () => {
        const value = Number(input.value);
        switch (input.dataset.field) {
          case 'clefMode':
            custom.clefMode = input.value as DifficultySettings['clefMode'];
            break;
          case 'trebleLow':
            custom.trebleRange = [value, Math.max(value + 2, custom.trebleRange[1])];
            break;
          case 'trebleHigh':
            custom.trebleRange = [Math.min(value - 2, custom.trebleRange[0]), value];
            break;
          case 'bassLow':
            custom.bassRange = [value, Math.max(value + 2, custom.bassRange[1])];
            break;
          case 'bassHigh':
            custom.bassRange = [Math.min(value - 2, custom.bassRange[0]), value];
            break;
          case 'maxLeap':
            custom.maxLeap = value;
            break;
          case 'accidentalChance':
            custom.accidentalChance = value;
            break;
          case 'rhythm':
            custom.rhythm = value as RhythmLevel;
            break;
          case 'chordChance':
            custom.chordChance = value;
            if (value > 0 && custom.maxChordSize === 1) custom.maxChordSize = 2;
            break;
          case 'maxChordSize':
            custom.maxChordSize = value as 1 | 2 | 3;
            break;
          case 'handsTogether':
            custom.handsTogether = value;
            break;
          case 'bpm':
            custom.bpm = value;
            break;
        }
        if (input.dataset.field?.match(/Low|High|clefMode|chord/)) renderCustomForm();
        else updateOutputs();
        updateFooter();
      });
    }
    for (const chip of $$(customEl, '[data-key]')) {
      chip.addEventListener('click', () => {
        const name = chip.dataset.key!;
        const has = custom.keys.includes(name);
        if (has && custom.keys.length === 1) return; // always keep one key
        custom.keys = has ? custom.keys.filter((k) => k !== name) : [...custom.keys, name];
        chip.classList.toggle('selected', !has);
        updateFooter();
      });
    }
  };

  const updateOutputs = () => {
    const out = (name: string, text: string) => {
      const el = customEl.querySelector<HTMLElement>(`[data-out="${name}"]`);
      if (el) el.textContent = text;
    };
    out('maxLeap', LEAP_NAMES[custom.maxLeap]);
    out('accidentalChance', `${Math.round(custom.accidentalChance * 100)}%`);
    out('chordChance', `${Math.round(custom.chordChance * 100)}%`);
    out('handsTogether', `${Math.round(custom.handsTogether * 100)}%`);
    out('bpm', `${custom.bpm} BPM`);
  };

  const updateFooter = () => {
    const rating = difficultyRating(current());
    $(app.screen, '[data-rating]').textContent = `${rating}/100`;
    $(app.screen, '[data-rating-bar]').style.width = `${rating}%`;
    const spec = buildSpec(modeId, presetId, current());
    const best = app.profile.bests[`free:${modeId}:${presetId}`];
    const metric = metricFor(spec);
    let text = 'No record yet — set one!';
    if (best) {
      if (metric === 'time' && best.timeMs !== null) text = `Best time <b>${formatTime(best.timeMs)}</b>`;
      else if (metric === 'bars') text = `Best run <b>${best.bars} bars</b> · ${best.score.toLocaleString()} pts`;
      else text = `Best score <b>${best.score.toLocaleString()}</b>`;
    }
    $(app.screen, '[data-best]').innerHTML = text;
    app.profile.freePlay = { modeId, presetId, custom: hasCustom ? cloneSettings(custom) : null };
    app.audio.startBgm({
      key: keyByName(current().keys[0] ?? 'C'),
      bpm: 64,
      style: 'explore',
    });
  };

  const refresh = () => {
    for (const el of $$(app.screen, '[data-mode]')) el.classList.toggle('selected', el.dataset.mode === modeId);
    for (const el of $$(app.screen, '[data-preset]')) el.classList.toggle('selected', el.dataset.preset === presetId);
    $(app.screen, '[data-blurb]').textContent =
      presetId === 'custom' ? 'Fine-tune every aspect of the generated music.' : presetById(presetId).blurb;
    customEl.classList.toggle('hidden', presetId !== 'custom');
    if (presetId === 'custom') renderCustomForm();
    updateFooter();
  };

  for (const el of $$(app.screen, '[data-mode]')) {
    el.addEventListener('click', () => {
      modeId = el.dataset.mode!;
      refresh();
    });
  }
  for (const el of $$(app.screen, '[data-preset]')) {
    el.addEventListener('click', () => {
      // The first custom setup starts from the preset you were looking at.
      if (el.dataset.preset === 'custom' && presetId !== 'custom' && !hasCustom) {
        custom = cloneSettings(presetById(presetId).settings);
      }
      if (el.dataset.preset === 'custom') hasCustom = true;
      presetId = el.dataset.preset!;
      refresh();
    });
  }
  $(app.screen, '[data-back]').addEventListener('click', () => {
    app.save();
    app.show('home');
  });
  $(app.screen, '[data-start]').addEventListener('click', () => {
    app.save();
    app.startGame(buildSpec(modeId, presetId, current()));
  });
  refresh();
}
