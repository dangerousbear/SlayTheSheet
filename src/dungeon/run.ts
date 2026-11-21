import type { Settings } from '../game/profile';
import { FLOW_MAX, type GameSession } from '../game/session';
import {
  type DifficultySettings,
  type RhythmLevel,
  cloneSettings,
  difficultyRating,
} from '../music/difficulty';
import { clampDifficultyToKeyboard } from '../music/keyboardRange';
import { type Rng, createRng } from '../music/rng';
import { d, keyByName, keysUpTo, pitchFromDiatonic, pitchLabel } from '../music/theory';
import { type HeroClassId, heroClassById } from './classes';
import { eventById, eventsForBiome } from './events';
import { type DungeonProfile, recordDiscoveredRelic, recordVisitedBiome } from './meta';
import {
  type BiomeDef,
  type BiomeId,
  type MonsterDef,
  biomeById,
  biomesForAct,
  defaultBiomeForFloor,
  monsterById,
} from './monsters';
import { BOSS_RELICS, type RelicId, STANDARD_RELICS, relicById } from './relics';
import { type ResonanceInfo, ZERO_RESONANCE } from './resonance';

export type NodeType = 'fight' | 'elite' | 'event' | 'treasure' | 'rest' | 'shop' | 'boss';

export interface MapNode {
  id: string;
  row: number;
  col: number;
  x: number;
  yJitter?: number;
  type: NodeType;
  next: string[];
  cleared: boolean;
  monsterId?: string;
  eventId?: string;
}

export interface FloorMap {
  floor: number;
  biomeId?: BiomeId;
  bossId?: string;
  rows: MapNode[][];
}

export interface HeroState {
  hp: number;
  maxHp: number;
  shield?: number;
  gold: number;
  potions: number;
  relics: RelicId[];
  phoenixUsed: boolean;
}

export interface PendingReward {
  gold: number;
  potion: boolean;
  xp: number;
  relicChoices: RelicId[];
  title: string;
  isBossReward?: boolean;
}

export interface ShopStock {
  nodeId: string;
  relics: RelicId[];
  sold: RelicId[];
}

export interface ActiveEvent {
  nodeId: string;
  eventId: string;
  resolvedText: string | null;
}

export interface RunState {
  seed: number;
  presetId: string;
  classId?: HeroClassId;
  relicPool?: RelicId[];
  difficulty: DifficultySettings;
  floor: number;
  biomeId?: BiomeId;
  biomesVisited?: BiomeId[];
  map: FloorMap;
  currentNodeId: string | null;
  visitedPath: string[];
  hero: HeroState;
  kills: { normal: number; elite: number; boss: number };
  pendingReward: PendingReward | null;
  shopStock: ShopStock | null;
  activeEvent: ActiveEvent | null;
  startedAt: number;
}

export interface RunSummary {
  outcome: 'victory' | 'defeat' | 'abandoned';
  floorReached: number;
  kills: { normal: number; elite: number; boss: number };
  crystals: number;
  relics: RelicId[];
  presetId: string;
  biomesVisited?: BiomeId[];
}

export const FLOOR_COUNT = 3;
export const MAP_COLS = 7;
export const ROWS_PER_FLOOR = 11;
export const TREASURE_ROW = 5;
export const PATH_COUNT = 6;
export const MAX_START_NODES = 4;
export const POTION_HEAL = 35;
export const MAX_POTIONS = 3;
export const POTION_PRICE = 25;
export const BASE_HERO_HP = 100;

const PRESET_TIMER_FACTOR: Record<string, number> = {
  beginner: 1.45,
  easy: 1.25,
  medium: 1.0,
  hard: 0.95,
  virtuoso: 0.9,
};

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function runBiome(run: RunState): BiomeDef {
  const id = run.biomeId ?? run.map.biomeId;
  if (id) {
    try {
      return biomeById(id);
    } catch {
      // Fallback below for unknown saved biome ids
    }
  }
  return defaultBiomeForFloor(run.floor);
}

export function runBoss(run: RunState): MonsterDef {
  const bossRow = run.map.rows[run.map.rows.length - 1];
  const bossId = bossRow?.[0]?.monsterId ?? run.map.bossId ?? runBiome(run).bosses[0];
  return monsterById(bossId);
}

