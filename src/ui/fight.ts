import { bgmThemeForMonster } from '../audio/monsterThemes';
import { classicalThemeForMonster } from '../music/repertoire';
import { heroClassById } from '../dungeon/classes';
import { BattleReadyGate, Combat, type CombatEvent, missPenaltyDamage } from '../dungeon/combat';
import { aggregateNextFightBuffs, itemById } from '../dungeon/items';
import { syncMetaUnlocks } from '../dungeon/meta';
import { instantiate, monsterById, monsterThemeBadge } from '../dungeon/monsters';
import { relicById } from '../dungeon/relics';
import { computeResonance } from '../dungeon/resonance';
import {
  POTION_HEAL,
  combatOptionsFor,
  completeFight,
  consumeNextFightItems,
  describeFightMusic,
  endRun,
  monsterFightDifficulty,
  monsterHpScale,
  nodeById,
  runBiome,
  runWorld,
  timerScaleFor,
  usePotion,
} from '../dungeon/run';
import { achievementById } from '../game/achievements';
import { dateKey } from '../game/daily';
import { noteWeakness, recordNoteResult } from '../game/mastery';
import { type GameSpec, sessionConfigFor } from '../game/modes';
import { applySession } from '../game/rewards';
import { FLOW_DURATION_MS, FLOW_MAX, GameSession, type SessionEvent } from '../game/session';
import { summarizeSession } from '../game/summary';
import { KEYBOARD_HELP } from '../input/keyboard';
import { MusicGenerator } from '../music/generator';
import { NoteChoiceController, type NotePrompt, pickBattleStartNotes, pickPromptNotes } from '../music/notePrompt';
import { createRng, randomSeed } from '../music/rng';
import { type KeySignature, describeKeySignature, midiLabel } from '../music/theory';
import { BattleRenderer, type BattleStageInsets } from '../render/battle';
import { hydrateMiniStaves, renderMiniGrandStaff } from '../render/miniStaff';
import { GameRenderer, type RenderOptions, pianoRangeFor } from '../render/renderer';
import type { App } from './app';
import { $, esc } from './html';

function fightLayoutMetrics(showPiano: boolean): {
  hudTop: number;
  leftInset: number;
  rightInset: number;
  pianoH: number;
  stageInsets: BattleStageInsets;
} {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const hudTop = 52;
  const leftInset = Math.round(Math.min(180, Math.max(108, w * 0.145)));
  const rightInset = Math.round(Math.min(256, Math.max(182, w * 0.22)));
  const pianoH = showPiano ? Math.round(Math.min(120, Math.max(56, h * 0.17)) + 16) : 12;
  return {
    hudTop,
    leftInset,
    rightInset,
    pianoH,
    stageInsets: {
      top: hudTop,
      bottom: pianoH,
      left: leftInset,
      right: rightInset,
    },
  };
}

/**
 * Computes countdown bounds anchored to the next Bar 1 downbeat (`targetDownbeat % 4 === 0`)
 * at least 3.2 beats ahead so the count-in and sheet music stay locked to the BGM bar grid.
 */
export function computeSyncedCountdown(bgmBeat: number): {
  targetDownbeat: number;
  startBeat: number;
  countInStartBeat: number;
} {
  const targetDownbeat = Math.ceil((bgmBeat + 3.2) / 4) * 4;
  return {
    targetDownbeat,
    startBeat: bgmBeat - targetDownbeat,
    countInStartBeat: Math.max(targetDownbeat - 4, Math.ceil(bgmBeat)),
  };
}

