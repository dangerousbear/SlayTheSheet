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
import { d, keyByName, pitchFromDiatonic, pitchLabel } from '../music/theory';
import { type HeroClassId, heroClassById } from './classes';
import { eventById, eventsForBiome } from './events';
import { FIGHT_ITEMS, type FightItemId, MAX_ITEMS, itemById } from './items';
import { type DungeonProfile, recordDiscoveredRelic, recordVisitedBiome } from './meta';
import {
  type BiomeDef,
  type BiomeId,
  MONSTERS,
  type MonsterArt,
  type MonsterDef,
  biomeById,
  biomesForAct,
  defaultBiomeForFloor,
  monsterById,
  monsterThemeBadge,
} from './monsters';
import { BOSS_RELICS, type RelicId, STANDARD_RELICS, relicById } from './relics';
import { type ResonanceInfo, ZERO_RESONANCE } from './resonance';
import {
  INITIAL_UNLOCKED_WORLDS,
  type WorldDef,
  type WorldId,
  isWorldId,
  nextWorldId,
  worldById,
  worldIdForLegacyPreset,
} from './worlds';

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
  items?: FightItemId[];
  nextFightItems?: FightItemId[];
  relics: RelicId[];
  phoenixUsed: boolean;
}

export interface PendingReward {
  gold: number;
  potion: boolean;
  item?: FightItemId;
  xp: number;
  relicChoices: RelicId[];
  title: string;
  isBossReward?: boolean;
}

export interface ShopStock {
  nodeId: string;
  relics: RelicId[];
  sold: RelicId[];
  items?: FightItemId[];
  soldItems?: FightItemId[];
}

export interface ActiveEvent {
  nodeId: string;
  eventId: string;
  resolvedText: string | null;
}