export function generateFloor(floor: number, rng: Rng, biomeId?: BiomeId): FloorMap {
  const biome = biomeId ? biomeById(biomeId) : rng.pick(biomesForAct(floor));
  const bossId = rng.pick(biome.bosses);
  const biomeEvents = eventsForBiome(biome.id);

  const active: boolean[][] = Array.from({ length: ROWS_PER_FLOOR }, () => Array(MAP_COLS).fill(false));
  const edgeSet = new Set<string>();

  const allCols = [0, 1, 2, 3, 4, 5, 6];
  for (let i = allCols.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [allCols[i], allCols[j]] = [allCols[j], allCols[i]];
  }
  const startCount = rng.int(3, MAX_START_NODES);
  const startPool = allCols.slice(0, startCount).sort((a, b) => a - b);
  const pathStarts: number[] = [...startPool];
  while (pathStarts.length < PATH_COUNT) pathStarts.push(rng.pick(startPool));

  for (const startCol of pathStarts) {
    let c = startCol;
    active[0][c] = true;
    for (let r = 0; r < ROWS_PER_FLOOR - 1; r++) {
      const candidates: number[] = [];
      for (const cNext of [c - 1, c, c + 1]) {
        if (cNext < 0 || cNext >= MAP_COLS) continue;
        if (cNext === c - 1 && edgeSet.has(`${r}:${c - 1}->${c}`)) continue;
        if (cNext === c + 1 && edgeSet.has(`${r}:${c + 1}->${c}`)) continue;
        candidates.push(cNext);
      }
      let pool = candidates;
      if (r === 0) {
        const fresh = candidates.filter((cNext) => !edgeSet.has(`0:${c}->${cNext}`));
        if (fresh.length > 0) pool = fresh;
      }
      const cNext = rng.pick(pool);
      edgeSet.add(`${r}:${c}->${cNext}`);
      active[r + 1][cNext] = true;
      c = cNext;
    }
  }

  const rows: MapNode[][] = [];
  for (let row = 0; row < ROWS_PER_FLOOR; row++) {
    const nodes: MapNode[] = [];
    for (let col = 0; col < MAP_COLS; col++) {
      if (!active[row][col]) continue;
      const next: string[] = [];
      if (row < ROWS_PER_FLOOR - 1) {
        for (const cNext of [col - 1, col, col + 1]) {
          if (edgeSet.has(`${row}:${col}->${cNext}`)) next.push(`f${floor}-r${row + 1}-c${cNext}`);
        }
      }
      nodes.push({
        id: `f${floor}-r${row}-c${col}`,
        row,
        col,
        x: clamp((col + 0.5) / MAP_COLS + (rng.next() - 0.5) * 0.055, 0.07, 0.93),
        yJitter: (rng.next() - 0.5) * 0.26,
        type: 'fight',
        next,
        cleared: false,
      });
    }
    rows.push(nodes);
  }

  const bossNode: MapNode = {
    id: `f${floor}-r${ROWS_PER_FLOOR}-c3`,
    row: ROWS_PER_FLOOR,
    col: 3,
    x: 0.5,
    yJitter: 0,
    type: 'boss',
    next: [],
    cleared: false,
    monsterId: bossId,
  };
  for (const node of rows[ROWS_PER_FLOOR - 1]) node.next.push(bossNode.id);
  rows.push([bossNode]);

  for (let row = 0; row < ROWS_PER_FLOOR; row++) {
    const prevRow = row > 0 ? rows[row - 1] : [];
    const curRow = rows[row];
    for (const node of curRow) {
      let type: NodeType;
      if (row === 0) {
        type = 'fight';
      } else if (row === TREASURE_ROW) {
        type = 'treasure';
      } else if (row === ROWS_PER_FLOOR - 1) {
        type = 'rest';
      } else {
        const parents = prevRow.filter((p) => p.next.includes(node.id));
        const parentTypes = new Set(parents.map((p) => p.type));
        const siblingTypes = new Set<NodeType>();
        for (const parent of parents) {
          for (const sibId of parent.next) {
            if (sibId === node.id) continue;
            const sib = curRow.find((n) => n.id === sibId);
            if (sib) siblingTypes.add(sib.type);
          }
        }

        const types: NodeType[] = ['fight', 'event', 'elite', 'rest', 'shop'];
        const baseWeights = [45, 22, 14, 11, 8];
        const weights = types.map((t, i) => {
          if (t === 'fight') return baseWeights[i];
          if (row < 3 && (t === 'elite' || t === 'rest')) return 0;
          if (row === ROWS_PER_FLOOR - 2 && t === 'rest') return 0;
          if ((t === 'elite' || t === 'rest' || t === 'shop') && parentTypes.has(t)) return 0;
          if (siblingTypes.has(t)) return 0;
          return baseWeights[i];
        });
        type = weights.some((w) => w > 0) ? rng.weighted(types, weights) : 'fight';
      }

      node.type = type;
      if (type === 'fight') node.monsterId = rng.pick(biome.normals);
      else if (type === 'elite') node.monsterId = rng.pick(biome.elites);
      else if (type === 'event') node.eventId = rng.pick(biomeEvents).id;
    }
  }

  return { floor, biomeId: biome.id, bossId, rows };
}

