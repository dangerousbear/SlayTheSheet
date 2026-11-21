import { dateKey } from '../game/daily';
import { recordNoteResult, noteWeakness } from '../game/mastery';
import { type GameSpec, sessionConfigFor } from '../game/modes';
import { applySession } from '../game/rewards';
import { FLOW_DURATION_MS, FLOW_MAX, GameSession, MAX_HEALTH, type SessionEvent } from '../game/session';
import { summarizeSession } from '../game/summary';
import { KEYBOARD_HELP } from '../input/keyboard';
import { MusicGenerator } from '../music/generator';
import { NoteChoiceController, type NotePrompt, pickPromptNotes } from '../music/notePrompt';
import { createRng, randomSeed } from '../music/rng';
import { describeKeySignature, midiLabel } from '../music/theory';
import { hydrateMiniStaves } from '../render/miniStaff';
import { GameRenderer, pianoRangeFor } from '../render/renderer';
import type { App, ScreenName } from './app';
import { $, esc, formatTime, percent } from './html';

const HUD_HEIGHT = 76;

export class GameController {
  readonly session: GameSession;
  private readonly renderer: GameRenderer;
  private readonly el: {
    game: HTMLElement;
    score: HTMLElement;
    mult: HTMLElement;
    combo: HTMLElement;
    progress: HTMLElement;
    sub: HTMLElement;
    health: HTMLElement;
    healthBar: HTMLElement;
    flow: HTMLElement;
    flowBar: HTMLElement;
    countdown: HTMLElement;
    countdownDigit: HTMLElement;
    pause: HTMLElement;
  };
  private readonly unsubscribers: (() => void)[] = [];
  private raf = 0;
  private lastFrame = 0;
  private paused = false;
  private countdownMs: number;
  private lastCountdownShown = -1;
  private displayedScore = 0;
  private lastMultiplier = 1;
  private finishing = false;
  private destroyed = false;
  private pauseChoices: NoteChoiceController | null = null;

