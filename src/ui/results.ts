import { weakestNotes } from '../game/mastery';
import type { GameSpec } from '../game/modes';
import { type RewardReport, metricFor } from '../game/rewards';
import { isStageUnlocked, nextStage } from '../game/stages';
import type { SessionSummary } from '../game/summary';
import { NoteChoiceController, type NotePrompt, pickPromptNotes } from '../music/notePrompt';
import { createRng, randomSeed } from '../music/rng';
import { midiLabel } from '../music/theory';
import { hydrateMiniStaves } from '../render/miniStaff';
import type { App } from './app';
import { stageSpec } from './campaign';
import { $, esc, formatTime, percent } from './html';

function verdict(spec: GameSpec, summary: SessionSummary, report: RewardReport): { kicker: string; failed: boolean } {
  if (summary.failed) return { kicker: spec.tempoRamp ? 'Run over' : 'Harmony lost', failed: true };
  if (spec.kind === 'campaign') {
    if (report.stars === 3) return { kicker: 'Flawless clear!', failed: false };
    return { kicker: report.stars > 0 ? 'Stage clear!' : 'Not quite…', failed: report.stars === 0 };
  }
  if (spec.bars === null) return { kicker: 'Session complete', failed: false };
  return { kicker: summary.completed ? 'Finished!' : 'Ended', failed: false };
}