export function createRun(
  seed: number,
  presetId: string,
  difficulty: DifficultySettings,
  meta: DungeonProfile,
  startedAt = Date.now(),
  resonance: ResonanceInfo = ZERO_RESONANCE,
): RunState {
  const cls = heroClassById(meta.selectedClassId);
  const maxHp = cls.baseHp + 10 * meta.upgrades.vitality + resonance.hpBonus;
  const relicPool = [...meta.unlockedRelics];
  const hero: HeroState = {
    hp: maxHp,
    maxHp,
    shield: 0,
    gold: cls.startGold + 15 * meta.upgrades.supplies,
    potions: Math.min(MAX_POTIONS, cls.startPotions + meta.upgrades.supplies),
    relics: [],
    phoenixUsed: false,
  };

  if (cls.startRelic) {
    addRelic(hero, cls.startRelic);
    recordDiscoveredRelic(meta, cls.startRelic);
  }
  if ((meta.upgrades.heirloom ?? 0) > 0) {
    const commons = relicPool.filter((id) => !hero.relics.includes(id) && relicById(id).rarity === 'common');
    if (commons.length > 0) {
      const picked = createRng(seed + 4099).pick(commons);
      addRelic(hero, picked);
      recordDiscoveredRelic(meta, picked);
    }
  }

  const act0Biomes = biomesForAct(0);
  const preferred =
    meta.startBiomeId && meta.startBiomeId !== 'random'
      ? act0Biomes.find((b) => b.id === meta.startBiomeId)
      : undefined;
  const startBiome = preferred ?? createRng(seed + 17).pick(act0Biomes);
  recordVisitedBiome(meta, startBiome.id);

  return {
    seed,
    presetId,
    classId: cls.id,
    relicPool,
    difficulty: cloneSettings(difficulty),
    floor: 0,
    biomeId: startBiome.id,
    biomesVisited: [startBiome.id],
    map: generateFloor(0, createRng(seed), startBiome.id),
    currentNodeId: null,
    visitedPath: [],
    hero,
    kills: { normal: 0, elite: 0, boss: 0 },
    pendingReward: null,
    shopStock: null,
    activeEvent: null,
    startedAt,
  };
}

export function nodeById(run: RunState, id: string): MapNode | undefined {
  for (const row of run.map.rows) {
    const found = row.find((n) => n.id === id);
    if (found) return found;
  }
  return undefined;
}

export function availableNodes(run: RunState): MapNode[] {
  if (run.pendingReward || run.shopStock || run.activeEvent) return [];
  if (run.currentNodeId === null) return [...(run.map.rows[0] ?? [])].sort((a, b) => a.col - b.col);
  const cur = nodeById(run, run.currentNodeId);
  if (!cur) return [];
  return cur.next
    .map((id) => nodeById(run, id))
    .filter((n): n is MapNode => n !== undefined)
    .sort((a, b) => a.col - b.col);
}

/** Forward BFS of all nodes reachable from `startNodeId` (including itself). */
export function reachableFrom(run: RunState, startNodeId: string): Set<string> {
  const visited = new Set<string>();
  const queue = [startNodeId];
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (visited.has(id)) continue;
    const node = nodeById(run, id);
    if (!node) continue;
    visited.add(id);
    for (const nextId of node.next) {
      if (!visited.has(nextId)) queue.push(nextId);
    }
  }
  return visited;
}

export function timerScaleFor(run: RunState, settings: Settings, meta: DungeonProfile): number {
  const presetFactor = PRESET_TIMER_FACTOR[run.presetId] ?? 1;
  const classFactor = heroClassById(run.classId).id === 'guardian' ? 1.15 : 1;
  const relicFactor = run.hero.relics.includes('hourglass') ? 1.15 : 1;
  const crownFactor = run.hero.relics.includes('sovereignCrown') ? 1.15 : 1;
  const biomeId = runBiome(run).id;
  const biomeFactor = biomeId === 'conservatory' ? 1.1 : biomeId === 'clockwork' ? 0.92 : 1;
  const upgradeFactor = 1 + 0.05 * meta.upgrades.patience;
  return (
    presetFactor * classFactor * settings.timingLeniency * relicFactor * crownFactor * biomeFactor * upgradeFactor
  );
}

export function damageMultFor(meta: DungeonProfile, resonance: ResonanceInfo = ZERO_RESONANCE): number {
  return (1 + 0.05 * meta.upgrades.strength) * (1 + resonance.damageBonusPct / 100);
}

