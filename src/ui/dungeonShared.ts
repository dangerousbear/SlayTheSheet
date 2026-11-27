import { type MapNode, type NodeType, type RunState } from '../dungeon/run';
import { worldById } from '../dungeon/worlds';
import { achievementById } from '../game/achievements';
import { noteWeakness } from '../game/mastery';
import type { GameSpec } from '../game/modes';
import type { SessionSummary } from '../game/summary';
import type { DifficultySettings } from '../music/difficulty';
import { type NoteChoice, NoteChoiceController, type NotePrompt, pickPromptNotes } from '../music/notePrompt';
import { createRng, randomSeed } from '../music/rng';
import { type KeySignature, keyByName, midiLabel } from '../music/theory';
import { hydrateMiniStaves } from '../render/miniStaff';
import type { App } from './app';

export const NODE_ICON: Record<NodeType, string> = {
  fight: '⚔️',
  elite: '💀',
  event: '❓',
  treasure: '💰',
  rest: '🔥',
  shop: '🛒',
  boss: '🐉',
};

export const NODE_LABEL: Record<NodeType, string> = {
  fight: 'Battle',
  elite: 'Elite Battle',
  treasure: 'Treasure',
  event: 'Mystery',
  rest: 'Campfire',
  shop: 'Merchant Shop',
  boss: 'Floor Boss',
};

export const LEGEND_TYPES: readonly NodeType[] = ['fight', 'elite', 'event', 'treasure', 'rest', 'shop', 'boss'];

let activePromptCleanup: (() => void) | null = null;
let registeredApp: App | null = null;

export function clearPromptCleanup(): void {
  activePromptCleanup?.();
  activePromptCleanup = null;
}

export function setDungeonCleanup(app: App, fn: () => void): void {
  clearPromptCleanup();
  activePromptCleanup = fn;
  if (registeredApp !== app) {
    registeredApp = app;
    app.onLeave(() => {
      clearPromptCleanup();
      registeredApp = null;
    });
  }
}

export function renderSpriteCanvas(
  canvas: HTMLCanvasElement,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.clientWidth || Number(canvas.getAttribute('width')) || 80;
  const h = canvas.clientHeight || Number(canvas.getAttribute('height')) || 80;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  draw(ctx, w, h);
}

export interface PromptEntry {
  key: string;
  onSelect: () => void;
}

export function mountNoteChoices(
  app: App,
  root: ParentNode,
  difficulty: DifficultySettings,
  entries: PromptEntry[],
  opts: {
    onPedal?: () => void;
    graceMs?: number;
    defaultHint?: string;
    key?: KeySignature;
    seed?: number;
    onRenderPrompts?: (prompts: Map<string, NotePrompt>, showLabel: boolean) => void;
  } = {},
): void {
  if (entries.length === 0) {
    setDungeonCleanup(app, () => {});
    return;
  }

  const rng = createRng(opts.seed ?? randomSeed());
  const key = opts.key ?? keyByName(rng.pick(difficulty.keys.length ? difficulty.keys : ['C']));
  app.audio.startBgm({ key, bpm: 64, style: 'explore' });

  const prompts = pickPromptNotes(difficulty, entries.length, rng, {
    acceptAnyOctave: true,
    weakness: (midi) => noteWeakness(app.profile.noteStats, midi),
    key,
    accidentalChance: Math.max(difficulty.accidentalChance, 0.25),
  });
  const promptMap = new Map<string, NotePrompt>();
  const choices: NoteChoice[] = entries.map((entry, idx) => {
    const prompt = prompts[idx];
    promptMap.set(entry.key, prompt);
    return { id: entry.key, prompt, onSelect: entry.onSelect };
  });

  let revealedLabels = app.profile.settings.noteNames === 'always';
  hydrateMiniStaves(root, promptMap, { showLabel: revealedLabels });
  opts.onRenderPrompts?.(promptMap, revealedLabels);
  app.setKeyboardActive(true);

  const feedback = root.querySelector<HTMLElement>('[data-midi-feedback]');
  if (feedback && opts.defaultHint) feedback.textContent = opts.defaultHint;

  const controller = new NoteChoiceController(app.hub, choices, {
    acceptAnyOctave: true,
    graceMs: opts.graceMs ?? 350,
    onPedal: opts.onPedal,
    onMatch: () => {
      app.audio.hit('perfect', 1);
    },
    onWrong: (midi) => {
      app.audio.wrong();
      if (app.profile.settings.noteNames === 'mistakes' && !revealedLabels) {
        revealedLabels = true;
        hydrateMiniStaves(root, promptMap, { showLabel: true });
        opts.onRenderPrompts?.(promptMap, true);
      }
      if (feedback) {
        feedback.textContent = `Played ${midiLabel(midi)} — play one of the shown notes`;
        feedback.classList.remove('wrong');
        void feedback.offsetWidth;
        feedback.classList.add('wrong');
      }
    },
  });

  setDungeonCleanup(app, () => {
    controller.destroy();
    app.setKeyboardActive(false);
  });
}

export function nodeDetail(_run: RunState, node: MapNode): { title: string; detail: string } {
  if (node.type === 'boss') return { title: 'Act Boss', detail: 'Boss Chest reward' };
  if (node.type === 'elite') return { title: 'Elite Battle', detail: 'Powerful elite · Relic reward' };
  if (node.type === 'fight') return { title: 'Battle', detail: 'Mystery enemy' };
  if (node.type === 'event') return { title: 'Mystery Room', detail: 'Random encounter' };
  if (node.type === 'treasure') return { title: 'Treasure Chest', detail: 'Gold & Relic' };
  if (node.type === 'rest') return { title: 'Campfire', detail: 'Heal or Train' };
  if (node.type === 'shop') return { title: 'Merchant Shop', detail: 'Spend gold on relics' };
  return { title: NODE_LABEL[node.type], detail: '' };
}

export function unlockMetaAchievements(app: App): void {
  const now = Date.now();
  const dummySummary: SessionSummary = {
    kind: 'dungeon',
    mode: 'wait',
    completed: true,
    failed: false,
    score: 0,
    accuracy: 1,
    perfectShare: 0,
    maxCombo: 0,
    hits: 0,
    resolved: 0,
    perfect: 0,
    great: 0,
    good: 0,
    miss: 0,
    wrong: 0,
    avgReactionMs: null,
    timeMs: 0,
    bars: 0,
    peakBpm: 0,
    flowActivations: 0,
    ledgerHits: 0,
    chordHits: 0,
    keyFifths: 0,
    mistakes: [],
  };
  const dummySpec: GameSpec = {
    kind: 'dungeon',
    title: 'Dungeon',
    subtitle: '',
    difficulty: worldById('w1').base,
    mode: 'wait',
    bars: null,
    useHealth: false,
    tempoRamp: false,
    seed: null,
    timed: false,
  };
  for (const id of [
    'dungeon-boss',
    'dungeon-victory',
    'dungeon-class-unlock',
    'dungeon-talents-5',
    'dungeon-explorer',
    'dungeon-boss-hunter',
  ]) {
    const a = achievementById(id);
    if (a && !app.profile.achievements[a.id] && a.check({ summary: dummySummary, spec: dummySpec, profile: app.profile })) {
      app.profile.achievements[a.id] = now;
      app.toast(a.icon, `Achievement: ${a.name}`, a.description);
    }
  }
}
