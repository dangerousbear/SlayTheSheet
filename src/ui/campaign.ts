import type { GameSpec } from '../game/modes';
import { ALL_STAGES, type Stage, WORLDS, isStageUnlocked } from '../game/stages';
import { cloneSettings } from '../music/difficulty';
import { keyByName } from '../music/theory';
import type { App } from './app';
import { $, $$, esc, starsHtml } from './html';

export function stageSpec(stage: Stage): GameSpec {
  return {
    kind: 'campaign',
    title: `${stage.label} · ${stage.title}`,
    subtitle: stage.description,
    difficulty: cloneSettings(stage.settings),
    mode: stage.mode,
    bars: stage.bars,
    useHealth: stage.mode === 'tempo',
    tempoRamp: false,
    seed: null,
    timed: false,
    stageId: stage.id,
  };
}

export function renderCampaign(app: App): void {
  const stars = app.profile.stageStars;
  const nextId = ALL_STAGES.find((s) => isStageUnlocked(s.id, stars) && !stars[s.id])?.id;
  const activeStage =
    ALL_STAGES.find((s) => s.id === nextId) ??
    [...ALL_STAGES].reverse().find((s) => isStageUnlocked(s.id, stars)) ??
    ALL_STAGES[0];
  app.audio.startBgm({
    key: keyByName(activeStage.settings.keys[0] ?? 'C'),
    bpm: 70,
    style: 'explore',
  });
  const total = ALL_STAGES.length * 3;
  const earned = ALL_STAGES.reduce((sum, s) => sum + (stars[s.id] ?? 0), 0);

  app.screen.innerHTML = `
    <div class="screen-title">
      <button class="back" data-back>← Back</button>
      <h1>Campaign</h1>
      <span class="pill" style="margin-left:auto">⭐ ${earned} / ${total}</span>
    </div>
    ${WORLDS.map(
      (world) => `
      <section class="world" style="--world-color:${world.color}">
        <div class="world-head">
          <span class="icon">${world.icon}</span><h2>${esc(world.name)}</h2>
          <span class="count">${world.stages.reduce((sum, s) => sum + (stars[s.id] ?? 0), 0)} / ${world.stages.length * 3} ★</span>
        </div>
        <div class="stages">
          ${world.stages
            .map((stage) => {
              const unlocked = isStageUnlocked(stage.id, stars);
              const best = app.profile.stageBestScore[stage.id];
              return `
              <button class="stage${stage.id === nextId ? ' next' : ''}" data-stage="${stage.id}" ${unlocked ? '' : 'disabled'}
                title="${esc(stage.description)}">
                <span class="label">${unlocked ? '' : '🔒 '}STAGE ${esc(stage.label)}</span>
                <span class="name">${esc(stage.title)}</span>
                <span class="desc">${esc(stage.description)}</span>
                <span class="foot">
                  <span>${stage.mode === 'tempo' ? '♩ In tempo' : '⏸ Waits for you'} · ${stage.bars} bars</span>
                  ${starsHtml(stars[stage.id] ?? 0)}
                </span>
                ${best ? `<span class="foot"><span>Best ${best.toLocaleString()}</span></span>` : ''}
              </button>`;
            })
            .join('')}
        </div>
      </section>`,
    ).join('')}`;

  $(app.screen, '[data-back]').addEventListener('click', () => app.show('home'));
  for (const button of $$(app.screen, '[data-stage]')) {
    button.addEventListener('pointerenter', () => {
      const stage = ALL_STAGES.find((s) => s.id === button.dataset.stage);
      if (stage && !button.hasAttribute('disabled')) {
        app.audio.startBgm({
          key: keyByName(stage.settings.keys[0] ?? 'C'),
          bpm: 70,
          style: 'explore',
        });
      }
    });
    button.addEventListener('click', () => {
      const stage = ALL_STAGES.find((s) => s.id === button.dataset.stage);
      if (stage) app.startGame(stageSpec(stage));
    });
  }
}