export function combatOptionsFor(
  run: RunState,
  meta: DungeonProfile,
  resonance: ResonanceInfo = ZERO_RESONANCE,
): {
  damageMult: number;
  critBonus: number;
  flowGainMult: number;
  startFlow: number;
  startShield: number;
  biomeId: BiomeId;
} {
  const cls = heroClassById(run.classId);
  const relics = run.hero.relics;
  return {
    damageMult: damageMultFor(meta, resonance),
    critBonus:
      (cls.id === 'blade' ? 0.15 : 0) +
      0.12 * (meta.upgrades.keenEye ?? 0) +
      (relics.includes('sovereignCrown') ? 0.2 : 0),
    flowGainMult: (cls.id === 'blade' ? 1.3 : 1) * (relics.includes('obsidianPedal') ? 1.4 : 1),
    startFlow:
      (cls.id === 'maestro' ? 40 : 0) +
      ((meta.upgrades.overture ?? 0) > 0 ? 25 : 0) +
      (relics.includes('metronomeHeart') ? 35 : 0),
    startShield:
      (cls.id === 'guardian' ? 10 : 0) +
      6 * (meta.upgrades.aegis ?? 0) +
      (relics.includes('metronomeHeart') ? 18 : 0),
    biomeId: runBiome(run).id,
  };
}

export function fightDepth(run: RunState, node: Pick<MapNode, 'row' | 'type'>): number {
  const actBase = run.floor * 12;
  const rowStep = Math.max(0, node.row);
  const tierStep = node.type === 'boss' ? 5 : node.type === 'elite' ? 3 : 0;
  return actBase + rowStep + tierStep;
}

export function fightDifficulty(run: RunState, node: MapNode): DifficultySettings {
  const s = cloneSettings(run.difficulty);
  if (run.presetId !== 'custom' && s.clefMode !== 'grand') {
    s.clefMode = 'grand';
  }
  if (run.presetId === 'beginner' && s.bpm > 48) {
    s.bpm = 48;
  }
  const depth = fightDepth(run, node);

  // 1. Expand treble & bass note ranges gradually toward ledger-line spans
  const downSteps = Math.min(5, Math.floor(depth / 7));
  const upSteps = Math.min(10, Math.floor(depth / 4));
  s.trebleRange = [Math.max(d('F3'), s.trebleRange[0] - downSteps), Math.min(d('A6'), s.trebleRange[1] + upSteps)];
  s.bassRange = [Math.max(d('A1'), s.bassRange[0] - downSteps), Math.min(d('A4'), s.bassRange[1] + upSteps)];

  // 2. Introduce key signatures starting in Act II; favor non-C keys deeper in Act II Boss / Act III
  const baseFifths = s.keys.length ? Math.max(0, ...s.keys.map((k) => Math.abs(keyByName(k).fifths))) : 0;
  const extraFifths =
    run.floor === 0
      ? 0
      : depth >= 33
        ? 4
        : depth >= 24
          ? 3
          : depth >= 20
            ? 2
            : 1;
  if (extraFifths > 0) {
    const allKeys = keysUpTo(Math.min(7, baseFifths + extraFifths));
    if ((run.floor >= 2 || (run.floor === 1 && node.type === 'boss')) && allKeys.length > 1) {
      s.keys = allKeys.filter((k) => k !== 'C');
    } else {
      s.keys = allKeys;
    }
  }

  // 3. Stagger rhythm complexity (quarters -> halves in Act I -> eighths in Act II -> dotted in Act III)
  const rhythmGain =
    run.floor >= 2 && depth >= 28 ? 3 : run.floor >= 1 && depth >= 18 ? 2 : depth >= 6 ? 1 : 0;
  s.rhythm = Math.min(3, s.rhythm + rhythmGain) as RhythmLevel;

  // 4. Melodic leaps
  const leapGain = Math.floor(depth / 6) + (node.type === 'boss' ? 1 : 0);
  s.maxLeap = Math.min(9, s.maxLeap + leapGain);

  // 5. Chromatic accidentals (introduce near the end of Act I)
  const accGain =
    depth >= 12 ? (depth - 10) * 0.005 + (node.type === 'boss' ? 0.03 : node.type === 'elite' ? 0.02 : 0) : 0;
  s.accidentalChance = Math.min(0.32, Number((s.accidentalChance + accGain).toFixed(3)));

  // 6. Harmonic chords (2-note chords from depth >= 14; triads later)
  if (depth >= 14) {
    s.maxChordSize = Math.max(s.maxChordSize, 2) as 1 | 2 | 3;
  }
  if (depth >= 26 || (depth >= 18 && run.difficulty.maxChordSize >= 2)) {
    s.maxChordSize = Math.max(s.maxChordSize, 3) as 1 | 2 | 3;
  }
  if (s.maxChordSize > 1 && depth >= 14) {
    const chordGain = (depth - 12) * 0.008 + (node.type === 'boss' ? 0.05 : node.type === 'elite' ? 0.03 : 0);
    s.chordChance = Math.min(0.5, Number((s.chordChance + chordGain).toFixed(3)));
  }

  // 7. Two-hand coordination on Grand Staff (starts in Act II+)
  if (s.clefMode === 'grand' && run.floor >= 1 && depth >= 15) {
    const htGain = (depth - 13) * 0.009 + (node.type === 'boss' ? 0.05 : 0);
    s.handsTogether = Math.min(0.75, Number((s.handsTogether + htGain).toFixed(3)));
  }

  // 8. Gentle tempo climb across the spire
  s.bpm = Math.min(120, Math.round(s.bpm + depth * 0.45));

  // 9. Astral Spire biome challenge aura
  if (runBiome(run).id === 'astral') {
    s.accidentalChance = Math.min(0.35, Number((s.accidentalChance + 0.05).toFixed(3)));
    s.maxLeap = Math.min(9, s.maxLeap + 1);
  }
  return run.difficulty.keyboardRange ? clampDifficultyToKeyboard(s, run.difficulty.keyboardRange) : s;
}