export interface RunState {
  seed: number;
  presetId: string;
  worldId?: WorldId;
  classId?: HeroClassId;
  relicPool?: RelicId[];
  difficulty: DifficultySettings;
  floor: number;
  biomeId?: BiomeId;
  biomesVisited?: BiomeId[];
  map: FloorMap;
  currentNodeId: string | null;
  visitedPath: string[];
  encounteredMonsters?: string[];
  encounteredArts?: MonsterArt[];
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
  worldId?: WorldId;
  unlockedWorldId?: WorldId;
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

export function runWorld(run: Pick<RunState, 'worldId' | 'presetId'>): WorldDef {
  return worldById(run.worldId ?? worldIdForLegacyPreset(run.presetId));
}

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

function pickUniqueMonster(
  pool: readonly string[],
  fallbackPool: readonly string[],
  forbiddenIds: ReadonlySet<string>,
  forbiddenArts: ReadonlySet<MonsterArt>,
  rowUsedIds: ReadonlySet<string>,
  rowUsedArts: ReadonlySet<MonsterArt>,
  rng: Rng,
): string {
  for (const source of [pool, fallbackPool]) {
    const tiers = [
      source.filter((id) => {
        const art = monsterById(id).art;
        return !forbiddenIds.has(id) && !forbiddenArts.has(art) && !rowUsedIds.has(id) && !rowUsedArts.has(art);
      }),
      source.filter((id) => !forbiddenIds.has(id) && !forbiddenArts.has(monsterById(id).art)),
      source.filter((id) => !forbiddenIds.has(id) && !rowUsedIds.has(id)),
      source.filter((id) => !forbiddenIds.has(id)),
    ];
    for (const candidates of tiers) {
      if (candidates.length > 0) return rng.pick(candidates);
    }
  }
  return rng.pick(pool);
}

export function generateFloor(
  floor: number,
  rng: Rng,
  biomeId?: BiomeId,
  excludeIds: ReadonlySet<string> = new Set(),
  excludeArts: ReadonlySet<MonsterArt> = new Set(),
): FloorMap {
  const biome = biomeId ? biomeById(biomeId) : rng.pick(biomesForAct(floor));
  const emptySet = new Set<string>();
  const emptyArtSet = new Set<MonsterArt>();
  const bossFallback = MONSTERS.filter((m) => m.tier === 'boss').map((m) => m.id);
  const bossId = pickUniqueMonster(biome.bosses, bossFallback, excludeIds, excludeArts, emptySet, emptyArtSet, rng);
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

  const ancestorIds = new Map<string, Set<string>>();
  const ancestorArts = new Map<string, Set<MonsterArt>>();
  const bossArt = monsterById(bossId).art;

  for (let row = 0; row < ROWS_PER_FLOOR; row++) {
    const prevRow = row > 0 ? rows[row - 1] : [];
    const curRow = rows[row];
    const rowUsedIds = new Set<string>();
    const rowUsedArts = new Set<MonsterArt>();

    for (const node of curRow) {
      const parents = prevRow.filter((p) => p.next.includes(node.id));
      const fIds = new Set<string>(excludeIds);
      fIds.add(bossId);
      const fArts = new Set<MonsterArt>(excludeArts);
      fArts.add(bossArt);
      for (const p of parents) {
        for (const id of ancestorIds.get(p.id) ?? []) fIds.add(id);
        for (const art of ancestorArts.get(p.id) ?? []) fArts.add(art);
        if (p.monsterId) {
          fIds.add(p.monsterId);
          fArts.add(monsterById(p.monsterId).art);
        }
      }

      let type: NodeType;
      if (row === 0) {
        type = 'fight';
      } else if (row === TREASURE_ROW) {
        type = 'treasure';
      } else if (row === ROWS_PER_FLOOR - 1) {
        type = 'rest';
      } else {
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
      if (type === 'fight' || type === 'elite') {
        const tier = type === 'fight' ? 'normal' : 'elite';
        const pool = type === 'fight' ? biome.normals : biome.elites;
        const fallbackPool = MONSTERS.filter((m) => m.tier === tier).map((m) => m.id);
        const chosen = pickUniqueMonster(pool, fallbackPool, fIds, fArts, rowUsedIds, rowUsedArts, rng);
        node.monsterId = chosen;
        const chosenArt = monsterById(chosen).art;
        rowUsedIds.add(chosen);
        rowUsedArts.add(chosenArt);
      } else if (type === 'event') {
        node.eventId = rng.pick(biomeEvents).id;
      }

      ancestorIds.set(node.id, fIds);
      ancestorArts.set(node.id, fArts);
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
    items: [],
    nextFightItems: [],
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
    worldId: isWorldId(presetId) ? presetId : worldIdForLegacyPreset(presetId),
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
  const worldFactor = runWorld(run).timerFactor;
  const classFactor = heroClassById(run.classId).id === 'guardian' ? 1.15 : 1;
  const relicFactor = run.hero.relics.includes('hourglass') ? 1.15 : 1;
  const crownFactor = run.hero.relics.includes('sovereignCrown') ? 1.15 : 1;
  const biomeId = runBiome(run).id;
  const biomeFactor = biomeId === 'conservatory' ? 1.1 : biomeId === 'clockwork' ? 0.92 : 1;
  const upgradeFactor = 1 + 0.05 * meta.upgrades.patience;
  return (
    worldFactor * classFactor * settings.timingLeniency * relicFactor * crownFactor * biomeFactor * upgradeFactor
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

/**
 * Computes an HP multiplier from the encounter's expected clean-play DPS so
 * normal battles last roughly ~10 seconds across Worlds and tempos (elites ~16–19s, bosses ~24–30s).
 */
export function monsterHpScale(
  def: Pick<MonsterDef, 'tier'>,
  difficulty: Pick<DifficultySettings, 'bpm' | 'rhythm' | 'chordChance' | 'maxChordSize' | 'accidentalChance'>,
  damageMult = 1,
): number {
  const bps = difficulty.bpm / 60;
  const eventsPerBeat =
    difficulty.rhythm === 0 ? 1.0 : difficulty.rhythm === 1 ? 0.68 : difficulty.rhythm === 2 ? 1.3 : 1.22;
  const chordFactor = 1 + difficulty.chordChance * (difficulty.maxChordSize >= 3 ? 1.15 : 0.95);
  const critFactor = 1 + Math.min(0.45, difficulty.accidentalChance + 0.12) * 0.5;
  const expectedDps = bps * eventsPerBeat * 9.5 * chordFactor * critFactor * 1.12 * Math.max(0.5, damageMult);
  if (def.tier === 'boss') return clamp(expectedDps / 11.0, 1.0, 3.2);
  if (def.tier === 'elite') return clamp(expectedDps / 8.5, 1.1, 4.0);
  return clamp(expectedDps / 5.0, 1.5, 5.5);
}

export function fightDepth(run: RunState, node: Pick<MapNode, 'row' | 'type'>): number {
  const actBase = run.floor * 12;
  const rowStep = Math.max(0, node.row);
  const tierStep = node.type === 'boss' ? 5 : node.type === 'elite' ? 3 : 0;
  return actBase + rowStep + tierStep;
}

export const FIGHT_TEMPO_BOOST = 1.08;

export function fightDifficulty(run: RunState, node: MapNode): DifficultySettings {
  const s = cloneSettings(run.difficulty);
  const world = runWorld(run);
  if (run.presetId !== 'custom' && s.clefMode !== 'grand') {
    s.clefMode = 'grand';
  }
  const depth = fightDepth(run, node);
  const progress = clamp(depth / 40, 0, 1);

  // 1. Keep range changes bounded within the selected World's band
  const downSteps = Math.round(world.ramp.downSteps * progress);
  const upSteps = Math.round(world.ramp.upSteps * progress);
  s.trebleRange = [Math.max(d('F3'), s.trebleRange[0] - downSteps), Math.min(d('A6'), s.trebleRange[1] + upSteps)];
  s.bassRange = [Math.max(d('A1'), s.bassRange[0] - downSteps), Math.min(d('A4'), s.bassRange[1] + upSteps)];

  // 2. Keep key signatures inside the World's taught curriculum (optionally filter C late in sharp/flat worlds)
  if (world.ramp.dropCInLateActs && (run.floor >= 2 || (run.floor === 1 && node.type === 'boss')) && s.keys.length > 1) {
    s.keys = s.keys.filter((k) => k !== 'C');
  }

  // 3. Keep rhythm level anchored to the World (no sudden eighth/dotted jumps mid-run)
  // 4. Gentle melodic leap progression
  s.maxLeap = Math.min(9, s.maxLeap + Math.round(world.ramp.maxLeap * progress));

  // 5. Bounded accidental growth
  if (world.ramp.accidentalChance > 0) {
    s.accidentalChance = Math.min(0.35, Number((s.accidentalChance + world.ramp.accidentalChance * progress).toFixed(3)));
  }

  // 6. Chord density growth (only if this World teaches chords)
  if (s.maxChordSize > 1 && world.ramp.chordChance > 0) {
    s.chordChance = Math.min(0.55, Number((s.chordChance + world.ramp.chordChance * progress).toFixed(3)));
  }

  // 7. Two-hand coordination growth (only if this World teaches hands together)
  if (s.clefMode === 'grand' && world.ramp.handsTogether > 0) {
    s.handsTogether = Math.min(0.75, Number((s.handsTogether + world.ramp.handsTogether * progress).toFixed(3)));
  }

  // 8. Grace-note growth (only if this World introduces grace notes)
  if (world.ramp.graceChance) {
    s.graceChance = Math.min(0.45, Number(((s.graceChance ?? 0) + world.ramp.graceChance * progress).toFixed(3)));
  }

  // 9. Small BPM climb across the 3 acts (with slightly brisker fight tempo)
  const rawBpm = (s.bpm + world.ramp.bpm * progress) * FIGHT_TEMPO_BOOST;
  s.bpm = world.index === 1 ? Math.min(62, Math.round(rawBpm)) : Math.min(136, Math.round(rawBpm));

  // 10. Astral Spire biome challenge aura (gentle within the World's band)
  if (runBiome(run).id === 'astral') {
    const astralAcc = world.index >= 3 ? 0.03 : 0.02;
    s.accidentalChance = Math.min(0.38, Number((s.accidentalChance + astralAcc).toFixed(3)));
    s.maxLeap = Math.min(9, s.maxLeap + 1);
  }
  return run.difficulty.keyboardRange ? clampDifficultyToKeyboard(s, run.difficulty.keyboardRange) : s;
}

export function monsterFightDifficulty(run: RunState, node: MapNode, monster: MonsterDef): DifficultySettings {
  const s = fightDifficulty(run, node);
  const m = monster.music;
  if (!m) return s;

  const themeTag = m.themeFocus ?? monsterThemeBadge(monster).tag;
  s.themeFocus = themeTag;

  const world = runWorld(run);
  const worldMaxFifths = world.base.keys.length
    ? Math.max(0, ...world.base.keys.map((k) => Math.abs(keyByName(k).fifths)))
    : 0;

  // 1. Key signatures stay strictly within the World's taught keys
  if (worldMaxFifths > 0 && m.keys && m.keys.length > 0) {
    const allowed = m.keys.filter((k) => Math.abs(keyByName(k).fifths) <= worldMaxFifths);
    if (allowed.length > 0) {
      s.keys = allowed;
    }
  }

  // 2. Monster tempo trade-off bounded near the room's BPM
  const scaledBpm = Math.round(s.bpm * (m.bpmMult ?? 1) + (m.bpmDelta ?? 0));
  const minBpm = Math.max(38, s.bpm - 14);
  const maxBpm = world.index === 1 ? Math.min(64, s.bpm + 12) : Math.min(144, s.bpm + 16);
  s.bpm = clamp(scaledBpm, minBpm, maxBpm);

  // 3. Harmonic chords bounded by World tier (chord-themed monsters unlock crisp 2-note chords in W2–W3)
  if (world.index === 1) {
    s.maxChordSize = 1;
    s.chordChance = 0;
  } else if (world.index <= 3) {
    const slowBrute = (m.bpmMult ?? 1) < 1 && (m.chordChance ?? 0) > 0 && m.chordCap !== 1;
    const signatureChords =
      themeTag === 'blockyChords' ||
      themeTag === 'octaves' ||
      themeTag === 'toneClusters' ||
      themeTag === 'inversions' ||
      m.chordVoicing === 'inversions' ||
      m.chordVoicing === 'clusters';
    if ((slowBrute || signatureChords) && (m.chordChance ?? 0) > 0 && m.chordCap !== 1) {
      s.maxChordSize = 2;
      const cap = signatureChords ? 0.58 : 0.34;
      s.chordChance = Math.min(cap, Number((m.chordChance! * 0.85).toFixed(3)));
    }
  } else {
    const worldMaxChord = world.index >= 7 ? 3 : 2;
    if (m.maxChordSize !== undefined) {
      s.maxChordSize = Math.max(s.maxChordSize, Math.min(worldMaxChord, m.maxChordSize)) as 1 | 2 | 3;
    }
    if (m.chordChance !== undefined) {
      if (s.maxChordSize < 2) s.maxChordSize = 2;
      s.chordChance = Math.min(0.82, Number(Math.max(s.chordChance, m.chordChance).toFixed(3)));
    }
    if (m.chordCap !== undefined) {
      s.maxChordSize = Math.min(s.maxChordSize, m.chordCap) as 1 | 2 | 3;
      if (s.maxChordSize === 1) s.chordChance = 0;
    }
  }

  // 4. Ornamental grace notes (off in W1, prominent for grace-themed foes in W2–W3, full in W4+)
  if (world.index >= 2 && m.graceChance !== undefined) {
    const scale = themeTag === 'graceNotes' ? (world.index <= 3 ? 0.92 : 1) : world.index <= 3 ? 0.55 : 1;
    const cap = world.index <= 3 ? 0.62 : 0.78;
    const g = m.graceChance * scale;
    s.graceChance = Math.min(cap, Number(Math.max(s.graceChance ?? 0, g).toFixed(3)));
  }

  // 5. Accidentals bounded tightly in C-major worlds (W1 <= 0.12, W2 boosts tritone clarity slightly)
  if (m.accidentalBonus) {
    const factor = world.index === 1 ? 0.45 : world.index === 2 ? (themeTag === 'tritones' ? 0.85 : 0.55) : 1;
    const cap = world.index === 1 ? 0.12 : world.index === 2 ? (themeTag === 'tritones' ? 0.22 : 0.14) : 0.44;
    s.accidentalChance = Math.min(cap, Number((s.accidentalChance + m.accidentalBonus * factor).toFixed(3)));
  }

  // 6. Monster rhythm flavor (may simplify or stylize, never exceeds World's rhythm tier)
  if (m.maxRhythm !== undefined) s.rhythm = Math.min(s.rhythm, m.maxRhythm) as RhythmLevel;
  if (m.rhythmStyle) s.rhythmStyle = m.rhythmStyle;

  // 7. Melodic leaps & two-hand coordination within the World's budget
  if (m.leapDelta) {
    const maxLeapCap = world.index <= 2 ? Math.min(themeTag === 'octaves' ? 7 : 6, world.base.maxLeap + 3) : 9;
    s.maxLeap = clamp(s.maxLeap + m.leapDelta, 2, maxLeapCap);
  }
  if (world.index >= 2) {
    if (themeTag === 'octaves') s.maxLeap = Math.max(s.maxLeap, 7);
    else if (themeTag === 'tritones') s.maxLeap = Math.max(s.maxLeap, 4);
  }
  if (m.handsTogetherBonus && s.clefMode === 'grand' && world.base.handsTogether > 0) {
    s.handsTogether = Math.min(0.85, Number((s.handsTogether + m.handsTogetherBonus).toFixed(3)));
  }
  if (m.handBias) s.handBias = m.handBias;
  if (m.melodicStyle) s.melodicStyle = m.melodicStyle;
  if (m.accidentalBias) s.accidentalBias = m.accidentalBias;
  if (m.chordVoicing) s.chordVoicing = m.chordVoicing;
  if (m.scaleFilter) s.scaleFilter = m.scaleFilter;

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

export function itemShopPrice(id: FightItemId, meta?: DungeonProfile): number {
  return Math.max(1, Math.round(itemById(id).price * shopDiscountFor(meta)));
}

function markVisited(run: RunState, nodeId: string): MapNode {
  const node = nodeById(run, nodeId);
  if (!node) throw new Error(`Unknown node: ${nodeId}`);
  node.cleared = true;
  run.currentNodeId = nodeId;
  run.visitedPath ??= [];
  if (run.visitedPath[run.visitedPath.length - 1] !== nodeId) run.visitedPath.push(nodeId);
  if (node.monsterId) {
    run.encounteredMonsters ??= [];
    if (!run.encounteredMonsters.includes(node.monsterId)) run.encounteredMonsters.push(node.monsterId);
    run.encounteredArts ??= [];
    const art = monsterById(node.monsterId).art;
    if (!run.encounteredArts.includes(art)) run.encounteredArts.push(art);
  }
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

  run.hero.items ??= [];
  let item: FightItemId | undefined;
  const wantsItem = !potion && ((node.type === 'elite' && rng.chance(0.6)) || (node.type === 'fight' && rng.chance(0.38)));
  if (wantsItem && run.hero.items.length < MAX_ITEMS) {
    item = rng.pick(FIGHT_ITEMS).id;
    run.hero.items.push(item);
  }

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
    ...(item ? { item } : {}),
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
      run.map = generateFloor(
        run.floor,
        createRng(run.seed + run.floor * 7919),
        validNext,
        new Set(run.encounteredMonsters ?? []),
        new Set(run.encounteredArts ?? []),
      );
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
  const itemPool = [...FIGHT_ITEMS];
  const shopItems: FightItemId[] = [];
  while (shopItems.length < 2 && itemPool.length > 0) {
    const idx = rng.int(0, itemPool.length - 1);
    shopItems.push(itemPool.splice(idx, 1)[0].id);
  }
  const stock: ShopStock = {
    nodeId,
    relics: pickRelics(run.hero, 3, rng, run.relicPool),
    sold: [],
    items: shopItems,
    soldItems: [],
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

export function buyFightItem(run: RunState, id: FightItemId, meta?: DungeonProfile): boolean {
  const stock = run.shopStock;
  if (!stock || !stock.items?.includes(id) || stock.soldItems?.includes(id)) return false;
  run.hero.items ??= [];
  if (run.hero.items.length >= MAX_ITEMS) return false;
  const price = itemShopPrice(id, meta);
  if (run.hero.gold < price) return false;
  run.hero.gold -= price;
  run.hero.items.push(id);
  stock.soldItems ??= [];
  stock.soldItems.push(id);
  return true;
}

/** Activates a carried fight item at `index` so it applies to the next combat. */
export function useFightItem(run: RunState, index: number): FightItemId | null {
  run.hero.items ??= [];
  run.hero.nextFightItems ??= [];
  const id = run.hero.items[index];
  if (!id || run.hero.nextFightItems.includes(id)) return null;
  run.hero.items.splice(index, 1);
  run.hero.nextFightItems.push(id);
  return id;
}

/** Consumes and returns all queued next-fight item IDs at combat start. */
export function consumeNextFightItems(run: RunState): FightItemId[] {
  const active = [...(run.hero.nextFightItems ?? [])];
  run.hero.nextFightItems = [];
  return active;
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
  const world = runWorld(run);
  const baseCrystals =
    run.kills.normal * 1 + run.kills.elite * 3 + run.kills.boss * 10 + run.floor * 5 + (outcome === 'victory' ? 25 : 0);
  const crystals = Math.round(baseCrystals * world.crystalMult * (1 + resonance.crystalBonusPct / 100));
  meta.crystals += crystals;
  meta.stats.runs++;
  let unlockedWorldId: WorldId | undefined;
  if (outcome === 'victory') {
    meta.stats.victories++;
    meta.clearedWorlds ??= {};
    meta.clearedWorlds[world.id] = (meta.clearedWorlds[world.id] ?? 0) + 1;
    const nextId = nextWorldId(world.id);
    meta.unlockedWorlds ??= [...INITIAL_UNLOCKED_WORLDS];
    if (nextId && !meta.unlockedWorlds.includes(nextId)) {
      meta.unlockedWorlds.push(nextId);
      unlockedWorldId = nextId;
    }
  }
  meta.stats.bestFloor = Math.max(meta.stats.bestFloor, run.floor + 1);
  meta.activeRun = null;
  return {
    outcome,
    floorReached: run.floor + 1,
    kills: { ...run.kills },
    crystals,
    relics: [...run.hero.relics],
    presetId: run.presetId,
    worldId: world.id,
    unlockedWorldId,
    biomesVisited: [...(run.biomesVisited ?? [runBiome(run).id])],
  };
}