  constructor(
    private readonly app: App,
    private readonly spec: GameSpec,
    root: HTMLElement,
  ) {
    const profile = app.profile;
    const settings = profile.settings;
    // Seeded (daily) music must be identical for everyone, so it ignores personal weak spots.
    const weakness = spec.seed === null ? (midi: number) => noteWeakness(profile.noteStats, midi) : () => 0;
    const generator = new MusicGenerator(spec.difficulty, createRng(spec.seed ?? randomSeed()), weakness);
    const keyInfo = describeKeySignature(generator.key);

    root.innerHTML = `
      <div class="game">
        <canvas></canvas>
        <div class="hud">
          <div class="hud-left">
            <div class="score">0</div>
            <div class="combo"><span class="mult">×1</span><span><span class="combo-count">0</span> combo</span></div>
          </div>
          <div class="hud-center">
            <div class="hud-title">${esc(spec.title)} · 🎼 ${esc(keyInfo.title)} (${esc(keyInfo.shortLabel)})</div>
            <div class="progress"><i></i></div>
            <div class="hud-sub"></div>
          </div>
          <div class="hud-right">
            <div class="meter health${spec.useHealth ? '' : ' hidden'}"><span>Harmony</span><div class="bar"><i></i></div></div>
            <div class="meter flow" title="Fill it with clean playing, then press the sustain pedal or Space"><span>Flow</span><div class="bar"><i></i></div></div>
            <button class="pill hud-piano-pill" data-piano-toggle></button>
            <button class="icon-btn" data-bgm-toggle title="Background music in ${esc(keyInfo.title)} (click to mute/unmute)">${settings.bgm ? '🎵' : '🔇'}</button>
            <button class="icon-btn" data-pause title="Pause (Esc)">⏸</button>
          </div>
        </div>
        <div class="overlay countdown hidden">
          <div class="countdown-key-card">
            <div class="countdown-key-kicker">🎼 Key Signature</div>
            <div class="countdown-key-title">${esc(keyInfo.title)}</div>
            <div class="countdown-key-notes">
              ${
                keyInfo.accidentals.length > 0
                  ? keyInfo.accidentals.map((acc) => `<span class="key-acc-pill">${esc(acc)}</span>`).join('')
                  : '<span class="key-acc-pill natural">No Sharps or Flats (All Natural)</span>'
              }
            </div>
          </div>
          <div class="countdown-digit" data-countdown-digit></div>
        </div>
        <div class="overlay hidden" data-pause-menu>
          <div class="panel">
            <h2>Paused</h2>
            <p class="muted">${esc(spec.subtitle)}</p>
            <button class="btn primary note-btn" data-resume>
              <span>▶ Resume</span>
              <canvas class="mini-staff" width="96" height="64" data-mini-staff="resume"></canvas>
            </button>
            <button class="btn note-btn" data-restart>
              <span>↻ Restart</span>
              <canvas class="mini-staff" width="96" height="64" data-mini-staff="restart"></canvas>
            </button>
            <button class="btn note-btn" data-quit>
              <span>${spec.bars === null ? '■ End session' : '✕ Quit'}</span>
              <canvas class="mini-staff" width="96" height="64" data-mini-staff="quit"></canvas>
            </button>
            <div class="midi-feedback muted" data-pause-feedback>Play a note or press pedal to resume.</div>
            <p class="muted" style="font-size:12px;margin:6px 0 0">${esc(KEYBOARD_HELP)}</p>
          </div>
        </div>
      </div>`;
    this.el = {
      game: $(root, '.game'),
      score: $(root, '.score'),
      mult: $(root, '.mult'),
      combo: $(root, '.combo-count'),
      progress: $(root, '.progress i'),
      sub: $(root, '.hud-sub'),
      health: $(root, '.meter.health'),
      healthBar: $(root, '.meter.health i'),
      flow: $(root, '.meter.flow'),
      flowBar: $(root, '.meter.flow i'),
      countdown: $(root, '.countdown'),
      countdownDigit: $(root, '[data-countdown-digit]'),
      pause: $(root, '[data-pause-menu]'),
    };
    if (spec.bars === null) $(root, '.progress').classList.add('hidden');

    this.session = new GameSession(sessionConfigFor(spec, settings), generator);
    app.audio.startBgm({ key: generator.key, bpm: this.session.bpm, style: 'practice' });
    this.renderer = new GameRenderer($(root, 'canvas') as HTMLCanvasElement, this.session, app.hub, {
      noteNames: settings.noteNames,
      keyHints: settings.keyHints,
      showPiano: settings.showPiano,
      zoom: settings.zoom,
      pianoRange: pianoRangeFor(spec.difficulty),
      hudHeight: HUD_HEIGHT,
    });
    this.countdownMs = spec.timed ? 3000 : 0;

    this.unsubscribers.push(
      this.session.on((event) => this.onSessionEvent(event)),
      app.hub.subscribe({
        noteOn: (e) => {
          if (!this.paused && this.countdownMs <= 0) this.session.noteOn(e.midi);
        },
        pedal: (down) => {
          if (down && !this.paused) this.session.activateFlow();
        },
        action: () => this.togglePause(),
      }),
    );
    app.setKeyboardActive(true);

    app.wirePianoToggle($(root, '[data-piano-toggle]') as HTMLButtonElement);
    const bgmBtn = $(root, '[data-bgm-toggle]');
    bgmBtn.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      app.profile.settings.bgm = !app.profile.settings.bgm;
      bgmBtn.textContent = app.profile.settings.bgm ? '🎵' : '🔇';
      app.applyAudioSettings();
      app.save();
    });
    $(root, '[data-pause]').addEventListener('click', () => this.togglePause());
    $(root, '[data-resume]').addEventListener('click', () => this.togglePause());
    $(root, '[data-restart]').addEventListener('click', () => this.app.startGame(this.spec));
    $(root, '[data-quit]').addEventListener('click', () => this.quit());
    window.addEventListener('blur', this.onBlur);

    this.raf = requestAnimationFrame(this.frame);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.app.audio.stopBgm();
    this.pauseChoices?.destroy();
    this.pauseChoices = null;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('blur', this.onBlur);
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.renderer.destroy();
    this.app.gameEnded();
  }

  private readonly onBlur = (): void => {
    if (!this.paused && !this.session.finished) this.togglePause();
  };

  private togglePause(): void {
    if (this.session.finished) return;
    this.paused = !this.paused;
    this.app.audio.pauseBgm(this.paused);
    this.el.pause.classList.toggle('hidden', !this.paused);
    this.pauseChoices?.destroy();
    this.pauseChoices = null;
    if (this.paused) {
      this.app.hub.releaseAll();
      this.mountPauseChoices();
    }
  }

  private mountPauseChoices(): void {
    const prompts = pickPromptNotes(this.spec.difficulty, 3, createRng(randomSeed()), {
      acceptAnyOctave: this.app.profile.settings.acceptAnyOctave,
      accidentalChance: Math.max(this.spec.difficulty.accidentalChance, 0.25),
    });
    const promptMap = new Map<string, NotePrompt>([
      ['resume', prompts[0]],
      ['restart', prompts[1]],
      ['quit', prompts[2]],
    ]);
    let revealedLabels = this.app.profile.settings.noteNames === 'always';
    hydrateMiniStaves(this.el.pause, promptMap, { showLabel: revealedLabels });
    const fb = this.el.pause.querySelector<HTMLElement>('[data-pause-feedback]');
    if (fb) fb.textContent = 'Play a note or press pedal to resume.';

    this.pauseChoices = new NoteChoiceController(
      this.app.hub,
      [
        { id: 'resume', prompt: prompts[0], onSelect: () => this.togglePause() },
        { id: 'restart', prompt: prompts[1], onSelect: () => this.app.startGame(this.spec) },
        { id: 'quit', prompt: prompts[2], onSelect: () => this.quit() },
      ],
      {
        acceptAnyOctave: this.app.profile.settings.acceptAnyOctave,
        graceMs: 300,
        onPedal: () => this.togglePause(),
        onWrong: (midi) => {
          this.app.audio.wrong();
          if (this.app.profile.settings.noteNames === 'mistakes' && !revealedLabels) {
            revealedLabels = true;
            hydrateMiniStaves(this.el.pause, promptMap, { showLabel: true });
          }
          if (fb) fb.textContent = `Played ${midiLabel(midi)} — play one of the pause notes`;
        },
      },
    );
  }

  private quit(): void {
    if (this.spec.bars === null && this.session.resolvedCount > 0) {
      // Endless modes: ending the session is how you finish, so it still counts.
      this.paused = false;
      this.el.pause.classList.add('hidden');
      this.session.end();
      return;
    }
    const back: Record<GameSpec['kind'], ScreenName> = { campaign: 'campaign', free: 'free', daily: 'home', dungeon: 'dungeon' };
    this.app.show(back[this.spec.kind]);
  }

  private readonly frame = (now: number): void => {
    if (this.destroyed) return;
    const dt = this.lastFrame ? Math.min(100, now - this.lastFrame) : 16;
    this.lastFrame = now;
    if (!this.paused) {
      if (this.countdownMs > 0) {
        this.countdownMs -= dt;
        this.showCountdown();
      } else {
        this.session.update(dt);
      }
    }
    this.renderer.frame(this.paused ? 0 : dt);
    this.updateHud(dt);
    this.raf = requestAnimationFrame(this.frame);
  };

  private showCountdown(): void {
    const value = this.countdownMs > 0 ? Math.ceil(this.countdownMs / 1000) : 0;
    if (value === this.lastCountdownShown) return;
    this.lastCountdownShown = value;
    const el = this.el.countdown;
    if (value > 0) {
      el.classList.remove('hidden');
      this.el.countdownDigit.innerHTML = `<span>${value}</span>`;
      this.app.audio.click(false);
    } else {
      this.el.countdownDigit.innerHTML = '<span>GO!</span>';
      this.app.audio.click(true);
      setTimeout(() => el.classList.add('hidden'), 450);
    }
  }

  private onSessionEvent(event: SessionEvent): void {
    const audio = this.app.audio;
    const stats = this.app.profile.noteStats;
    switch (event.type) {
      case 'hit':
        audio.hit(event.judgment, this.session.combo);
        for (const note of event.state.event.notes) {
          recordNoteResult(stats, note.midi, !event.state.hadMistake, event.state.reactionMs);
        }
        break;
      case 'miss':
        audio.miss();
        for (const note of event.state.event.notes) recordNoteResult(stats, note.midi, false, null);
        break;
      case 'wrong':
        audio.wrong();
        break;
      case 'combo':
        audio.milestone();
        break;
      case 'flowReady':
        audio.flowReady();
        break;
      case 'flowStart':
        audio.flowStart();
        audio.updateBgm({ intense: true });
        this.el.game.classList.add('flow-active');
        break;
      case 'flowEnd':
        audio.updateBgm({ intense: false });
        this.el.game.classList.remove('flow-active');
        break;
      case 'tempo':
        audio.updateBgm({ bpm: event.bpm });
        break;
      case 'tick':
        if (event.beat < 0 || this.app.profile.settings.metronome) audio.click(event.beat % 4 === 0);
        break;
      case 'finish':
        audio.stopBgm();
        this.el.game.classList.remove('flow-active');
        this.finishSoon(event.failed);
        break;
      default:
        break;
    }
  }

  private finishSoon(failed: boolean): void {
    if (this.finishing) return;
    this.finishing = true;
    if (failed) this.app.audio.miss();
    setTimeout(() => {
      if (this.destroyed) return;
      const summary = summarizeSession(this.session, this.spec, false);
      const report = applySession(this.app.profile, this.spec, summary, dateKey());
      this.app.save();
      this.app.showResults(this.spec, summary, report);
    }, failed ? 1400 : 900);
  }

  private updateHud(dt: number): void {
    const s = this.session;
    this.displayedScore += (s.score - this.displayedScore) * Math.min(1, dt / 90);
    if (Math.abs(s.score - this.displayedScore) < 1) this.displayedScore = s.score;
    this.el.score.textContent = Math.round(this.displayedScore).toLocaleString();
    const multiplier = s.multiplier;
    this.el.mult.textContent = `×${multiplier}`;
    this.el.mult.dataset.level = multiplier >= 4 ? 'high' : 'normal';
    if (multiplier > this.lastMultiplier) {
      this.el.mult.classList.add('bump');
      setTimeout(() => this.el.mult.classList.remove('bump'), 160);
    }
    this.lastMultiplier = multiplier;
    this.el.combo.textContent = String(s.combo);
    const progress = s.progress;
    if (progress !== null) this.el.progress.style.width = `${progress * 100}%`;

    let sub: string;
    if (this.spec.timed) sub = `⏱ ${formatTime(s.timeMs)} · ${percent(s.accuracy)} accuracy`;
    else if (this.spec.tempoRamp) sub = `Bar ${s.barsCompleted} · ♩ = ${s.bpm}`;
    else if (s.config.mode === 'tempo') sub = `♩ = ${s.bpm} · ${percent(s.accuracy)} accuracy`;
    else sub = `${s.hitCount} notes · ${percent(s.accuracy)} first try`;
    if (this.el.sub.textContent !== sub) this.el.sub.textContent = sub;

    this.el.healthBar.style.width = `${(s.health / MAX_HEALTH) * 100}%`;
    this.el.health.classList.toggle('low', s.health < 30);
    const flowFraction = s.flowActive ? s.flowRemainingMs / FLOW_DURATION_MS : s.flow / FLOW_MAX;
    this.el.flowBar.style.width = `${flowFraction * 100}%`;
    this.el.flow.classList.toggle('ready', s.flowReady);
    const flowLabel = s.flowActive ? 'Flow ×2!' : s.flowReady ? 'Flow ready — pedal!' : 'Flow';
    const label = this.el.flow.firstElementChild as HTMLElement;
    if (label.textContent !== flowLabel) label.textContent = flowLabel;
  }
}