export function monsterFightDifficulty(run: RunState, node: MapNode, monster: MonsterDef): DifficultySettings {
  const s = fightDifficulty(run, node);
  const m = monster.music;
  if (!m) return s;

  const beginnerAct1 = run.presetId === 'beginner' && run.floor === 0;

  // 1. Monster preferred key signatures start in Act II (keep Act I in the player's base keys)
  if (run.floor >= 1 && m.keys && m.keys.length > 0) {
    const baseFifths = run.difficulty.keys.length
      ? Math.max(0, ...run.difficulty.keys.map((k) => Math.abs(keyByName(k).fifths)))
      : 0;
    const roomMaxFifths = s.keys.length ? Math.max(0, ...s.keys.map((k) => Math.abs(keyByName(k).fifths))) : 0;
    const ceiling = Math.min(7, Math.max(baseFifths + 1, roomMaxFifths + 1));
    const allowed = m.keys.filter((k) => Math.abs(keyByName(k).fifths) <= ceiling);
    if (allowed.length > 0) {
      s.keys = allowed;
    } else {
      const sorted = [...m.keys].sort((a, b) => Math.abs(keyByName(a).fifths) - Math.abs(keyByName(b).fifths));
      s.keys = [sorted[0]];
    }
  }

  // 2. Monster tempo personality (BPM multiplier + flat offset; slow brutish monsters dip down to 38 BPM)
  const scaledBpm = Math.round(s.bpm * (m.bpmMult ?? 1) + (m.bpmDelta ?? 0));
  s.bpm = clamp(scaledBpm, 38, beginnerAct1 ? 66 : 136);

  // 3. Harmonic chords (or single-note focus via chordCap)
  if (m.maxChordSize !== undefined) {
    const cap = beginnerAct1 ? Math.min(2, m.maxChordSize) : m.maxChordSize;
    s.maxChordSize = Math.max(s.maxChordSize, cap) as 1 | 2 | 3;
  }
  if (m.chordChance !== undefined) {
    if (s.maxChordSize < 2) s.maxChordSize = 2;
    const targetChord = beginnerAct1 ? Math.min(0.28, m.chordChance * 0.8) : m.chordChance;
    s.chordChance = Math.min(0.65, Number(Math.max(s.chordChance, targetChord).toFixed(3)));
  }
  if (m.chordCap !== undefined) {
    s.maxChordSize = Math.min(s.maxChordSize, m.chordCap) as 1 | 2 | 3;
    if (s.maxChordSize === 1) s.chordChance = 0;
  }

  // 4. Ornamental grace notes
  if (m.graceChance !== undefined) {
    const g = beginnerAct1 ? m.graceChance * 0.55 : m.graceChance;
    s.graceChance = Math.min(0.55, Number(Math.max(s.graceChance ?? 0, g).toFixed(3)));
  }

  // 5. Accidentals, rhythms (no eighths in Beginner Act I), leaps & hand coordination
  if (m.accidentalBonus) {
    const bonus = beginnerAct1 ? m.accidentalBonus * 0.65 : m.accidentalBonus;
    s.accidentalChance = Math.min(0.4, Number((s.accidentalChance + bonus).toFixed(3)));
  }
  if (m.minRhythm !== undefined) {
    const rhythmCap = beginnerAct1 ? Math.min(1, s.rhythm + 1) : s.rhythm + 1;
    s.rhythm = Math.max(s.rhythm, Math.min(m.minRhythm, rhythmCap)) as RhythmLevel;
  }
  if (m.maxRhythm !== undefined) s.rhythm = Math.min(s.rhythm, m.maxRhythm) as RhythmLevel;
  if (m.rhythmStyle) s.rhythmStyle = m.rhythmStyle;
  if (m.leapDelta) s.maxLeap = clamp(s.maxLeap + m.leapDelta, 2, 10);
  if (m.handsTogetherBonus && s.clefMode === 'grand' && !beginnerAct1) {
    s.handsTogether = Math.min(0.85, Number((s.handsTogether + m.handsTogetherBonus).toFixed(3)));
  }
  if (m.handBias) s.handBias = m.handBias;

  return run.difficulty.keyboardRange ? clampDifficultyToKeyboard(s, run.difficulty.keyboardRange) : s;
}