export class FightController {
  readonly session!: GameSession;
  private readonly combat!: Combat;
  private readonly spec!: GameSpec;
  private readonly renderer!: GameRenderer;
  private readonly battle!: BattleRenderer;
  private readonly renderOpts!: RenderOptions;
  private readonly readyGate!: BattleReadyGate;
  private readonly startKey!: KeySignature;
  private readonly el!: {
    game: HTMLElement;
    mult: HTMLElement;
    combo: HTMLElement;
    potion: HTMLButtonElement;
    flow: HTMLElement;
    flowBar: HTMLElement;
    bpmChip: HTMLElement;
    countdown: HTMLElement;
    keyCard: HTMLElement;
    stagingPrompt: HTMLElement;
    readyStaff: HTMLCanvasElement;
    readyFeedback: HTMLElement;
    countdownDigit: HTMLElement;
    pause: HTMLElement;
  };
  private readonly unsubscribers: (() => void)[] = [];
  private raf = 0;
  private lastFrame = 0;
  private endTimer = 0;
  private countdownTimer = 0;
  private readyWrongTimer = 0;
  private readyLabelsShown = false;
  private lastCastEventId = 0;
  private bgmBeatOrigin: number | null = null;
  private phase: 'staging' | 'countdown' | 'active' = 'staging';
  private paused = false;
  private lastMultiplier = 1;
  private finishing = false;
  private destroyed = false;
  private pauseChoices: NoteChoiceController | null = null;

