import { AudioEngine } from '../audio/audio';
import type { RunSummary } from '../dungeon/run';
import type { RewardReport } from '../game/rewards';
import type { GameSpec } from '../game/modes';
import { type Profile, clearProfile, createProfile, loadProfile, saveProfile } from '../game/profile';
import { levelFromXp } from '../game/progression';
import type { GameSession } from '../game/session';
import type { SessionSummary } from '../game/summary';
import { ComputerKeyboard } from '../input/keyboard';
import { type InputSource, InputHub } from '../input/inputHub';
import { MidiManager } from '../input/midi';
import {
  type ResolvedKeyboardRange,
  clampDifficultyToKeyboard,
  detectKeyboardPreset,
  resolveKeyboardRange,
} from '../music/keyboardRange';
import { renderCampaign } from './campaign';
import { renderDungeon } from './dungeon';
import { FightController } from './fight';
import { renderFreePlay } from './freeplay';
import { GameController } from './game';
import { renderHome } from './home';
import { $, esc } from './html';
import { renderResults } from './results';
import { renderSettings } from './settings';
import { renderStats } from './stats';

export type ScreenName = 'home' | 'campaign' | 'free' | 'stats' | 'settings' | 'dungeon';

export class App {
  profile: Profile;
  readonly hub = new InputHub();
  readonly midi: MidiManager;
  readonly keyboard: ComputerKeyboard;
  readonly audio = new AudioEngine();
  readonly screen: HTMLElement;
  private readonly header: HTMLElement;
  private readonly toasts: HTMLElement;
  private game: { destroy(): void; readonly session: GameSession } | null = null;
  private keyboardActive = false;
  private cleanup: (() => void) | null = null;
  private knownDevices = new Set<string>();
  private lastMidiRetryMs = 0;

  constructor(root: HTMLElement) {
    this.profile = loadProfile(localStorage);
    root.innerHTML = `
      <header class="topbar"></header>
      <main id="screen"></main>
      <div id="toasts"></div>`;
    this.header = $(root, '.topbar');
    this.screen = $(root, '#screen');
    this.toasts = $(root, '#toasts');

    this.midi = new MidiManager(this.hub);
    this.midi.onChange = () => this.onMidiChange();
    this.keyboard = new ComputerKeyboard(this.hub, () => this.keyboardActive);
    this.applyAudioSettings();

    this.hub.subscribe({
      noteOn: (e) => {
        if (this.shouldPlaySound(e.source)) {
          this.audio.unlock();
          this.audio.noteOn(e.midi, e.velocity);
        }
      },
      noteOff: (e) => this.audio.noteOff(e.midi),
      pedal: (down) => this.audio.setSustain(down),
    });
    const unlock = () => {
      this.audio.unlock();
      if (!this.midi.connected && this.midi.status !== 'unsupported' && Date.now() - this.lastMidiRetryMs > 5000) {
        this.lastMidiRetryMs = Date.now();
        void this.midi.retry();
      }
    };
    window.addEventListener('pointerdown', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });

    this.renderHeader();
    this.show('home');
    void this.midi.init();
    if (import.meta.env.DEV) (window as unknown as { sightReader: App }).sightReader = this;
  }

  /** The running game session, if any (used by the dev console hook). */
  get session(): GameSession | null {
    return this.game?.session ?? null;
  }

  // ---------------------------------------------------------------------------

  show(name: ScreenName): void {
    this.teardown();
    document.body.classList.remove('playing');
    this.setKeyboardActive(false);
    const renderers: Record<ScreenName, (app: App) => void> = {
      home: renderHome,
      campaign: renderCampaign,
      free: renderFreePlay,
      stats: renderStats,
      settings: renderSettings,
      dungeon: (app) => renderDungeon(app),
    };
    renderers[name](this);
    window.scrollTo(0, 0);
    this.renderHeader();
  }

  startGame(spec: GameSpec): void {
    this.teardown();
    this.audio.unlock();
    document.body.classList.add('playing');
    const boundedSpec: GameSpec = {
      ...spec,
      difficulty: clampDifficultyToKeyboard(spec.difficulty, this.effectiveKeyboardRange()),
    };
    this.game = new GameController(this, boundedSpec, this.screen);
  }

  startFight(nodeId: string): void {
    this.teardown();
    this.audio.unlock();
    document.body.classList.add('playing');
    this.game = new FightController(this, nodeId, this.screen);
  }

  showDungeonRunEnd(summary: RunSummary): void {
    this.teardown();
    document.body.classList.remove('playing');
    this.setKeyboardActive(false);
    renderDungeon(this, summary);
    window.scrollTo(0, 0);
    this.renderHeader();
  }

  showResults(spec: GameSpec, summary: SessionSummary, report: RewardReport): void {
    this.teardown();
    document.body.classList.remove('playing');
    this.setKeyboardActive(false);
    renderResults(this, spec, summary, report);
    window.scrollTo(0, 0);
    this.renderHeader();
  }

  /** Called by the game controller once it has torn itself down. */
  gameEnded(): void {
    this.game = null;
  }

  /** Registers a function to run when the current screen is left. */
  onLeave(fn: () => void): void {
    const previous = this.cleanup;
    this.cleanup = () => {
      previous?.();
      fn();
    };
  }

  private teardown(): void {
    this.audio.stopBgm();
    this.cleanup?.();
    this.cleanup = null;
    if (this.game) {
      this.game.destroy();
      this.game = null;
    }
    this.hub.releaseAll();
  }

  setKeyboardActive(active: boolean): void {
    this.keyboardActive = active;
  }

  save(): void {
    saveProfile(localStorage, this.profile);
    this.renderHeader();
  }

  resetProgress(): void {
    const settings = this.profile.settings;
    clearProfile(localStorage);
    this.profile = createProfile();
    this.profile.settings = settings;
    this.save();
  }

  applyAudioSettings(): void {
    this.audio.setVolume(this.profile.settings.volume);
    this.audio.sfxEnabled = this.profile.settings.sfx;
    this.audio.setBgmEnabled(this.profile.settings.bgm);
    this.audio.setBgmVolume(this.profile.settings.bgmVolume);
  }

  private shouldPlaySound(source: InputSource): boolean {
    const mode = this.profile.settings.instrumentSound;
    return mode === 'on' || (mode === 'auto' && source !== 'midi');
  }

  pianoSoundInfo(): { active: boolean; headerLabel: string; hudLabel: string; title: string } {
    const mode = this.profile.settings.instrumentSound;
    if (mode === 'on') {
      return {
        active: true,
        headerLabel: '🔊 Piano: On',
        hudLabel: '🎹 On',
        title: 'Piano sound is ON for all inputs (MIDI + keys + mouse) — click to turn off',
      };
    }
    if (mode === 'auto') {
      return {
        active: false,
        headerLabel: '🎹 Piano: Auto',
        hudLabel: '🎹 Auto',
        title: 'Piano sound is Auto (keys/mouse only, silent for MIDI) — click to play for all inputs',
      };
    }
    return {
      active: false,
      headerLabel: '🔇 Piano: Off',
      hudLabel: '🎹 Off',
      title: 'Piano sound is OFF — click to turn on for all inputs',
    };
  }

  togglePianoSound(): void {
    this.profile.settings.instrumentSound =
      this.profile.settings.instrumentSound === 'on' ? 'off' : 'on';
    this.save();
  }

  /** Wires an in-game HUD piano sound toggle button and keeps its state in sync. */
  wirePianoToggle(btn: HTMLButtonElement): void {
    const sync = () => {
      const info = this.pianoSoundInfo();
      btn.textContent = info.hudLabel;
      btn.title = info.title;
      btn.classList.toggle('active-pill', info.active);
      btn.setAttribute('aria-pressed', String(info.active));
    };
    sync();
    btn.addEventListener('click', (e) => {
      (e.currentTarget as HTMLElement).blur();
      this.togglePianoSound();
      sync();
    });
  }

  toast(icon: string, title: string, detail = ''): void {
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = `<span class="icon">${icon}</span><div><b>${esc(title)}</b>${detail ? `<small>${esc(detail)}</small>` : ''}</div>`;
    this.toasts.append(el);
    setTimeout(() => {
      el.style.transition = 'opacity 0.4s';
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 450);
    }, 3800);
  }

  effectiveKeyboardInfo(): ResolvedKeyboardRange {
    return resolveKeyboardRange(
      this.profile.settings.keyboardSizing,
      this.profile.settings.keyboardRange,
      this.midi.devices,
    );
  }

  effectiveKeyboardRange(): [number, number] {
    return this.effectiveKeyboardInfo().range;
  }

  private onMidiChange(): void {
    const current = new Set(this.midi.devices);
    const detected = this.profile.settings.keyboardSizing === 'auto' ? detectKeyboardPreset(this.midi.devices) : null;
    if (detected) {
      this.profile.settings.keyboardRange = [...detected.range] as [number, number];
    }
    for (const name of current) {
      if (!this.knownDevices.has(name)) {
        const detail = detected ? `${name} · ${detected.name}` : name;
        this.toast('🎹', 'MIDI keyboard connected', detail);
      }
    }
    this.knownDevices = current;
    this.renderHeader();
    if (this.screen.querySelector('[data-kb-info]')) this.show('settings');
  }

  midiSummary(): { state: string; text: string } {
    switch (this.midi.status) {
      case 'pending':
        return { state: 'pending', text: 'Connecting MIDI…' };
      case 'unsupported':
        return { state: 'error', text: 'No Web MIDI — use Chrome or Edge' };
      case 'denied':
        return { state: 'error', text: 'MIDI access blocked' };
      default:
        return this.midi.devices.length
          ? { state: 'ready', text: this.midi.devices.join(', ') }
          : { state: 'none', text: 'No MIDI keyboard — using computer keys' };
    }
  }

  async connectBluetoothMidi(): Promise<void> {
    if (!this.midi.bluetoothSupported) {
      const origin = typeof window !== 'undefined' ? window.location.origin : 'http://192.168.0.5:5173';
      this.toast(
        '📶',
        'Web Bluetooth MIDI unavailable',
        `Use Chrome or Edge on https://, localhost, or whitelist ${origin} in chrome://flags/#unsafely-treat-insecure-origin-as-secure.`,
      );
      return;
    }
    const res = await this.midi.connectBluetooth();
    if (!res.ok && !res.cancelled) {
      this.toast('📶', 'Bluetooth MIDI failed', res.error ?? 'Check that Bluetooth is enabled and your piano is discoverable.');
    }
  }

  renderHeader(): void {
    const level = levelFromXp(this.profile.xp);
    const midi = this.midiSummary();
    const kb = this.effectiveKeyboardInfo();
    const streak = this.profile.streak;
    const piano = this.pianoSoundInfo();
    this.header.innerHTML = `
      <button class="brand" data-home>🎹 <span>Slay the <b>Sheet</b></span></button>
      <div class="topbar-right">
        <button class="pill midi-status" data-midi-retry data-state="${midi.state}" title="Active range: ${esc(kb.label)} · Click to reconnect MIDI keyboard"><span class="dot"></span>${esc(midi.text)}</button>
        <button class="pill" data-ble-midi title="Connect Bluetooth MIDI keyboard (e.g. Roland LX706)">📶 BT MIDI</button>
        <button class="pill${piano.active ? ' active-pill' : ''}" data-header-piano title="${esc(piano.title)}" aria-pressed="${piano.active}">${piano.headerLabel}</button>
        <button class="pill" data-header-bgm title="${this.profile.settings.bgm ? 'Background music on — click to mute' : 'Background music muted — click to turn on'}" aria-pressed="${this.profile.settings.bgm}">${this.profile.settings.bgm ? '🎵 Music' : '🔇 Muted'}</button>
        <span class="pill" title="Daily streak">🔥 ${streak.count} day${streak.count === 1 ? '' : 's'}</span>
        <div class="level-badge" title="${level.into} / ${level.needed} XP">
          <span class="lvl">${level.level}</span>
          <div class="info"><span>${esc(level.title)}</span><div class="xpbar"><i style="width:${Math.round(level.progress * 100)}%"></i></div></div>
        </div>
      </div>`;
    $(this.header, '[data-home]').addEventListener('click', () => this.show('home'));
    $(this.header, '[data-midi-retry]').addEventListener('click', () => {
      void this.midi.retry().then((ok) => {
        if (!ok) this.toast('🎹', 'No MIDI keyboard found', 'Plug in USB MIDI or click BT MIDI for Bluetooth.');
      });
    });
    $(this.header, '[data-ble-midi]').addEventListener('click', () => {
      void this.connectBluetoothMidi();
    });
    $(this.header, '[data-header-piano]').addEventListener('click', () => {
      this.togglePianoSound();
    });
    $(this.header, '[data-header-bgm]').addEventListener('click', () => {
      this.profile.settings.bgm = !this.profile.settings.bgm;
      this.applyAudioSettings();
      this.save();
    });
  }
}