export function describeFightMusic(s: DifficultySettings): { rating: number; summary: string } {
  const rating = difficultyRating(s);
  const lo = s.clefMode === 'treble' ? s.trebleRange[0] : s.bassRange[0];
  const hi = s.clefMode === 'bass' ? s.bassRange[1] : s.trebleRange[1];
  const spanLabel = `${pitchLabel(pitchFromDiatonic(lo))}–${pitchLabel(pitchFromDiatonic(hi))}`;
  const parts: string[] = [spanLabel];

  const maxFifths = s.keys.length ? Math.max(0, ...s.keys.map((k) => Math.abs(keyByName(k).fifths))) : 0;
  if (maxFifths > 0) parts.push(`${maxFifths}♯/♭`);

  if (s.rhythm === 3) parts.push('Dotted');
  else if (s.rhythm === 2) parts.push('8ths');
  else if (s.rhythm === 1) parts.push('Halves');

  if ((s.graceChance ?? 0) > 0) parts.push('Grace');

  if (s.maxChordSize >= 3 && s.chordChance > 0) parts.push('Triads');
  else if (s.maxChordSize >= 2 && s.chordChance > 0) parts.push('Chords');

  if (s.clefMode === 'grand' && s.handsTogether >= 0.25 && parts.length < 4) {
    parts.push('2-Hand');
  }
  if (parts.length < 4) parts.push(`${s.bpm} BPM`);

  return { rating, summary: parts.slice(0, 4).join(' · ') };
}

export function shopDiscountFor(meta?: DungeonProfile): number {
  return Math.max(0.5, 1 - 0.15 * (meta?.upgrades.haggler ?? 0));
}

export function relicShopPrice(id: RelicId, meta?: DungeonProfile): number {
  return Math.max(1, Math.round(relicById(id).price * shopDiscountFor(meta)));
}

export function potionShopPrice(meta?: DungeonProfile): number {
  return Math.max(1, Math.round(POTION_PRICE * shopDiscountFor(meta)));
}

function markVisited(run: RunState, nodeId: string): MapNode {
  const node = nodeById(run, nodeId);
  if (!node) throw new Error(`Unknown node: ${nodeId}`);
  node.cleared = true;
  run.currentNodeId = nodeId;
  run.visitedPath ??= [];
  if (run.visitedPath[run.visitedPath.length - 1] !== nodeId) run.visitedPath.push(nodeId);
  return node;
}

function addRelic(hero: HeroState, id: RelicId): void {
  if (hero.relics.includes(id)) return;
  hero.relics.push(id);
  if (id === 'heartyStew') {
    hero.maxHp += 20;
    hero.hp = Math.min(hero.maxHp, hero.hp + 20);
  } else if (id === 'cursedKey') {
    hero.maxHp += 25;
    hero.hp = Math.min(hero.maxHp, hero.hp + 25);
  } else if (id === 'sovereignCrown' && hero.potions < MAX_POTIONS) {
    hero.potions++;
  }
}

function pickRelics(hero: HeroState, count: number, rng: Rng, allowedPool?: readonly RelicId[]): RelicId[] {
  const source = allowedPool ?? STANDARD_RELICS.map((r) => r.id);
  const pool = source.filter((id) => !hero.relics.includes(id) && relicById(id).rarity !== 'boss');
  const picked: RelicId[] = [];
  while (picked.length < count && pool.length > 0) {
    const idx = rng.int(0, pool.length - 1);
    picked.push(pool.splice(idx, 1)[0]);
  }
  return picked;
}