export function renderResults(app: App, spec: GameSpec, summary: SessionSummary, report: RewardReport): void {
  const { kicker, failed } = verdict(spec, summary, report);
  const metric = metricFor(spec);
  const next = spec.kind === 'campaign' && spec.stageId ? nextStage(spec.stageId) : undefined;
  const canNext = next && isStageUnlocked(next.id, app.profile.stageStars);
  const weak = weakestNotes(new Map(summary.mistakes));
  const leveledUp = report.levelAfter.level > report.levelBefore.level;

  const statCards: [string, string][] = [
    [percent(summary.accuracy), 'First-try accuracy'],
    [String(summary.maxCombo), 'Best combo'],
  ];
  if (metric === 'time') statCards.push([summary.completed ? formatTime(summary.timeMs) : '—', 'Time']);
  else if (metric === 'bars') statCards.push([String(summary.bars), `Bars survived · peak ${summary.peakBpm} BPM`]);
  else statCards.push([String(summary.hits), 'Notes played']);
  if (summary.mode === 'wait') {
    statCards.push([summary.avgReactionMs === null ? '—' : `${(summary.avgReactionMs / 1000).toFixed(2)} s`, 'Average reading time']);
  } else {
    statCards.push([percent(summary.perfectShare), 'Perfect timing']);
  }

  let bestLine = '';
  if (report.newBest && report.previousBest) {
    bestLine =
      metric === 'time' && report.previousBest.timeMs !== null
        ? `Previous best ${formatTime(report.previousBest.timeMs)}`
        : `Previous best ${report.previousBest.score.toLocaleString()}`;
  }

  let starHint = '';
  if (spec.kind === 'campaign' && !failed && report.stars < 3) {
    starHint =
      report.stars === 1
        ? 'Reach 85% first-try accuracy for ★★'
        : 'Reach 95% first-try accuracy with mostly Perfect hits for ★★★';
  }

  app.screen.innerHTML = `
    <div class="results">
      <section class="results-head${failed ? ' failed' : ''}">
        <div class="verdict">${esc(kicker)}</div>
        <h1>${esc(spec.title)}</h1>
        ${
          spec.kind === 'campaign'
            ? `<div class="big-stars">${[0, 1, 2]
                .map((i) => `<span class="star${i < report.stars ? ' on' : ''}" style="animation-delay:${0.25 + i * 0.35}s">★</span>`)
                .join('')}</div>`
            : ''
        }
        <div class="final-score"><span data-score>0</span>${report.newBest ? '<span class="badge">NEW BEST!</span>' : ''}</div>
        <div class="muted">${esc(bestLine)}${starHint ? `${bestLine ? ' · ' : ''}${esc(starHint)}` : ''}</div>
      </section>

      <section class="result-stats">
        ${statCards.map(([value, label]) => `<div class="stat"><div class="value">${esc(value)}</div><div class="label">${esc(label)}</div></div>`).join('')}
      </section>

      <section class="card judgments">
        <span class="perfect">Perfect ${summary.perfect}</span>
        <span class="great">Great ${summary.great}</span>
        <span class="good">Good ${summary.good}</span>
        <span class="miss">Miss ${summary.miss}</span>
        <span class="muted">Wrong notes ${summary.wrong}</span>
        ${summary.flowActivations ? `<span style="color:var(--gold)">Flow ×${summary.flowActivations}</span>` : ''}
      </section>

      <section class="card xp-panel">
        ${report.xpBreakdown.map((b) => `<div class="xp-line"><span>${esc(b.label)}</span><b>+${b.xp} XP</b></div>`).join('')}
        <div class="xp-line"><span>Level ${report.levelBefore.level} · ${esc(report.levelBefore.title)}</span><b>+${report.xpGained} XP total</b></div>
        <div class="xpbar"><i data-xp style="width:${Math.round(report.levelBefore.progress * 100)}%"></i></div>
        ${
          leveledUp
            ? `<div class="level-up">⬆ Level ${report.levelAfter.level}!${
                report.levelAfter.title !== report.levelBefore.title ? ` You are now a ${esc(report.levelAfter.title)}` : ''
              }</div>`
            : ''
        }
        ${report.streakExtended && report.streak > 1 ? `<div class="xp-line"><span>🔥 ${report.streak}-day streak — keep it going tomorrow!</span></div>` : ''}
      </section>

      ${
        report.newAchievements.length
          ? `<section class="card"><h3>Achievements unlocked</h3><div class="achievements">${report.newAchievements
              .map(
                (a) =>
                  `<div class="achievement"><span class="icon">${a.icon}</span><div><div class="name">${esc(a.name)}</div><div class="desc">${esc(a.description)}</div></div></div>`,
              )
              .join('')}</div></section>`
          : ''
      }

      ${
        weak.length
          ? `<section class="card"><h3>Notes to practice</h3><p class="muted">These tripped you up most this time — they will come up more often until they stick.</p>
             <div class="weak-notes">${weak.map((m) => `<span class="weak-note">${midiLabel(m)}</span>`).join('')}</div></section>`
          : ''
      }

      <section class="result-actions">
        <button class="btn big note-btn" data-menu>
          <span>☰ Menu</span>
          <canvas class="mini-staff" width="96" height="64" data-mini-staff="menu"></canvas>
        </button>
        <button class="btn ${canNext ? '' : 'primary '}big note-btn" data-retry>
          <span>↻ ${spec.kind === 'daily' ? 'Try again' : 'Play again'}</span>
          <canvas class="mini-staff" width="96" height="64" data-mini-staff="retry"></canvas>
        </button>
        ${
          canNext
            ? `<button class="btn primary big note-btn" data-next>
                <span>Next stage ▶</span>
                <canvas class="mini-staff" width="96" height="64" data-mini-staff="next"></canvas>
              </button>`
            : ''
        }
      </section>
      <p class="midi-feedback muted" data-midi-feedback style="text-align:center;font-size:13px">Play a note or press the sustain pedal to ${canNext ? 'go to the next stage' : 'play again'}.</p>
    </div>`;

  // Count the score up, pop the stars, then fill the XP bar.
  const scoreEl = $(app.screen, '[data-score]');
  const start = performance.now();
  const duration = 900;
  let raf = 0;
  const tick = (now: number) => {
    const t = Math.min(1, (now - start) / duration);
    scoreEl.textContent = Math.round(summary.score * (1 - Math.pow(1 - t, 3))).toLocaleString();
    if (t < 1) raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  const timers: number[] = [];
  for (let i = 0; i < report.stars; i++) timers.push(window.setTimeout(() => app.audio.star(i), 250 + i * 350));
  timers.push(
    window.setTimeout(() => {
      const bar = app.screen.querySelector<HTMLElement>('[data-xp]');
      if (bar) bar.style.width = `${leveledUp ? 100 : Math.round(report.levelAfter.progress * 100)}%`;
      if (leveledUp) app.audio.levelUp();
    }, 600),
  );
  for (const a of report.newAchievements) app.toast(a.icon, `Achievement: ${a.name}`, a.description);

  const retry = () => app.startGame(spec);
  const goNext = () => next && app.startGame(stageSpec(next));
  const goMenu = () => app.show(spec.kind === 'campaign' ? 'campaign' : spec.kind === 'free' ? 'free' : spec.kind === 'dungeon' ? 'dungeon' : 'home');
  $(app.screen, '[data-menu]').addEventListener('click', goMenu);
  $(app.screen, '[data-retry]').addEventListener('click', retry);
  if (canNext) $(app.screen, '[data-next]').addEventListener('click', goNext);

  const count = canNext ? 3 : 2;
  const prompts = pickPromptNotes(spec.difficulty, count, createRng(randomSeed()), {
    acceptAnyOctave: app.profile.settings.acceptAnyOctave,
    accidentalChance: Math.max(spec.difficulty.accidentalChance, 0.25),
  });
  const promptMap = new Map<string, NotePrompt>([
    ['menu', prompts[0]],
    ['retry', prompts[1]],
  ]);
  const choices = [
    { id: 'menu', prompt: prompts[0], onSelect: goMenu },
    { id: 'retry', prompt: prompts[1], onSelect: retry },
  ];
  if (canNext) {
    promptMap.set('next', prompts[2]);
    choices.push({ id: 'next', prompt: prompts[2], onSelect: goNext });
  }
  let revealedLabels = app.profile.settings.noteNames === 'always';
  hydrateMiniStaves(app.screen, promptMap, { showLabel: revealedLabels });
  app.setKeyboardActive(true);
  const fb = app.screen.querySelector<HTMLElement>('[data-midi-feedback]');

  const noteChoices = new NoteChoiceController(app.hub, choices, {
    acceptAnyOctave: app.profile.settings.acceptAnyOctave,
    graceMs: 400,
    onPedal: () => (canNext ? goNext : retry)(),
    onWrong: (midi) => {
      app.audio.wrong();
      if (app.profile.settings.noteNames === 'mistakes' && !revealedLabels) {
        revealedLabels = true;
        hydrateMiniStaves(app.screen, promptMap, { showLabel: true });
      }
      if (fb) fb.textContent = `Played ${midiLabel(midi)} — play one of the shown notes`;
    },
  });
  app.onLeave(() => {
    noteChoices.destroy();
    app.setKeyboardActive(false);
    cancelAnimationFrame(raf);
    timers.forEach((t) => clearTimeout(t));
  });
}
