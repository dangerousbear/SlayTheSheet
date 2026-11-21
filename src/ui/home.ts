import { createDailyChallenge, dateKey } from '../game/daily';
import { freeModeById, type GameSpec } from '../game/modes';
import { ALL_STAGES, furthestClearedIndex, isStageUnlocked } from '../game/stages';
import { cloneSettings, presetById } from '../music/difficulty';
import type { App } from './app';
import { stageSpec } from './campaign';
import { $, esc } from './html';

/** Daily challenge difficulty grows with campaign progress (one preset tier per five stages cleared). */
export function dailyTier(stars: Record<string, number>): number {
  return Math.min(4, Math.max(0, Math.floor((furthestClearedIndex(stars) + 1) / 5)));
}

export function renderHome(app: App): void {
  const profile = app.profile;
  const nextStage =
    ALL_STAGES.find((s) => isStageUnlocked(s.id, profile.stageStars) && !profile.stageStars[s.id]) ??
    [...ALL_STAGES].reverse().find((s) => isStageUnlocked(s.id, profile.stageStars))!;
  const daily = createDailyChallenge(dateKey(), dailyTier(profile.stageStars));
  const dailyDone = Boolean(profile.dailyDone[daily.dateKey]);
  const dailyBest = profile.bests[`daily:${daily.dateKey}`];
  const firstTime = profile.totals.sessions === 0;
  const activeRun = profile.dungeon.activeRun;

  app.screen.innerHTML = `
    <section class="hero">
      <div class="hero-main">
        <h1>Read music.<br/>Play it. Level up.</h1>
        <p>Freshly generated sheet music, every time. Play it on your MIDI keyboard, chain combos, unleash
        <b>Flow</b> with the sustain pedal, and watch your weakest notes turn into strengths.</p>
        <div class="hero-actions">
          <button class="btn primary big" data-action="continue">▶ ${firstTime ? 'Start the campaign' : `Continue · ${esc(nextStage.label)} ${esc(nextStage.title)}`}</button>
          <button class="btn big" data-action="practice">🌱 Quick practice</button>
        </div>
        <div class="hero-notes">𝄞 ♪ ♫</div>
      </div>
      <div class="daily-card">
        <span class="tag">Daily challenge · ${esc(daily.dateKey)}</span>
        <h2>${daily.twist.icon} ${esc(daily.twist.name)}</h2>
        <div class="twist">${esc(daily.twist.description)}</div>
        <div class="muted">${esc(daily.spec.subtitle)} · ${esc(presetById(daily.spec.presetId ?? 'beginner').name)} level</div>
        <div class="spacer"></div>
        ${
          dailyDone
            ? `<div class="daily-done">✔ Completed today${dailyBest ? ` · best ${dailyBest.score.toLocaleString()}` : ''}</div>`
            : '<div class="muted">First clear today: <b style="color:var(--gold)">bonus XP</b></div>'
        }
        <button class="btn primary" data-action="daily">${dailyDone ? 'Play again' : 'Take the challenge'}</button>
      </div>
    </section>

    <section class="dungeon-banner">
      <div class="dungeon-banner-glow" aria-hidden="true"></div>
      <div class="dungeon-banner-text">
        <span class="tag dungeon-tag">Roguelike Mode</span>
        <h2>🗡️ Dungeon of Discord</h2>
        <p>Fight monsters by sight reading! Strike before they attack, land crits with chords &amp; hard notes, collect relics, and upgrade your camp.</p>
      </div>
      <button class="btn dungeon-btn big" data-action="dungeon-enter">
        ${activeRun ? `⚔️ Continue run · Floor ${activeRun.floor + 1}` : '⚔️ Enter the dungeon'}
      </button>
    </section>

    <section class="menu-grid">
      <button class="menu-card" data-action="dungeon"><span class="icon">🏰</span><h3>Dungeon</h3>
        <p>Battle monsters across 3 branching floors and unlock permanent upgrades.</p></button>
      <button class="menu-card" data-action="campaign"><span class="icon">🗺️</span><h3>Campaign</h3>
        <p>Five worlds from middle C to virtuoso. Earn up to three stars per stage.</p></button>
      <button class="menu-card" data-action="free"><span class="icon">🎛️</span><h3>Free Play</h3>
        <p>Practice, Sprint, Performance or Survival — with your own difficulty.</p></button>
      <button class="menu-card" data-action="stats"><span class="icon">📈</span><h3>Progress</h3>
        <p>Your note mastery map, records and achievements.</p></button>
      <button class="menu-card" data-action="settings"><span class="icon">⚙️</span><h3>Settings</h3>
        <p>MIDI, sound, note-name hints, timing and more.</p></button>
    </section>

    <section class="card input-hint">
      <span class="icon">🎹</span>
      <div>
        <b>Connect a MIDI keyboard</b> (USB or Bluetooth) and it is picked up automatically in Chrome or Edge.
        No keyboard at hand? Click the on-screen piano or use your computer keys:
        <kbd>A</kbd> <kbd>W</kbd> <kbd>S</kbd> <kbd>E</kbd> <kbd>D</kbd> <kbd>F</kbd> … play C, C♯, D, D♯, E, F…,
        <kbd>Z</kbd>/<kbd>X</kbd> shift octave, <kbd>Space</kbd> is the sustain pedal.
      </div>
    </section>

    <details class="card howto" ${firstTime ? 'open' : ''}>
      <summary>How to play</summary>
      <div class="howto-grid">
        <div><b>🎯 Read & play.</b> Notes scroll toward the blue line. In <i>waiting</i> stages the music stops until you
        play the right key — reading ahead and playing early is rewarded. In <i>tempo</i> stages the music keeps going: hit
        each note as it crosses the line.</div>
        <div><b>🔗 Combos & Flow.</b> Every 10 notes in a row raises your multiplier (up to ×8). Clean playing fills the
        Flow meter — when it glows, press the <b>sustain pedal</b> (or Space) for 10 seconds of double points.</div>
        <div><b>🧠 It learns you.</b> Every note you play is tracked. Notes you miss or read slowly show up more often,
        until they are mastered. Check your mastery map under Progress.</div>
      </div>
    </details>`;

  const on = (action: string, fn: () => void) => $(app.screen, `[data-action="${action}"]`).addEventListener('click', fn);
  on('continue', () => app.startGame(stageSpec(nextStage)));
  on('practice', () => app.startGame(quickPracticeSpec(app)));
  on('daily', () => app.startGame(daily.spec));
  on('dungeon-enter', () => app.show('dungeon'));
  on('dungeon', () => app.show('dungeon'));
  on('campaign', () => app.show('campaign'));
  on('free', () => app.show('free'));
  on('stats', () => app.show('stats'));
  on('settings', () => app.show('settings'));
}

function quickPracticeSpec(app: App): GameSpec {
  const free = app.profile.freePlay;
  const custom = free.presetId === 'custom' && free.custom;
  const preset = presetById(custom ? 'beginner' : free.presetId);
  const mode = freeModeById('practice');
  return {
    kind: 'free',
    title: `${mode.name} · ${custom ? 'Custom' : preset.name}`,
    subtitle: mode.description,
    difficulty: custom ? cloneSettings(free.custom!) : cloneSettings(preset.settings),
    mode: mode.mode,
    bars: mode.bars,
    useHealth: mode.useHealth,
    tempoRamp: mode.tempoRamp,
    seed: null,
    timed: false,
    freeModeId: mode.id,
    presetId: custom ? 'custom' : preset.id,
  };
}