export function pickBossRelics(hero: HeroState, count: number, rng: Rng): RelicId[] {
  const bossPool = BOSS_RELICS.filter((id) => !hero.relics.includes(id));
  const picked: RelicId[] = [];
  while (picked.length < count && bossPool.length > 0) {
    const idx = rng.int(0, bossPool.length - 1);
    picked.push(bossPool.splice(idx, 1)[0]);
  }
  if (picked.length < count) {
    const fallback = STANDARD_RELICS.map((r) => r.id).filter(
      (id) => !hero.relics.includes(id) && !picked.includes(id),
    );
    while (picked.length < count && fallback.length > 0) {
      const idx = rng.int(0, fallback.length - 1);
      picked.push(fallback.splice(idx, 1)[0]);
    }
  }
  return picked;
}

export function completeFight(
  run: RunState,
  nodeId: string,
  rng: Rng,
  meta: DungeonProfile,
  xp: number,
): PendingReward {
  const node = markVisited(run, nodeId);

  if (node.type === 'boss') {
    run.kills.boss++;
    meta.stats.bossesSlain++;
  } else if (node.type === 'elite') {
    run.kills.elite++;
  } else {
    run.kills.normal++;
  }
  meta.stats.monstersSlain++;
  if (node.monsterId) {
    meta.defeatedMonsters[node.monsterId] = (meta.defeatedMonsters[node.monsterId] ?? 0) + 1;
  }

  const baseGold = node.type === 'boss' ? 60 : node.type === 'elite' ? rng.int(30, 45) : rng.int(10, 20);
  const biomeMult = runBiome(run).id === 'catacombs' ? 1.1 : 1;
  const goldMult =
    (run.hero.relics.includes('goldTooth') ? 1.5 : 1) *
    (run.hero.relics.includes('cursedKey') ? 1.75 : 1) *
    (1 + 0.1 * meta.upgrades.fortune) *
    biomeMult;
  const gold = Math.round(baseGold * goldMult);
  run.hero.gold += gold;

  const wantsPotion = node.type === 'elite' || (node.type === 'fight' && rng.chance(0.25));
  const potion = wantsPotion && run.hero.potions < MAX_POTIONS;
  if (potion) run.hero.potions++;

  const relicChoices =
    node.type === 'boss'
      ? pickBossRelics(run.hero, 3, rng)
      : node.type === 'elite'
        ? pickRelics(run.hero, 3, rng, run.relicPool)
        : [];
  const isBossReward = node.type === 'boss';
  const title = isBossReward
    ? node.monsterId
      ? `${monsterById(node.monsterId).name} Vanquished!`
      : 'Boss Vanquished!'
    : node.type === 'elite'
      ? 'Elite Defeated!'
      : 'Victory!';
  const reward: PendingReward = {
    gold,
    potion,
    xp,
    relicChoices,
    title,
    ...(isBossReward ? { isBossReward: true } : {}),
  };
  run.pendingReward = reward;
  return reward;
}

export function claimReward(
  run: RunState,
  relicId: RelicId | null,
  meta?: DungeonProfile,
  nextBiomeId?: BiomeId,
): 'continue' | 'victory' {
  if (relicId) {
    addRelic(run.hero, relicId);
    if (meta) recordDiscoveredRelic(meta, relicId);
  }
  run.pendingReward = null;
  const current = run.currentNodeId ? nodeById(run, run.currentNodeId) : undefined;
  if (current?.type === 'boss') {
    if (run.floor < FLOOR_COUNT - 1) {
      run.floor++;
      const validNext =
        nextBiomeId && biomesForAct(run.floor).some((b) => b.id === nextBiomeId) ? nextBiomeId : undefined;
      run.map = generateFloor(run.floor, createRng(run.seed + run.floor * 7919), validNext);
      run.biomeId = run.map.biomeId;
      run.biomesVisited ??= [];
      if (run.biomeId && !run.biomesVisited.includes(run.biomeId)) run.biomesVisited.push(run.biomeId);
      if (meta && run.biomeId) recordVisitedBiome(meta, run.biomeId);
      run.currentNodeId = null;
      run.visitedPath = [];
      run.activeEvent = null;
      run.hero.hp = Math.min(run.hero.maxHp, run.hero.hp + Math.round(run.hero.maxHp * 0.5));
      return 'continue';
    }
    return 'victory';
  }
  return 'continue';
}

export function visitTreasure(run: RunState, nodeId: string, rng: Rng): PendingReward {
  markVisited(run, nodeId);
  const relicChoices = pickRelics(run.hero, 1, rng, run.relicPool);
  const gold = relicChoices.length > 0 ? rng.int(15, 30) : 60;
  run.hero.gold += gold;
  const reward: PendingReward = { gold, potion: false, xp: 0, relicChoices, title: 'Treasure!' };
  run.pendingReward = reward;
  return reward;
}