  constructor(
    private readonly app: App,
    private readonly nodeId: string,
    root: HTMLElement,
  ) {
    const run = app.profile.dungeon.activeRun;
    const node = run ? nodeById(run, nodeId) : undefined;
    if (!run || !node || !node.monsterId) {
      this.destroyed = true;
      queueMicrotask(() => app.show('dungeon'));
      return;
    }

    const def = monsterById(node.monsterId);
    const biome = runBiome(run);
    const world = runWorld(run);
    const activeItems = consumeNextFightItems(run);
    const itemBuffs = aggregateNextFightBuffs(activeItems);
    if (activeItems.length > 0) app.save();

    run.difficulty.keyboardRange = app.effectiveKeyboardRange();
    const diff = monsterFightDifficulty(run, node, def);
    if (itemBuffs.bpmMult !== 1) {
      diff.bpm = Math.max(36, Math.round(diff.bpm * itemBuffs.bpmMult));
    }
    this.spec = {
      kind: 'dungeon',
      title: `W${world.index} · Act ${run.floor + 1} · ${def.name}`,
      subtitle: def.taunt,
      difficulty: diff,
      mode: 'tempo',
      bars: null,
      useHealth: false,
      tempoRamp: Boolean(def.music?.tempoRamp),
      seed: null,
      timed: false,
    };

    const settings = app.profile.settings;
    const weakness = (midi: number) => noteWeakness(app.profile.noteStats, midi);
    const monsterTheme = bgmThemeForMonster(def);
    const classicalTheme = classicalThemeForMonster(def);
    const generator = new MusicGenerator(this.spec.difficulty, createRng(randomSeed()), weakness, {
      initialAdaptation: itemBuffs.initialAdaptation ?? -0.8,
      adaptationProfile: 'fightRamp',
      progression: monsterTheme.progression,
      motif: classicalTheme.motifDegrees,
    });
    const keyInfo = describeKeySignature(generator.key);
    const musicInfo = describeFightMusic(this.spec.difficulty);
    const themeBadge = monsterThemeBadge(def);
    this.session = new GameSession(
      {
        ...sessionConfigFor(this.spec, settings),
        leadInBeats: 4,
        timingLeniency: settings.timingLeniency * world.timingLeniency * itemBuffs.timingLeniency,
      },
      generator,
    );

    const pianoRange = pianoRangeFor(this.spec.difficulty);
    this.startKey = generator.key;
    this.readyLabelsShown = settings.noteNames === 'always';
    const startPrompts = pickBattleStartNotes(this.spec.difficulty, createRng(randomSeed()), {
      key: this.startKey,
      acceptAnyOctave: settings.acceptAnyOctave,
      weakness,
      pianoRange,
    });
    this.readyGate = new BattleReadyGate(startPrompts, settings.acceptAnyOctave, 250);

    const metrics = fightLayoutMetrics(settings.showPiano);
    root.innerHTML = `
      <div class="game dungeon-fight" style="--left-inset:${metrics.leftInset}px;--right-inset:${metrics.rightInset}px;--piano-h:${metrics.pianoH}px">
        <canvas class="score-canvas"></canvas>
        <canvas class="battle"></canvas>
        <div class="fight-hud">
          <div class="hud-left">
            <div class="fight-room">${world.icon} W${world.index} · Act ${run.floor + 1} · ${biome.icon} ${esc(biome.name)}</div>
            <span class="biome-aura-chip" title="${esc(biome.aura.summary)}">${biome.aura.icon} ${esc(biome.aura.name)}</span>
            <span class="biome-aura-chip fight-music-chip" title="${esc(keyInfo.summary)} · 🎻 ${esc(classicalTheme.title)} (${esc(classicalTheme.composer)})${def.music ? ` · ${esc(def.music.styleLabel)}` : ''} · ${esc(musicInfo.summary)}">🎼 ${esc(keyInfo.title.replace(/^Key of /, ''))} · ${themeBadge.icon} ${esc(themeBadge.label)} · ♩ <span data-fight-bpm>${this.session.bpm}</span></span>
            <div class="combo"><span class="mult">×1</span><span class="combo-count">0</span></div>
          </div>
          <div class="hud-right">
            <button class="btn potion-btn" data-potion title="Drink Healing Potion (+${POTION_HEAL} HP)">🧪 ×${run.hero.potions}</button>
            <div class="meter flow" title="Fill it with clean playing, then press the sustain pedal or Space"><span>Fury</span><div class="bar"><i></i></div></div>
            <button class="pill hud-piano-pill" data-piano-toggle></button>
            <button class="icon-btn" data-metro-toggle title="Metronome click (on/off)">${settings.metronome ? '⏱️' : '🔕'}</button>
            <button class="icon-btn" data-bgm-toggle title="Background music in ${esc(keyInfo.title)} (click to mute/unmute)">${settings.bgm ? '🎵' : '🔇'}</button>
            <button class="icon-btn" data-pause title="Pause (Esc)">⏸</button>
          </div>
        </div>
        <div class="overlay countdown battle-countdown" data-battle-countdown>
          <div class="countdown-key-card">
            <div class="countdown-monster-kicker">${def.tier === 'boss' ? `👑 BOSS · ${esc(def.name)}` : `⚔️ ${esc(def.name)}`}</div>
            ${def.taunt ? `<div class="countdown-monster-taunt">“${esc(def.taunt)}”</div>` : ''}
            <div class="countdown-key-kicker">🎼 Key Signature &amp; Tempo · Lv ${musicInfo.rating} · 🎻 ${esc(classicalTheme.title)} (${esc(classicalTheme.composer)})</div>
            <div class="countdown-key-title">${esc(keyInfo.title)}</div>
            <div class="countdown-key-notes">
              ${
                keyInfo.accidentals.length > 0
                  ? keyInfo.accidentals.map((acc) => `<span class="key-acc-pill">${esc(acc)}</span>`).join('')
                  : '<span class="key-acc-pill natural">No Sharps or Flats (All Natural)</span>'
              }
            </div>
            <div class="countdown-style-row">
              <span class="countdown-bpm-pill">♩ ${this.session.bpm} BPM${this.spec.tempoRamp ? ' · 🔥 Accelerating' : ''}</span>
              <span class="countdown-style-pill">${themeBadge.icon} ${esc(themeBadge.label)}${def.music ? ` · ${esc(def.music.styleLabel.replace(/^[^·]+·\s*/, ''))}` : ''}</span>
            </div>
            ${
              activeItems.length > 0
                ? `<div class="countdown-style-row">${activeItems
                    .map((id) => {
                      const it = itemById(id);
                      return `<span class="countdown-bpm-pill">${it.icon} ${esc(it.name)} (${esc(it.shortEffect)})</span>`;
                    })
                    .join('')}</div>`
                : ''
            }
          </div>
          <div class="battle-ready-box" data-staging-prompt>
            <div class="ready-instruction">Play these notes to clear the fog &amp; begin</div>
            <canvas class="mini-grand-staff" width="210" height="132" data-ready-staff data-ready-midis="${startPrompts.map((p) => p.midi).join(',')}"></canvas>
            <div class="ready-feedback" data-ready-feedback>Play together or one at a time · 0 / ${startPrompts.length}</div>
            <div class="ready-subhint">Computer keys: Z / X shifts octave · or click piano keys below</div>
          </div>
          <div class="countdown-digit hidden" data-countdown-digit></div>
        </div>
        <div class="overlay hidden" data-pause-menu>
          <div class="panel">
            <h2>Paused</h2>
            <p class="muted">${esc(def.name)} — "${esc(def.taunt)}"</p>
            <button class="btn primary note-btn" data-resume>
              <span>▶ Resume</span>
              <canvas class="mini-staff" width="96" height="64" data-mini-staff="resume"></canvas>
            </button>
            <button class="btn note-btn" data-flee>
              <span>🏃 Flee to map</span>
              <canvas class="mini-staff" width="96" height="64" data-mini-staff="flee"></canvas>
            </button>
            <div class="midi-feedback muted" data-pause-feedback>Play a note or press pedal to resume.</div>
            <p class="muted" style="font-size:12px;margin:6px 0 0">${esc(KEYBOARD_HELP)}</p>
          </div>
        </div>
      </div>`;

    this.el = {
      game: $(root, '.game'),
      mult: $(root, '.mult'),
      combo: $(root, '.combo-count'),
      potion: $(root, '[data-potion]') as HTMLButtonElement,
      flow: $(root, '.meter.flow'),
      flowBar: $(root, '.meter.flow i'),
      bpmChip: $(root, '[data-fight-bpm]'),
      countdown: $(root, '[data-battle-countdown]'),
      keyCard: $(root, '.countdown-key-card'),
      stagingPrompt: $(root, '[data-staging-prompt]'),
      readyStaff: $(root, '[data-ready-staff]') as HTMLCanvasElement,
      readyFeedback: $(root, '[data-ready-feedback]'),
      countdownDigit: $(root, '[data-countdown-digit]'),
      pause: $(root, '[data-pause-menu]'),
    };
    this.renderReadyStaff();

    const resonance = computeResonance(app.profile);
    const baseOpts = combatOptionsFor(run, app.profile.dungeon, resonance);
    const combatOpts = {
      ...baseOpts,
      damageMult: baseOpts.damageMult * itemBuffs.damageMult,
      startShield: baseOpts.startShield + itemBuffs.startShield,
      startFlow: baseOpts.startFlow + itemBuffs.startFlow,
    };
    const hpScale = monsterHpScale(def, this.spec.difficulty, baseOpts.damageMult);
    const monster = instantiate(
      def,
      run.floor,
      timerScaleFor(run, settings, app.profile.dungeon) * itemBuffs.timerScale,
      hpScale,
    );
    this.combat = new Combat(this.session, run.hero, monster, combatOpts);

    this.renderOpts = {
      noteNames: settings.noteNames,
      keyHints: settings.keyHints,
      showPiano: settings.showPiano,
      zoom: settings.zoom,
      pianoRange,
      hudHeight: metrics.hudTop,
      leftInset: metrics.leftInset,
      rightInset: metrics.rightInset,
      monsterAccent: def.palette.accent,
      hideCanvasCountIn: true,
      fogNotes: true,
      combatHud: () => {
        const intent = this.combat.currentIntent;
        const proj = this.combat.projectedIntentDamage;
        const adaptation = this.session.source.adaptationLevel ?? 0;
        const missPenalty = missPenaltyDamage({
          adaptationLevel: adaptation,
          monsterDamage: this.combat.monster.damage,
          armorPlate: this.combat.hero.relics.includes('armorPlate'),
        });
        return {
          heroHp: Math.max(0, this.combat.hero.hp),
          heroMaxHp: this.combat.hero.maxHp,
          heroShield: this.combat.hero.shield ?? 0,
          monsterName: this.combat.monster.def.name,
          monsterHp: Math.max(0, this.combat.monsterHp),
          monsterMaxHp: this.combat.monster.maxHp,
          monsterShield: this.combat.monsterShield,
          intentKind: intent.kind,
          intentName: intent.name,
          intentDamage: proj.total,
          intentHits: proj.hits,
          intentAmount: intent.shield ?? intent.strength ?? intent.heal ?? 0,
          attackProgress: this.combat.attackProgress,
          windingUp: this.combat.windingUp,
          enrage: this.combat.enrage,
          adaptation,
          missPenalty,
        };
      },
    };

    this.renderer = new GameRenderer($(root, '.score-canvas') as HTMLCanvasElement, this.session, app.hub, this.renderOpts);
    this.session.finishingLeadBeats = Math.max(4, this.renderer.rightEdgeBeat - this.session.beat - 0.5);
    this.battle = new BattleRenderer(
      $(root, '.battle') as HTMLCanvasElement,
      this.combat,
      monster,
      biome.theme,
      run.classId,
      metrics.stageInsets,
    );
    app.audio.startBgm({
      key: generator.key,
      bpm: this.session.bpm,
      style: def.tier === 'boss' ? 'boss' : 'battle',
      theme: monsterTheme,
    });

    this.unsubscribers.push(
      this.session.on((event) => this.onSessionEvent(event)),
      this.combat.on((event) => this.onCombatEvent(event)),
      app.hub.subscribe({
        noteOn: (e) => {
          if (this.paused || this.combat.outcome !== null) return;
          if (this.phase === 'staging') {
            this.handleStagingNote(e.midi);
            return;
          }
          this.session.noteOn(e.midi);
        },
        pedal: (down) => {
          if (down && !this.paused && this.phase === 'active' && this.combat.outcome === null) {
            this.session.activateFlow();
          }
        },
        action: () => this.togglePause(),
      }),
    );
    app.setKeyboardActive(true);

    app.wirePianoToggle($(root, '[data-piano-toggle]') as HTMLButtonElement);

    this.el.potion.addEventListener('click', () => {
      this.el.potion.blur();
      if (this.paused || this.combat.outcome !== null) return;
      const beforeShield = run.hero.shield ?? 0;
      if (usePotion(run.hero, this.session)) {
        this.app.audio.heal();
        this.battle.showHeal(POTION_HEAL);
        if ((run.hero.shield ?? 0) > beforeShield) {
          this.battle.showShield((run.hero.shield ?? 0) - beforeShield);
        }
        this.updateHud();
      }
    });
    const metroBtn = $(root, '[data-metro-toggle]');
    metroBtn.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      app.profile.settings.metronome = !app.profile.settings.metronome;
      metroBtn.textContent = app.profile.settings.metronome ? '⏱️' : '🔕';
      app.audio.updateBgmMetronome(app.profile.settings.metronome);
      app.save();
    });
    const bgmBtn = $(root, '[data-bgm-toggle]');
    bgmBtn.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      app.profile.settings.bgm = !app.profile.settings.bgm;
      bgmBtn.textContent = app.profile.settings.bgm ? '🎵' : '🔇';
      app.applyAudioSettings();
      app.save();
    });
    $(root, '[data-pause]').addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.togglePause();
    });
    $(root, '[data-resume]').addEventListener('click', () => this.togglePause());
    $(root, '[data-flee]').addEventListener('click', () => {
      this.app.save();
      this.app.show('dungeon');
    });
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('resize', this.onResize);

    this.updateHud();
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.app.audio.stopBgm();
    this.pauseChoices?.destroy();
    this.pauseChoices = null;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.endTimer);
    clearTimeout(this.countdownTimer);
    clearTimeout(this.readyWrongTimer);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('resize', this.onResize);
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.combat.destroy();
    this.battle.destroy();
    this.renderer.destroy();
    this.app.gameEnded();
  }

  private readonly onBlur = (): void => {
    if (!this.paused && this.combat.outcome === null) this.togglePause();
  };

  private readonly onResize = (): void => {
    const metrics = fightLayoutMetrics(this.renderOpts.showPiano);
    this.el.game.style.setProperty('--left-inset', `${metrics.leftInset}px`);
    this.el.game.style.setProperty('--right-inset', `${metrics.rightInset}px`);
    this.el.game.style.setProperty('--piano-h', `${metrics.pianoH}px`);
    this.renderOpts.hudHeight = metrics.hudTop;
    this.renderOpts.leftInset = metrics.leftInset;
    this.renderOpts.rightInset = metrics.rightInset;
    this.battle.setStageInsets(metrics.stageInsets);
    this.renderer.resize();
  };

  private togglePause(): void {
    if (this.combat.outcome !== null) return;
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
    const prompts = pickPromptNotes(this.spec.difficulty, 2, createRng(randomSeed()), {
      acceptAnyOctave: true,
      accidentalChance: Math.max(this.spec.difficulty.accidentalChance, 0.25),
    });
    const promptMap = new Map<string, NotePrompt>([
      ['resume', prompts[0]],
      ['flee', prompts[1]],
    ]);
    let revealedLabels = this.app.profile.settings.noteNames === 'always';
    hydrateMiniStaves(this.el.pause, promptMap, { showLabel: revealedLabels });
    const fb = this.el.pause.querySelector<HTMLElement>('[data-pause-feedback]');
    if (fb) fb.textContent = 'Play a note or press pedal to resume.';

    this.pauseChoices = new NoteChoiceController(
      this.app.hub,
      [
        { id: 'resume', prompt: prompts[0], onSelect: () => this.togglePause() },
        {
          id: 'flee',
          prompt: prompts[1],
          onSelect: () => {
            this.app.save();
            this.app.show('dungeon');
          },
        },
      ],
      {
        acceptAnyOctave: true,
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

  private renderReadyStaff(wrongFlash = false): void {
    renderMiniGrandStaff(this.el.readyStaff, this.readyGate.prompts, {
      key: this.startKey,
      matchedIndices: this.readyGate.matchedSet,
      wrongFlash,
      showLabel: this.readyLabelsShown,
    });
  }

  private handleStagingNote(midi: number): void {
    const res = this.readyGate.noteOn(midi);
    if (res.outcome === 'ignored' || res.outcome === 'already') return;
    if (res.outcome === 'matched') {
      clearTimeout(this.readyWrongTimer);
      this.renderReadyStaff(false);
      this.el.readyFeedback.textContent = `✓ ${this.readyGate.matchedCount} / ${this.readyGate.prompts.length} matched`;
      this.el.readyFeedback.classList.add('matched');
      this.el.readyFeedback.classList.remove('wrong');
      if (res.ready) this.beginCountdown();
      return;
    }
    this.app.audio.wrong();
    if (this.app.profile.settings.noteNames === 'mistakes') {
      this.readyLabelsShown = true;
    }
    this.renderReadyStaff(true);
    this.el.readyFeedback.textContent = `Played ${midiLabel(midi)} — play the shown notes`;
    this.el.readyFeedback.classList.remove('matched');
    this.el.readyFeedback.classList.add('wrong');
    clearTimeout(this.readyWrongTimer);
    this.readyWrongTimer = window.setTimeout(() => {
      if (!this.destroyed && this.phase === 'staging') this.renderReadyStaff(false);
    }, 350);
  }

  private beginCountdown(): void {
    if (this.phase !== 'staging') return;
    clearTimeout(this.readyWrongTimer);
    this.phase = 'countdown';
    this.renderOpts.fogNotes = false;
    this.el.keyCard.classList.add('hidden');
    this.el.stagingPrompt.classList.add('hidden');
    this.el.countdownDigit.classList.remove('hidden');

    const bgmBeat = this.app.audio.bgmBeat;
    if (bgmBeat !== null) {
      const { targetDownbeat, startBeat, countInStartBeat } = computeSyncedCountdown(bgmBeat);
      this.bgmBeatOrigin = targetDownbeat;
      this.session.alignBeat(startBeat);
      this.app.audio.setBgmMetronome({
        startStep: countInStartBeat * 2,
        fightStartStep: targetDownbeat * 2,
        keepAfterCountIn: this.app.profile.settings.metronome,
      });
      this.el.countdownDigit.innerHTML =
        startBeat < -4 ? '<span class="fight-pickup">GET READY</span>' : `<span>${Math.ceil(-startBeat)}</span>`;
    } else {
      this.bgmBeatOrigin = null;
    }
  }

  private readonly frame = (now: number): void => {
    if (this.destroyed) return;
    const dt = this.lastFrame ? Math.min(100, now - this.lastFrame) : 16;
    this.lastFrame = now;
    if (!this.paused && this.combat.outcome === null) {
      this.session.finishingLeadBeats = Math.max(4, this.renderer.rightEdgeBeat - this.session.beat - 0.5);
      if (this.phase === 'staging') {
        this.readyGate.advance(dt);
      } else {
        const bgmBeat = this.bgmBeatOrigin !== null ? this.app.audio.bgmBeat : null;
        if (bgmBeat !== null && this.bgmBeatOrigin !== null) {
          this.session.updateToBeat(bgmBeat - this.bgmBeatOrigin, dt);
        } else {
          this.session.update(dt);
        }
        if (this.session.beat >= 0) {
          this.phase = 'active';
          this.combat.update(dt);
        }
      }
    }
    if (!this.paused && this.phase !== 'staging' && this.combat.outcome === null) {
      const edgeBeat = this.renderer.rightEdgeBeat;
      for (const state of this.session.events) {
        const ev = state.event;
        if (ev.id <= this.lastCastEventId) continue;
        if (ev.beat > edgeBeat) break;
        this.lastCastEventId = ev.id;
        const clefY = ev.notes.every((n) => n.clef === 'bass')
          ? 0.62
          : ev.notes.every((n) => n.clef === 'treble')
            ? 0.36
            : 0.48;
        this.battle.pulseCast(clefY);
      }
    }
    const visualDt = this.paused ? 0 : dt;
    this.renderer.frame(visualDt);
    this.battle.frame(visualDt);
    this.updateHud();
    this.raf = requestAnimationFrame(this.frame);
  };

  private onSessionEvent(event: SessionEvent): void {
    const audio = this.app.audio;
    const stats = this.app.profile.noteStats;
    switch (event.type) {
      case 'tick':
        if (event.beat < -4) {
          this.el.countdown.classList.remove('hidden');
          this.el.countdownDigit.innerHTML = '<span class="fight-pickup">GET READY</span>';
        } else if (event.beat < 0) {
          this.el.countdown.classList.remove('hidden');
          this.el.countdownDigit.innerHTML = `<span>${-event.beat}</span>`;
          if (this.bgmBeatOrigin === null) audio.click(event.beat === -4);
        } else if (event.beat === 0) {
          this.el.countdown.classList.remove('hidden');
          this.el.countdownDigit.innerHTML = '<span class="fight-go">⚔️ FIGHT!</span>';
          if (this.bgmBeatOrigin === null) audio.click(true);
          clearTimeout(this.countdownTimer);
          this.countdownTimer = window.setTimeout(() => this.el.countdown.classList.add('hidden'), 450);
        } else if (this.bgmBeatOrigin === null && this.app.profile.settings.metronome) {
          audio.click(event.beat % 4 === 0);
        }
        break;
      case 'tempo':
        audio.updateBgm({ bpm: event.bpm });
        this.el.bpmChip.textContent = String(event.bpm);
        break;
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
        this.battle.setFury(true);
        break;
      case 'flowEnd':
        audio.updateBgm({ intense: this.combat.phase2 });
        this.el.game.classList.remove('flow-active');
        this.battle.setFury(false);
        break;
      default:
        break;
    }
  }

  private onCombatEvent(event: CombatEvent): void {
    const audio = this.app.audio;
    switch (event.type) {
      case 'heroStrike':
        audio.swordHit(event.crit);
        break;
      case 'fury':
        audio.fury();
        break;
      case 'monsterWindup':
        audio.monsterWindup();
        break;
      case 'monsterAttack':
        if (event.damage === 0 && event.blocked > 0) audio.shieldBlock();
        else audio.monsterAttack();
        break;
      case 'monsterShield':
      case 'shieldBreak':
        audio.shieldBlock();
        break;
      case 'monsterBuff':
      case 'monsterCharge':
        audio.monsterBuff();
        break;
      case 'phase2':
        audio.bossPhase2();
        this.session.bpm = Math.min(160, this.session.bpm + 6);
        this.el.bpmChip.textContent = String(this.session.bpm);
        audio.updateBgm({ bpm: this.session.bpm, intense: true });
        break;
      case 'heal':
        audio.heal();
        break;
      case 'revive':
        audio.levelUp();
        break;
      case 'finishingStart':
        audio.updateBgm({ intense: true, finishing: true });
        break;
      case 'finishingSent':
        audio.finishingCast(this.session.source.key, event.notes);
        break;
      case 'finishingHit':
        audio.finishingResolve(this.session.source.key, event.notes);
        break;
      case 'finishingMiss':
        audio.finishingMiss(this.session.source.key);
        break;
      case 'end':
        audio.stopBgm();
        this.el.game.classList.remove('flow-active');
        this.battle.setFury(false);
        this.finishSoon(event.outcome);
        break;
      default:
        break;
    }
  }

  private finishSoon(outcome: 'victory' | 'defeat'): void {
    if (this.finishing) return;
    this.finishing = true;
    const run = this.app.profile.dungeon.activeRun;
    if (!run) return;

    if (outcome === 'victory') this.app.audio.monsterDie();
    else this.app.audio.miss();

    this.endTimer = window.setTimeout(() => {
      if (this.destroyed) return;
      const summary = summarizeSession(this.session, this.spec, false);
      if (outcome === 'victory') {
        const reward = completeFight(run, this.nodeId, createRng(randomSeed()), this.app.profile.dungeon, 0);
        const report = applySession(this.app.profile, this.spec, summary, dateKey());
        reward.xp = report.xpGained;
        this.notifyProgress(report);
        this.notifyMetaUnlocks();
        this.app.save();
        this.app.show('dungeon');
      } else {
        const report = applySession(this.app.profile, this.spec, summary, dateKey());
        this.notifyProgress(report);
        const postRes = computeResonance(this.app.profile);
        const runSummary = endRun(this.app.profile.dungeon, run, 'defeat', postRes);
        this.notifyMetaUnlocks();
        this.app.save();
        this.app.showDungeonRunEnd(runSummary);
      }
    }, outcome === 'victory' ? 1300 : 1600);
  }

  private notifyMetaUnlocks(): void {
    const unlocked = syncMetaUnlocks(this.app.profile.dungeon, computeResonance(this.app.profile));
    for (const cid of unlocked.classes) {
      const cls = heroClassById(cid);
      this.app.toast(cls.icon, `Class Unlocked: ${cls.name}`, cls.passiveName);
    }
    for (const rid of unlocked.relics) {
      const r = relicById(rid);
      this.app.toast(r.icon, `Relic Unlocked: ${r.name}`, r.description);
    }
    const clsAch = achievementById('dungeon-class-unlock');
    if (clsAch && !this.app.profile.achievements[clsAch.id] && this.app.profile.dungeon.unlockedClasses.length >= 2) {
      this.app.profile.achievements[clsAch.id] = Date.now();
      this.app.toast(clsAch.icon, `Achievement: ${clsAch.name}`, clsAch.description);
    }
  }

  private notifyProgress(report: ReturnType<typeof applySession>): void {
    if (report.levelAfter.level > report.levelBefore.level) {
      this.app.audio.levelUp();
      this.app.toast('⬆️', `Level ${report.levelAfter.level}!`, report.levelAfter.title);
    }
    for (const a of report.newAchievements) {
      this.app.toast(a.icon, `Achievement: ${a.name}`, a.description);
    }
  }

  private updateHud(): void {
    const s = this.session;
    const multiplier = s.multiplier;
    this.el.mult.textContent = `×${multiplier}`;
    this.el.mult.dataset.level = multiplier >= 4 ? 'high' : 'normal';
    if (multiplier > this.lastMultiplier) {
      this.el.mult.classList.add('bump');
      setTimeout(() => this.el.mult.classList.remove('bump'), 160);
    }
    this.lastMultiplier = multiplier;
    this.el.combo.textContent = String(s.combo);

    const hero = this.combat.hero;
    this.el.potion.textContent = `🧪 ×${hero.potions}`;
    this.el.potion.disabled = hero.potions <= 0 || hero.hp >= hero.maxHp || this.combat.outcome !== null;

    const flowFraction = s.flowActive ? s.flowRemainingMs / FLOW_DURATION_MS : s.flow / FLOW_MAX;
    this.el.flowBar.style.width = `${flowFraction * 100}%`;
    this.el.flow.classList.toggle('ready', s.flowReady);
    const flowLabel = s.flowActive ? 'FURY ×2!' : s.flowReady ? 'Fury ready — pedal!' : 'Fury';
    const label = this.el.flow.firstElementChild as HTMLElement;
    if (label.textContent !== flowLabel) label.textContent = flowLabel;
  }
}