export function rest(run: RunState, nodeId: string, choice: 'heal' | 'train', meta?: DungeonProfile): void {
  markVisited(run, nodeId);
  if (choice === 'heal') {
    let frac =
      0.3 +
      (heroClassById(run.classId).id === 'bard' ? 0.1 : 0) +
      ((meta?.upgrades.sanctuary ?? 0) > 0 ? 0.15 : 0);
    if (run.hero.relics.includes('cursedKey')) frac = Math.max(0.15, frac - 0.1);
    run.hero.hp = Math.min(run.hero.maxHp, run.hero.hp + Math.round(run.hero.maxHp * frac));
  } else {
    const gain = 8 + ((meta?.upgrades.sanctuary ?? 0) > 0 ? 4 : 0);
    run.hero.maxHp += gain;
    run.hero.hp = Math.min(run.hero.maxHp, run.hero.hp + gain);
  }
}

export function openShop(run: RunState, nodeId: string, rng: Rng): ShopStock {
  markVisited(run, nodeId);
  const stock: ShopStock = {
    nodeId,
    relics: pickRelics(run.hero, 3, rng, run.relicPool),
    sold: [],
  };
  run.shopStock = stock;
  return stock;
}

export function buyRelic(run: RunState, id: RelicId, meta?: DungeonProfile): boolean {
  const stock = run.shopStock;
  if (!stock || !stock.relics.includes(id) || stock.sold.includes(id)) return false;
  if (run.hero.relics.includes(id)) return false;
  const price = relicShopPrice(id, meta);
  if (run.hero.gold < price) return false;
  run.hero.gold -= price;
  addRelic(run.hero, id);
  if (meta) recordDiscoveredRelic(meta, id);
  stock.sold.push(id);
  return true;
}

export function buyPotion(run: RunState, meta?: DungeonProfile): boolean {
  if (!run.shopStock) return false;
  const price = potionShopPrice(meta);
  if (run.hero.gold < price || run.hero.potions >= MAX_POTIONS) return false;
  run.hero.gold -= price;
  run.hero.potions++;
  return true;
}

export function leaveShop(run: RunState): void {
  run.shopStock = null;
}

export function openEvent(run: RunState, nodeId: string): void {
  const node = markVisited(run, nodeId);
  const fallbackId = eventsForBiome(runBiome(run).id)[0].id;
  run.activeEvent = {
    nodeId,
    eventId: node.eventId ?? fallbackId,
    resolvedText: null,
  };
}

export function resolveEvent(run: RunState, choiceId: string, rng: Rng, meta?: DungeonProfile): string | null {
  const active = run.activeEvent;
  if (!active || active.resolvedText !== null) return null;
  const ev = eventById(active.eventId);
  const choice = ev.choices.find((c) => c.id === choiceId);
  if (!choice || (choice.canChoose && !choice.canChoose(run.hero))) return null;
  const before = new Set(run.hero.relics);
  const text = choice.apply(run.hero, rng, run.relicPool);
  if (meta) {
    for (const id of run.hero.relics) {
      if (!before.has(id)) recordDiscoveredRelic(meta, id);
    }
  }
  active.resolvedText = text;
  return text;
}

export function closeEvent(run: RunState): void {
  run.activeEvent = null;
}

export function usePotion(hero: HeroState, session?: GameSession): boolean {
  if (hero.potions <= 0 || hero.hp >= hero.maxHp) return false;
  hero.potions--;
  hero.hp = Math.min(hero.maxHp, hero.hp + POTION_HEAL);
  if (hero.relics.includes('resonantHeart')) {
    hero.shield = (hero.shield ?? 0) + 15;
    if (session && !session.flowActive) {
      session.flow = Math.min(FLOW_MAX, session.flow + 25);
    }
  }
  return true;
}

export function endRun(
  meta: DungeonProfile,
  run: RunState,
  outcome: 'victory' | 'defeat' | 'abandoned',
  resonance: ResonanceInfo = ZERO_RESONANCE,
): RunSummary {
  const baseCrystals =
    run.kills.normal * 1 + run.kills.elite * 3 + run.kills.boss * 10 + run.floor * 5 + (outcome === 'victory' ? 25 : 0);
  const crystals = Math.round(baseCrystals * (1 + resonance.crystalBonusPct / 100));
  meta.crystals += crystals;
  meta.stats.runs++;
  if (outcome === 'victory') meta.stats.victories++;
  meta.stats.bestFloor = Math.max(meta.stats.bestFloor, run.floor + 1);
  meta.activeRun = null;
  return {
    outcome,
    floorReached: run.floor + 1,
    kills: { ...run.kills },
    crystals,
    relics: [...run.hero.relics],
    presetId: run.presetId,
    biomesVisited: [...(run.biomesVisited ?? [runBiome(run).id])],
  };
}
